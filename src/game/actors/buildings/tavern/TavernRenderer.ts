import { actorByType } from '+game/actors'
import { InstancedBuildingRenderer } from '+game/renderer/lib/InstancedBuildingRenderer'
import { ActorType } from '+game/types'

import { type TavernActor } from './TavernActor'
import { type TavernBlueprint } from './TavernBlueprint'

export class TavernRenderer extends InstancedBuildingRenderer<TavernActor> {
    public actorType = ActorType.Tavern

    protected get buildingModel() {
        return (actorByType[this.actorType].blueprint as TavernBlueprint)
            .buildingModel
    }
}
