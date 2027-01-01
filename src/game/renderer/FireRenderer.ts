import { config } from '+config'
import type { BuildingActor } from '+game/core/BuildingActor'
import type { Game } from '+game/Game'
import { BasicRenderer } from '+game/renderer/lib/BasicRenderer'
import { type ClockInfo } from '+game/types'

import {
    AdditiveBlending,
    ConeGeometry,
    DoubleSide,
    Mesh,
    MeshBasicMaterial,
    SphereGeometry,
} from 'three'

const MAX_FIRE_SLOTS = 16
const FLAMES_PER_SLOT = 4
const SMOKE_PUFFS = 3
const SMOKE_FADE_SECONDS = 3.2

interface FireSlot {
    id?: string
    seen: number
    fading: boolean
    fadeAge: number
    x: number
    z: number
    baseY: number
    radius: number
    height: number
    phase: number
    flames: Mesh[]
    smoke: Mesh[]
    smokeMaterial: MeshBasicMaterial
}

const isFireBuilding = (actor: unknown): actor is BuildingActor =>
    !!actor && typeof actor === 'object' && 'blueprint' in actor && 'getSize' in actor

/**
 * Pooled flames and smoke for burning buildings. No scene objects are created
 * per fire or per frame; all slots share geometries and flame materials.
 */
export class FireRenderer extends BasicRenderer {
    private readonly slots: FireSlot[] = []
    private readonly flameGeometry = new ConeGeometry(0.5, 1, 6)
    private readonly smokeGeometry = new SphereGeometry(0.5, 6, 4)
    private readonly outerFlameMaterial = new MeshBasicMaterial({
        color: 0xff6a12,
        transparent: true,
        opacity: 0.78,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
    })
    private readonly innerFlameMaterial = new MeshBasicMaterial({
        color: 0xffdb6b,
        transparent: true,
        opacity: 0.9,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
    })
    private frameStamp = 0
    private hasEffects = false

    constructor(private readonly game: Game) {
        super()
        for (let i = 0; i < MAX_FIRE_SLOTS; i++) {
            const smokeMaterial = new MeshBasicMaterial({
                color: 0x4d4a48,
                transparent: true,
                opacity: 0.26,
                depthWrite: false,
            })
            const flames: Mesh[] = []
            for (let j = 0; j < FLAMES_PER_SLOT; j++) {
                const flame = new Mesh(
                    this.flameGeometry,
                    j % 2 === 0
                        ? this.outerFlameMaterial
                        : this.innerFlameMaterial,
                )
                flame.visible = false
                flame.renderOrder = 2
                this.group.add(flame)
                flames.push(flame)
            }
            const smoke: Mesh[] = []
            for (let j = 0; j < SMOKE_PUFFS; j++) {
                const puff = new Mesh(this.smokeGeometry, smokeMaterial)
                puff.visible = false
                puff.renderOrder = 1
                this.group.add(puff)
                smoke.push(puff)
            }
            this.slots.push({
                seen: 0,
                fading: false,
                fadeAge: 0,
                x: 0,
                z: 0,
                baseY: 0,
                radius: 1.5,
                height: 3,
                phase: i * 1.37,
                flames,
                smoke,
                smokeMaterial,
            })
        }
    }

    public override render({ deltaTime, elapsedTime }: ClockInfo) {
        const burning = this.game.randomEventState?.burning
        if (!burning?.length && !this.hasEffects) return

        const stamp = ++this.frameStamp
        const ts = config.renderer.tileSize
        if (burning?.length) {
            for (const fire of burning) {
                let slot = this.slots.find((entry) => entry.id === fire.id)
                if (!slot) {
                    const building = this.game.getActorById(fire.id)
                    if (!isFireBuilding(building) || building.isDead()) continue
                    slot =
                        this.slots.find((entry) => !entry.id && !entry.fading) ??
                        this.slots.reduce<FireSlot | undefined>((oldest, entry) => {
                            if (!entry.fading) return oldest
                            if (!oldest || entry.fadeAge > oldest.fadeAge) return entry
                            return oldest
                        }, undefined)
                    if (!slot) continue
                    this.assignSlot(slot, building)
                }
                slot.seen = stamp
                slot.fading = false
                slot.fadeAge = 0
                this.hasEffects = true
            }
        }

        let anyEffects = false
        for (const slot of this.slots) {
            if (slot.id && slot.seen !== stamp) {
                slot.id = undefined
                slot.fading = true
                slot.fadeAge = 0
                for (const flame of slot.flames) flame.visible = false
            }
            if (slot.id) {
                anyEffects = true
                this.renderBurningSlot(slot, elapsedTime, ts)
            } else if (slot.fading) {
                slot.fadeAge += Math.max(0, deltaTime ?? 0)
                if (slot.fadeAge >= SMOKE_FADE_SECONDS) {
                    slot.fading = false
                    slot.fadeAge = 0
                    for (const puff of slot.smoke) puff.visible = false
                    slot.smokeMaterial.opacity = 0.26
                    continue
                }
                anyEffects = true
                this.renderSmokeFade(slot, ts)
            }
        }
        this.hasEffects = anyEffects
    }

    private assignSlot(slot: FireSlot, building: BuildingActor) {
        slot.id = building.id
        slot.fading = false
        slot.fadeAge = 0
        const [width, depth, height] = building.getSize()
        slot.x = building.position[0]
        slot.z = building.position[1]
        slot.baseY = this.game.world.hasTile(building.position)?.height ?? 0
        slot.radius = Math.min(3.5, Math.max(1, Math.min(width, depth) * 0.16))
        slot.height = Math.max(2, height)
        slot.smokeMaterial.opacity = 0.26
    }

    private renderBurningSlot(slot: FireSlot, time: number, ts: number) {
        const breath = 1 + Math.sin(time * 2.1 + slot.phase) * 0.06
        for (let i = 0; i < slot.flames.length; i++) {
            const flame = slot.flames[i]!
            const angle = slot.phase + i * 1.71
            const spread = slot.radius * (i === 0 ? 0 : 0.45 + (i % 2) * 0.28)
            const flicker = Math.sin(time * 8.5 + i * 1.7 + slot.phase)
            const scaleY = (1.5 + (i % 2) * 0.65) * (0.86 + flicker * 0.22)
            const scaleXZ = 0.55 + (i % 2) * 0.22
            flame.visible = true
            flame.position.set(
                (slot.x + Math.cos(angle) * spread) * ts,
                (slot.baseY +
                    slot.height * (0.36 + (i % 3) * 0.1) +
                    0.35) *
                    ts,
                (slot.z + Math.sin(angle) * spread) * ts,
            )
            flame.scale.set(scaleXZ * ts, scaleY * ts * breath, scaleXZ * ts)
            flame.rotation.y = angle + time * 0.8
        }

        for (let j = 0; j < slot.smoke.length; j++) {
            const puff = slot.smoke[j]!
            const cycle =
                ((time * 0.24 + slot.phase * 0.17 + j / slot.smoke.length) % 1 +
                    1) %
                1
            const angle = slot.phase + j * 2.2
            const drift = 0.35 + cycle * 1.4
            puff.visible = true
            puff.position.set(
                (slot.x + Math.cos(angle) * slot.radius * drift) * ts,
                (slot.baseY +
                    slot.height * 0.62 +
                    0.7 +
                    cycle * (3.2 + slot.height * 0.25)) *
                    ts,
                (slot.z + Math.sin(angle) * slot.radius * drift) * ts,
            )
            const scale = (0.9 + cycle * 2.2 + j * 0.15) * ts
            puff.scale.setScalar(scale)
            puff.rotation.y = angle + time * 0.3
        }
        slot.smokeMaterial.opacity = 0.26
    }

    private renderSmokeFade(slot: FireSlot, ts: number) {
        const progress = Math.min(1, slot.fadeAge / SMOKE_FADE_SECONDS)
        for (let j = 0; j < slot.smoke.length; j++) {
            const puff = slot.smoke[j]!
            const angle = slot.phase + j * 2.2
            const drift = 0.5 + progress * (2.2 + j * 0.4)
            puff.visible = true
            puff.position.set(
                (slot.x + Math.cos(angle) * (slot.radius + drift)) * ts,
                (slot.baseY +
                    slot.height * 0.62 +
                    0.7 +
                    progress * (3.4 + j * 0.8 + slot.height * 0.25)) *
                    ts,
                (slot.z + Math.sin(angle) * (slot.radius + drift)) * ts,
            )
            const scale =
                (1.0 + progress * (1.8 + j * 0.35)) * ts
            puff.scale.setScalar(scale)
        }
        slot.smokeMaterial.opacity = 0.26 * (1 - progress)
    }

    public destroy() {
        this.group.removeFromParent()
        this.flameGeometry.dispose()
        this.smokeGeometry.dispose()
        this.outerFlameMaterial.dispose()
        this.innerFlameMaterial.dispose()
        for (const slot of this.slots) slot.smokeMaterial.dispose()
        this.slots.length = 0
    }
}
