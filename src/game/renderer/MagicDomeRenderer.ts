import { config } from '+config'
import type { Game } from '+game/Game'
import { domedHall, DOME_HP, DOME_RADIUS_TILES } from '+game/magic/magicDome'
import { BasicRenderer } from '+game/renderer/lib/BasicRenderer'
import { type ClockInfo } from '+game/types'

import {
    AdditiveBlending,
    BufferGeometry,
    ConeGeometry,
    DoubleSide,
    Group,
    LatheGeometry,
    LineBasicMaterial,
    LineSegments,
    Mesh,
    MeshBasicMaterial,
    Vector2,
    Vector3,
} from 'three'

const RIBS = 12
const STEPS = 10

/** Point of a pointed (Gothic) arch: base radius 1, apex height 1.15. */
const arch = (t: number) => {
    const shift = 0.16
    const angle = t * Math.acos(shift / (1 + shift))
    return new Vector2(Math.cos(angle) * (1 + shift) - shift, Math.sin(angle) * (1 + shift))
}

/** Two draw calls, no lights, shaders or textures. */
export class MagicDomeRenderer extends BasicRenderer {
    private readonly dome = new Group()
    private readonly shell: MeshBasicMaterial
    private checkIn = 0
    private readonly flames = new Group()
    private readonly flameShape = new ConeGeometry(0.5, 1, 6)
    private readonly flamePaint = new MeshBasicMaterial({ color: 0xff7a14, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false })

    constructor(private readonly game: Game) {
        super()
        const profile = Array.from({ length: STEPS + 1 }, (_, i) => arch(i / STEPS))
        this.shell = new MeshBasicMaterial({
            color: 0x2ee6d6,
            transparent: true,
            opacity: 0.12,
            side: DoubleSide,
            depthWrite: false,
        })

        // Ribs up to the apex, two rings, pointed arches at the foot and a spire.
        const lines: Vector3[] = []
        const at = (angle: number, p: Vector2) => new Vector3(Math.cos(angle) * p.x, p.y, Math.sin(angle) * p.x)
        const step = (Math.PI * 2) / RIBS
        for (let rib = 0; rib < RIBS; rib++) {
            const angle = rib * step
            for (let i = 0; i < STEPS; i++) lines.push(at(angle, profile[i]!), at(angle, profile[i + 1]!))
            for (const level of [0, 4]) {
                for (let part = 0; part < 3; part++) {
                    lines.push(
                        at(angle + (step * part) / 3, profile[level]!),
                        at(angle + (step * (part + 1)) / 3, profile[level]!),
                    )
                }
            }
            const peak = at(angle + step / 2, arch(0.28))
            lines.push(at(angle, profile[0]!), peak, peak, at(angle + step, profile[0]!))
        }
        lines.push(new Vector3(0, 1.15, 0), new Vector3(0, 1.4, 0))
        lines.push(new Vector3(-0.07, 1.3, 0), new Vector3(0.07, 1.3, 0))

        const mesh = new Mesh(new LatheGeometry(profile, RIBS * 3), this.shell)
        const ribs = new LineSegments(
            new BufferGeometry().setFromPoints(lines),
            new LineBasicMaterial({
                color: 0x7dfff0,
                transparent: true,
                opacity: 0.75,
                blending: AdditiveBlending,
                depthWrite: false,
            }),
        )
        this.dome.add(mesh, ribs)
        this.group.add(this.dome)
        this.dome.scale.setScalar(DOME_RADIUS_TILES * config.renderer.tileSize)
        this.dome.visible = false
        for (let i = 0; i < 40; i++) this.flames.add(new Mesh(this.flameShape, this.flamePaint))
        this.group.add(this.flames)
    }

    public override render({ deltaTime, elapsedTime }: ClockInfo) {
        this.checkIn -= deltaTime
        if (this.checkIn <= 0) {
            this.checkIn = 0.25
            const hall = domedHall(this.game)
            this.dome.visible = !!hall
            if (hall) {
                const [x, y] = hall.position
                const ground = this.game.world.getTile(hall.position).height
                this.dome.position.set(x * config.renderer.tileSize, ground * config.renderer.tileSize, y * config.renderer.tileSize)
            }
        }
        const hp = this.game.randomEventState?.domeHp ?? DOME_HP
        this.shell.opacity = (0.04 + (0.07 * hp) / DOME_HP) + Math.sin(elapsedTime * 1.5) * 0.02
        this.burn(elapsedTime)
    }

    /** Eight flames on each burning building, five buildings at most. */
    private burn(time: number) {
        const ts = config.renderer.tileSize
        const fires = this.game.randomEventState?.burning ?? []
        this.flames.children.forEach((flame, i) => {
            const fire = fires[Math.floor(i / 8)]
            const building = fire && this.game.getActorById(fire.id)
            flame.visible = !!building
            if (!building) return
            const [x, y] = building.position
            const ground = this.game.world.getTile(building.position).height
            const beat = 1 + Math.sin(time * 9 + i * 1.7) * 0.35
            flame.position.set((x + Math.cos(i * 0.8) * 1.6) * ts, (ground + 1.5 + (i % 3)) * ts, (y + Math.sin(i * 0.8) * 1.6) * ts)
            flame.scale.set(ts, ts * 2.2 * beat, ts)
        })
    }

    public destroy() {
        this.flameShape.dispose()
        this.flamePaint.dispose()
        this.group.removeFromParent()
        for (const child of this.dome.children as (Mesh | LineSegments)[]) {
            child.geometry.dispose()
            ;(child.material as MeshBasicMaterial).dispose()
        }
    }
}
