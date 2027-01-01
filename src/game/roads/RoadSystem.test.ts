import { expect, mock, test } from 'bun:test'
import { BoxGeometry, Group, Mesh } from 'three'

// The shared setup returns empty models and happy-dom has no 2D canvas, which
// stops '+game/actors' from loading. Give both enough substance for this file.
const context: any = new Proxy({}, { get: () => () => context, set: () => true })
HTMLCanvasElement.prototype.getContext = (() => context) as any
const threeHelpers = await import('../../helpers/three')
mock.module('../../helpers/three', () => ({
    ...threeHelpers,
    loadGLTF: async () => {
        const model = new Group()
        model.add(new Mesh(new BoxGeometry(1, 1, 1)))
        for (const name of ['lod1', 'lod2', 'lod3', 'lod_near', 'lod_far', 'lod_very_far']) {
            const level = new Group()
            level.name = name
            level.add(new Mesh(new BoxGeometry(1, 1, 1)))
            model.add(level)
        }
        return model
    },
}))

await import('+game/actors')
const { WalkableActor } = await import('+game/core/WalkableActor')
const { Game } = await import('+game/Game')
const { HumanPlayer } = await import('+game/player/HumanPlayer')
const { ActorType } = await import('+game/types')
const { MeadowTile, Tile, WallTile, WaterTile } = await import('+game/world/Tile')
const { World } = await import('+game/world/World')
const { ROAD_TRAFFIC_UPDATE_MS } = await import('./RoadSystem')

import type { Position } from '+game/types'
import type { RoadSystem } from './RoadSystem'

type Game = InstanceType<typeof Game>
type HumanPlayer = InstanceType<typeof HumanPlayer>
type WalkableActor = InstanceType<typeof WalkableActor>
type ActorType = (typeof ActorType)[keyof typeof ActorType]

class TestWalker extends WalkableActor {
    constructor(
        game: Game,
        player: HumanPlayer,
        position: Position,
        type: ActorType = ActorType.Human,
    ) {
        super(game, player, position)
        this.type = type
    }
}

function createGame(width = 64, height = 40, seed = 18) {
    const player = new HumanPlayer()
    const tiles = Array.from({ length: height }, () =>
        Array.from({ length: width }, () => {
            const tile = new MeadowTile()
            tile.height = 0
            return tile
        }),
    )
    const world = new World(tiles, [], seed)
    return { game: new Game(world, [player]), player, world }
}

function walkRoute(
    game: Game,
    player: HumanPlayer,
    route: Position[],
    options: { passes?: number; type?: ActorType } = {},
) {
    const { passes = 1, type = ActorType.Human } = options
    const walker = new TestWalker(
        game,
        player,
        [route[0]![0], route[0]![1]],
        type,
    )
    const start = route[0]!
    const path = route
        .slice(1)
        .map(([x, y]) => ({ x, y }))
    for (let pass = 0; pass < passes; pass++) {
        walker.position = [start[0], start[1]]
        walker.surface = undefined
        walker.path = path.map((step) => ({ ...step }))
        while (walker.path.length) walker.move()
        expect([walker.position[0], walker.position[1]]).toEqual(
            route.at(-1)!,
        )
    }
    return walker
}

function horizontalRoute(y: number, from = 6, to = 30): Position[] {
    const route: Position[] = []
    for (let x = from; x <= to; x++) route.push([x, y])
    return route
}

function crossSectionWidth(
    roads: RoadSystem,
    x: number,
    y: number,
    threshold: number,
) {
    let count = 0
    for (let dy = -4; dy <= 4; dy++) {
        if (roads.getWear(x, y + dy) > threshold) count++
    }
    return count
}

test('walking forms a road field and leaves no road actors', () => {
    const { game, player } = createGame()
    const actorsBefore = game.actors.length
    walkRoute(game, player, horizontalRoute(20), { passes: 3 })
    expect(game.actors.length).toBe(actorsBefore)

    // Traffic is buffered until the periodic update, driven by the game loop.
    expect(game.roads.getWear(18, 20)).toBe(0)
    game.tick(ROAD_TRAFFIC_UPDATE_MS)
    expect(game.roads.getWear(18, 20)).toBeGreaterThan(0.15)
    expect(game.roads.getRoadStrength(18, 20)).toBeGreaterThan(0.15)
    expect(game.roads.getWear(18, 28)).toBe(0)
    expect(
        game.roads.textureData.some(
            (value, index) => index % 4 === 0 && value > 0,
        ),
    ).toBe(true)
    expect(game.roads.textureRevision).toBeGreaterThan(0)
})

test('roads grow gradually through visual tiers and widen with use', () => {
    const { game, player } = createGame()
    const route = horizontalRoute(20)
    walkRoute(game, player, route, { passes: 1 })
    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS)
    const lowWear = game.roads.getWear(18, 20)
    const lowWidth = crossSectionWidth(game.roads, 18, 20, 0.22)
    expect(lowWear).toBeGreaterThan(0.02)
    expect(lowWear).toBeLessThan(0.25)
    expect(lowWidth).toBe(0)

    walkRoute(game, player, route, { passes: 5 })
    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS)
    const mediumWear = game.roads.getWear(18, 20)
    const mediumWidth = crossSectionWidth(game.roads, 18, 20, 0.22)
    expect(mediumWear).toBeGreaterThan(lowWear)
    expect(mediumWear).toBeLessThan(0.8)
    expect(mediumWidth).toBeGreaterThanOrEqual(1)

    walkRoute(game, player, route, { passes: 8 })
    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS)
    const highWear = game.roads.getWear(18, 20)
    const highWidth = crossSectionWidth(game.roads, 18, 20, 0.22)
    expect(highWear).toBeGreaterThan(mediumWear)
    expect(highWear).toBeGreaterThan(0.65)
    expect(highWidth).toBeGreaterThan(lowWidth)
})

test('traders and carts contribute more traffic and wheel tracks', () => {
    const { game, player } = createGame(64, 40)
    const humanRoute = horizontalRoute(10)
    const traderRoute = horizontalRoute(28)
    walkRoute(game, player, humanRoute, { passes: 3 })
    walkRoute(game, player, traderRoute, {
        passes: 3,
        type: ActorType.Trader,
    })
    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS)

    const humanWear = game.roads.getWear(18, 10)
    const traderWear = game.roads.getWear(18, 28)
    expect(traderWear).toBeGreaterThan(humanWear * 1.5)
    expect(game.roads.getCart(18, 28)).toBeGreaterThan(0)
    expect(game.roads.getCart(18, 28.55)).toBeGreaterThan(0.1)
    expect(game.roads.getCart(18, 10)).toBe(0)

    const traderWidth = crossSectionWidth(game.roads, 18, 28, 0.22)
    const humanWidth = crossSectionWidth(game.roads, 18, 10, 0.22)
    expect(traderWidth).toBeGreaterThan(humanWidth)

    // Cart traffic leaves two parallel bands rather than one center stripe.
    const centerCart = game.roads.getCart(18, 28)
    expect(game.roads.getCart(18, 28.55)).toBeGreaterThan(centerCart * 1.5)
    expect(game.roads.getCart(18, 27.45)).toBeGreaterThan(centerCart * 1.5)
})

test('unused roads slowly fade back to grass', () => {
    const { game, player } = createGame()
    walkRoute(game, player, horizontalRoute(20), { passes: 20 })
    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS)
    const before = game.roads.getWear(18, 20)
    expect(before).toBeGreaterThan(0.8)

    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS * 200)
    const halfway = game.roads.getWear(18, 20)
    expect(halfway).toBeGreaterThan(0)
    expect(halfway).toBeLessThan(before)

    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS * 2000)
    expect(game.roads.getWear(18, 20)).toBe(0)
    expect(game.roads.getRoadStrength(18, 20)).toBe(0)
    expect(game.roads.textureRevision).toBeGreaterThan(0)
})

test('roads avoid obstacles and are cleared when terrain becomes impassable', () => {
    const { game, player, world } = createGame(48, 36)
    // A water barrier forces the route around the south end.
    for (let y = 0; y < 24; y++) {
        world.setTile([22, y], Object.assign(new WaterTile(), { height: 0 }))
    }
    const route: Position[] = []
    for (let x = 8; x <= 18; x++) route.push([x, 12])
    for (let y = 13; y <= 26; y++) route.push([18, y])
    for (let x = 19; x <= 28; x++) route.push([x, 26])
    walkRoute(game, player, route, { passes: 4 })
    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS)

    expect(game.roads.getWear(18, 12)).toBeGreaterThan(0.1)
    expect(game.roads.getWear(22, 12)).toBe(0)

    // Attempting to cross water never deposits traffic.
    game.roads.trackMove(ActorType.Human, [21, 12], [22, 12])
    game.roads.trackMove(ActorType.Trader, [22, 12], [23, 12])
    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS)
    expect(game.roads.getWear(22, 12)).toBe(0)

    // Walls and building-owned tiles reject and clear existing road cells.
    world.setTile([15, 12], Object.assign(new WallTile(), { height: 0 }))
    const buildingTile = new MeadowTile()
    buildingTile.height = 0
    buildingTile.buildingId = 'test-building'
    world.setTile([16, 12], buildingTile)
    expect(game.roads.getWear(15, 12)).toBe(0)
    expect(game.roads.getWear(16, 12)).toBe(0)
    expect(game.roads.getWear(14, 12)).toBeGreaterThan(0)

    // Default Tile terrain is also eligible, not just meadow tiles.
    const { game: plainGame, player: plainPlayer } = createGame(32, 24)
    plainGame.world.setTile([10, 10], new Tile())
    walkRoute(plainGame, plainPlayer, [
        [8, 10],
        [9, 10],
        [10, 10],
        [11, 10],
    ])
    plainGame.roads.tick(ROAD_TRAFFIC_UPDATE_MS)
    expect(plainGame.roads.getWear(10, 10)).toBeGreaterThan(0)
})

test('road state persists across save and load without breaking old saves', () => {
    const { game, player } = createGame()
    walkRoute(game, player, horizontalRoute(20), { passes: 6 })
    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS)
    const originalWear = game.roads.getWear(18, 20)
    const originalCart = game.roads.getCart(18, 20)
    expect(originalWear).toBeGreaterThan(0.3)

    const snapshot = JSON.parse(JSON.stringify(game.toJSON()))
    expect(snapshot.roads).toBeDefined()
    const loaded = Game.fromJSON(snapshot)
    expect(loaded.roads.getWear(18, 20)).toBeCloseTo(originalWear, 1)
    expect(loaded.roads.getCart(18, 20)).toBeCloseTo(originalCart, 1)
    expect(loaded.roads.textureData.some((value) => value > 0)).toBe(true)

    const legacy = JSON.parse(JSON.stringify(game.toJSON()))
    delete legacy.roads
    const legacyLoaded = Game.fromJSON(legacy)
    expect(legacyLoaded.roads.getWear(18, 20)).toBe(0)
})

test('traffic is buffered between periodic updates and scales to many walkers', () => {
    const { game, player } = createGame(96, 64)
    walkRoute(game, player, horizontalRoute(32, 10, 80), { passes: 3 })
    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS - 1)
    expect(game.roads.getWear(40, 32)).toBe(0)
    game.roads.tick(1)
    expect(game.roads.getWear(40, 32)).toBeGreaterThan(0.1)

    // Hundreds of short walks accumulate in the same shared grid without
    // adding actors or changing the update cadence.
    const actorsBefore = game.actors.length
    const walkers = Array.from({ length: 300 }, (_, index) => {
        const y = 3 + (index % 58)
        return walkRoute(game, player, horizontalRoute(y, 4, 20), {
            type: index % 10 === 0 ? ActorType.Trader : ActorType.Human,
        })
    })
    expect(walkers.length).toBe(300)
    expect(game.actors.length).toBe(actorsBefore)
    const revisionBefore = game.roads.textureRevision
    game.roads.tick(ROAD_TRAFFIC_UPDATE_MS)
    expect(game.roads.textureRevision).toBeGreaterThan(revisionBefore)
    let textured = 0
    for (let i = 0; i < game.roads.wear.length; i++) {
        if (!Number.isFinite(game.roads.wear[i]!)) {
            textured = -Infinity
            break
        }
        if (game.roads.wear[i]! > 0) textured++
    }
    expect(textured).toBeGreaterThan(100)
})
