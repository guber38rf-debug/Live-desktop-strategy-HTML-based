import { Actor } from '+game/core/Actor'
import { ActorType } from '+game/types'

/** One-use gallows placed on the settlement map by its AI. */
export class GallowsActor extends Actor {
    public type = ActorType.Gallows
    public selectImportance = 2
}
