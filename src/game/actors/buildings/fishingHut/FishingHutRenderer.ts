import { actorByType } from '+game/actors'
import { InstancedBuildingRenderer } from '+game/renderer/lib/InstancedBuildingRenderer'
import { ActorType } from '+game/types'

import { type FishingHutActor } from './FishingHutActor'
import { type FishingHutBlueprint } from './FishingHutBlueprint'

export class FishingHutRenderer extends InstancedBuildingRenderer<FishingHutActor> {
    public actorType = ActorType.FishingHut

    protected get buildingModel() {
        return (actorByType[this.actorType].blueprint as FishingHutBlueprint)
            .buildingModel
    }
}
