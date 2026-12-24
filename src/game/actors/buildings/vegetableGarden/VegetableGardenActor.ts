import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { type Actor } from '+game/core/Actor'
import { BuildingActor, type BuildingActorJSON } from '+game/core/BuildingActor'
import { FarmerProfession } from '+game/professions/FarmerProfession'
import { ProfessionType } from '+game/professions/types'
import { VEGETABLE_GARDEN_CYCLE_MS } from '+game/time'
import { ActorType, type Position } from '+game/types'

import { vegetableGardenBlueprint } from './VegetableGardenBlueprint'

export type VegetableGardenStatus = 'growing' | 'ready' | 'waiting'

export class VegetableGardenActor extends BuildingActor {
    public type = ActorType.VegetableGarden
    public blueprint = vegetableGardenBlueprint

    /** Milliseconds of in-game time accumulated toward the next harvest. */
    public growthMs = 0
    /** Harvested vegetables waiting for the assigned farmer. */
    public readyVegetables = 0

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
        if (this.readyVegetables > 0) return 'ready'
        if (!this.getAssignedFarmer()) return 'waiting'
        return 'growing'
    }

    public getCycleProgress(): number {
        return Math.max(0, Math.min(1, this.growthMs / VEGETABLE_GARDEN_CYCLE_MS))
    }

    public override tick(): void {
        super.tick()
        if (this.isDead()) return

        const deltaMs = Math.max(0, this.game.deltaMs)
        if (!deltaMs) return

        this.growthMs += deltaMs
        // Handle large time steps as well as normal ticks.
        while (this.growthMs >= VEGETABLE_GARDEN_CYCLE_MS) {
            this.growthMs -= VEGETABLE_GARDEN_CYCLE_MS
            this.readyVegetables += this.rollHarvest()
        }
    }

    private rollHarvest(): number {
        // 5 to 15 vegetables inclusive.
        return 5 + Math.floor(Math.random() * 11)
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
            growthMs: this.growthMs,
            readyVegetables: this.readyVegetables,
        }
    }

    public fromJSON(json: VegetableGardenJSON) {
        super.fromJSON(json)
        this.growthMs = Number.isFinite(json.growthMs)
            ? Math.max(0, Math.min(json.growthMs!, VEGETABLE_GARDEN_CYCLE_MS))
            : 0
        this.readyVegetables = Number.isFinite(json.readyVegetables)
            ? Math.max(0, Math.floor(json.readyVegetables!))
            : 0
    }
}

interface VegetableGardenJSON extends BuildingActorJSON {
    growthMs?: number
    readyVegetables?: number
}
