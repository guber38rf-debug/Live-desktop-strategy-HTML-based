import { ProfessionType } from '+game/professions/types'
import { ActorType } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

import type { HumanActor } from './HumanActor'

/** Hunters and guards drop their work to fight raiders. */
export const defendRaid = (human: HumanActor) => {
    const job = human.profession?.type
    if (job !== ProfessionType.Hunter && job !== ProfessionType.Guardian) return false
    let enemy
    let distance = Infinity
    for (const actor of human.game.actors) {
        if (actor.type !== ActorType.Bandit || actor.isDead()) continue
        const d = distanceBetweenPoints(human.position, actor.position)
        if (d < distance) [enemy, distance] = [actor, d]
    }
    // They wait for the raiders to come near the settlement.
    if (!enemy || distance > 40) return false
    if (distance <= (job === ProfessionType.Hunter ? 6 : 1.5)) {
        human.cancelPath()
        human.raidCooldown = (human.raidCooldown + 1) % 4
        if (human.raidCooldown === 1) {
            human.recordAction('attack', enemy.position)
            enemy.hit(human.getAttackDamage(), human)
        }
        return true
    }
    if (human.hasPath()) human.move()
    else if (!human.isFindingPath) void human.setPathTo(human.game.pf.findNearestGround(enemy.position) ?? enemy.position)
    return true
}
