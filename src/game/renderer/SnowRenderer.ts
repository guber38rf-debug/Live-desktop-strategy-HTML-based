import { config } from '+config'
import { type Game } from '+game/Game'
import { ActorType, type ClockInfo } from '+game/types'

import {
    BufferAttribute,
    BufferGeometry,
    CircleGeometry,
    Color,
    InstancedMesh,
    Matrix4,
    MeshBasicMaterial,
    Object3D,
    Points,
    PointsMaterial,
    Quaternion,
    Vector3,
} from 'three'

import { BasicRenderer } from './lib/BasicRenderer'

interface SnowPatch {
    x: number
    y: number
    tileX: number
    tileY: number
    depth: number
    pressedUntil: number
}

const MAX_SNOW_PATCHES = 2200
const SNOW_PARTICLES = 420
const PATCH_RESTORE_SECONDS = 5

/** Lightweight winter effects: one instanced ground draw call and one particle draw call. */
export class SnowRenderer extends BasicRenderer {
    private readonly patches: SnowPatch[] = []
    private readonly snowMesh: InstancedMesh
    private readonly snowParticles: Points
    private readonly particlePositions: Float32Array
    private readonly particleGeometry: BufferGeometry
    private readonly dummy = new Object3D()
    private readonly matrix = new Matrix4()
    private readonly quaternion = new Quaternion().setFromAxisAngle(
        new Vector3(1, 0, 0),
        -Math.PI / 2,
    )
    private readonly white = new Color(0xf4f8ff)
    private readonly pressed = new Color(0x9eafc2)
    private nextGroundUpdate = 0
    private previousActors = new Map<string, string>()

    constructor(private readonly game: Game) {
        super()
        const [width, height] = game.world.getSize()
        const tileSize = config.renderer.tileSize
        const candidates: [number, number][] = []

        // Sample the map once. A sparse set of soft patches avoids a full terrain
        // mesh rebuild and keeps the winter layer to a single instanced draw call.
        const stride = Math.max(1, Math.ceil(Math.sqrt((width * height) / MAX_SNOW_PATCHES)))
        for (let y = 0; y < height; y += stride) {
            for (let x = 0; x < width; x += stride) {
                if (Math.random() < 0.82) candidates.push([x, y])
            }
        }
        for (let i = candidates.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
            ;[candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!]
        }
        const selected = candidates.slice(0, MAX_SNOW_PATCHES)
        const geometry = new CircleGeometry(tileSize * 0.47, 7)
        const material = new MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.76,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
        })
        this.snowMesh = new InstancedMesh(geometry, material, selected.length)
        this.snowMesh.instanceMatrix.setUsage(35044)
        this.snowMesh.frustumCulled = false

        selected.forEach(([x, y], index) => {
            const tile = game.world.getTile([x, y])
            const patch: SnowPatch = {
                x: x * tileSize,
                y: tile.height * tileSize + 0.012,
                tileX: x,
                tileY: y,
                depth: 0.12 + Math.random() * 0.16,
                pressedUntil: 0,
            }
            this.patches.push(patch)
            this.writePatch(index, patch)
            this.snowMesh.setColorAt(index, this.white)
        })
        this.snowMesh.instanceMatrix.needsUpdate = true
        if (this.snowMesh.instanceColor) this.snowMesh.instanceColor.needsUpdate = true
        this.group.add(this.snowMesh)

        this.particlePositions = new Float32Array(SNOW_PARTICLES * 3)
        const [worldWidth, worldHeight] = game.world.getRealSize()
        for (let i = 0; i < SNOW_PARTICLES; i++) {
            this.particlePositions[i * 3] = Math.random() * worldWidth
            this.particlePositions[i * 3 + 1] = 0.8 + Math.random() * 2.5
            this.particlePositions[i * 3 + 2] = Math.random() * worldHeight
        }
        this.particleGeometry = new BufferGeometry()
        this.particleGeometry.setAttribute(
            'position',
            new BufferAttribute(this.particlePositions, 3),
        )
        this.snowParticles = new Points(
            this.particleGeometry,
            new PointsMaterial({
                color: 0xffffff,
                size: Math.max(0.025, tileSize * 0.22),
                transparent: true,
                opacity: 0.82,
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
        for (let i = 0; i < SNOW_PARTICLES; i++) {
            const offset = i * 3
            this.particlePositions[offset + 1]! -= delta * (0.45 + (i % 7) * 0.07)
            this.particlePositions[offset]! += Math.sin(clock.elapsedTime * 0.7 + i) * delta * 0.035
            if (this.particlePositions[offset + 1]! < 0) {
                this.particlePositions[offset] = Math.random() * worldWidth
                this.particlePositions[offset + 1] = 2.2 + Math.random() * 1.8
                this.particlePositions[offset + 2] = Math.random() * worldHeight
            }
        }
        ;(this.particleGeometry.attributes.position as BufferAttribute).needsUpdate = true

        if (clock.elapsedTime < this.nextGroundUpdate) return
        this.nextGroundUpdate = clock.elapsedTime + 1

        // Snow gradually deepens. Unit movement presses nearby patches down;
        // they recover slowly, leaving temporary visible tracks.
        for (let i = 0; i < this.patches.length; i++) {
            const patch = this.patches[i]!
            if (patch.pressedUntil > clock.elapsedTime) {
                patch.depth = Math.max(0.025, patch.depth - 0.025)
                this.snowMesh.setColorAt(i, this.pressed)
            } else {
                patch.depth = Math.min(0.42, patch.depth + 0.012)
                this.snowMesh.setColorAt(i, this.white)
            }
            this.writePatch(i, patch)
        }

        for (const actor of this.game.actors) {
            if (
                actor.isDead() ||
                (actor.type !== ActorType.Human && actor.type !== ActorType.Hero)
            ) continue
            const [x, y] = actor.position
            const key = `${Math.round(x)},${Math.round(y)}`
            const previous = this.previousActors.get(actor.id)
            if (previous === key) continue
            this.previousActors.set(actor.id, key)
            const patchIndex = this.patches.findIndex(
                (patch) => patch.tileX === Math.round(x) && patch.tileY === Math.round(y),
            )
            if (patchIndex >= 0) {
                this.patches[patchIndex]!.pressedUntil = clock.elapsedTime + PATCH_RESTORE_SECONDS
            }
        }
        this.snowMesh.instanceMatrix.needsUpdate = true
        if (this.snowMesh.instanceColor) this.snowMesh.instanceColor.needsUpdate = true
    }

    private writePatch(index: number, patch: SnowPatch) {
        const tileSize = config.renderer.tileSize
        const scale = 0.45 + patch.depth * 1.1
        this.dummy.position.set(
            patch.x,
            patch.y + patch.depth * tileSize * 0.08,
            patch.tileY * tileSize,
        )
        this.dummy.quaternion.copy(this.quaternion)
        this.dummy.scale.set(scale, scale, 1)
        this.dummy.updateMatrix()
        this.snowMesh.setMatrixAt(index, this.dummy.matrix)
    }

    public override destroy() {
        this.snowMesh.geometry.dispose()
        ;(this.snowMesh.material as MeshBasicMaterial).dispose()
        this.particleGeometry.dispose()
        ;(this.snowParticles.material as PointsMaterial).dispose()
        this.previousActors.clear()
    }
}
