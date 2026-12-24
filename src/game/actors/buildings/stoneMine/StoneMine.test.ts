import '+game/actors'
import { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { SettlementAI } from '+game/ai/SettlementAI'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { BuilderProfession } from '+game/professions/BuilderProfession'
import { MinerProfession } from '+game/professions/MinerProfession'
import { ProfessionType } from '+game/professions/types'
import { ActorType, type Position } from '+game/types'
import { RockTile, Tile, WaterTile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { expect, test } from 'bun:test'

import { StoneMineActor } from './StoneMineActor'

function createTiles(width = 44, height = 44) {
    return Array.from({ length: height }, () =>
        Array.from({ length: width }, () => new Tile()),
    )
}

function putRock(tiles: Tile[][], [x, y]: Position, stock = 200) {
    const rock = new RockTile()
    rock.stoneStock = stock
    tiles[y]![x] = rock
    return rock
}

function miningFixture(stock = 200) {
    const tiles = createTiles()
    const rock = putRock(tiles, [22, 16], stock)
    const player = new HumanPlayer()
    const game = new Game(new World(tiles), [player])
    const mine = game.spawnActor(StoneMineActor, player, [16, 16])!
    const worker = game.spawnActor(HumanActor, player, [16, 22])!
    mine.recruitment.equip(worker)
    return { game, player, mine, worker, rock, tiles }
}

function tickUntil(game: Game, done: () => boolean, limit = 500) {
    for (let tick = 0; tick < limit && !done(); tick++) game.tick()
    expect(done()).toBe(true)
}

test('builds a stone mine only next to a suitable rock and on valid ground', () => {
    const farTiles = createTiles()
    const player = new HumanPlayer()
    const farGame = new Game(new World(farTiles), [player])
    const farBuilder = farGame.spawnActor(HumanActor, player, [16, 22])!
    expect(
        farGame.placeConstructionSites(
            farBuilder,
            ActorType.StoneMine,
            [{ position: [16, 16] }],
            0,
        ),
    ).toBe(false)
    expect(
        farGame.spawnActor(StoneMineActor, player, [16, 16]),
    ).toBeUndefined()

    const nearTiles = createTiles()
    putRock(nearTiles, [22, 16])
    const nearGame = new Game(new World(nearTiles), [player])
    const nearBuilder = nearGame.spawnActor(HumanActor, player, [16, 22])!
    expect(
        nearGame.placeConstructionSites(
            nearBuilder,
            ActorType.StoneMine,
            [{ position: [16, 16] }],
            0,
        ),
    ).toBe(true)
    const site = nearGame.findActorsByType(
        ActorType.ConstructionSite,
    )[0] as ConstructionSiteActor
    expect(site.buildingType).toBe(ActorType.StoneMine)

    const wetTiles = createTiles()
    putRock(wetTiles, [22, 16])
    wetTiles[17]![17] = new WaterTile()
    const wetGame = new Game(new World(wetTiles), [player])
    expect(
        wetGame.spawnActor(StoneMineActor, player, [16, 16]),
    ).toBeUndefined()
})

test('assigns one miner per mine, preserves the assignment and mines finite stone', async () => {
    const { game, player, mine, worker, rock } = miningFixture()
    const profession = worker.profession as MinerProfession
    expect(profession).toBeInstanceOf(MinerProfession)
    expect(profession.type).toBe(ProfessionType.Miner)
    expect(profession.mineId).toBe(mine.id)
    expect(mine.getStatus()).toBe('working')

    const second = game.spawnActor(HumanActor, player, [16, 21])!
    expect(mine.canAssignWorker(second)).toBe(false)

    tickUntil(game, () => mine.stoneStock > 0)

    expect(mine.stoneStock).toBe(5)
    expect(mine.getDepositStock()).toBe(rock.stoneStock)
    expect(rock.stoneStock).toBe(195)

    const loaded = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())))
    const loadedMine = loaded.getActorById(mine.id) as StoneMineActor
    const loadedWorker = loaded.getActorById(worker.id) as HumanActor
    expect(loadedMine.stoneStock).toBe(5)
    expect((loadedWorker.profession as MinerProfession).mineId).toBe(mine.id)
})

test('stops when the deposit is depleted and never creates negative stock', () => {
    const { game, mine, rock } = miningFixture(2)

    tickUntil(game, () => mine.getDepositStock() === 0)

    expect(rock.stoneStock).toBe(0)
    expect(mine.stoneStock).toBe(2)
    expect(mine.getStatus()).toBe('depleted')

    for (let i = 0; i < 40; i++) game.tick()
    expect(mine.stoneStock).toBe(2)
    expect(rock.stoneStock).toBe(0)
    expect(mine.mineStone(10)).toBe(0)
    expect(mine.withdrawStone(99)).toBe(2)
    expect(mine.stoneStock).toBe(0)
    expect(mine.withdrawStone(-5)).toBe(0)
    expect(mine.stoneStock).toBe(0)
    expect(mine.collectStone(-5)).toBe(0)
    expect(mine.stoneStock).toBe(0)
})

test('shows waiting for a miner and releases the worker when the mine is destroyed', () => {
    const { game, player, mine, worker } = miningFixture()
    expect(mine.getStatus()).toBe('working')

    game.removeActor(mine)

    expect(worker.profession).toBeUndefined()
    expect(game.getActorById(worker.id)).toBe(worker)

    const emptyMine = game.spawnActor(StoneMineActor, player, [16, 16])!
    expect(emptyMine.getStatus()).toBe('waiting')
})

test('the settlement AI assigns a replacement miner after the assigned one dies', () => {
    const tiles = createTiles()
    putRock(tiles, [22, 16])
    const player = new HumanPlayer()
    const game = new Game(new World(tiles), [player])
    game.spawnActor(GuildhallActor, player, [30, 30])
    const mine = game.spawnActor(StoneMineActor, player, [16, 16])!
    const first = game.spawnActor(HumanActor, player, [16, 22])!
    const second = game.spawnActor(HumanActor, player, [16, 21])!
    mine.recruitment.equip(first)
    const ai = new SettlementAI(game, player)
    const update = () =>
        (ai as unknown as { updateSettlement(): void }).updateSettlement()

    first.hp = 0
    first.death()
    update()

    expect((second.profession as MinerProfession).mineId).toBe(mine.id)
    expect(mine.getAssignedMiner()).toBe(second)
    ai.destroy()
})

test.each([1, 2, 3, 4])(
    'the settlement AI builds only the mine limit for level %i',
    (level) => {
        const tiles = createTiles(64, 64)
        for (const position of [
            [44, 32],
            [20, 32],
            [32, 44],
            [32, 20],
        ] as Position[]) {
            putRock(tiles, position)
        }
        const player = new HumanPlayer()
        const game = new Game(new World(tiles), [player])
        game.settlementLevel = level
        game.spawnActor(GuildhallActor, player, [32, 32])
        const builder = game.spawnActor(HumanActor, player, [32, 25])!
        const builderProfession = new BuilderProfession(game, builder)
        builder.setProfession(builderProfession)
        const ai = new SettlementAI(game, player)
        const update = () =>
            (ai as unknown as { updateSettlement(): void }).updateSettlement()

        const mines = () =>
            game.actors.filter(
                (actor) => actor instanceof StoneMineActor && !actor.isDead(),
            ).length
        const mineSites = () =>
            game.actors.filter(
                (actor): actor is ConstructionSiteActor =>
                    actor instanceof ConstructionSiteActor &&
                    actor.buildingType === ActorType.StoneMine,
            )

        for (let step = 0; step < 20 && mines() < level; step++) {
            update()
            const site = mineSites()[0]
            if (site) site.deliver(builderProfession, site.remainingWood)
        }

        expect(mines()).toBe(level)

        for (let step = 0; step < 5; step++) update()
        expect(mines() + mineSites().length).toBe(level)
        ai.destroy()
    },
)
