import type { Actor } from '+game/core/Actor'
import type { Game } from '+game/Game'
import { ActorType } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

export const DOME_RADIUS_TILES = 15
export const DOME_HP = 500

export const isThreatened = (game: Game) => {
    if (game.battle?.active) return true
    const invasion = game.invasionState?.phase
    if (invasion === 'warning' || invasion === 'army') return true
    if ((game.randomEventState?.raid?.warningMs ?? 0) > 0) return true
    return game.actors.some(
        (actor) => (actor.type === ActorType.Dragon || actor.type === ActorType.Bandit) && !actor.isDead(),
    )
}

/** The guildhall under the dome, or undefined when there is no dome. */
export const domedHall = (game: Game): Actor | undefined => {
    if ((game.randomEventState?.domeHp ?? DOME_HP) <= 0 || !isThreatened(game)) return
    const hall = game.actors.find((actor) => actor.type === ActorType.Guildhall && !actor.isDead())
    if (!hall) return
    const wizard = game.actors.some(
        (actor) =>
            actor.player === hall.player &&
            (actor as { adventurerClass?: string }).adventurerClass === 'wizard' &&
            !actor.isDead(),
    )
    return wizard ? hall : undefined
}

export const isUnderDome = (game: Game, building: Actor) => {
    const hall = domedHall(game)
    return (
        !!hall &&
        building.player === hall.player &&
        distanceBetweenPoints(hall.position, building.position) <= DOME_RADIUS_TILES
    )
}

export const damageDome = (game: Game, damage: number) => {
    const state = game.randomEventState
    if (!state) return
    state.domeHp = Math.max(0, (state.domeHp ?? DOME_HP) - damage)
    if (state.domeHp === 0) game.emitter.emit('randomEvent', 'Защитный купол разбит!')
}
