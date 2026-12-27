import { realWeather } from '+game/RealWeather'
import { config } from '+config'
import { type Game } from '+game/Game'
import { type Tile } from '+game/world/Tile'

import { actorByType } from '+game/actors'
import { InstancedBuildingRenderer } from '+game/renderer/lib/InstancedBuildingRenderer'
import { ActorType, type ClockInfo } from '+game/types'

import {
    BufferGeometry,
    CanvasTexture,
    type Camera,
    DoubleSide,
    Float32BufferAttribute,
    type Group,
    Mesh,
    MeshBasicMaterial,
    Points,
    PointsMaterial,
    RingGeometry,
    Sprite,
    SpriteMaterial,
} from 'three'

import { type MageTowerActor } from './MageTowerActor'
import { type MageTowerBlueprint } from './MageTowerBlueprint'

const RAIN_COUNT = 100
const SNOW_COUNT = 120
const PARTICLE_SPEED = 1.6 // world units per second
const CLOUD_HEIGHT = 5.5
const RUNE_HEIGHT = 3.0
const RUNE_RADIUS = 2.6
const TEMP_HEIGHT = 3.0

// Shared (reused across all mage towers) materials and geometry so weak PCs
// only pay one draw call per effect type regardless of tower count.
const runeTexture = createRuneTexture()
const runeMaterial = new MeshBasicMaterial({
    map: runeTexture,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
})
const runeGeometry = new RingGeometry(RUNE_RADIUS * 0.82, RUNE_RADIUS, 64)

const cloudTexture = createCloudTexture()
const cloudMaterial = new SpriteMaterial({
    map: cloudTexture,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    depthTest: false,
})

const temperatureTexture = createTemperatureTexture('−4°')
const temperatureMaterial = new SpriteMaterial({
    map: temperatureTexture,
    transparent: true,
    depthWrite: false,
    depthTest: false,
})

const rainMaterial = new PointsMaterial({
    color: 0x7aa8e8,
    size: 0.14,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    depthTest: false,
})
const snowMaterial = new PointsMaterial({
    color: 0xeef4ff,
    size: 0.19,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    depthTest: false,
})

function createRuneTexture(): CanvasTexture {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, size, size)
    const cx = size / 2
    const cy = size / 2
    const rOut = size * 0.44
    const rIn = size * 0.30
    ctx.strokeStyle = '#8fd3ff'
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.globalAlpha = 0.9
    // Rune-like arc segments arranged in a circle (no rectangular background).
    const runs = 12
    for (let i = 0; i < runs; i++) {
        const angle = (i / runs) * Math.PI * 2
        ctx.beginPath()
        ctx.arc(cx, cy, rOut, angle - 0.28, angle + 0.28)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(cx, cy, rIn, angle + 0.15, angle - 0.15)
        ctx.stroke()
    }
    // Central spark.
    ctx.fillStyle = '#c7efff'
    ctx.beginPath()
    ctx.arc(cx, cy, size * 0.05, 0, Math.PI * 2)
    ctx.fill()
    return new CanvasTexture(canvas)
}

function createCloudTexture(): CanvasTexture {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, size, size)

    const puffs = [
        [72, 137, 58], [112, 105, 68], [158, 126, 72],
        [198, 145, 48], [128, 158, 76],
    ]

    for (const [x, y, radius] of puffs as number[][]) {
        if (x === undefined || y === undefined || radius === undefined) continue
        const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius)
        gradient.addColorStop(0, 'rgba(35, 45, 58, 0.9)')
        gradient.addColorStop(0.65, 'rgba(45, 57, 70, 0.65)')
        gradient.addColorStop(1, 'rgba(45, 57, 70, 0)')
        ctx.fillStyle = gradient
        ctx.beginPath()
        ctx.arc(x, y, radius, 0, Math.PI * 2)
        ctx.fill()
    }

    return new CanvasTexture(canvas)
}

function createTemperatureTexture(text: string): CanvasTexture {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, size, size)
    ctx.fillStyle = '#e8f4ff'
    ctx.font = 'bold 92px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowColor = '#1a5fb4'
    ctx.shadowBlur = 14
    ctx.fillText(text, size / 2, size / 2)
    return new CanvasTexture(canvas)
}

function setTemperatureTexture(texture: CanvasTexture, text: string) {
    const canvas = texture.image as HTMLCanvasElement
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#e8f4ff'
    ctx.font = 'bold 92px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowColor = '#1a5fb4'
    ctx.shadowBlur = 14
    ctx.fillText(text, canvas.width / 2, canvas.height / 2)
    texture.needsUpdate = true
}

interface TowerEffects {
    group: Group
    rune: Mesh
    temperature: Sprite
    cloud: Sprite
    rain: Points
    snow: Points
    rainPositions: Float32Array
    snowPositions: Float32Array
    runeAngle: number
    lastTemperatureText: string | undefined
}

export class MageTowerRenderer extends InstancedBuildingRenderer<MageTowerActor> {
    public actorType = ActorType.MageTower

    private effects = new Map<MageTowerActor, TowerEffects>()

    protected get buildingModel() {
        return (
            actorByType[this.actorType].blueprint as MageTowerBlueprint
        ).buildingModel
    }

    public init() {
        super.init()
        realWeather.start()
        void this.buildingModel.ready.then(() => {})
    }

    public override createActorModel(actor: MageTowerActor, tile: Tile) {
        const { group, interactionShape } = super.createActorModel(actor, tile)
        this.attachEffects(actor, group)
        return { group, interactionShape }
    }

    public override render(clockInfo: ClockInfo, camera?: Camera) {
        super.render(clockInfo, camera)
        this.updateEffects(clockInfo)
    }

    protected override onRemoveActor(actor: MageTowerActor) {
        super.onRemoveActor(actor)
        const effects = this.effects.get(actor)
        if (effects) {
            effects.rain.geometry.dispose()
            effects.snow.geometry.dispose()
            this.effects.delete(actor)
        }
    }

    private attachEffects(actor: MageTowerActor, group: Group) {
        const height = actor.blueprint.height * 0.95
        const tileSize = config.renderer.tileSize

        // Soft blue night uplight (tracked by ActorRenderer: off by day and
        // disposed on removal). Subtle, highlights architecture without
        // flooding it blue.
        this.addLocalLight(group, {
            color: 0x4a80e8,
            intensity: 45,
            range: 34,
            position: [0, 1.4, 0],
            nightOnly: true,
        })

        // Floating magic rune circle above the tower (annulus geometry, no
        // rectangular background). Always visible; runes + temperature remain
        // in clear weather.
        const rune = new Mesh(runeGeometry, runeMaterial)
        rune.position.set(0, height + RUNE_HEIGHT, 0)
        rune.renderOrder = 30
        runeMaterial.depthTest = false
        rune.rotation.x = Math.PI / 2
        rune.name = 'mage-rune-circle'
        group.add(rune)

        const temperature = new Sprite(temperatureMaterial)
        temperature.position.set(0, height + TEMP_HEIGHT, 0)
        temperature.scale.set(tileSize * 2.8, tileSize * 1.25, 1)
        temperature.renderOrder = 31
        temperature.name = 'mage-temperature'
        group.add(temperature)

        const cloud = new Sprite(cloudMaterial)
        cloud.position.set(0, height + CLOUD_HEIGHT, 0)
        cloud.scale.set(12, 6, 1)
        cloud.visible = false
        cloud.renderOrder = 20
        cloud.name = 'mage-weather-cloud'
        group.add(cloud)

        const rain = this.createParticleSystem(RAIN_COUNT, height, rainMaterial)
        const snow = this.createParticleSystem(SNOW_COUNT, height, snowMaterial)
        rain.visible = false
        snow.visible = false
        rain.renderOrder = 19
        rain.name = 'mage-rain'
        snow.renderOrder = 19
        snow.name = 'mage-snow'
        group.add(rain)
        group.add(snow)

        this.effects.set(actor, {
            group,
            rune,
            temperature,
            cloud,
            rain,
            snow,
            rainPositions: rain.geometry.attributes.position!
                .array as Float32Array,
            snowPositions: snow.geometry.attributes.position!
                .array as Float32Array,
            runeAngle: 0,
            lastTemperatureText: undefined,
        })
    }

    private createParticleSystem(
        count: number,
        height: number,
        material: PointsMaterial,
    ): Points {
        const positions = new Float32Array(count * 3)
        for (let i = 0; i < count; i++) {
            positions[i * 3] = (Math.random() - 0.5) * 12.0
            positions[i * 3 + 1] = height + 2.0 + Math.random() * 7.0
            positions[i * 3 + 2] = (Math.random() - 0.5) * 12.0
        }
        const geometry = new BufferGeometry()
        geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
        return new Points(geometry, material)
    }

    private updateEffects(clockInfo: ClockInfo) {
        const snapshot = realWeather.getSnapshot()
        const weather = snapshot.weather
        const temperatureText = snapshot.temperature === null
            ? '--°'
            : this.formatTemperature(snapshot.temperature)
        const deltaSeconds = Math.max(0, (clockInfo.deltaTime ?? 0) / 1000)
        const raining = weather.includes('rain')
        const snowing = weather.includes('snow')
        const cloudy = weather !== 'clear'

        for (const [actor, effects] of this.effects) {
            if (!this.game.getActorById(actor.id)) continue

            const height = actor.blueprint.height * 0.95

            // Rotating rune circle.
            effects.runeAngle += deltaSeconds * 0.25
            effects.rune.rotation.z = effects.runeAngle

            // Live temperature inside the rune circle.
            if (effects.lastTemperatureText !== temperatureText) {
                setTemperatureTexture(
                    effects.temperature.material.map as CanvasTexture,
                    temperatureText,
                )
                effects.lastTemperatureText = temperatureText
            }
            effects.temperature.visible = true

            // Weather-reactive cloud above the tower.
            effects.cloud.visible = cloudy
            if (cloudy) {
                effects.cloud.rotation.z = Math.sin(Date.now() * 0.0003) * 0.025
            }

            // Rain / snow particles (pooled, recycled when they fall).
            effects.rain.visible = raining
            effects.snow.visible = snowing
            if (raining) {
                this.animateParticles(effects.rain, effects.rainPositions, height, deltaSeconds)
            }
            if (snowing) {
                this.animateParticles(effects.snow, effects.snowPositions, height, deltaSeconds)
            }
        }
    }

    private animateParticles(
        points: Points,
        positions: Float32Array,
        height: number,
        deltaSeconds: number,
    ) {
        const geometry = points.geometry
        const count = positions.length / 3
        for (let i = 0; i < count; i++) {
            const iy = i * 3
            positions[iy + 1] = positions[iy + 1]! - PARTICLE_SPEED * deltaSeconds
            positions[iy] = positions[iy]! + Math.sin(Date.now() * 0.002 + i) * 0.01 * deltaSeconds
            if (positions[iy + 1]! < height + 1.0) {
                positions[iy + 1] = height + 7.0 + Math.random() * 2.0
                positions[iy] = (Math.random() - 0.5) * 12.0
                positions[iy + 2] = (Math.random() - 0.5) * 12.0
            }
        }
        geometry.attributes.position!.needsUpdate = true
    }

    private formatTemperature(value: number): string {
        const rounded = Math.round(value)
        const sign = rounded < 0 ? '−' : rounded > 0 ? '+' : ''
        return `${sign}${Math.abs(rounded)}°`
    }
}
