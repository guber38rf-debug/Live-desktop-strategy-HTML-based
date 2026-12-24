import { type Actor } from '+game/core/Actor'
import { BuildingActor, type BuildingActorJSON } from '+game/core/BuildingActor'
import { MinerProfession } from '+game/professions/MinerProfession'
import { ProfessionType } from '+game/professions/types'
import { ActorType, type Position } from '+game/types'

import type { HumanActor } from '+game/actors/units/human/HumanActor'

import { stoneMineBlueprint } from './StoneMineBlueprint'
import { extractNearbyStone, getNearbyStoneStock } from './stoneDeposit'

export type StoneMineStatus = 'working' | 'waiting' | 'depleted'

export class StoneMineActor extends BuildingActor {
    public type = ActorType.StoneMine
    public blueprint = stoneMineBlueprint

    public readonly stoneCapacity = 500
    public stoneStock = 0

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
        return getNearbyStoneStock(
            this.game,
            this.blueprint.getFootprint(this.position, this.rotation),
        )
    }

    public getStatus(): StoneMineStatus {
        if (this.getDepositStock() <= 0) return 'depleted'
        if (!this.getAssignedMiner()) return 'waiting'
        return 'working'
    }

    public getFreeStoneStorage() {
        return this.stoneCapacity - this.stoneStock
    }

    public collectStone(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const accepted = Math.min(
            Math.floor(amount),
            Math.max(0, this.getFreeStoneStorage()),
        )
        if (accepted <= 0) return 0

        this.stoneStock += accepted
        this.game.emitter.emit('stoneStockChanged', this)
        return accepted
    }

    public withdrawStone(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const withdrawn = Math.min(
            Math.max(0, Math.floor(this.stoneStock)),
            Math.floor(amount),
        )
        if (withdrawn <= 0) return 0

        this.stoneStock -= withdrawn
        this.game.emitter.emit('stoneStockChanged', this)
        return withdrawn
    }

    public mineStone(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const freeStorage = Math.max(0, this.getFreeStoneStorage())
        const requested = Math.min(Math.floor(amount), freeStorage)
        if (requested <= 0) return 0

        const extracted = extractNearbyStone(
            this.game,
            this.blueprint.getFootprint(this.position, this.rotation),
            requested,
        )
        if (extracted <= 0) return 0

        this.stoneStock += extracted
        this.game.emitter.emit('stoneStockChanged', this)
        return extracted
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
        }
    }

    public fromJSON(json: StoneMineJSON) {
        super.fromJSON(json)
        this.stoneStock = Math.max(
            0,
            Math.min(
                Number.isFinite(json.stoneStock)
                    ? Math.floor(json.stoneStock!)
                    : 0,
                this.stoneCapacity,
            ),
        )
    }
}

interface StoneMineJSON extends BuildingActorJSON {
    stoneStock?: number
}
