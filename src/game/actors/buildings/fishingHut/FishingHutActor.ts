import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { BuildingActor, type BuildingActorJSON } from '+game/core/BuildingActor'
import { FishingProfession } from '+game/professions/FishingProfession'
import { ProfessionType } from '+game/professions/types'
import { ActorType } from '+game/types'

import { fishingHutBlueprint } from './FishingHutBlueprint'

export class FishingHutActor extends BuildingActor {
    public type = ActorType.FishingHut
    public blueprint = fishingHutBlueprint

    public readonly fishCapacity = 500
    public fishStock = 0

    public getDeliveryPosition() {
        return this.getGlobalPositionOfLocalPoint(this.blueprint.config.deliveryPoint)
    }

    public readonly workerAssignmentLabel: string = `Assign as ${ProfessionType.Fishing}`

    public readonly recruitment = {
        destination: () => {
            const [x, y] = this.getDeliveryPosition()
            return { x, y }
        },
        equip: (human: HumanActor) => {
            const fisher =
                human.profession instanceof FishingProfession
                    ? human.profession
                    : new FishingProfession(this.game, human)
            fisher.setHut(this)
            human.setProfession(fisher)
        },
    }

    public getFreeFishStorage() {
        return this.fishCapacity - this.fishStock
    }

    public withdrawFish(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0

        const withdrawn = Math.min(this.fishStock, Math.floor(amount))
        if (withdrawn <= 0) return 0

        this.fishStock -= withdrawn
        this.game.emitter.emit('fishStockChanged', this)
        return withdrawn
    }

    public collectFish(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0

        const accepted = Math.min(
            Math.floor(amount),
            this.getFreeFishStorage(),
        )
        if (accepted <= 0) return 0

        this.fishStock += accepted
        this.game.emitter.emit('fishStockChanged', this)
        return accepted
    }

    public toJSON(): FishingHutJSON {
        return {
            ...super.toJSON(),
            fishStock: this.fishStock,
        }
    }

    public fromJSON(json: FishingHutJSON) {
        super.fromJSON(json)
        this.fishStock = Math.max(
            0,
            Math.min(json.fishStock ?? 0, this.fishCapacity),
        )
    }
}

interface FishingHutJSON extends BuildingActorJSON {
    fishStock?: number
}
