import '+game/actors'
import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { TimberGateActor } from '+game/actors/buildings/timberGate/TimberGateActor'
import {
    TRADE_RATES,
    TRADER_CAPACITY,
    TraderActor,
    findHallRoute,
    getTraderEdgePositions,
} from '+game/actors/buildings/guildhall/TraderActor'
import { SettlementAI } from '+game/ai/SettlementAI'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { type Position } from '+game/types'
import { Tile, WallTile, WaterTile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { expect, test } from 'bun:test'

function fixture(width = 64, height = 48) {
    const player = new HumanPlayer()
    const tiles = Array.from({ length: height }, () =>
        Array.from({ length: width }, () => new Tile()),
    )
    const game = new Game(new World(tiles), [player])
    const hall = game.spawnActor(GuildhallActor, player, [32, 24])!
    hall.traits = []
    return { game, player, hall }
}

function tickTrader(game: Game, trader: TraderActor, limit = 2000) {
    const visited: Position[] = []
    for (let i = 0; i < limit; i++) {
        if (!game.actors.includes(trader)) break
        game.tick()
        visited.push([...trader.position] as Position)
    }
    expect(game.actors.includes(trader)).toBe(false)
    return visited
}

test('defines eight distinct in-bounds map-edge candidates', () => {
    const positions = getTraderEdgePositions(64, 48)
    expect(positions).toHaveLength(8)
    expect(new Set(positions.map((position) => position.join(','))).size).toBe(8)
    for (const [x, y] of positions) {
        expect(x).toBeGreaterThanOrEqual(0)
        expect(x).toBeLessThan(64)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y).toBeLessThan(48)
    }
})

test('spawns from the first edge with a round trip and skips blocked or isolated edges', () => {
    const { game, player, hall } = fixture()
    hall.meatStock = 10
    const edges = getTraderEdgePositions(64, 48)
    const blocked = edges[0]!
    const isolated = edges[1]!
    const expectedSpawn = edges[2]!

    game.world.setTile(blocked, new WaterTile())
    game.world.setMultipleTiles((set) => {
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (!dx && !dy) continue
                set([isolated[0] + dx, isolated[1] + dy], new WallTile())
            }
        }
    })

    const ai = new SettlementAI(game, player)
    try {
        ;(ai as unknown as { updateSettlement(): void }).updateSettlement()
        const traders = game.actors.filter(
            (actor): actor is TraderActor => actor instanceof TraderActor,
        )
        expect(traders).toHaveLength(1)
        const trader = traders[0]!
        expect(trader.position).toEqual(expectedSpawn)
        expect(trader.spawnPosition).toEqual(expectedSpawn)
        expect(trader.exitPosition).toEqual(expectedSpawn)
        expect(trader.targetHall).toBe(hall)
        expect(findHallRoute(game, hall, expectedSpawn)?.target).toBeDefined()
        expect(
            game.pf.findRoute(expectedSpawn, [
                { target: 'spawn', positions: [expectedSpawn] },
            ]),
        ).toBeDefined()
    } finally {
        ai.destroy()
    }
})

test('withdraws resources, credits per-unit gold, caps at capacity, and returns to spawn', () => {
    const { game, player, hall } = fixture()
    const firstHut = game.spawnActor(FishingHutActor, player, [8, 8])!
    const secondHut = game.spawnActor(FishingHutActor, player, [52, 8])!
    hall.meatStock = 10
    hall.vegetableStock = 10
    firstHut.fishStock = 20
    secondHut.fishStock = 30

    const spawn: Position = [3, 44]
    const trader = game.spawnActor(TraderActor, player, spawn)!
    trader.targetHall = hall

    const visited = tickTrader(game, trader)
    expect(visited.length).toBeGreaterThan(0)
    expect(trader.position).toEqual(spawn)
    expect(trader.spawnPosition).toEqual(spawn)
    expect(trader.exitPosition).toEqual(spawn)

    // Buy only complete price bundles, in meat -> vegetables -> fish order.
    expect(trader.carried).toEqual({ meat: 10, vegetables: 10, fish: 30, stone: 0 })
    expect(
        Object.values(trader.carried).reduce((sum, amount) => sum + amount, 0),
    ).toBe(TRADER_CAPACITY)
    expect(TRADER_CAPACITY).toBe(50)
    expect(hall.meatStock).toBe(0)
    expect(hall.vegetableStock).toBe(0)
    expect(firstHut.fishStock).toBe(0)
    expect(secondHut.fishStock).toBe(20)
    expect(hall.goldStock).toBe(
        10 / TRADE_RATES.meat +
        10 / TRADE_RATES.vegetables +
        30 / TRADE_RATES.fish,
    )

    const save = JSON.parse(JSON.stringify(game.toJSON()))
    const loaded = Game.fromJSON(save)
    const loadedHall = loaded.getActorById(hall.id) as GuildhallActor
    expect(loadedHall.goldStock).toBe(hall.goldStock)
})

test('spawns four traders when one resource reaches 500', () => {
    const { game, player, hall } = fixture()
    hall.vegetableStock = 500
    const ai = new SettlementAI(game, player)
    try {
        ;(ai as unknown as { updateSettlement(): void }).updateSettlement()
        const traders = game.actors.filter(
            (actor): actor is TraderActor => actor instanceof TraderActor,
        )
        expect(traders).toHaveLength(4)
        expect(new Set(traders.map((trader) => trader.spawnPosition.join(','))).size).toBe(4)
        expect(traders.every((trader) => trader.targetHall === hall)).toBe(true)
    } finally {
        ai.destroy()
    }
})

test('trades stone only above the 100-unit reserve, at 50 stone per gold', () => {
    const { game, player, hall } = fixture()
    hall.meatStock = 0
    hall.vegetableStock = 0
    hall.stoneStock = 151

    const spawn: Position = [3, 44]
    const trader = game.spawnActor(TraderActor, player, spawn)!
    trader.targetHall = hall
    tickTrader(game, trader)

    expect(trader.carried.stone).toBe(50)
    expect(hall.stoneStock).toBe(101)
    expect(hall.goldStock).toBe(1)
})

test('walks around walls and water on both legs without stepping on blocked tiles', () => {
    const { game, player, hall } = fixture()
    game.world.setMultipleTiles((set) => {
        for (let y = 0; y <= 40; y++) set([20, y], new WallTile())
        for (let y = 42; y < 48; y++) set([20, y], new WaterTile())
    })

    const spawn: Position = [3, 44]
    const trader = game.spawnActor(TraderActor, player, spawn)!
    trader.targetHall = hall
    const visited = tickTrader(game, trader)
    expect(visited.length).toBeGreaterThan(0)
    for (const position of visited) {
        expect(game.world.getTile(position).canWalk).toBe(true)
    }
    expect(visited.some(([x, y]) => x === 20 && y === 41)).toBe(true)
    expect(trader.position).toEqual(spawn)
    expect(hall.goldStock).toBeGreaterThan(0)
})

test('trading waits for a closed gate and resumes through an opened gate', () => {
    const { game, player, hall } = fixture()
    const gate = game.spawnActor(TimberGateActor, player, [20, 40], 1)!
    // A vertical wall line between the edge and the hall, with the gate as the only opening.
    game.world.setMultipleTiles((set) => {
        for (let y = 0; y < 48; y++) {
            if (y >= 39 && y <= 41) continue
            set([20, y], new WallTile())
        }
    })
    expect(gate.setOpen(false)).toBe(true)

    const spawn: Position = [3, 44]
    const trader = game.spawnActor(TraderActor, player, spawn)!
    trader.targetHall = hall
    for (let i = 0; i < 40; i++) game.tick()
    expect(game.actors.includes(trader)).toBe(true)
    expect(hall.goldStock).toBe(0)

    expect(gate.setOpen(true)).toBe(true)
    for (let i = 0; i < 2000 && game.actors.includes(trader); i++) {
        game.tick()
    }
    expect(game.actors.includes(trader)).toBe(false)
    expect(trader.position).toEqual(spawn)
    expect(hall.goldStock).toBeGreaterThan(0)
})

test('repeats the trading cycle with a new trader after the previous one returns', () => {
    const { game, player, hall } = fixture()
    hall.meatStock = 100
    const ai = new SettlementAI(game, player)
    const update = () =>
        (ai as unknown as { updateSettlement(): void }).updateSettlement()
    try {
        update()
        const first = game.actors.find(
            (actor): actor is TraderActor => actor instanceof TraderActor,
        )
        expect(first).toBeDefined()
        const spawn = [...first!.spawnPosition] as Position

        for (let i = 0; i < 2000 && game.actors.includes(first!); i++) {
            game.tick()
        }
        expect(game.actors.includes(first!)).toBe(false)
        expect(first!.position).toEqual(spawn)
        expect(hall.goldStock).toBeGreaterThan(0)

        const goldAfterFirstCycle = hall.goldStock
        update()
        const second = game.actors.find(
            (actor): actor is TraderActor => actor instanceof TraderActor,
        )
        expect(second).toBeDefined()
        expect(second).not.toBe(first)
        for (let i = 0; i < 2000 && game.actors.includes(second!); i++) {
            game.tick()
        }
        expect(game.actors.includes(second!)).toBe(false)
        expect(second!.position).toEqual(spawn)
        expect(hall.goldStock).toBeGreaterThan(goldAfterFirstCycle)
    } finally {
        ai.destroy()
    }
})

test('never despawns on a missing path and resumes once a route opens', () => {
    const { game, player, hall } = fixture()
    game.world.setMultipleTiles((set) => {
        for (let y = 0; y < 48; y++) set([20, y], new WallTile())
    })

    const spawn: Position = [3, 44]
    const trader = game.spawnActor(TraderActor, player, spawn)!
    trader.targetHall = hall
    for (let i = 0; i < 30; i++) game.tick()
    expect(game.actors.includes(trader)).toBe(true)
    expect(trader.state).toBe('travelingToHall')
    expect(trader.position).toEqual(spawn)
    expect(hall.goldStock).toBe(0)

    game.world.setMultipleTiles((set) => {
        for (let y = 0; y < 48; y++) set([20, y], new Tile())
    })
    for (let i = 0; i < 2000 && game.actors.includes(trader); i++) {
        game.tick()
    }
    expect(game.actors.includes(trader)).toBe(false)
    expect(trader.position).toEqual(spawn)
    expect(hall.goldStock).toBeGreaterThan(0)
})
