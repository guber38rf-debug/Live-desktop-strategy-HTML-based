import { config } from '+config'
import { type Game } from '+game/Game'
import { ActorType, type ClockInfo } from '+game/types'
import { getPositionByIndex } from '+helpers/array'
import { TileType } from '+game/world/types'

import {
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    Mesh,
    MeshStandardMaterial,
    Points,
    PointsMaterial,
} from 'three'

import { BasicRenderer } from './lib/BasicRenderer'
import { createWordPlane } from './lib/createWordPlane'
import { updateTerrainNormals } from './lib/terrainNormals'

const SNOW_PARTICLES = 520
const SNOW_ACCUMULATION_SECONDS = 75
const FOOTPRINT_SECONDS = 5
const SNOW_OFFSET = 0.014

/** A continuous, terrain-following snow blanket with lightweight falling flakes. */
export class SnowRenderer extends BasicRenderer {
    private readonly snowMesh: Mesh
    private readonly snowGeometry: ReturnType<typeof createWordPlane>
    private readonly snowColors: BufferAttribute
    private readonly baseAlpha: Float32Array
    private readonly pressedUntil: Float32Array
    private readonly particlePositions: Float32Array
    private readonly particleGeometry: BufferGeometry
    private readonly snowParticles: Points
    private readonly previousActors = new Map<string, string>()
    private readonly width: number
    private readonly height: number
    private readonly tileSize = config.renderer.tileSize
    private nextUpdate = 0

    constructor(private readonly game: Game) {
        super()
        ;[this.width, this.height] = game.world.getSize()
        this.snowGeometry = createWordPlane(game.world, config.renderer.diagonals)

        const positions = this.snowGeometry.attributes.position as BufferAttribute
        const normals = this.snowGeometry.attributes.normal as BufferAttribute
        const count = positions.count
        const colors = new Float32Array(count * 4)
        this.baseAlpha = new Float32Array(count)
        this.pressedUntil = new Float32Array(count)

        for (let i = 0; i < count; i++) {
            const [x, y] = getPositionByIndex(i, this.width)
            const tile = game.world.getTile([x, y])
            positions.setY(i, tile.height * this.tileSize + SNOW_OFFSET)

            // Stable multi-scale variation avoids a flat white painted surface.
            const broad = this.noise(x * 0.19, y * 0.19)
            const fine = this.noise(x * 0.73 + 17, y * 0.73 - 9)
            const variation = broad * 0.65 + fine * 0.35
            const land = tile.type !== TileType.Water &&
                tile.type !== TileType.Empty &&
                tile.type !== TileType.Inside
            const alpha = land ? 0.58 + variation * 0.13 : 0
            this.baseAlpha[i] = alpha

            const brightness = 0.88 + variation * 0.1
            colors[i * 4] = brightness * 0.94
            colors[i * 4 + 1] = brightness * 0.98
            colors[i * 4 + 2] = brightness
            colors[i * 4 + 3] = 0
        }

        this.snowColors = new BufferAttribute(colors, 4)
        this.snowGeometry.setAttribute('color', this.snowColors)
        updateTerrainNormals(
            positions,
            normals,
            this.width,
            this.height,
            this.tileSize,
        )
        this.snowGeometry.computeBoundingSphere()

        const snowMaterial = new MeshStandardMaterial({
            color: 0xffffff,
            vertexColors: true,
            transparent: true,
            roughness: 1,
            metalness: 0,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            side: DoubleSide,
        })
        this.snowMesh = new Mesh(this.snowGeometry, snowMaterial)
        this.snowMesh.frustumCulled = false
        this.snowMesh.receiveShadow = true
        this.group.add(this.snowMesh)

        const [worldWidth, worldHeight] = game.world.getRealSize()
        this.particlePositions = new Float32Array(SNOW_PARTICLES * 3)
        for (let i = 0; i < SNOW_PARTICLES; i++) {
            const offset = i * 3
            this.particlePositions[offset] = Math.random() * worldWidth
            this.particlePositions[offset + 1] = 0.4 + Math.random() * 2.4
            this.particlePositions[offset + 2] = Math.random() * worldHeight
        }
        this.particleGeometry = new BufferGeometry()
        this.particleGeometry.setAttribute(
            'position',
            new BufferAttribute(this.particlePositions, 3),
        )
        this.snowParticles = new Points(
            this.particleGeometry,
            new PointsMaterial({
                color: 0xf5faff,
                size: this.tileSize * 0.12,
                transparent: true,
                opacity: 0.72,
                depthWrite: false,
                sizeAttenuation: true,
            }),
        )
        this.snowParticles.frustumCulled = false
        this.group.add(this.snowParticles)
    }

    public override render(clock: ClockInfo) {
        const delta = Math.min(clock.deltaTime, 0.05)
        const [worldWidth, worldHeight] = this.game.world.getRealSize()

        // Flakes drift slightly as they fall and reset above the local terrain.
        for (let i = 0; i < SNOW_PARTICLES; i++) {
            const offset = i * 3
            const x = this.particlePositions[offset]!
            const z = this.particlePositions[offset + 2]!
            this.particlePositions[offset + 1]! -= delta * (0.32 + (i % 9) * 0.035)
            this.particlePositions[offset]! +=
                Math.sin(clock.elapsedTime * 0.8 + i * 1.7) * delta * 0.025
            const tileX = Math.max(0, Math.min(this.width - 1, Math.floor(x / this.tileSize)))
            const tileY = Math.max(0, Math.min(this.height - 1, Math.floor(z / this.tileSize)))
            const groundY = this.game.world.getTile([tileX, tileY]).height * this.tileSize
            if (this.particlePositions[offset + 1]! < groundY) {
                this.particlePositions[offset] = Math.random() * worldWidth
                this.particlePositions[offset + 1] = 1.2 + Math.random() * 1.8
                this.particlePositions[offset + 2] = Math.random() * worldHeight
            }
        }
        ;(this.particleGeometry.attributes.position as BufferAttribute).needsUpdate = true

        if (clock.elapsedTime < this.nextUpdate) return
        this.nextUpdate = clock.elapsedTime + 0.5

        // Moving residents press the blanket down; it slowly fills back in.
        for (const actor of this.game.actors) {
            if (
                actor.isDead() ||
                (actor.type !== ActorType.Human && actor.type !== ActorType.Hero)
            ) continue
            const [x, y] = actor.position
            const tileX = Math.round(x)
            const tileY = Math.round(y)
            const key = `${tileX},${tileY}`
            if (this.previousActors.get(actor.id) === key) continue
            this.previousActors.set(actor.id, key)
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const px = tileX + dx
                    const py = tileY + dy
                    if (px < 0 || py < 0 || px >= this.width || py >= this.height) continue
                    this.pressedUntil[py * this.width + px] = clock.elapsedTime + FOOTPRINT_SECONDS
                }
            }
        }

        const accumulation = Math.min(1, clock.elapsedTime / SNOW_ACCUMULATION_SECONDS)
        const colors = this.snowColors.array as Float32Array
        for (let i = 0; i < this.baseAlpha.length; i++) {
            const pressed = this.pressedUntil[i]! > clock.elapsedTime ? 0.24 : 1
            colors[i * 4 + 3] = this.baseAlpha[i]! * accumulation * pressed
        }
        this.snowColors.needsUpdate = true
    }

    public override destroy() {
        this.snowGeometry.dispose()
        ;(this.snowMesh.material as MeshStandardMaterial).dispose()
        this.particleGeometry.dispose()
        ;(this.snowParticles.material as PointsMaterial).dispose()
        this.previousActors.clear()
    }

    private noise(x: number, y: number) {
        const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
        return value - Math.floor(value)
    }
}
