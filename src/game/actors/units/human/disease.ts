import type { HealerHutActor } from '+game/actors/buildings/healerHut/HealerHutActor'
import type { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import type { Game } from '+game/Game'
import { ProfessionType } from '+game/professions/types'
import { ActorType } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

import type { HumanActor } from './HumanActor'

export const TREATMENT_COST = 10
export const INFECTION_RADIUS = 4
/** One game hour in milliseconds of game time. */
export const GAME_HOUR_MS = 120_000
/** Share of full health lost every game hour: death after about 20 hours. */
const HOURLY_DAMAGE = 0.05

export const canCatchDisease = (human: HumanActor) =>
    !human.sick &&
    !human.isDead() &&
    !human.isAdventurer &&
    human.profession?.type !== ProfessionType.Healer

export const infectAround = (game: Game, source: HumanActor) => {
    let infected = 0
    for (const actor of game.actors) {
        if (actor.type !== ActorType.Human || actor === source) continue
        const human = actor as HumanActor
        if (human.player !== source.player || !canCatchDisease(human)) continue
        if (distanceBetweenPoints(source.position, human.position) > INFECTION_RADIUS) continue
        human.infect()
        infected++
    }
    return infected
}

/** A healer's house with a living healer that the patient can pay for. */
export const findTreatment = (game: Game, patient: HumanActor) => {
    const hall = game.actors.find(
        (actor) => actor.type === ActorType.Guildhall && actor.player === patient.player,
    ) as GuildhallActor | undefined
    if (!hall || hall.goldStock < TREATMENT_COST) return
    for (const actor of game.actors) {
        const profession = actor.type === ActorType.Human ? (actor as HumanActor).profession : undefined
        if (profession?.type !== ProfessionType.Healer || actor.player !== patient.player) continue
        const hut = game.getActorById((profession as { hutId?: string }).hutId ?? '')
        if (hut?.type === ActorType.HealerHut) return { hall, hut: hut as HealerHutActor }
    }
}
