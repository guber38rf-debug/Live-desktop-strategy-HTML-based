import { config } from '+config'
import '+game/actors'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { toStep } from '+game/core/StandingSurfaces'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { type Position } from '+game/types'
import { MeadowTile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { expect, test } from 'bun:test'
import { Box3, PerspectiveCamera, Raycaster, Vector3 } from 'three'

import {
    GalleryActor,
    GalleryStairsActor,
    StoneGalleryActor,
    StoneGalleryStairsActor,
    TimberSpiralStairsActor,
} from '../gallery/GalleryActor'
import { StoneGateActor } from '../stoneGate/StoneGateActor'
import { StoneWallActor } from '../stoneWall/StoneWallActor'
import { stoneWallCrownTop } from '../stoneWall/stoneWallParapet'
import { TimberGateActor } from '../timberGate/TimberGateActor'
import {
    LargeStoneTowerActor,
    StoneTowerActor,
    StoneTowerRenderer,
} from './StoneTowerActor'
import { towerEntrances } from './towerEntrances'

function fixture(rotation = 0, Tower = StoneTowerActor) {
    const player = new HumanPlayer()
    const world = new World(
        Array.from({ length: 24 }, () =>
            Array.from({ length: 24 }, () => new MeadowTile()),
        ),
    )
    const game = new Game(world, [player])
    const anchor: Position = [12, 12]
    const tower = game.spawnActor(Tower, player, anchor, rotation)!
    expect(tower).toBeDefined()
    return { player, world, game, tower, anchor }
}

test('joins opposing walks through the tower and reaches the roof by the interior stairs', async () => {
    const { game, player, tower } = fixture()
    const left = game.spawnActor(StoneGalleryActor, player, [9, 11])!
    const right = game.spawnActor(StoneGalleryActor, player, [14, 11])!
    const west = `building:${left.id}:0`
    const east = `building:${right.id}:0`
    const crown = [...game.pf.surfaces.all()].find(
        ({ group }) => group === `${tower.id}:roof`,
    )!
    const surface = (id: string) => toStep(game.pf.surfaces.get(id)!)
    expect(towerEntrances(tower)).toHaveLength(2)
    const crossing = await game.pf.findMovementPath(surface(west), surface(east))
    expect(crossing?.at(-1)).toEqual(surface(east))
    expect(
        crossing
            ?.slice(0, -1)
            .every((step) => step.surface?.startsWith(`building:${tower.id}:`)),
    ).toBe(true)
    const climb = await game.pf.findMovementPath(surface(west), toStep(crown))
    expect(climb?.at(-1)).toEqual(toStep(crown))
    expect(
        climb?.filter((step) => game.pf.surfaces.get(step.surface!)?.center),
    ).toHaveLength(15)

    const restored = Game.fromJSON(game.toJSON())
    expect(restored.getActorById(tower.id)).toBeInstanceOf(StoneTowerActor)
    expect(await restored.pf.findMovementPath(surface(east), toStep(crown))).toBeDefined()
    expect(
        await restored.pf.findMovementPath({ x: 8, y: 12 }, toStep(crown)),
    ).toBeUndefined()
})

test.each([0, 1, 2, 3])(
    'the large tower has a usable 6×6 layout at rotation %i',
    async (rotation) => {
        const { game, player, tower, world } = fixture(rotation, LargeStoneTowerActor)
        const footprint = world.tiles.flatMap((row, z) =>
            row.flatMap((tile, x) =>
                tile.buildingId === tower.id ? [[x, z] as Position] : [],
            ),
        )
        expect(footprint).toHaveLength(36)
        expect(new Set(footprint.map(([x]) => x)).size).toBe(6)
        expect(new Set(footprint.map(([, z]) => z)).size).toBe(6)
        const height = stoneWallCrownTop * 2 + 0.75
        expect(tower.blueprint.height).toBeCloseTo(height)

        const { model, promise } = tower.blueprint.getPlaceholder()
        await promise
        expect(new Box3().setFromObject(model).max.y).toBeCloseTo(
            height * config.renderer.tileSize,
        )
        const ts = config.renderer.tileSize
        const roofModelHeight = tower.blueprint.standingSurfaces.find(
            ({ group }) => group === 'roof',
        )!.height
        const ray = new Raycaster(new Vector3(ts, 2, 0), new Vector3(0, -1, 0))
        expect(ray.intersectObject(model)[0]?.point.y).toBeCloseTo(roofModelHeight * ts)

        const left = Math.min(...footprint.map(([x]) => x))
        const right = left + 5
        const west = game.spawnActor(StoneGalleryActor, player, [left - 1, 11])!
        const east = game.spawnActor(StoneGalleryActor, player, [right + 1, 11])!
        const { surfaces } = game.pf
        const start = toStep(surfaces.get(`building:${west.id}:0`)!)
        const end = toStep(surfaces.get(`building:${east.id}:0`)!)
        const roof = [...surfaces.all()].filter(
            ({ group }) => group === `${tower.id}:roof`,
        )
        expect(roof).toHaveLength(32)
        expect(roof[0]?.id).toBe(`building:${tower.id}:47`)
        expect(towerEntrances(tower)).toHaveLength(2)
        expect((await game.pf.findMovementPath(start, end))?.at(-1)).toEqual(end)
        const expandedDeck = toStep(roof.at(-1)!)
        const climb = await game.pf.findMovementPath(start, expandedDeck)
        expect(
            climb?.filter(({ surface }) => surface && surfaces.get(surface)?.center),
        ).toHaveLength(27)
        expect(climb?.at(-1)).toEqual(expandedDeck)

        const unit = game.spawnActor(HumanActor, player, [7, 7])!
        unit.position = roof[0]!.position
        unit.surface = roof[0]!.id
        const loaded = Game.fromJSON(game.toJSON())
        expect(loaded.getActorById(tower.id)).toBeInstanceOf(LargeStoneTowerActor)
        expect((loaded.getActorById(unit.id) as HumanActor).standingPosition).toEqual(
            toStep(roof[0]!),
        )
        expect((await loaded.pf.findMovementPath(toStep(roof[0]!), end))?.at(-1)).toEqual(
            end,
        )
    },
)

test('opens the masonry beside a gallery and leaves it closed beside a protective wall', async () => {
    const { game, player, tower } = fixture()
    const renderer = new StoneTowerRenderer(game, player)
    renderer.init()
    await tower.blueprint.buildingModel.ready
    const ts = config.renderer.tileSize
    const camera = new PerspectiveCamera()
    const clock = { elapsedTime: 0, deltaTime: 0 }
    const ray = new Raycaster(
        new Vector3(8.7 * ts, 4.7 * ts, 11 * ts),
        new Vector3(1, 0, 0),
    )
    const hit = () => {
        renderer.render(clock, camera)
        renderer.group.updateMatrixWorld(true)
        return ray.intersectObjects(renderer.getSolidMeshes(), false)[0]?.point.x
    }
    const closed = hit()
    expect(closed).toBeCloseTo(9.5 * ts)
    const wall = game.spawnActor(StoneWallActor, player, [9, 11])!
    expect(towerEntrances(tower)).toEqual([])
    expect(hit()).toBeCloseTo(closed!)
    game.removeActor(wall)

    const gallery = game.spawnActor(StoneGalleryActor, player, [9, 11])!
    expect(towerEntrances(tower)).toHaveLength(1)
    expect(hit()).toBeGreaterThan(closed! + ts)
    game.removeActor(gallery)
    expect(towerEntrances(tower)).toEqual([])
    expect(hit()).toBeCloseTo(closed!)
    renderer.destroy()
})

test.each([
    ['timber gallery', GalleryActor, [9, 11], 0],
    ['timber stairs', GalleryStairsActor, [9, 13], 0],
    ['stone stairs', StoneGalleryStairsActor, [9, 13], 0],
    ['timber spiral stairs', TimberSpiralStairsActor, [8, 11], 2],
    ['timber gate', TimberGateActor, [8, 11], 0],
    ['stone gate', StoneGateActor, [8, 12], 0],
] satisfies [string, typeof GalleryActor, Position, number][])(
    'opens a tower doorway at the raised approach from %s',
    async (_name, Actor, position, rotation) => {
        const { game, player, tower } = fixture()
        const approach = game.spawnActor(Actor, player, position, rotation)!
        const { surfaces } = game.pf
        const crown = [...surfaces.all()].find(
            ({ group }) => group === `${tower.id}:roof`,
        )!
        const entry = towerEntrances(tower)
        expect(entry.map(({ neighbor }) => neighbor)).toEqual([[9, 11]])
        const deck = [...surfaces.all()].find(
            (surface) =>
                surface.id.startsWith(`building:${approach.id}:`) &&
                [...surfaces.joinedSurfaces(surface)].some(({ id }) =>
                    id.startsWith(`building:${tower.id}:`),
                ),
        )!
        expect(deck.position).toEqual([9, 11])
        const doorway = [...surfaces.joinedSurfaces(deck)].find(({ id }) =>
            id.startsWith(`building:${tower.id}:`),
        )!
        expect(entry[0]?.rise).toBeCloseTo(deck.height - doorway.height)
        expect(
            (await game.pf.findMovementPath(toStep(deck), toStep(crown)))?.at(-1),
        ).toEqual(toStep(crown))
        if (
            deck.ground.length ||
            Actor === GalleryStairsActor ||
            Actor === StoneGalleryStairsActor ||
            Actor === TimberSpiralStairsActor
        ) {
            const ground = [...surfaces.all()].find(
                ({ id, ground }) =>
                    id.startsWith(`building:${approach.id}:`) && ground.length > 0,
            )!.ground[0]!
            const path = await game.pf.findMovementPath(
                { x: ground[0], y: ground[1] },
                toStep(crown),
            )
            expect(path).toContainEqual(toStep(deck))
            expect(path?.at(-1)).toEqual(toStep(crown))
        }
    },
)

test('stairs against the tower only open a doorway at the top landing', () => {
    const { game, player, tower } = fixture()
    game.spawnActor(StoneGalleryStairsActor, player, [9, 9])!
    expect(towerEntrances(tower)).toEqual([])
})

test.each([0, 1, 2, 3])(
    'claims a full 4×4 footprint and rotates the tower at %i',
    (rotation) => {
        const { game, world, tower, anchor, player } = fixture(rotation)
        const footprint = new Set(
            [...game.pf.surfaces.all()].map(({ position }) => position.join(',')),
        )
        expect(footprint.size).toBe(16)
        for (const key of footprint) {
            const [x, z] = key.split(',').map(Number)
            expect(world.getTile([x!, z!]).buildingId).toBe(tower.id)
        }
        const [x, z] = anchor
        const westmost = Math.min(
            ...[...footprint].map((key) => Number(key.split(',')[0])),
        )
        const neighbor = game.spawnActor(StoneGalleryActor, player, [westmost - 1, z])!
        expect(towerEntrances(tower).map(({ neighbor }) => neighbor)).toEqual([
            neighbor.position,
        ])
        expect(footprint.has(`${x},${z}`)).toBe(true)
    },
)

test('a saved unit on a former wall walkway returns to walkable ground', () => {
    const { game, player } = fixture()
    const wall = game.spawnActor(StoneWallActor, player, [9, 11])!
    const unit = game.spawnActor(HumanActor, player, [8, 11])!
    unit.position = wall.position
    unit.surface = `building:${wall.id}:0`

    const loaded = Game.fromJSON(game.toJSON())
    const restored = loaded.getActorById(unit.id) as HumanActor
    expect(restored.surface).toBeUndefined()
    expect(loaded.pf.canStandOnGround(restored.position)).toBe(true)
})
