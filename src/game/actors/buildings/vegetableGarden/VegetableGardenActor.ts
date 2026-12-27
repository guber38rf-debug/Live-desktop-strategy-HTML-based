import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { type Actor } from '+game/core/Actor'
import { BuildingActor, type BuildingActorJSON } from '+game/core/BuildingActor'
import { FarmerProfession } from '+game/professions/FarmerProfession'
import { ProfessionType } from '+game/professions/types'
import { REAL_MS_PER_GAME_MINUTE, VEGETABLE_GARDEN_REFRESH_MINUTE } from '+game/time'
import { ActorType, type Position } from '+game/types'

import { vegetableGardenBlueprint } from './VegetableGardenBlueprint'

export type VegetableGardenStatus = 'growing' | 'ready' | 'waiting'

export class VegetableGardenActor extends BuildingActor {
    public type = ActorType.VegetableGarden
    public blueprint = vegetableGardenBlueprint

    /** The current day's crop. A new garden starts with a ready harvest. */
    public readyVegetables = 50

    public readonly workerAssignmentLabel: string = `Assign as ${ProfessionType.Farmer}`

    public readonly recruitment = {
        destination: () => {
            const [x, y] = this.getWorkPosition()
            return { x, y }
        },
        equip: (human: HumanActor) => {
            const existing = this.getAssignedFarmer()
            if (existing && existing !== human) existing.clearProfession()

            const farmer =
                human.profession instanceof FarmerProfession
                    ? human.profession
                    : new FarmerProfession(this.game, human)
            farmer.setGarden(this)
            human.setProfession(farmer)
        },
    }

    public override canAssignWorker(actor: Actor): actor is HumanActor {
        if (!super.canAssignWorker(actor)) return false
        const existing = this.getAssignedFarmer()
        return !existing || existing === actor
    }

    public getWorkPosition(): Position {
        return this.blueprint.getWorkPosition(this.position, this.rotation)
    }

    public getAssignedFarmer(): HumanActor | undefined {
        for (const actor of this.game.findActorsByType(ActorType.Human)) {
            const human = actor as HumanActor
            if (
                human.profession instanceof FarmerProfession &&
                human.profession.gardenId === this.id
            ) {
                return human
            }
        }
    }

    public getStatus(): VegetableGardenStatus {
        if (!this.getAssignedFarmer()) return 'waiting'
        if (this.readyVegetables > 0) return 'ready'
        return 'growing'
    }

    public getCycleProgress(): number {
        if (this.readyVegetables > 0) return 1
        const minutesSinceRefresh =
            (this.game.timeOfDay - VEGETABLE_GARDEN_REFRESH_MINUTE + 1440) % 1440
        return Math.max(0, Math.min(1, minutesSinceRefresh / 1440))
    }

    public override tick(): void {
        super.tick()
        if (this.isDead()) return

        const deltaMs = Math.max(0, this.game.deltaMs)
        if (!deltaMs) return

        const previousMinutes = this.game.timeOfDay - deltaMs / REAL_MS_PER_GAME_MINUTE
        const previousDay = Math.floor((previousMinutes - VEGETABLE_GARDEN_REFRESH_MINUTE) / 1440)
        const currentDay = Math.floor((this.game.timeOfDay - VEGETABLE_GARDEN_REFRESH_MINUTE) / 1440)
        if (currentDay > previousDay) {
            // Replace the previous crop. Never accumulate multiple days of harvest.
            this.readyVegetables = 50
            this.game.emitter.emit('gardenChanged', this)
        }
    }

    /** Removes and returns the harvested vegetables stored at the plot. */
    public harvestVegetables(): number {
        const harvested = Math.max(0, Math.floor(this.readyVegetables))
        if (harvested <= 0) return 0
        this.readyVegetables -= harvested
        this.game.emitter.emit('gardenChanged', this)
        return harvested
    }

    public releaseWorkers() {
        for (const actor of this.game.findActorsByType(ActorType.Human)) {
            const human = actor as HumanActor
            if (
                human.profession instanceof FarmerProfession &&
                human.profession.gardenId === this.id
            ) {
                human.profession.clearGarden()
                human.clearProfession()
            }
        }
    }

    public toJSON(): VegetableGardenJSON {
        return {
            ...super.toJSON(),
            readyVegetables: this.readyVegetables,
        }
    }

    public fromJSON(json: VegetableGardenJSON) {
        super.fromJSON(json)
        this.readyVegetables = Number.isFinite(json.readyVegetables)
            ? Math.max(0, Math.floor(json.readyVegetables!))
            : 50
    }
}

interface VegetableGardenJSON extends BuildingActorJSON {
    readyVegetables?: number
}
