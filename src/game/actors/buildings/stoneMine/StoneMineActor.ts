import { type Actor } from '+game/core/Actor'
import { BuildingActor, type BuildingActorJSON } from '+game/core/BuildingActor'
import { MinerProfession } from '+game/professions/MinerProfession'
import { ProfessionType } from '+game/professions/types'
import { REAL_MS_PER_GAME_DAY } from '+game/time'
import { ActorType, type Position } from '+game/types'

import type { HumanActor } from '+game/actors/units/human/HumanActor'

import { stoneMineBlueprint } from './StoneMineBlueprint'

export type StoneMineStatus = 'working' | 'waiting' | 'depleted'

export class StoneMineActor extends BuildingActor {
    public type = ActorType.StoneMine
    public blueprint = stoneMineBlueprint

    public readonly stoneCapacity = 500
    /** Stone remaining in this mine. It is restored once per in-game day. */
    public stoneStock = this.stoneCapacity
    private restockElapsedMs = 0

    public readonly workerAssignmentLabel: string = `Assign as ${ProfessionType.Miner}`

    public readonly recruitment = {
        destination: () => {
            const [x, y] = this.getWorkPosition()
            return { x, y }
        },
        equip: (human: HumanActor) => {
            const existing = this.getAssignedMiner()
            if (existing && existing !== human) existing.clearProfession()

            const miner =
                human.profession instanceof MinerProfession
                    ? human.profession
                    : new MinerProfession(this.game, human)
            miner.setMine(this)
            human.setProfession(miner)
        },
    }

    public override canAssignWorker(actor: Actor): actor is HumanActor {
        if (!super.canAssignWorker(actor)) return false
        const existing = this.getAssignedMiner()
        return !existing || existing === actor
    }

    public override tick() {
        super.tick()
        if (this.game.deltaMs <= 0) return
        this.restockElapsedMs += this.game.deltaMs
        while (this.restockElapsedMs >= REAL_MS_PER_GAME_DAY) {
            this.restockElapsedMs -= REAL_MS_PER_GAME_DAY
            if (this.stoneStock === this.stoneCapacity) continue
            this.stoneStock = this.stoneCapacity
            this.game.emitter.emit('stoneStockChanged', this)
        }
    }

    public getWorkPosition(): Position {
        return this.blueprint.getWorkPosition(this.position, this.rotation)
    }

    public getAssignedMiner(): HumanActor | undefined {
        for (const actor of this.game.findActorsByType(ActorType.Human)) {
            const human = actor as HumanActor
            if (
                human.profession instanceof MinerProfession &&
                human.profession.mineId === this.id
            ) {
                return human
            }
        }
    }

    public getDepositStock() {
        return this.stoneStock
    }

    public getStatus(): StoneMineStatus {
        if (this.stoneStock <= 0) return 'depleted'
        if (!this.getAssignedMiner()) return 'waiting'
        return 'working'
    }

    public mineStone(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const mined = Math.min(
            Math.max(0, Math.floor(this.stoneStock)),
            Math.floor(amount),
        )
        if (mined <= 0) return 0
        this.stoneStock -= mined
        this.game.emitter.emit('stoneStockChanged', this)
        return mined
    }

    /** Compatibility alias for callers that withdraw from the mine reserve. */
    public withdrawStone(amount: number): number {
        return this.mineStone(amount)
    }

    public releaseWorkers() {
        for (const actor of this.game.findActorsByType(ActorType.Human)) {
            const human = actor as HumanActor
            if (
                human.profession instanceof MinerProfession &&
                human.profession.mineId === this.id
            ) {
                human.profession.clearMine()
                human.clearProfession()
            }
        }
    }

    public toJSON(): StoneMineJSON {
        return {
            ...super.toJSON(),
            stoneStock: this.stoneStock,
            restockElapsedMs: this.restockElapsedMs,
        }
    }

    public fromJSON(json: StoneMineJSON) {
        super.fromJSON(json)
        this.stoneStock = Math.max(
            0,
            Math.min(
                Number.isFinite(json.stoneStock)
                    ? Math.floor(json.stoneStock!)
                    : this.stoneCapacity,
                this.stoneCapacity,
            ),
        )
        this.restockElapsedMs = Math.max(
            0,
            Math.min(
                REAL_MS_PER_GAME_DAY,
                Number.isFinite(json.restockElapsedMs)
                    ? json.restockElapsedMs!
                    : 0,
            ),
        )
    }
}

interface StoneMineJSON extends BuildingActorJSON {
    stoneStock?: number
    restockElapsedMs?: number
}
