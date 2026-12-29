import type { Game } from '+game/Game'
import { ActorType, type Position } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

const ARRIVED_TILES = 8

/**
 * The way from `from` to the guildhall; undefined once there or if cut off.
 * The search is synchronous because the async one gives up on long routes.
 */
export const routeToHall = (game: Game, from: Position) => {
    const hall = game.actors.find((actor) => actor.type === ActorType.Guildhall)
    if (!hall || distanceBetweenPoints(from, hall.position) <= ARRIVED_TILES) return
    const [x, y] = hall.position
    const positions: Position[] = []
    for (let dx = -5; dx <= 5; dx++) {
        for (let dy = -5; dy <= 5; dy++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) >= 3) positions.push([x + dx, y + dy])
        }
    }
    return game.pf.findRoute(from, [{ target: hall, positions }])?.path
}
