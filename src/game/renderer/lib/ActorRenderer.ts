import { config } from '+config'
import { isBuildingActor, isWalkableActor } from '+game/actors/helpers'
import { ACTOR_MODEL_OBJECT3D_NAME } from '+game/const'
import { type Actor } from '+game/core/Actor'
import { type Game } from '+game/Game'
import { type HumanPlayer } from '+game/player/HumanPlayer'
import { ActorType, type ClockInfo, type Position } from '+game/types'
import { type Tile } from '+game/world/Tile'
import { multiplyPosition, rotationIndexToDeg } from '+helpers/math'
import { updateObjectPosition } from '+helpers/three'

import {
    BoxGeometry,
    type Camera,
    CanvasTexture,
    CircleGeometry,
    EdgesGeometry,
    Group,
    LineBasicMaterial,
    LineSegments,
    Mesh,
    MeshBasicMaterial,
    NotEqualDepth,
    type Object3D,
    PointLight,
    Sprite,
    SpriteMaterial,
} from 'three'

import { BasicRenderer } from './BasicRenderer'

export abstract class ActorRenderer<TActor extends Actor> extends BasicRenderer {
    public actorType = ActorType.Empty

    private hpMaterial = new SpriteMaterial({ color: 0xff0e00 })
    private hpBgMaterial = new SpriteMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.5,
    })

    protected actorGroupMap = new Map<TActor, Group>()
    private actorInteractionShapeMap = new Map<Mesh, TActor>()
    private localLights = new Map<Group, { light: PointLight; nightOnly: boolean }>()
    private hpState = new WeakMap<Group, { hp: Mesh; hpBg: Mesh; ratio: number }>()
    private labelCache = new Map<
        string,
        { texture: CanvasTexture; material: SpriteMaterial; width: number }
    >()

    constructor(
        public game: Game,
        public player: HumanPlayer,
    ) {
        super()
    }

    public init() {
        this.game.emitter.on('actorAdded', this.handleActorAdded)
        this.game.emitter.on('actorRemoved', this.handleActorRemoved)

        const currentActors = this.game.findActorsByType(this.actorType) as TActor[]

        currentActors.forEach((actor) => {
            this.onAddActor(actor)
        })
    }

    public destroy() {
        this.game.emitter.off('actorAdded', this.handleActorAdded)
        this.game.emitter.off('actorRemoved', this.handleActorRemoved)
        for (const { light } of this.localLights.values()) {
            light.removeFromParent()
            light.dispose()
        }
        this.localLights.clear()

        for (const entry of this.labelCache.values()) {
            entry.material.dispose()
            entry.texture.dispose()
        }
        this.labelCache.clear()
    }

    protected getActorLabel(_actor: TActor): string | undefined {
        return undefined
    }

    private createActorLabel(text: string): Sprite | undefined {
        let cached = this.labelCache.get(text)

        if (!cached) {
            const canvas = document.createElement('canvas')
            const measureContext = canvas.getContext('2d')
            if (!measureContext) return undefined

            measureContext.font = 'bold 42px Arial, sans-serif'
            const textWidth = Math.ceil(measureContext.measureText(text).width)

            canvas.width = textWidth + 40
            canvas.height = 72

            const context = canvas.getContext('2d')
            if (!context) return undefined

            context.font = 'bold 42px Arial, sans-serif'
            context.textAlign = 'center'
            context.textBaseline = 'middle'
            context.fillStyle = 'rgba(20, 16, 12, 0.82)'
            context.fillRect(0, 0, canvas.width, canvas.height)
            context.fillStyle = '#ffffff'
            context.fillText(text, canvas.width / 2, canvas.height / 2)

            const texture = new CanvasTexture(canvas)
            const material = new SpriteMaterial({
                map: texture,
                transparent: true,
                depthTest: false,
                depthWrite: false,
            })

            cached = {
                texture,
                material,
                width: canvas.width,
            }
            this.labelCache.set(text, cached)
        }

        const sprite = new Sprite(cached.material)
        const tileSize = config.renderer.tileSize
        const height = 0.38 * tileSize

        sprite.name = 'actorLabel'
        sprite.scale.set(
            Math.max(1.1 * tileSize, (cached.width / 72) * height),
            height,
            1,
        )
        sprite.position.y = 3.55 * tileSize
        sprite.renderOrder = 3

        return sprite
    }

    public createActorModel(
        actor: TActor,
        tile: Tile,
    ): { group: Group; interactionShape: Mesh } {
        const group = new Group()
        const hp = new Sprite(this.hpMaterial.clone())
        const hpBg = new Sprite(this.hpBgMaterial)
        hpBg.renderOrder = 1
        hp.renderOrder = 2

        // hp.center.set(0, 0.5)
        // Transform origin to left middle in screen space
        // hpBg.center.set(0, 0.5)
        // hpBg.translateX(-0.55)
        // hpBg.center.set(0, 0.5)

        hp.scale.x = 2 * config.renderer.tileSize
        hp.scale.y = 0.2 * config.renderer.tileSize

        hpBg.scale.x = 2.1 * config.renderer.tileSize
        hpBg.scale.y = 0.3 * config.renderer.tileSize

        hp.name = 'hp'
        hpBg.name = 'hpBg'
        hp.position.y = 3 * config.renderer.tileSize
        hpBg.position.y = hp.position.y
        group.add(hpBg)
        group.add(hp)

        const label = this.getActorLabel(actor)
        if (label) {
            const labelSprite = this.createActorLabel(label)
            if (labelSprite) group.add(labelSprite)
        }

        const interactionShape = this.createInteractionMesh(actor)
        group.add(interactionShape)

        const surface =
            isWalkableActor(actor) && actor.surface
                ? this.game.pf.surfaces.get(actor.surface)
                : undefined
        const height =
            isWalkableActor(actor) && actor.surface
                ? (this.game.pf.surfaces.height(actor.standingPosition) ?? tile.height)
                : tile.height
        updateObjectPosition(group, surface?.center ?? actor.position, height)

        group.rotation.y = rotationIndexToDeg(actor.rotation)

        return { group, interactionShape }
    }

    public render(clockInfo: ClockInfo, camera?: Camera) {
        this.updatePosition(clockInfo)
        this.updateHP()
        this.updateSelect()
        for (const { light, nightOnly } of this.localLights.values()) {
            light.visible =
                config.renderer.light &&
                (!nightOnly || (config.renderer.dayAndNightMode && this.game.isNight))
        }
    }

    protected addLocalLight(
        group: Group,
        {
            color,
            intensity,
            range,
            position,
            nightOnly = true,
        }: {
            color: number
            intensity: number
            range: number
            position: [x: number, y: number, z: number]
            nightOnly?: boolean
        },
    ) {
        const { tileSize } = config.renderer
        // Scale intensity with distance squared to preserve falloff in tile units.
        const light = new PointLight(color, intensity * tileSize ** 2, range * tileSize)
        light.castShadow = false
        light.position.set(...position).multiplyScalar(tileSize)
        this.localLights.set(group, { light, nightOnly })
        group.add(light)
        return light
    }

    public getPortraitModel(actor: TActor) {
        return this.actorGroupMap.get(actor)?.getObjectByName(ACTOR_MODEL_OBJECT3D_NAME)
    }

    public getSelectedGroups() {
        const selected: Object3D[] = []
        this.actorGroupMap.forEach((group, actor) => {
            if (this.player.selectedActors.includes(actor)) {
                selected.push(group)
            }
        })
        return selected
    }

    public getSolidMeshes(): Mesh[] {
        return []
    }

    public getInteractionShapes(): Object3D[] {
        return Array.from(this.actorInteractionShapeMap.keys())
    }

    private handleActorAdded = ({ data: actor }: { data: Actor }) => {
        if (actor.type === this.actorType) this.onAddActor(actor as TActor)
    }

    private handleActorRemoved = ({ data: actor }: { data: Actor }) => {
        if (actor.type === this.actorType) this.onActorRemoved(actor as TActor)
    }

    protected onActorRemoved(actor: TActor) {
        this.onRemoveActor(actor)
    }

    protected getActorGroup(actor: TActor) {
        return this.actorGroupMap.get(actor)
    }

    protected getTileAt(position: Position) {
        const world = this.game.world
        const direct = world.hasTile(position)
        if (direct) return direct
        const [width, height] = world.getSize()
        const clamped: Position = [
            Math.max(0, Math.min(width - 1, Math.round(position[0]))),
            Math.max(0, Math.min(height - 1, Math.round(position[1]))),
        ]
        return world.hasTile(clamped) ?? world.getTile([0, 0])
    }

    protected onAddActor(actor: TActor) {
        if (this.getActorGroup(actor)) return
        const tile = this.getTileAt(actor.position)

        const { group, interactionShape } = this.createActorModel(actor, tile)

        this.actorGroupMap.set(actor, group)
        this.actorInteractionShapeMap.set(interactionShape, actor)
        this.group.add(group)
    }

    protected detachActorUI(actor: TActor, group: Group) {
        for (const child of group.children.slice()) {
            if (
                child instanceof Mesh &&
                this.actorInteractionShapeMap.get(child) === actor
            ) {
                this.actorInteractionShapeMap.delete(child)
                child.removeFromParent()
                child.geometry.dispose()
                ;(child.material as MeshBasicMaterial).dispose()
                for (const marker of child.children) {
                    if (marker instanceof LineSegments) {
                        marker.geometry.dispose()
                        ;(marker.material as LineBasicMaterial).dispose()
                    }
                }
            } else if (
                child instanceof Sprite &&
                (child.name === 'hp' || child.name === 'hpBg')
            ) {
                child.removeFromParent()
                if (child.name === 'hp') child.material.dispose()
            }
        }
    }

    protected onRemoveActor(actor: TActor) {
        const group = this.getActorGroup(actor)
        if (!group) return

        this.detachActorUI(actor, group)
        const localLight = this.localLights.get(group)
        if (localLight) {
            localLight.light.removeFromParent()
            localLight.light.dispose()
            this.localLights.delete(group)
        }
        this.group.remove(group)
        this.actorGroupMap.delete(actor)
    }

    protected createInteractionMesh(actor: TActor) {
        let width = 1
        let height = 1
        let depth = 1

        const ts = config.renderer.tileSize

        if (isBuildingActor(actor)) {
            ;[width, depth, height] = actor.getSize()
        }

        width *= ts
        height *= ts
        depth *= ts

        const interactionShape = new Mesh(
            new BoxGeometry(width, height, depth),
            new MeshBasicMaterial({
                color: 0xffffff,
                wireframe: true,
                visible: config.debug.wireModel,
            }),
        )

        interactionShape.position.y = height / 2

        interactionShape.userData = { actor }

        const circle = new CircleGeometry((width + height / 2.2) / 2.2, 64)
        const ring = new EdgesGeometry(circle)
        circle.dispose()
        ring.rotateX(Math.PI / 2)

        const interactionSelect = new LineSegments(
            ring,
            new LineBasicMaterial({
                color: 0x5eff64,
                linewidth: 2 * window.devicePixelRatio,
                depthFunc: NotEqualDepth,
            }),
        )

        const offset = 0.2 * ts

        interactionSelect.position.x = 0
        interactionSelect.position.z = 0
        interactionSelect.position.y = offset - height / 2

        interactionShape.add(interactionSelect)

        return interactionShape
    }

    protected updatePosition(clockInfo: ClockInfo) {
        this.actorGroupMap.forEach((group, actor) => {
            const tile = this.getTileAt(actor.position)
            updateObjectPosition(group, actor.position, tile.height)
        })
    }

    protected updateHP() {
        this.actorGroupMap.forEach((group, actor) => {
            let state = this.hpState.get(group)
            if (!state) {
                const hp = group.getObjectByName('hp') as Mesh | undefined
                const hpBg = group.getObjectByName('hpBg') as Mesh | undefined
                if (!hp || !hpBg) return
                state = { hp, hpBg, ratio: -1 }
                this.hpState.set(group, state)
            }
            const healthPercent = actor.hp / actor.maxHp
            if (state.ratio === healthPercent) return
            const visible = healthPercent < 1
            state.ratio = healthPercent
            state.hp.scale.x = healthPercent * 2 * config.renderer.tileSize

            if (state.hp.material instanceof SpriteMaterial) {
                // Green to red bar based on hp.
                const red = (1 - healthPercent) * 2
                const green = healthPercent - 0.5
                const blue = 0.2 * healthPercent
                state.hp.material.color.setRGB(red, green, blue)
            }
            state.hp.visible = visible
            state.hpBg.visible = visible
        })
    }

    protected updateSelect() {
        this.actorInteractionShapeMap.forEach((actor, shape) => {
            shape.visible = this.player.selectedActors.includes(actor)
        })
    }
}
