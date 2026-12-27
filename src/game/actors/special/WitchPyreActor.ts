import { Actor } from '+game/core/Actor'
import { ActorType } from '+game/types'

/** Reusable witch-burning pyre placed on the settlement map by its AI. */
export class WitchPyreActor extends Actor {
    public type = ActorType.WitchPyre
    public selectImportance = 2
}
