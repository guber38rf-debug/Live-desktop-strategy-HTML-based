import { ActorType } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

import { routeToHall } from './arrival'
import type { HumanActor } from './HumanActor'

/** During a battle residents run to the guildhall and hide inside. */
export const takeShelter = (human: HumanActor) => {
    if (!human.game.battle.active || human.isAdventurer) {
        human.sheltered = false
        return false
    }
    if (human.sheltered) return true
    const hall = human.game.actors.find((actor) => actor.type === ActorType.Guildhall && !actor.isDead())
    // Without a hall there is nowhere to hide: carry on as usual.
    if (!hall) return false
    if (distanceBetweenPoints(human.position, hall.position) <= 8.5) {
        human.cancelPath()
        human.sheltered = true
        return true
    }
    if (!human.hasPath()) human.path = routeToHall(human.game, human.position) ?? []
    human.move()
    return true
}
