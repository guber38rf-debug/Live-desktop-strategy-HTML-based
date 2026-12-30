import { InstancedBuildingRenderer } from '+game/renderer/lib/InstancedBuildingRenderer'
import { ActorType } from '+game/types'
import { christmasTreeBlueprint } from './ChristmasTreeBlueprint'
import { type ChristmasTreeActor } from './ChristmasTreeActor'

export class ChristmasTreeRenderer extends InstancedBuildingRenderer<ChristmasTreeActor> {
    public actorType = ActorType.ChristmasTree

    protected get buildingModel() {
        return christmasTreeBlueprint.buildingModel
    }
}
