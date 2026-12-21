import { type Position } from '+game/types'

import { type BuildingActor } from './BuildingActor'
import { type StandingSurface } from './StandingSurfaces'

export interface BuildingSurface {
    offset: Position
    center?: Position
    halfWidth?: number
    halfDepth?: number
    height: number
    exits?: Position[]
    joins?: Position[]
    links: number[]
    group?: string
    allowsJoin?: (actor: BuildingActor, neighbor: Position) => boolean
}

export const buildingSurfaceId = (actor: BuildingActor, index: number) =>
    `building:${actor.id}:${index}`

export function buildingSurfaces(actor: BuildingActor): StandingSurface[] {
    const layout = actor.blueprint.standingSurfaces
    if (!layout) return []
    const base = actor.game.world.getTile(actor.position).height
    const transform = ([x, y]: Position): Position => {
        const [dx, dy] = (
            [
                [x, y],
                [-y, x],
                [-x, -y],
                [y, -x],
            ] as Position[]
        )[actor.rotation]!
        return [actor.position[0] + dx, actor.position[1] + dy]
    }
    const id = (index: number) => buildingSurfaceId(actor, index)
    return layout.flatMap((surface, index) => {
        const {
            offset,
            center,
            halfWidth,
            halfDepth,
            height,
            exits,
            joins,
            links,
            group,
            allowsJoin,
        } = surface
        const position = transform(offset)
        const swapAxes = halfDepth !== undefined && actor.rotation % 2 !== 0
        return actor.game.world.hasTile(position)
            ? [
                  {
                      id: id(index),
                      position,
                      center: center && transform(center),
                      halfWidth: swapAxes ? halfDepth : halfWidth,
                      halfDepth: swapAxes ? halfWidth : halfDepth,
                      height: base + height,
                      ground: (exits ?? []).map(transform),
                      links: links.map(id),
                      joins: joins?.map(transform),
                      group: group && `${actor.id}:${group}`,
                      allowsJoin: allowsJoin && ((neighbor) => allowsJoin(actor, neighbor)),
                  },
              ]
            : []
    })
}
