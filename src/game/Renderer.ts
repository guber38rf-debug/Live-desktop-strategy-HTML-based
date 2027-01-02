import { BattleRenderer } from './battle/BattleRenderer'
import { MagicDomeRenderer } from './renderer/MagicDomeRenderer'
import { config } from '+config'
import { rotationIndexToDeg } from '+helpers/math'

import Stats from 'stats.js'
import {
    MathUtils,
    PCFShadowMap,
    Raycaster,
    ReinhardToneMapping,
    Scene,
    Timer,
    Vector2,
    Vector3,
    WebGPUCoordinateSystem,
} from 'three'
import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js'
import { WebGPURenderer } from 'three/webgpu'

import { actorRenderers, basicRenderers } from './actors'
import { TreeRenderer } from './actors/flora/tree/TreeRenderer'
import { isHumanActor } from './actors/helpers'
import { type Actor } from './core/Actor'
import { RTSCamera } from './core/RTSCamera'
import { type Game } from './Game'
import { type HumanPlayer } from './player/HumanPlayer'
import { BirdRenderer } from './renderer/BirdRenderer'
import { EnvironmentRenderer } from './renderer/EnvironmentRenderer'
import { FireRenderer } from './renderer/FireRenderer'
import { GamePostProcessing } from './renderer/GamePostProcessing'
import { GroundRenderer } from './renderer/GroundRenderer'
import { InvasionAtmosphereRenderer } from './renderer/InvasionAtmosphereRenderer'
import { type ActorRenderer } from './renderer/lib/ActorRenderer'
import { type BasicRenderer } from './renderer/lib/BasicRenderer'
import {
    type OcclusionTarget,
    updateOcclusionDither,
} from './renderer/lib/occlusionDither'
import {
    MoveIndicatorRenderer,
    type MoveIndicatorTarget,
    type MoveIndicatorVariant,
} from './renderer/MoveIndicatorRenderer'
import { ProjectileRenderer } from './renderer/ProjectileRenderer'
import { SelectionPortraitRenderer } from './renderer/SelectionPortraitRenderer'
import { StandingSurfaceRenderer } from './renderer/StandingSurfaceRenderer'
import { WaterRenderer } from './renderer/WaterRenderer'
import { type ClockInfo } from './types'

const stats = new Stats()
const SHOWCASE_BOKEH_APERTURE = 0.0025
const SHOWCASE_BOKEH_MAX_BLUR = 0.011
const AUTOFOCUS_INTERVAL = 0.075
const AUTOFOCUS_DAMPING = 24
const MAX_PIXEL_RATIO = 1.5
const MIN_RENDER_SCALE = 0.55
const RENDER_SCALE_DOWN_STEP = 0.15
const RENDER_SCALE_UP_STEP = 0.05
const RESOLUTION_ADJUST_INTERVAL = 1000
const SLOW_FRAME_SECONDS = 1 / 52
const FAST_FRAME_SECONDS = 1 / 59
const FRAME_TIME_SMOOTHING = 0.12

type StatsWindow = Window & { logStats?: () => void }

export class Renderer {
    public readonly canvas = document.createElement('canvas')
    private readonly gpu = new WebGPURenderer({
        canvas: this.canvas,
        alpha: false,
        antialias: false,
        powerPreference: 'high-performance',
        reversedDepthBuffer: true,
    })

    private initialization?: Promise<void>
    private gpuReady?: Promise<WebGPURenderer>
    private destroyed = false
    private postProcessing?: GamePostProcessing
    private showcase = false
    private focusRay = new Raycaster()
    private focusCenter = new Vector2()
    private nextFocusSample = 0
    private sampledCameraHeight?: number
    private focusTarget?: number
    private focusDistance?: number

    public rtsCamera = new RTSCamera(this.canvas)
    public scene = new Scene()

    private clock = new Timer()
    private renderScale = 1
    private smoothedFrameSeconds = 1 / 60
    private lastFrameTime?: number
    private lastResolutionChange = 0
   private telemetryLastReportAt = 0
   private telemetryFrames = 0
   private telemetryRenderTotal = 0
   private telemetryRenderMax = 0

    private standingSurfaceRenderer?: StandingSurfaceRenderer
    private moveIndicatorRenderer?: MoveIndicatorRenderer
    private ground: GroundRenderer
    private environment: EnvironmentRenderer
    private water: WaterRenderer

    private basicRendererList: BasicRenderer[] = []
    private actorRendererList: ActorRenderer<Actor>[] = []

    private isWindowFocused = window.document.hasFocus()
    private nextUnfocusedFrame = 0

    constructor(
        public game: Game,
        public player: HumanPlayer,
        public rootEl: HTMLElement,
    ) {
        // Keep clustered lighting small so the per-fragment light loop and cluster
        // buffers stay light on integrated GPUs. 256 lights is ample for the map.
        // LOW_GPU_PERFORMANCE_PROFILE
        config.renderer.terrainGrass = false
        config.renderer.terrainDecorations = false
        config.renderer.treeWaving = false
        config.renderer.shadowType = 'off'
        config.postProcessing.postprocessingEnabled = false
        config.postProcessing.bokehEnable = false
        this.gpu.lighting = new ClusteredLighting(256, 64, 12, 12)
        this.gpu.toneMapping = ReinhardToneMapping
        this.gpu.toneMappingExposure = Math.pow(config.renderer.exposure, 4.0)

        this.gpu.shadowMap.enabled = true
        this.gpu.shadowMap.type = PCFShadowMap
        this.gpu.xr.enabled = true
        this.gpu.info.autoReset = false

        this.ground = new GroundRenderer(this.game)
        this.environment = new EnvironmentRenderer(
            this.game,
            this.scene,
            this.rtsCamera.camera,
            this.ground,
        )

        this.water = new WaterRenderer(this.game.world, this.environment.skyColors)
        this.basicRendererList.push(this.environment, this.water)
    }

    public init(showcase = false, fixedOverview = false) {
        if (this.destroyed) return Promise.resolve()
        return (this.initialization ??= this.initialize(showcase, fixedOverview))
    }

    private async initialize(showcase: boolean, fixedOverview: boolean) {
        this.gpuReady = this.gpu.init()
        await this.gpuReady
        if (this.destroyed) return

        const context = this.gpu.getContext()
        const maxShadowTextureSize =
            context instanceof WebGL2RenderingContext
                ? (context.getParameter(context.MAX_TEXTURE_SIZE) as number)
                : Infinity
        this.environment.initShadows(maxShadowTextureSize)

        this.showcase = showcase
        this.updatePostProcessing()

        this.loadRenderers()
        this.rtsCamera.init(
            showcase ? this.game.world : undefined,
            fixedOverview ? this.game.world : undefined,
        )
        this.ground.init()
        this.resize()
        this.clock.reset()
        this.isWindowFocused = document.hasFocus()

        this.rootEl.append(this.canvas)
        stats.showPanel(0)
        if (!showcase) this.rootEl.append(stats.dom)

        window.addEventListener('resize', this.resize)
        window.addEventListener('focus', this.handleWindowFocus)
        window.addEventListener('blur', this.handleWindowBlur)
        const statsWindow = window as StatsWindow
        statsWindow.logStats = this.logStats

        await this.gpu.setAnimationLoop(this.animate)
    }

    private logStats = () => {
        const { info, coordinateSystem } = this.gpu
        console.log(
            'Renderer backend:',
            coordinateSystem === WebGPUCoordinateSystem ? 'WebGPU' : 'WebGL2',
        )
        console.log('Device pixel ratio', window.devicePixelRatio)
        console.log('Scene polycount:', info.render.triangles)
        console.log('Active drawcalls:', info.render.drawCalls)
        console.log('Textures in Memory', info.memory.textures)
        console.log('Geometries in Memory', info.memory.geometries)
    }

    private updatePostProcessing() {
        const { postprocessingEnabled, antiAliasing } = config.postProcessing
        const needsPipeline = this.showcase || postprocessingEnabled
        const current = this.postProcessing
        if (
            needsPipeline === Boolean(current) &&
            (!current ||
                (current.enabled === postprocessingEnabled &&
                    current.antiAliasing === antiAliasing))
        )
            return

        current?.destroy()
        this.postProcessing = needsPipeline
            ? new GamePostProcessing(
                  this.gpu,
                  this.scene,
                  this.rtsCamera.camera,
                  this.showcase,
              )
            : undefined
    }

    private portrait?: SelectionPortraitRenderer

    public attachPortrait(canvas: HTMLCanvasElement) {
        if (this.destroyed) return
        this.portrait?.destroy()
        const view = new SelectionPortraitRenderer(canvas)
        this.portrait = view
        return () => {
            if (this.portrait !== view) return
            view.destroy()
            this.portrait = undefined
        }
    }

    public destroy() {
        if (this.destroyed) return
        this.destroyed = true

        window.removeEventListener('resize', this.resize)
        window.removeEventListener('focus', this.handleWindowFocus)
        window.removeEventListener('blur', this.handleWindowBlur)
        const statsWindow = window as StatsWindow
        if (statsWindow.logStats === this.logStats) {
            delete statsWindow.logStats
            if (!this.showcase && stats.dom.parentElement === this.rootEl)
                stats.dom.remove()
        }
        this.canvas.remove()

        this.portrait?.destroy()
        this.portrait = undefined
        this.actorRendererList.forEach((renderer) => renderer.destroy())
        this.ground.destroy()
        this.basicRendererList.forEach((renderer) => renderer.destroy?.())
        this.postProcessing?.destroy()
        this.rtsCamera.destroy()
        this.clock.dispose()

        // GPU disposal also releases the clustered lighting nodes it owns.
        void this.gpuReady
            ?.then(
                () => this.gpu.dispose(),
                () => {},
            )
            .catch((error: unknown) => {
                console.error('Unable to dispose the game renderer', error)
            })
    }

    public groundDistance(raycaster: Raycaster) {
        return this.ground?.groundDistance(raycaster)
    }

    public paintedWaterDistance(raycaster: Raycaster) {
        return this.water?.paintedDistance(raycaster)
    }

    public pickStandingSurfaceMarker(raycaster: Raycaster) {
        return this.standingSurfaceRenderer?.pick(raycaster)
    }

    public showMoveIndicator(
        targets: readonly MoveIndicatorTarget[],
        variant: MoveIndicatorVariant = 'ground',
    ) {
        this.moveIndicatorRenderer?.spawn(targets, variant)
    }

    public getStandingSurfaceHit(raycaster: Raycaster) {
        const buildings = this.actorRendererList.flatMap((renderer) =>
            renderer.getSolidMeshes(),
        )
        for (const mesh of buildings) mesh.updateWorldMatrix(true, false)
        const groundDistance = this.groundDistance(raycaster)
        const hit = [
            ...raycaster.intersectObjects(buildings, false),
            ...(this.ground?.raycastRocks(raycaster) ?? []),
        ].sort((a, b) => a.distance - b.distance)[0]
        if (hit && (groundDistance === undefined || hit.distance < groundDistance))
            return hit
    }

    public pickTree(raycaster: Raycaster) {
        const trees = this.basicRendererList.find(
            (renderer) => renderer instanceof TreeRenderer,
        )
        return trees?.pick(raycaster)
    }

    public getInteractionObjectList() {
        return this.actorRendererList.flatMap((renderer) =>
            renderer.getInteractionShapes(),
        )
    }

    private handleWindowFocus = () => {
        this.isWindowFocused = true
    }

    private handleWindowBlur = () => {
        this.isWindowFocused = false
        this.nextUnfocusedFrame = 0
        this.lastFrameTime = undefined
    }

    /** Unlocks the camera above the guildhall, or returns to the fixed overview. */
    public setFreeCamera(free: boolean) {
        const hall = this.game.actors.find((actor) => actor.type === 'Guildhall')
        const [width, depth] = this.game.world.getSize()
        const [x, y] = hall?.position ?? [width / 2, depth / 2]
        const ts = config.renderer.tileSize
        this.rtsCamera.setFree(free, (x - width / 2) * ts, (y - depth / 2) * ts)
    }

    public followActor(actor: Actor) {
        const position = new Vector3()
        this.rtsCamera.follow(() => {
            if (actor.isDead()) return undefined
            const model = this.actorRendererList
                .find((renderer) => renderer.actorType === actor.type)
                ?.getPortraitModel(actor)
            if (!model) return undefined
            model.getWorldPosition(position)
            position.y += config.renderer.tileSize
            return position
        })
    }

    private getSelectedGroupList() {
        return this.actorRendererList.flatMap((renderer) => renderer.getSelectedGroups())
    }

    private autofocus(fallback: number, { deltaTime, elapsedTime }: ClockInfo) {
        const camera = this.rtsCamera.camera
        const height = camera.position.y
        const zoomed =
            this.sampledCameraHeight !== undefined &&
            Math.abs(height - this.sampledCameraHeight) >= height * 0.01

        if (zoomed || elapsedTime >= this.nextFocusSample) {
            this.nextFocusSample = elapsedTime + AUTOFOCUS_INTERVAL
            this.sampledCameraHeight = height
            camera.updateMatrixWorld()
            this.focusRay.near = camera.near
            this.focusRay.far = Math.min(camera.far, config.camera.maxHeight * 4)
            this.focusRay.setFromCamera(this.focusCenter, camera)

            const terrainDistance = this.ground.focusDistance(this.focusRay)
            if (terrainDistance !== undefined) this.focusRay.far = terrainDistance

            const shapes = this.getInteractionObjectList()
            for (const shape of shapes) shape.updateWorldMatrix(true, false)
            const actorHit = this.focusRay.intersectObjects(shapes, false)[0]
            // The center ray measures depth along the camera's view axis.
            this.focusTarget = actorHit?.distance ?? terrainDistance ?? fallback
        }
        const target = this.focusTarget ?? fallback
        // A wheel or pinch zoom moves the focus plane with the camera.
        this.focusDistance = zoomed
            ? target
            : MathUtils.damp(
                  this.focusDistance ?? target,
                  target,
                  AUTOFOCUS_DAMPING,
                  deltaTime,
              )
        return this.focusDistance
    }

    public triggerBirdFlockForTesting(): boolean {
        const birdRenderer = this.basicRendererList.find(
            (renderer): renderer is BirdRenderer => renderer instanceof BirdRenderer,
        )
        if (!birdRenderer) return false
        birdRenderer.spawnFlockForTesting()
        return true
    }

    private loadRenderers() {
        this.addBasicRenderer(this.ground)
        if (!this.showcase) {
            this.standingSurfaceRenderer = new StandingSurfaceRenderer(
                this.game.pf.surfaces,
            )
            this.addBasicRenderer(this.standingSurfaceRenderer)
            this.moveIndicatorRenderer = new MoveIndicatorRenderer(this.game)
            this.addBasicRenderer(this.moveIndicatorRenderer)
        }
        this.addBasicRenderer(this.environment, false)
        this.addBasicRenderer(this.water, false)
        this.addBasicRenderer(new BirdRenderer(this.game))
        this.addBasicRenderer(new BattleRenderer(this.game, this.rtsCamera.camera))
        this.addBasicRenderer(new MagicDomeRenderer(this.game))
        this.addBasicRenderer(new FireRenderer(this.game))
        this.addBasicRenderer(new InvasionAtmosphereRenderer(this.game))

        basicRenderers.forEach((BasicRenderer) => {
            this.addBasicRenderer(new BasicRenderer(this.game))
        })

        actorRenderers.forEach((ActorRenderer) => {
            const renderer = new ActorRenderer(this.game, this.player)
            this.addActorRenderer(renderer)
            renderer.init()
        })
        const renderersByType = new Map(
            this.actorRendererList.map((renderer) => [renderer.actorType, renderer]),
        )
        this.addBasicRenderer(
            new ProjectileRenderer(
                this.game,
                this.rtsCamera.camera.position,
                (actor) =>
                    renderersByType.get(actor.type)?.getPortraitModel(actor)?.parent
                        ?.position,
            ),
        )
    }

    private addBasicRenderer(renderer: BasicRenderer, addToRenderList = true) {
        this.centerRenderer(renderer)
        if (addToRenderList) {
            this.basicRendererList.push(renderer)
        }
        this.scene.add(renderer.group)
    }

    private addActorRenderer(renderer: ActorRenderer<Actor>) {
        this.centerRenderer(renderer)
        this.actorRendererList.push(renderer)
        this.scene.add(renderer.group)
    }

    private centerRenderer(renderer: BasicRenderer) {
        const [width, height] = this.game.world.getRealSize()
        renderer.group.position.x = -width / 2
        renderer.group.position.z = -height / 2
    }

    private resize = () => {
        const width = window.innerWidth
        const height = window.innerHeight
        const aspect = width / height
        const pixelRatio =
            Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO) * this.renderScale

        this.rtsCamera.camera.aspect = aspect
        this.rtsCamera.camera.updateProjectionMatrix()

        this.gpu.setPixelRatio(pixelRatio)
        this.gpu.setSize(width, height)
    }

    private animate = (time: number) => {
      if (this.destroyed) return
      if (!this.isWindowFocused) {
         if (time < this.nextUnfocusedFrame) return
         this.nextUnfocusedFrame = time + 1000 / config.core.unfocusedFpsLimit
      }

      const started = performance.now()
      this.updateAdaptiveResolution(time)
      this.gpu.info.reset()
      stats.begin()
      this.render()
      stats.end()

      const duration = performance.now() - started
      this.telemetryFrames++
      this.telemetryRenderTotal += duration
      this.telemetryRenderMax = Math.max(this.telemetryRenderMax, duration)

      if (!this.telemetryLastReportAt) this.telemetryLastReportAt = time

      if (time - this.telemetryLastReportAt >= 5000) {
         const info = this.gpu.info
         const report = {
            fps: Number((this.telemetryFrames * 1000 / (time - this.telemetryLastReportAt)).toFixed(1)),
            averageFrameMs: Number((this.telemetryRenderTotal / this.telemetryFrames).toFixed(2)),
            maxFrameMs: Number(this.telemetryRenderMax.toFixed(2)),
            triangles: info.render.triangles,
            drawCalls: info.render.drawCalls,
            textures: info.memory.textures,
            geometries: info.memory.geometries,
            renderScale: Number(this.renderScale.toFixed(2)),
            pixelRatio: Number((window.devicePixelRatio * this.renderScale).toFixed(2)),
            resolution: `${this.gpu.domElement.width}x${this.gpu.domElement.height}`,
            backend: this.gpu.coordinateSystem === WebGPUCoordinateSystem ? 'WebGPU' : 'WebGL2',
         }
         void fetch('/__perf', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(report),
         }).catch(() => {})
         this.telemetryLastReportAt = time
         this.telemetryFrames = 0
         this.telemetryRenderTotal = 0
         this.telemetryRenderMax = 0
      }
   }

    /**
     * Lower the internal render resolution when the frame budget is missed and
     * restore it when there is headroom. Hysteresis and a cooldown keep it stable.
     */
    private updateAdaptiveResolution(time: number) {
        const previous = this.lastFrameTime
        this.lastFrameTime = time
        // Showcase recordings and paused/throttled frames should not change quality.
        if (this.showcase || previous === undefined) return
        const frameSeconds = (time - previous) / 1000
        if (frameSeconds <= 0 || frameSeconds > 0.1) return

        this.smoothedFrameSeconds +=
            (frameSeconds - this.smoothedFrameSeconds) * FRAME_TIME_SMOOTHING
        if (time - this.lastResolutionChange < RESOLUTION_ADJUST_INTERVAL) return

        if (
            this.smoothedFrameSeconds > SLOW_FRAME_SECONDS &&
            this.renderScale > MIN_RENDER_SCALE
        ) {
            this.renderScale = Math.max(
                MIN_RENDER_SCALE,
                this.renderScale - RENDER_SCALE_DOWN_STEP,
            )
            this.lastResolutionChange = time
            this.resize()
        } else if (
            this.smoothedFrameSeconds < FAST_FRAME_SECONDS &&
            this.renderScale < 1
        ) {
            this.renderScale = Math.min(1, this.renderScale + RENDER_SCALE_UP_STEP)
            this.lastResolutionChange = time
            this.resize()
        }
    }

    private render() {
        this.clock.update()
        const deltaTime = this.clock.getDelta()
        const elapsedTime = this.clock.getElapsed()
        const clockInfo: ClockInfo = { deltaTime, elapsedTime }

        this.actorRendererList.forEach((renderer) =>
            renderer.render(clockInfo, this.rtsCamera.camera),
        )
        this.rtsCamera.render(clockInfo)
        this.basicRendererList.forEach((renderer) => renderer.render(clockInfo))
        this.updateOcclusionDitherTargets()
        const { selectedActors, selectedBuilding, constructionBuilders } = this.player
        const [actor] = selectedActors
        const building =
            this.portrait &&
            constructionBuilders.some((builder) => selectedActors.includes(builder))
                ? selectedBuilding
                : undefined
        const subject = building ?? (selectedActors.length === 1 ? actor : undefined)
        if (this.portrait && subject) {
            const source =
                !building && actor
                    ? this.actorRendererList
                          .find((renderer) => renderer.actorType === actor.type)
                          ?.getPortraitModel(actor)
                    : undefined
            this.portrait.render(
                subject,
                source,
                this.gpu,
                this.scene,
                this.environment.portraitSun,
                this.environment.ambient,
                building ? rotationIndexToDeg(this.player.selectedBuildingRotation) : 0,
            )
        }
        this.updatePostProcessing()
        if (!this.postProcessing) {
            this.gpu.render(this.scene, this.rtsCamera.camera)
            return
        }

        this.postProcessing.setSelection(
            this.player.selectedActors.length ? this.getSelectedGroupList() : [],
            elapsedTime,
        )
        if (this.postProcessing.depthOfFieldEnabled) this.updateDepthOfField(clockInfo)
        this.postProcessing.render()
    }

    private updateOcclusionDitherTargets() {
        const camera = this.rtsCamera.camera
        if (!config.renderer.occlusionDither) {
            updateOcclusionDither(false, [], camera.position)
            return
        }

        const tileSize = config.renderer.tileSize
        const radius = tileSize * 1.4
        const selected = new Set(this.player.selectedActors)
        const targets: OcclusionTarget[] = []
        const rendererByType = new Map(
            this.actorRendererList.map((renderer) => [renderer.actorType, renderer]),
        )

        for (const actor of this.game.actors) {
            if (!isHumanActor(actor) || actor.player !== this.player || actor.isDead())
                continue
            const model = rendererByType.get(actor.type)?.getPortraitModel(actor)
            if (!model) continue
            const position = model.getWorldPosition(new Vector3())
            position.y += tileSize * 0.9
            targets.push({
                position,
                radius,
                priority: selected.has(actor) ? 1 : 0,
            })
        }

        updateOcclusionDither(true, targets, camera.position)
    }

    private updateDepthOfField(clockInfo: ClockInfo) {
        const camera = this.rtsCamera.camera
        const pitch = camera.rotation.x
        // Focus where the center ray meets the ground, with a limit near the horizon.
        const down = Math.max(0.25, -Math.sin(pitch))
        const fallback = camera.position.y / down
        const bottomRayDrop =
            (Math.cos(pitch) * Math.cos(camera.rotation.z)) /
            camera.projectionMatrix.elements[5]!
        const settings = config.postProcessing
        const focus =
            !this.showcase && settings.bokehAutofocus
                ? this.autofocus(fallback, clockInfo)
                : fallback
        const foregroundRatio = down / (down + Math.abs(bottomRayDrop))
        const depthSpan = Math.max(focus * (1 - foregroundRatio), focus * 0.2, 0.2)
        const aperture = this.showcase
            ? 6 * SHOWCASE_BOKEH_APERTURE
            : 4 * settings.bokehAperture

        this.postProcessing?.setDepthOfField(
            focus,
            aperture / depthSpan,
            this.showcase ? SHOWCASE_BOKEH_MAX_BLUR : settings.bokehMaxBlur,
        )
    }
}
