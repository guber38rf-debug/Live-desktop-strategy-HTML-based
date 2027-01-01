import { Actor, type ActorJSON } from '+game/core/Actor'
import { BuildingActor } from '+game/core/BuildingActor'
import { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import { ActorType, type Position } from '+game/types'
import { config } from '+config'

const BREATH_TICKS = 16
const MAX_ATTACK_RUNS = 12
const MAX_IDLE_TICKS = 480

export type DragonMode = 'fly' | 'breathe' | 'leave'

export interface DragonActorJSON extends ActorJSON {
    flight?: Position
    mode?: DragonMode
    targetId?: string
    breathTicks?: number
    runs?: number
}

export class DragonActor extends Actor {
    public type = ActorType.Dragon
    public maxHp = config.dragon.hp
    public hp = this.maxHp
    public hpRegen = 0
    public selectImportance = 5
    /** Exact flight position in tiles; `position` is the tile under the dragon. */
    public flight: Position = [0, 0]
    public mode: DragonMode = 'fly'
    public targetId?: string
    private breathTicks = 0
    private runs = 0

    /** Flies in from beyond the map edge, from a random side. */
    public enter() {
        const [width, height] = this.game.world.getSize()
        const [x, y] = this.position
        const drift = () => (Math.random() - 0.5) * 60
        const side = Math.floor(Math.random() * 4)
        this.flight =
            side === 0 ? [-6, y + drift()]
            : side === 1 ? [width + 6, y + drift()]
            : side === 2 ? [x + drift(), -6]
            : [x + drift(), height + 6]
        this.syncPosition()
    }

    public get target(): BuildingActor | undefined {
        const actor = this.targetId ? this.game.getActorById(this.targetId) : undefined
        return actor instanceof BuildingActor && !actor.isDead() ? actor : undefined
    }

    public get altitude() {
        const { attackHeightTiles, cruiseHeightTiles } = config.dragon
        return this.mode === 'breathe' ? attackHeightTiles : cruiseHeightTiles
    }

    public tick(): void {
        if (this.isDead()) return
        if (this.mode === 'leave') return this.leave()

        let target = this.target
        if (!target) {
            target = this.pickTarget()
            if (!target) {
                // Nothing finished to burn yet: wait in the air, then leave.
                if (++this.runs >= MAX_IDLE_TICKS) this.startLeaving()
                return
            }
        }
        const arrived = this.flyTo(target.position, config.dragon.fireRangeTiles)
        if (!arrived) {
            this.mode = 'fly'
            return
        }
        this.mode = 'breathe'
        target.hit(config.dragon.fireDamagePerTick, this)
        if (++this.breathTicks < BREATH_TICKS && !target.isDead()) return

        this.breathTicks = 0
        this.mode = 'fly'
        if (++this.runs >= MAX_ATTACK_RUNS) return this.startLeaving()
        this.targetId = this.pickTarget(target.id)?.id
    }

    private pickTarget(previousId?: string): BuildingActor | undefined {
        const buildings = this.game.actors.filter(
            (actor): actor is BuildingActor =>
                actor instanceof BuildingActor &&
                !(actor instanceof ConstructionSiteActor) &&
                actor.player !== this.player &&
                !actor.isDead(),
        )
        const others = buildings.filter((building) => building.id !== previousId)
        const pool = others.length ? others : buildings
        const target = pool[Math.floor(Math.random() * pool.length)]
        this.targetId = target?.id
        return target
    }

    private flyTo([tx, ty]: Position, stopAt: number) {
        const dx = tx - this.flight[0]
        const dy = ty - this.flight[1]
        const distance = Math.hypot(dx, dy)
        if (distance <= stopAt + 0.001) return true
        // Fast on the long way in and out, slow and menacing over the settlement.
        const speed = distance > 12 ? 1.5 : config.dragon.speedTilesPerTick
        const step = Math.min(speed, distance - stopAt)
        this.flight = [this.flight[0] + (dx / distance) * step, this.flight[1] + (dy / distance) * step]
        this.syncPosition()
        return false
    }

    private syncPosition() {
        const [width, height] = this.game.world.getSize()
        this.position = [
            Math.max(0, Math.min(width - 1, Math.round(this.flight[0]))),
            Math.max(0, Math.min(height - 1, Math.round(this.flight[1]))),
        ]
    }

    private startLeaving() {
        this.mode = 'leave'
        this.targetId = undefined
    }

    private leave() {
        const [width, height] = this.game.world.getSize()
        const exitX = this.flight[0] < width / 2 ? -4 : width + 4
        if (!this.flyTo([exitX, Math.min(height, Math.max(0, this.flight[1]))], 0)) return
        this.game.removeActor(this)
        this.game.emitter.emit('randomEvent', 'Дракон улетел. Угроза миновала.')
    }

    public override death(): void {
        this.game.removeActor(this)
        this.game.emitter.emit('randomEvent', 'Дракон повержен героями поселения!')
    }

    public toJSON(): DragonActorJSON {
        return {
            ...super.toJSON(),
            flight: [...this.flight],
            mode: this.mode,
            targetId: this.targetId,
            breathTicks: this.breathTicks,
            runs: this.runs,
        }
    }

    public fromJSON(json: DragonActorJSON): void {
        const { flight, mode, targetId, breathTicks, runs, ...base } = json
        super.fromJSON(base)
        this.flight = flight ? [flight[0], flight[1]] : [this.position[0], this.position[1]]
        this.mode = mode ?? 'fly'
        this.targetId = targetId
        this.breathTicks = breathTicks ?? 0
        this.runs = runs ?? 0
    }
}
