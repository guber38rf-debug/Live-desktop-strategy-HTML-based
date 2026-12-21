import { type BuildingActor } from '+game/core/BuildingActor'
import { MAX_STEP_HEIGHT } from '+game/core/StandingSurfaces'
import { ActorType, type Position } from '+game/types'

import { stoneWallCopingTop } from '../walls/wallLinkModels'

export const towerFaces = [
    { normal: [0, -1], angle: Math.PI },
    { normal: [1, 0], angle: Math.PI / 2 },
    { normal: [0, 1], angle: 0 },
    { normal: [-1, 0], angle: -Math.PI / 2 },
] as const
function createDoorSlots(size: 4 | 6) {
    const min = -size / 2
    const max = size / 2 - 1
    const lanes = Array.from({ length: size / 2 }, (_, index) => [
        -1 - index,
        index,
    ]).flat()
    return towerFaces.flatMap(({ normal: [dx, dz], angle }, face) =>
        lanes.map((lane) => {
            const tile: Position = dx
                ? [dx < 0 ? min : max, lane]
                : [lane, dz < 0 ? min : max]
            const outside: Position = [tile[0] + dx, tile[1] + dz]
            return { face, angle, tile, outside }
        }),
    )
}

const standardDoorSlots = createDoorSlots(4)
const largeDoorSlots = createDoorSlots(6)
export const towerDoorSlots = (size: number) =>
    size === 6 ? largeDoorSlots : standardDoorSlots

export type TowerEntrance = {
    slot: number
    neighbor: Position
    rise: number
    type: ActorType
}

const approachTypes = new Set([
    ActorType.StoneGallery,
    ActorType.Gallery,
    ActorType.GalleryStairs,
    ActorType.StoneGalleryStairs,
    ActorType.TimberSpiralStairs,
    ActorType.TimberGate,
    ActorType.StoneGate,
])

const layouts = new WeakMap<
    BuildingActor,
    { revision: number; rotation: number; entrances: TowerEntrance[] }
>()

function worldPosition(actor: BuildingActor, [x, z]: Position): Position {
    const rotated: Position[] = [
        [x, z],
        [-z, x],
        [-x, -z],
        [z, -x],
    ]
    const [dx, dz] = rotated[actor.rotation]!
    return [actor.position[0] + dx, actor.position[1] + dz]
}

function buildingAt(actor: BuildingActor, position: Position) {
    const id = actor.game.world.hasTile(position)?.buildingId
    return id ? actor.game.getActorById(id) : undefined
}

export function towerEntrances(actor: BuildingActor) {
    const {
        world,
        pf: { surfaces },
    } = actor.game
    const { revision } = surfaces
    const cached = layouts.get(actor)
    if (cached?.revision === revision && cached.rotation === actor.rotation)
        return cached.entrances

    const floor = world.getTile(actor.position).height + stoneWallCopingTop
    const chosen = new Map<number, TowerEntrance>()
    for (const [slot, { face, tile, outside }] of towerDoorSlots(
        actor.getSize()[0],
    ).entries()) {
        const neighbor = worldPosition(actor, outside)
        const building = buildingAt(actor, neighbor)
        if (
            !building ||
            building.player !== actor.player ||
            !approachTypes.has(building.type)
        )
            continue
        if (chosen.has(face)) continue

        const doorway = worldPosition(actor, tile)
        for (const surface of surfaces.approachesFrom(neighbor, doorway)) {
            const rise = surface.height - floor
            if (Math.abs(rise) > MAX_STEP_HEIGHT) continue
            chosen.set(face, { slot, neighbor, rise, type: building.type })
            break
        }
    }
    const entrances = [...chosen.values()]
    layouts.set(actor, { revision, rotation: actor.rotation, entrances })
    return entrances
}
