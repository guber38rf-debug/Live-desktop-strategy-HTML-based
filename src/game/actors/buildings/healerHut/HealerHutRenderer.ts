import { actorByType } from '+game/actors'
import { InstancedBuildingRenderer } from '+game/renderer/lib/InstancedBuildingRenderer'
import { ActorType } from '+game/types'

import { type HealerHutActor } from './HealerHutActor'
import { type HealerHutBlueprint } from './HealerHutBlueprint'

export class HealerHutRenderer extends InstancedBuildingRenderer<HealerHutActor> {
    public actorType = ActorType.HealerHut

    protected get buildingModel() {
        return (actorByType[this.actorType].blueprint as HealerHutBlueprint).buildingModel
    }
}
