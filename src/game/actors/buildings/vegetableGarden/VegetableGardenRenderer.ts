import { actorByType } from '+game/actors'
import { InstancedBuildingRenderer } from '+game/renderer/lib/InstancedBuildingRenderer'
import { ActorType } from '+game/types'

import { type VegetableGardenActor } from './VegetableGardenActor'
import { type VegetableGardenBlueprint } from './VegetableGardenBlueprint'

export class VegetableGardenRenderer extends InstancedBuildingRenderer<VegetableGardenActor> {
    public actorType = ActorType.VegetableGarden

    protected get buildingModel() {
        return (
            actorByType[this.actorType].blueprint as VegetableGardenBlueprint
        ).buildingModel
    }
}
