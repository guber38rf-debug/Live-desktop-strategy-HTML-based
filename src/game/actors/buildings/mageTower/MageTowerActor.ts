import { type Actor } from '+game/core/Actor'
import { BuildingActor } from '+game/core/BuildingActor'
import { MageProfession } from '+game/professions/MageProfession'
import { ProfessionType } from '+game/professions/types'
import { ActorType, type Position } from '+game/types'

import type { HumanActor } from '+game/actors/units/human/HumanActor'

import { mageTowerBlueprint } from './MageTowerBlueprint'

export class MageTowerActor extends BuildingActor {
    public type = ActorType.MageTower
    public blueprint = mageTowerBlueprint

    public readonly workerAssignmentLabel: string = `Assign as ${ProfessionType.Mage}`

    public readonly recruitment = {
        destination: () => {
            const [x, y] = this.getGlobalPositionOfLocalPoint([0, 0])
            return { x, y }
        },
        equip: (human: HumanActor) => {
            const current = human.profession
            if (current instanceof MageProfession && current.mageTowerId === this.id) {
                return
            }
            if (current instanceof MageProfession) {
                current.clearTower()
            }

            const mage =
                current instanceof MageProfession ? current : new MageProfession(this.game, human)
            mage.setTower(this)
            const destination = this.recruitment.destination()
            if (destination) mage.setWorkPosition([destination.x, destination.y])
            human.setProfession(mage)
        },
    }

    public override canAssignWorker(actor: Actor): actor is HumanActor {
        if (!super.canAssignWorker(actor)) return false
        return this.getAssignedMages().length < this.getMageCapacity()
    }

    public getMageCapacity(): number {
        return this.game.settlementLevel
    }

    public getAssignedMages(): HumanActor[] {
        const result: HumanActor[] = []
        for (const actor of this.game.findActorsByType(ActorType.Human)) {
            const human = actor as HumanActor
            if (
                !human.isDead() &&
                human.profession instanceof MageProfession &&
                human.profession.mageTowerId === this.id
            ) {
                result.push(human)
            }
        }
        return result
    }
}
