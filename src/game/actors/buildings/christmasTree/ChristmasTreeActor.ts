import { BuildingActor } from '+game/core/BuildingActor'
import { ActorType } from '+game/types'
import { christmasTreeBlueprint } from './ChristmasTreeBlueprint'

export class ChristmasTreeActor extends BuildingActor {
    public type = ActorType.ChristmasTree
    public blueprint = christmasTreeBlueprint
}
