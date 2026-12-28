import { config } from '+config'
import { type Game } from '+game/Game'
import { isInvasionAtmosphereActive } from '+game/invasion/SkeletonInvasion'
import { ActorType, type ClockInfo, type Position } from '+game/types'

import {
    CircleGeometry,
    DoubleSide,
    Mesh,
    MeshBasicMaterial,
} from 'three'

import { BasicRenderer } from './lib/BasicRenderer'

const FOG_PATCH_COUNT = 7

export class InvasionAtmosphereRenderer extends BasicRenderer {
    private readonly geometry = new CircleGeometry(1, 24)
    private readonly patches: Array<{
        mesh: Mesh<CircleGeometry, MeshBasicMaterial>
        offsetX: number
        offsetY: number
        speed: number
        phase: number
        scaleX: number
        scaleY: number
    }> = []
    private active = false

    constructor(private readonly game: Game) {
        super()
        for (let index = 0; index < FOG_PATCH_COUNT; index++) {
            const material = new MeshBasicMaterial({
                color: 0xaeb9b8,
                transparent: true,
                opacity: 0.2,
                depthWrite: false,
                side: DoubleSide,
            })
            const mesh = new Mesh(this.geometry, material)
            mesh.name = 'invasionFog'
            mesh.rotation.x = -Math.PI / 2
            mesh.renderOrder = 2
            mesh.visible = false
            this.group.add(mesh)
            this.patches.push({
                mesh,
                offsetX: Math.sin(index * 2.13) * 5,
                offsetY: Math.cos(index * 1.67) * 4,
                speed: 0.04 + (index % 3) * 0.025,
                phase: index * 1.37,
                scaleX: 6 + (index % 4) * 1.9,
                scaleY: 4.5 + ((index + 1) % 3) * 1.6,
            })
        }
    }

    public get fogActive() {
        return this.active
    }

    public get warningActive() {
        return this.game.invasionState?.phase === 'warning'
    }

    public override render({ elapsedTime }: ClockInfo) {
        const active = isInvasionAtmosphereActive(this.game)
        this.active = active
        if (!active) {
            for (const { mesh } of this.patches) mesh.visible = false
            return
        }

        const [mapWidth, mapHeight] = this.game.world.getSize()
        const center = this.settlementCenter(mapWidth, mapHeight)
        const height = this.game.world.hasTile(center)
            ? this.game.world.getTile(center).height
            : 0
        const tileSize = config.renderer.tileSize

        for (const patch of this.patches) {
            const driftX = Math.sin(elapsedTime * patch.speed + patch.phase) * 2.2
            const driftY = Math.cos(elapsedTime * patch.speed * 0.8 + patch.phase) * 1.8
            patch.mesh.visible = true
            patch.mesh.position.set(
                (center[0] + patch.offsetX + driftX) * tileSize,
                (height + 0.35 + (patch.phase % 1) * 0.18) * tileSize,
                (center[1] + patch.offsetY + driftY) * tileSize,
            )
            patch.mesh.scale.set(
                patch.scaleX * tileSize,
                patch.scaleY * tileSize,
                1,
            )
            patch.mesh.material.opacity =
                0.16 + 0.06 * Math.sin(elapsedTime * 0.7 + patch.phase)
        }
    }

    private settlementCenter(mapWidth: number, mapHeight: number): Position {
        const hall = this.game.actors.find(
            (actor) =>
                actor.type === ActorType.Guildhall && !actor.isDead(),
        )
        if (hall) return hall.position
        return [Math.floor(mapWidth / 2), Math.floor(mapHeight / 2)]
    }

    public override destroy() {
        for (const { mesh } of this.patches) {
            mesh.material.dispose()
            mesh.removeFromParent()
        }
        this.patches.length = 0
        this.geometry.dispose()
        this.group.removeFromParent()
    }
}
