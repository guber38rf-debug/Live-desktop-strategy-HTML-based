import { config } from '+config'
import { type Game } from '+game/Game'
import { type ClockInfo } from '+game/types'

import {
    CircleGeometry,
    DoubleSide,
    Group,
    Mesh,
    MeshBasicMaterial,
    OctahedronGeometry,
    Quaternion,
    RingGeometry,
    Vector3,
} from 'three'

import { BasicRenderer } from './lib/BasicRenderer'

export type MoveIndicatorVariant = 'ground' | 'surface'

export interface MoveIndicatorTarget {
    x: number
    y: number
    height: number
    halfWidth?: number
}

interface Palette {
    ring: number
    dot: number
    mote: number
}

const PALETTES: Record<MoveIndicatorVariant, Palette> = {
    ground: {
        ring: 0x7cf5a5,
        dot: 0xa8ffcb,
        mote: 0xe3ffef,
    },
    surface: {
        ring: 0xffcf5c,
        dot: 0xffe596,
        mote: 0xfff6d6,
    },
}

const MAX_ACTIVE_EFFECTS = 12
const PRIMARY_RING_DURATION = 0.72
const ECHO_RING_DELAY = 0.12
const ECHO_RING_DURATION = 0.62
const DOT_DURATION = 0.85
const DOT_STAGGER = 0.025
const MAX_DOT_STAGGER = 0.15
const MOTE_COUNT = 6
const MOTE_DURATION = 0.68
const SURFACE_LIFT_TILES = 0.09
const DOT_LIFT_TILES = 0.105

const UP = new Vector3(0, 1, 0)

interface RingPart {
    mesh: Mesh
    material: MeshBasicMaterial
    delay: number
    duration: number
    startRadius: number
    endRadius: number
    peakOpacity: number
}

interface DotPart {
    mesh: Mesh
    material: MeshBasicMaterial
    delay: number
    duration: number
    radius: number
}

interface MotePart {
    mesh: Mesh
    baseX: number
    baseY: number
    baseZ: number
    dirX: number
    dirZ: number
    startRadius: number
    endRadius: number
    riseHeight: number
    baseScale: number
    spinSpeed: number
}

interface MoveOrderEffect {
    group: Group
    elapsed: number
    totalDuration: number
    rings: RingPart[]
    dots: DotPart[]
    motes: MotePart[]
    moteMaterial: MeshBasicMaterial
    materials: MeshBasicMaterial[]
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3)

const easeOutBack = (t: number) => {
    const c1 = 1.70158
    const c3 = c1 + 1
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}

export class MoveIndicatorRenderer extends BasicRenderer {
    private readonly ringGeometry = new RingGeometry(0.84, 1, 32).rotateX(-Math.PI / 2)
    private readonly dotGeometry = new CircleGeometry(1, 16).rotateX(-Math.PI / 2)
    private readonly moteGeometry = new OctahedronGeometry(1, 0)
    private readonly effects: MoveOrderEffect[] = []
    private readonly normalBuffer = new Vector3()
    private readonly quatBuffer = new Quaternion()
    private angleSeed = 0

    constructor(private readonly game: Game) {
        super()
    }

    public get activeCount() {
        return this.effects.length
    }

    public spawn(targets: readonly MoveIndicatorTarget[], variant: MoveIndicatorVariant) {
        if (!targets.length) return

        while (this.effects.length >= MAX_ACTIVE_EFFECTS) {
            const oldest = this.effects.shift()
            if (oldest) this.disposeEffect(oldest)
        }

        const tileSize = config.renderer.tileSize
        const palette = PALETTES[variant]
        const primary = targets[0]!
        const effectGroup = new Group()
        const materials: MeshBasicMaterial[] = []

        const primaryNormal = this.getNormal(primary, variant).clone()
        const primaryQuat = new Quaternion().setFromUnitVectors(UP, primaryNormal)
        const baseX = primary.x * tileSize
        const baseY = primary.height * tileSize
        const baseZ = primary.y * tileSize

        const maxRingRadius =
            variant === 'surface'
                ? Math.min(Math.max(primary.halfWidth ?? 0.5, 0.35) * 1.65, 0.95) *
                  tileSize
                : 0.95 * tileSize

        const rings: RingPart[] = [
            this.createRingPart(
                effectGroup,
                materials,
                palette.ring,
                baseX,
                baseY,
                baseZ,
                primaryNormal,
                primaryQuat,
                tileSize,
                0,
                PRIMARY_RING_DURATION,
                maxRingRadius * 0.18,
                maxRingRadius,
                0.92,
            ),
            this.createRingPart(
                effectGroup,
                materials,
                palette.ring,
                baseX,
                baseY,
                baseZ,
                primaryNormal,
                primaryQuat,
                tileSize,
                ECHO_RING_DELAY,
                ECHO_RING_DURATION,
                maxRingRadius * 0.12,
                maxRingRadius * 0.72,
                0.65,
            ),
        ]

        const dots: DotPart[] = targets.map((target, index) => {
            const normal = this.getNormal(target, variant)
            const quat = this.quatBuffer.setFromUnitVectors(UP, normal)
            const material = this.createMaterial(palette.dot)
            materials.push(material)

            const mesh = new Mesh(this.dotGeometry, material)
            mesh.position.set(
                target.x * tileSize + normal.x * DOT_LIFT_TILES * tileSize,
                target.height * tileSize + normal.y * DOT_LIFT_TILES * tileSize,
                target.y * tileSize + normal.z * DOT_LIFT_TILES * tileSize,
            )
            mesh.quaternion.copy(quat)
            mesh.renderOrder = 6
            mesh.visible = false
            effectGroup.add(mesh)

            return {
                mesh,
                material,
                delay: Math.min(index * DOT_STAGGER, MAX_DOT_STAGGER),
                duration: DOT_DURATION,
                radius: (index === 0 ? 0.16 : 0.13) * tileSize,
            }
        })

        const moteMaterial = this.createMaterial(palette.mote)
        materials.push(moteMaterial)
        const angleOffset =
            (this.angleSeed++ * 0.61803398875 * Math.PI * 2) % (Math.PI * 2)
        const moteSpreadScale = variant === 'surface' ? 0.78 : 1
        const motes: MotePart[] = []
        for (let i = 0; i < MOTE_COUNT; i++) {
            const angle = angleOffset + (i / MOTE_COUNT) * Math.PI * 2
            const mesh = new Mesh(this.moteGeometry, moteMaterial)
            mesh.renderOrder = 7
            effectGroup.add(mesh)
            const variation = 0.85 + ((i * 37) % 10) * 0.03
            motes.push({
                mesh,
                baseX,
                baseY: baseY + 0.14 * tileSize,
                baseZ,
                dirX: Math.cos(angle),
                dirZ: Math.sin(angle),
                startRadius: 0.12 * tileSize * moteSpreadScale,
                endRadius: 0.56 * tileSize * moteSpreadScale * variation,
                riseHeight: 0.58 * tileSize * variation,
                baseScale: (i % 2 === 0 ? 0.06 : 0.045) * tileSize,
                spinSpeed: (i % 2 === 0 ? 1 : -1) * 4.5,
            })
        }

        const maxDotEnd = dots.reduce(
            (max, dot) => Math.max(max, dot.delay + dot.duration),
            0,
        )
        const totalDuration = Math.max(
            PRIMARY_RING_DURATION,
            ECHO_RING_DELAY + ECHO_RING_DURATION,
            MOTE_DURATION,
            maxDotEnd,
        )

        const effect: MoveOrderEffect = {
            group: effectGroup,
            elapsed: 0,
            totalDuration,
            rings,
            dots,
            motes,
            moteMaterial,
            materials,
        }

        this.updateEffect(effect)
        this.group.add(effectGroup)
        this.effects.push(effect)
    }

    public override render({ deltaTime }: ClockInfo) {
        if (!this.effects.length) return
        const dt = Math.min(Math.max(deltaTime, 0), 0.1)

        for (let i = this.effects.length - 1; i >= 0; i--) {
            const effect = this.effects[i]!
            effect.elapsed += dt
            if (effect.elapsed >= effect.totalDuration) {
                this.disposeEffect(effect)
                this.effects.splice(i, 1)
                continue
            }
            this.updateEffect(effect)
        }
    }

    public override destroy() {
        for (const effect of this.effects) {
            this.disposeEffect(effect)
        }
        this.effects.length = 0
        this.ringGeometry.dispose()
        this.dotGeometry.dispose()
        this.moteGeometry.dispose()
    }

    private createRingPart(
        parent: Group,
        materials: MeshBasicMaterial[],
        color: number,
        baseX: number,
        baseY: number,
        baseZ: number,
        normal: Vector3,
        quaternion: Quaternion,
        tileSize: number,
        delay: number,
        duration: number,
        startRadius: number,
        endRadius: number,
        peakOpacity: number,
    ): RingPart {
        const material = this.createMaterial(color)
        materials.push(material)
        const mesh = new Mesh(this.ringGeometry, material)
        mesh.position.set(
            baseX + normal.x * SURFACE_LIFT_TILES * tileSize,
            baseY + normal.y * SURFACE_LIFT_TILES * tileSize,
            baseZ + normal.z * SURFACE_LIFT_TILES * tileSize,
        )
        mesh.quaternion.copy(quaternion)
        mesh.renderOrder = 5
        mesh.visible = false
        parent.add(mesh)

        return {
            mesh,
            material,
            delay,
            duration,
            startRadius,
            endRadius,
            peakOpacity,
        }
    }

    private createMaterial(color: number) {
        return new MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0,
            side: DoubleSide,
            depthTest: true,
            depthWrite: false,
            toneMapped: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
        })
    }

    private getNormal(target: MoveIndicatorTarget, variant: MoveIndicatorVariant) {
        if (variant === 'surface') return this.normalBuffer.copy(UP)

        const { world } = this.game
        const { x, y, height } = target
        const left = world.hasTile([x - 1, y])?.height
        const right = world.hasTile([x + 1, y])?.height
        const up = world.hasTile([x, y - 1])?.height
        const down = world.hasTile([x, y + 1])?.height

        const hL = left ?? height
        const hR = right ?? height
        const hU = up ?? height
        const hD = down ?? height
        const spanX = (left !== undefined ? 1 : 0) + (right !== undefined ? 1 : 0) || 1
        const spanZ = (up !== undefined ? 1 : 0) + (down !== undefined ? 1 : 0) || 1

        return this.normalBuffer
            .set(-(hR - hL) / spanX, 1, -(hD - hU) / spanZ)
            .normalize()
    }

    private updateEffect(effect: MoveOrderEffect) {
        const { elapsed } = effect

        for (const ring of effect.rings) {
            const local = (elapsed - ring.delay) / ring.duration
            if (local < 0 || local >= 1) {
                ring.mesh.visible = false
                continue
            }
            ring.mesh.visible = true
            const radius =
                ring.startRadius +
                (ring.endRadius - ring.startRadius) * easeOutCubic(local)
            ring.mesh.scale.set(radius, 1, radius)
            const fadeIn = Math.min(1, local / 0.12)
            const fadeOut = Math.pow(1 - local, 1.5)
            ring.material.opacity = ring.peakOpacity * fadeIn * fadeOut
        }

        for (const dot of effect.dots) {
            const local = (elapsed - dot.delay) / dot.duration
            if (local < 0 || local >= 1) {
                dot.mesh.visible = false
                continue
            }
            dot.mesh.visible = true
            const pop = local < 0.2 ? easeOutBack(local / 0.2) : 1 - (local - 0.2) * 0.25
            const radius = dot.radius * Math.max(pop, 0.01)
            dot.mesh.scale.set(radius, 1, radius)
            const fadeIn = Math.min(1, local / 0.1)
            const fadeOut = local < 0.45 ? 1 : Math.pow(1 - (local - 0.45) / 0.55, 1.6)
            dot.material.opacity = 0.92 * fadeIn * fadeOut
        }

        const moteT = elapsed / MOTE_DURATION
        const moteVisible = moteT >= 0 && moteT < 1
        if (moteVisible) {
            const eased = easeOutCubic(moteT)
            const fadeIn = Math.min(1, moteT / 0.12)
            const fadeOut = Math.pow(1 - moteT, 1.6)
            effect.moteMaterial.opacity = 0.95 * fadeIn * fadeOut
            const scaleFactor = (1 - moteT * 0.55) * fadeIn

            for (const mote of effect.motes) {
                mote.mesh.visible = true
                const r = mote.startRadius + (mote.endRadius - mote.startRadius) * eased
                mote.mesh.position.set(
                    mote.baseX + mote.dirX * r,
                    mote.baseY + mote.riseHeight * eased,
                    mote.baseZ + mote.dirZ * r,
                )
                const scale = Math.max(mote.baseScale * scaleFactor, 0.0001)
                mote.mesh.scale.setScalar(scale)
                mote.mesh.rotation.y = elapsed * mote.spinSpeed
                mote.mesh.rotation.x = elapsed * mote.spinSpeed * 0.6
            }
        } else {
            for (const mote of effect.motes) {
                mote.mesh.visible = false
            }
        }
    }

    private disposeEffect(effect: MoveOrderEffect) {
        effect.group.removeFromParent()
        for (const material of effect.materials) {
            material.dispose()
        }
    }
}
