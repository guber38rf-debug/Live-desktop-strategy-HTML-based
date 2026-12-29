import { isGuildhallActor } from '+game/actors/helpers'
import type { Game } from '+game/Game'
import { PlayerType } from '+game/player/types'
import { ActorType } from '+game/types'

import { DragonActor } from './DragonActor'

export const isDragonActive = (game: Game) =>
    game.actors.some((actor) => actor.type === ActorType.Dragon)

/** Starts the dragon event unless one is already running. */
export const spawnDragon = (game: Game): boolean => {
    if (isDragonActive(game)) return false
    // Before the guildhall is finished, fly in over whatever is being built.
    const anchor =
        game.actors.find((actor) => isGuildhallActor(actor) && !actor.isDead()) ??
        game.actors.find((actor) => actor.player.type === PlayerType.Human && !actor.isDead())
    const enemy = game.players.find((player) => player.type === PlayerType.Nature)
    if (!anchor || !enemy) return false
    const dragon = new DragonActor(game, enemy, [anchor.position[0], anchor.position[1]])
    dragon.enter()
    game.addActor(dragon)
    game.emitter.emit('randomEvent', 'Дракон появился над поселением! Отправьте героев в бой.')
    return true
}
