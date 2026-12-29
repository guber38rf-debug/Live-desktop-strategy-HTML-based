import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { BuildingActor } from '+game/core/BuildingActor'
import { HealerProfession } from '+game/professions/HealerProfession'
import { ProfessionType } from '+game/professions/types'
import { ActorType } from '+game/types'

import { healerHutBlueprint } from './HealerHutBlueprint'

export class HealerHutActor extends BuildingActor {
    public type = ActorType.HealerHut
    public blueprint = healerHutBlueprint

    public getDeliveryPosition() {
        return this.getGlobalPositionOfLocalPoint(this.blueprint.config.deliveryPoint)
    }

    public readonly workerAssignmentLabel: string = `Assign as ${ProfessionType.Healer}`

    public readonly recruitment = {
        destination: () => {
            const [x, y] = this.getDeliveryPosition()
            return { x, y }
        },
        equip: (human: HumanActor) => {
            const healer =
                human.profession instanceof HealerProfession
                    ? human.profession
                    : new HealerProfession(this.game, human)
            healer.hutId = this.id
            // The healer cannot be ill.
            human.cure()
            human.setProfession(healer)
        },
    }
}
