import '+game/actors'
import { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { SettlementAI } from '+game/ai/SettlementAI'
import { Game } from '+game/Game'
import { REAL_MS_PER_GAME_DAY } from '+game/time'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { BuilderProfession } from '+game/professions/BuilderProfession'
import { MinerProfession } from '+game/professions/MinerProfession'
import { ProfessionType } from '+game/professions/types'
import { ActorType } from '+game/types'
import { Tile, WaterTile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { expect, test } from 'bun:test'

import { StoneMineActor } from './StoneMineActor'

function createTiles(width = 64, height = 64) {
    return Array.from({ length: height }, () =>
        Array.from({ length: width }, () => new Tile()),
    )
}

function miningFixture() {
    const player = new HumanPlayer()
    const game = new Game(new World(createTiles()), [player])
    const guildhall = game.spawnActor(GuildhallActor, player, [40, 40])!
    const mine = game.spawnActor(StoneMineActor, player, [16, 16])!
    const worker = game.spawnActor(HumanActor, player, [16, 22])!
    mine.recruitment.equip(worker)
    return { game, player, guildhall, mine, worker }
}

function tickUntil(game: Game, done: () => boolean, limit = 4000) {
    for (let tick = 0; tick < limit && !done(); tick++) game.tick()
    expect(done()).toBe(true)
}

test('builds a stone mine on dry ground without nearby rock and rejects water', () => {
    const dryPlayer = new HumanPlayer()
    const dryGame = new Game(new World(createTiles()), [dryPlayer])
    const dryBuilder = dryGame.spawnActor(HumanActor, dryPlayer, [16, 22])!
    expect(
        dryGame.placeConstructionSites(
            dryBuilder,
            ActorType.StoneMine,
            [{ position: [16, 16] }],
            0,
        ),
    ).toBe(true)
    const site = dryGame.findActorsByType(
        ActorType.ConstructionSite,
    )[0] as ConstructionSiteActor
    expect(site.buildingType).toBe(ActorType.StoneMine)

    const directPlayer = new HumanPlayer()
    const directGame = new Game(new World(createTiles()), [directPlayer])
    expect(
        directGame.spawnActor(StoneMineActor, directPlayer, [16, 16]),
    ).toBeDefined()

    const wetTiles = createTiles()
    wetTiles[17]![17] = new WaterTile()
    const wetPlayer = new HumanPlayer()
    const wetGame = new Game(new World(wetTiles), [wetPlayer])
    expect(
        wetGame.spawnActor(StoneMineActor, wetPlayer, [16, 16]),
    ).toBeUndefined()
})

test('mines 20 stone per 40 game minutes and delivers it to the guildhall', () => {
    const { game, player, guildhall, mine, worker } = miningFixture()
    const profession = worker.profession as MinerProfession
    expect(profession).toBeInstanceOf(MinerProfession)
    expect(profession.type).toBe(ProfessionType.Miner)
    expect(profession.mineId).toBe(mine.id)
    expect(mine.stoneStock).toBe(500)
    expect(mine.getStatus()).toBe('working')

    const second = game.spawnActor(HumanActor, player, [16, 21])!
    expect(mine.canAssignWorker(second)).toBe(false)

    for (let i = 0; i < 100; i++) game.tick()
    expect(mine.stoneStock).toBe(500)
    expect(guildhall.stoneStock).toBe(0)

    tickUntil(game, () => guildhall.stoneStock === 20)
    expect(mine.stoneStock).toBe(480)
    expect(profession.carriedStone).toBe(0)

    const loaded = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())))
    const loadedMine = loaded.getActorById(mine.id) as StoneMineActor
    const loadedHall = loaded.getActorById(guildhall.id) as GuildhallActor
    const loadedWorker = loaded.getActorById(worker.id) as HumanActor
    expect(loadedMine.stoneStock).toBe(480)
    expect(loadedHall.stoneStock).toBe(20)
    expect((loadedWorker.profession as MinerProfession).mineId).toBe(mine.id)
})

test('saves miner cargo and partial mining progress', () => {
    const { game, mine, worker } = miningFixture()
    const profession = worker.profession as MinerProfession
    for (let i = 0; i < 200; i++) game.tick()
    const savedMiningMs = (
        profession.toJSON() as ReturnType<MinerProfession['toJSON']> & {
            miningElapsedMs: number
        }
    ).miningElapsedMs
    expect(savedMiningMs).toBeGreaterThan(0)

    const loaded = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())))
    const loadedWorker = loaded.getActorById(worker.id) as HumanActor
    const loadedProfession = loadedWorker.profession as MinerProfession
    expect(loadedProfession.mineId).toBe(mine.id)
    expect(loadedProfession.carriedStone).toBe(0)
    expect(
        (loadedProfession.toJSON() as { miningElapsedMs: number }).miningElapsedMs,
    ).toBe(savedMiningMs)
})

test('restores the mine reserve to 500 after one in-game day and saves its timer', () => {
    const { game, mine } = miningFixture()
    expect(mine.mineStone(120)).toBe(120)
    expect(mine.stoneStock).toBe(380)
    game.tick(REAL_MS_PER_GAME_DAY - 1)
    expect(mine.stoneStock).toBe(380)
    game.tick(1)
    expect(mine.stoneStock).toBe(500)

    mine.mineStone(25)
    game.tick(REAL_MS_PER_GAME_DAY / 2)
    const loaded = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())))
    const loadedMine = loaded.getActorById(mine.id) as StoneMineActor
    expect(loadedMine.stoneStock).toBe(475)
    loaded.tick(REAL_MS_PER_GAME_DAY / 2)
    expect(loadedMine.stoneStock).toBe(500)
})

test('the settlement AI assigns a replacement miner after the assigned one dies', () => {
    const player = new HumanPlayer()
    const game = new Game(new World(createTiles()), [player])
    game.spawnActor(GuildhallActor, player, [40, 40])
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
        const player = new HumanPlayer()
        const game = new Game(new World(createTiles()), [player])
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
