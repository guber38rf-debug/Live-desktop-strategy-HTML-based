import { actorByType } from '+game/actors'
import { InstancedBuildingRenderer } from '+game/renderer/lib/InstancedBuildingRenderer'
import { ActorType } from '+game/types'

import { type StoneMineActor } from './StoneMineActor'
import { type StoneMineBlueprint } from './StoneMineBlueprint'

export class StoneMineRenderer extends InstancedBuildingRenderer<StoneMineActor> {
    public actorType = ActorType.StoneMine

    protected get buildingModel() {
        return (
            actorByType[this.actorType].blueprint as StoneMineBlueprint
        ).buildingModel
    }
}
