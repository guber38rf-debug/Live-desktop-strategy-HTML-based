import { BuildingActor } from '+game/core/BuildingActor'
import { ActorType } from '+game/types'
import { clockTowerBlueprint } from './ClockTowerBlueprint'

export class ClockTowerActor extends BuildingActor {
    public type = ActorType.ClockTower
    public blueprint = clockTowerBlueprint
}
