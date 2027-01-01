import { config } from '+config'
import type { Game } from '+game/Game'
import { BasicRenderer } from '+game/renderer/lib/BasicRenderer'
import { type ClockInfo } from '+game/types'

import {
    BoxGeometry,
    type BufferGeometry,
    type Camera,
    Color,
    Float32BufferAttribute,
    InstancedMesh,
    MeshLambertMaterial,
    Object3D,
    Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import { ARCHER, CAVALRY, COMMANDER, MAX_PER_ARMY } from './BattleSimulation'

const TEAM = [0xb5302a, 0x2a55b5]
const NEAR_DISTANCE = 9

/** A box painted by vertex colour: [width, height, depth, x, y, z, colour]. */
const part = ([w, h, d, x, y, z, colour]: number[]) => {
    const geometry = new BoxGeometry(w, h, d).translate(x!, y!, z!)
    const { r, g, b } = new Color(colour)
    const colours = Array.from({ length: geometry.attributes.position!.count }, () => [r, g, b]).flat()
    geometry.setAttribute('color', new Float32BufferAttribute(colours, 3))
    geometry.deleteAttribute('uv')
    return geometry
}

const soldier = (kind: number, team: number) => {
    const skin = 0xc99a78, steel = 0xaab0b8, wood = 0x5a3b22, dark = 0x33291f
    const up = kind === CAVALRY ? 0.6 : 0
    const parts = [
        [0.45, 0.6, 0.3, 0, 0.8 + up, 0, team],
        [0.26, 0.26, 0.26, 0, 1.26 + up, 0, skin],
        [0.3, 0.14, 0.3, 0, 1.44 + up, 0, steel],
    ]
    if (kind === CAVALRY) {
        parts.push([0.42, 0.45, 1.2, 0, 0.75, 0, wood], [0.24, 0.5, 0.28, 0, 1.05, 0.66, wood], [0.06, 0.06, 1.7, 0.3, 1.45, 0.4, dark])
        for (const [x, z] of [[-0.15, -0.45], [0.15, -0.45], [-0.15, 0.45], [0.15, 0.45]]) parts.push([0.12, 0.55, 0.12, x!, 0.27, z!, dark])
    } else {
        parts.push([0.15, 0.5, 0.2, -0.12, 0.25, 0, dark], [0.15, 0.5, 0.2, 0.12, 0.25, 0, dark])
        if (kind === ARCHER) parts.push([0.05, 0.9, 0.05, 0.32, 0.95, 0.15, wood])
        else if (kind === COMMANDER) parts.push([0.06, 2.2, 0.06, -0.3, 1.1, -0.1, wood], [0.6, 0.4, 0.04, 0.02, 2, -0.1, team], [0.1, 0.3, 0.1, 0, 1.65, 0, 0xffd040])
        else parts.push([0.08, 0.55, 0.45, -0.3, 0.85, 0.08, team], [0.05, 1.9, 0.05, 0.3, 1, 0.1, wood], [0.09, 0.2, 0.09, 0.3, 2.02, 0.1, steel])
    }
    return mergeGeometries(parts.map(part))!
}

/**
 * Instanced drawing: 8 meshes up close, 8 cheap ones far away and 1 for arrows.
 * Everything is created when a battle starts and freed when it ends.
 */
export class BattleRenderer extends BasicRenderer {
    private meshes: InstancedMesh[] = []
    private material?: MeshLambertMaterial
    private readonly shown = new Float32Array(MAX_PER_ARMY * 4)
    private readonly dummy = new Object3D()
    private readonly eye = new Vector3()

    constructor(private readonly game: Game, private readonly camera: Camera) {
        super()
    }

    private create() {
        this.material = new MeshLambertMaterial({ vertexColors: true })
        const add = (geometry: BufferGeometry, capacity: number) => {
            const mesh = new InstancedMesh(geometry, this.material!, capacity)
            mesh.frustumCulled = false
            this.meshes.push(mesh)
            this.group.add(mesh)
        }
        for (const far of [false, true]) {
            TEAM.forEach((team) => {
                for (let kind = 0; kind < 4; kind++) {
                    const tall = kind === CAVALRY ? 1.6 : 1.3
                    add(far ? part([0.45, tall, kind === CAVALRY ? 1.2 : 0.35, 0, tall / 2, 0, team]) : soldier(kind, team), MAX_PER_ARMY)
                }
            })
        }
        add(part([0.06, 0.06, 0.7, 0, 0, 0, 0x2b2118]), 256)
        const { sim } = this.game.battle
        for (let i = 0; i < sim.count; i++) this.shown.set([sim.x[i]!, sim.y[i]!], i * 2)
    }

    private clear() {
        for (const mesh of this.meshes) {
            mesh.removeFromParent()
            mesh.geometry.dispose()
            mesh.dispose()
        }
        this.meshes = []
        this.material?.dispose()
    }

    private height(x: number, y: number) {
        return this.game.world.hasTile([Math.round(x), Math.round(y)])?.height ?? 0
    }

    public override render({ deltaTime, elapsedTime }: ClockInfo) {
        const { active, sim } = this.game.battle
        if (!active) {
            if (this.meshes.length) this.clear()
            return
        }
        if (!this.meshes.length) this.create()
        const ts = config.renderer.tileSize
        const blend = 1 - Math.exp(-8 * deltaTime)
        const counts = this.meshes.map(() => 0)
        const d = this.dummy
        this.camera.getWorldPosition(this.eye)
        this.group.worldToLocal(this.eye)
        d.rotation.set(0, 0, 0)
        for (let i = 0; i < sim.count; i++) {
            if (sim.hp[i]! <= 0) continue
            const x = this.shown[i * 2]!, y = this.shown[i * 2 + 1]!
            const dx = sim.x[i]! - x, dy = sim.y[i]! - y
            const moving = Math.abs(dx) + Math.abs(dy) > 0.15
            this.shown[i * 2] = x + dx * blend
            this.shown[i * 2 + 1] = y + dy * blend
            const bob = moving ? Math.abs(Math.sin(elapsedTime * 9 + i)) * 0.2 : 0
            d.position.set(x * ts, (this.height(x, y) + bob) * ts, y * ts)
            const far = d.position.distanceTo(this.eye) > NEAR_DISTANCE
            d.rotation.y = sim.heading[i]!
            d.scale.setScalar(ts * 1.2)
            d.updateMatrix()
            const slot = (far ? 8 : 0) + sim.army[i]! * 4 + sim.kind[i]!
            this.meshes[slot]!.setMatrixAt(counts[slot]!++, d.matrix)
        }
        for (const arrow of sim.arrows) {
            if (arrow.t >= 1) continue
            const x = arrow.x + (arrow.tx - arrow.x) * arrow.t, y = arrow.y + (arrow.ty - arrow.y) * arrow.t
            d.position.set(x * ts, (this.height(x, y) + 1 + Math.sin(arrow.t * Math.PI) * 4) * ts, y * ts)
            d.rotation.set(0, Math.atan2(arrow.tx - arrow.x, arrow.ty - arrow.y), 0)
            d.scale.setScalar(ts)
            d.updateMatrix()
            this.meshes[16]!.setMatrixAt(counts[16]!++, d.matrix)
        }
        this.meshes.forEach((mesh, i) => {
            mesh.count = counts[i]!
            mesh.instanceMatrix.needsUpdate = true
        })
    }

    public override destroy() {
        this.clear()
    }
}
