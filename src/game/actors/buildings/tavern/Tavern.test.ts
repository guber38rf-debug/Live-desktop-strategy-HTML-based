import '+game/actors'
import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { HunterHutActor } from '+game/actors/buildings/hunterHut/HunterHutActor'
import { TavernActor } from '+game/actors/buildings/tavern/TavernActor'
import { TavernBlueprint } from '+game/actors/buildings/tavern/TavernBlueprint'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { BuilderProfession } from '+game/professions/BuilderProfession'
import { FarmerProfession } from '+game/professions/FarmerProfession'
import { GuardianProfession } from '+game/professions/GuardianProfession'
import { HunterProfession } from '+game/professions/HunterProfession'
import { InnkeeperProfession } from '+game/professions/InnkeeperProfession'
import { MinerProfession } from '+game/professions/MinerProfession'
import { ProfessionType } from '+game/professions/types'
import {
    REAL_MS_PER_GAME_DAY,
    TAVERN_CARRY_LIMIT,
    TAVERN_PRODUCTION_INTERVAL_MS,
    TAVERN_RESOURCE_RESERVE,
} from '+game/time'
import { ActorType } from '+game/types'
import { Tile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { expect, test } from 'bun:test'

function createWorld(width = 64, height = 64) {
    return new World(
        Array.from({ length: height }, () =>
            Array.from({ length: width }, () => new Tile()),
        ),
    )
}

function createGame() {
    const player = new HumanPlayer()
    const game = new Game(createWorld(), [player])
    const hall = game.spawnActor(GuildhallActor, player, [28, 18])!
    hall.traits = []
    const fishHut = game.spawnActor(FishingHutActor, player, [10, 14])!
    const hunterHut = game.spawnActor(HunterHutActor, player, [50, 14])!
    return { game, player, hall, fishHut, hunterHut }
}

function createTavernFixture() {
    const base = createGame()
    const { game, player } = base
    const innkeeper = game.spawnActor(HumanActor, player, [30, 43])!
    const tavern = game.spawnActor(TavernActor, player, [30, 38])!
    expect(tavern).toBeDefined()
    expect(tavern!.getAssignedInnkeeper()).toBe(innkeeper)
    return { ...base, innkeeper, tavern: tavern! }
}

function tickUntil(game: Game, done: () => boolean, limit = 1000) {
    for (let i = 0; i < limit && !done(); i++) game.tick()
    expect(done()).toBe(true)
}

test('registers the tavern blueprint as a construction type', () => {
    expect(TavernBlueprint).toBeDefined()
    expect(String(ActorType.Tavern)).toBe('Tavern')
})

test('assigns an innkeeper automatically, hauls up to 15 per ingredient, and produces morale', () => {
    const { game, player, hall, fishHut, hunterHut, innkeeper, tavern } =
        createTavernFixture()
    hall.vegetableStock = 300
    hall.meatStock = 300
    fishHut.fishStock = 300
    hunterHut.meatStock = 0

    const profession = innkeeper.profession
    expect(profession).toBeInstanceOf(InnkeeperProfession)
    const innkeeperProfession = profession as InnkeeperProfession

    tickUntil(game, () => tavern.moraleStock > 0, 600)
    expect(tavern.moraleStock).toBeGreaterThan(0)

    let sawCargo = false
    for (let i = 0; i < 120; i++) {
        game.tick()
        expect(innkeeperProfession.carriedFish).toBeLessThanOrEqual(
            TAVERN_CARRY_LIMIT,
        )
        expect(innkeeperProfession.carriedMeat).toBeLessThanOrEqual(
            TAVERN_CARRY_LIMIT,
        )
        expect(innkeeperProfession.carriedVegetables).toBeLessThanOrEqual(
            TAVERN_CARRY_LIMIT,
        )
        if (innkeeperProfession.hasCargo()) sawCargo = true

        const stock = game.getFoodStock(player)
        expect(stock.fish).toBeGreaterThanOrEqual(TAVERN_RESOURCE_RESERVE)
        expect(stock.meat).toBeGreaterThanOrEqual(TAVERN_RESOURCE_RESERVE)
        expect(stock.vegetables).toBeGreaterThanOrEqual(TAVERN_RESOURCE_RESERVE)
    }
    expect(sawCargo || tavern.fishStock + tavern.meatStock + tavern.vegetableStock > 0).toBe(true)
})

test('innkeeper respects the 100-unit reserve and max 15 per ingredient per trip', () => {
    const { game, player, hall, fishHut, tavern, innkeeper } = createTavernFixture()
    hall.vegetableStock = 130
    hall.meatStock = 100
    fishHut.fishStock = 105
    const profession = innkeeper.profession as InnkeeperProfession

    const loaded = profession.loadCargo(tavern)
    expect(loaded).toBe(TAVERN_CARRY_LIMIT + 5)
    expect(profession.carriedFish).toBe(5)
    expect(profession.carriedMeat).toBe(0)
    expect(profession.carriedVegetables).toBe(TAVERN_CARRY_LIMIT)
    expect(game.getFoodStock(player)).toEqual({
        fish: 100,
        meat: 100,
        vegetables: 115,
    })

    expect(profession.loadCargo(tavern)).toBe(0)
    expect(profession.carriedFish).toBeLessThanOrEqual(TAVERN_CARRY_LIMIT)
    expect(profession.carriedMeat).toBeLessThanOrEqual(TAVERN_CARRY_LIMIT)
    expect(profession.carriedVegetables).toBeLessThanOrEqual(TAVERN_CARRY_LIMIT)
})

test('withdraws only from the visited storage and still preserves the settlement reserve', () => {
    const { game, player, hall, fishHut, hunterHut, tavern, innkeeper } =
        createTavernFixture()
    hall.vegetableStock = 200
    hall.meatStock = 180
    fishHut.fishStock = 120
    hunterHut.meatStock = 1000
    const profession = innkeeper.profession as InnkeeperProfession

    expect(profession.loadCargo(tavern, fishHut)).toBe(15)
    expect(profession.carriedFish).toBe(15)
    expect(profession.carriedMeat).toBe(0)
    expect(profession.carriedVegetables).toBe(0)
    expect(fishHut.fishStock).toBe(105)
    expect(hall.meatStock).toBe(180)
    expect(hall.vegetableStock).toBe(200)
    expect(hunterHut.meatStock).toBe(1000)

    profession.deliverCargo(tavern)
    expect(tavern.fishStock).toBe(15)

    expect(profession.loadCargo(tavern, hall)).toBe(30)
    expect(profession.carriedFish).toBe(0)
    expect(profession.carriedMeat).toBe(15)
    expect(profession.carriedVegetables).toBe(15)
    expect(hall.meatStock).toBe(165)
    expect(hall.vegetableStock).toBe(185)
    expect(fishHut.fishStock).toBe(105)

    profession.deliverCargo(tavern)
    fishHut.fishStock = 103
    expect(profession.loadCargo(tavern, fishHut)).toBe(3)
    expect(profession.carriedFish).toBe(3)
    expect(game.getFoodStock(player).fish).toBe(100)
})

test('produces one morale per game second and stops when inputs are missing', () => {
    const { tavern, game } = createTavernFixture()
    tavern.fishStock = 3
    tavern.meatStock = 3
    tavern.vegetableStock = 3

    expect(tavern.updateProduction(TAVERN_PRODUCTION_INTERVAL_MS)).toBe(1)
    expect(tavern.moraleStock).toBe(1)
    expect(tavern.fishStock).toBe(2)
    expect(tavern.meatStock).toBe(2)
    expect(tavern.vegetableStock).toBe(2)

    expect(tavern.updateProduction(2 * TAVERN_PRODUCTION_INTERVAL_MS)).toBe(2)
    expect(tavern.moraleStock).toBe(3)
    expect(tavern.fishStock).toBe(0)
    expect(tavern.meatStock).toBe(0)
    expect(tavern.vegetableStock).toBe(0)
    expect(tavern.updateProduction(TAVERN_PRODUCTION_INTERVAL_MS * 5)).toBe(0)
    expect(tavern.moraleStock).toBe(3)
    expect(game.getFoodStock(tavern.player).fish).toBeGreaterThanOrEqual(0)
})

test('restores morale in 10% steps for one gold and one tavern unit without waste', () => {
    const { game, tavern } = createTavernFixture()
    const human = game.spawnActor(HumanActor, tavern.player, [30, 44])!
    const hall = game.actors.find((actor) => actor instanceof GuildhallActor) as GuildhallActor
    hall.goldStock = 10
    tavern.moraleStock = 10

    human.morale = 95
    expect(tavern.restoreMorale(human)).toBe(5)
    expect(human.morale).toBe(100)
    expect(hall.goldStock).toBe(9)
    expect(tavern.moraleStock).toBe(9)

    // A second call at 100% must not charge again.
    expect(tavern.restoreMorale(human)).toBe(0)
    expect(hall.goldStock).toBe(9)
    expect(tavern.moraleStock).toBe(9)

    human.morale = 80
    expect(tavern.restoreMorale(human)).toBe(20)
    expect(human.morale).toBe(100)
    expect(hall.goldStock).toBe(7)
    expect(tavern.moraleStock).toBe(7)

    human.morale = 20
    tavern.moraleStock = 1
    hall.goldStock = 10
    expect(tavern.restoreMorale(human)).toBe(10)
    expect(human.morale).toBe(30)
    expect(hall.goldStock).toBe(9)
    expect(tavern.moraleStock).toBe(0)
})

test('decays individual morale by 10 per day, floors at zero, and persists', () => {
    const { game, hall, fishHut, innkeeper, tavern } = createTavernFixture()
    hall.meatStock = 300
    hall.vegetableStock = 500
    fishHut.fishStock = 500

    expect(innkeeper.morale).toBe(100)
    game.tick(REAL_MS_PER_GAME_DAY)
    expect(innkeeper.morale).toBe(90)
    game.tick(REAL_MS_PER_GAME_DAY * 2)
    expect(innkeeper.morale).toBe(70)

    tavern.fishStock = 24
    tavern.meatStock = 23
    tavern.vegetableStock = 22
    tavern.moraleStock = 21
    tavern.productionElapsedMs = TAVERN_PRODUCTION_INTERVAL_MS / 2
    const savedInnkeeper = innkeeper.profession as InnkeeperProfession
    savedInnkeeper.carriedFish = 4
    savedInnkeeper.carriedMeat = 5
    savedInnkeeper.carriedVegetables = 6

    const loaded = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())))
    const loadedInnkeeper = loaded.getActorById(innkeeper.id) as HumanActor
    const loadedTavern = loaded.getActorById(tavern.id) as TavernActor
    const loadedHall = loaded.getActorById(hall.id) as GuildhallActor
    expect(loadedInnkeeper.morale).toBe(70)
    expect(loadedTavern.fishStock).toBe(24)
    expect(loadedTavern.meatStock).toBe(23)
    expect(loadedTavern.vegetableStock).toBe(22)
    expect(loadedTavern.moraleStock).toBe(21)
    expect(loadedTavern.productionElapsedMs).toBeCloseTo(
        TAVERN_PRODUCTION_INTERVAL_MS / 2,
    )
    const loadedProfession = loadedInnkeeper.profession as InnkeeperProfession
    expect(loadedProfession.carriedFish).toBe(4)
    expect(loadedProfession.carriedMeat).toBe(5)
    expect(loadedProfession.carriedVegetables).toBe(6)
    expect(loadedInnkeeper.profession).toBeInstanceOf(InnkeeperProfession)
    expect(
        (loadedInnkeeper.profession as InnkeeperProfession).tavernId,
    ).toBe(loadedTavern.id)
    expect(loadedTavern.getAssignedInnkeeper()).toBe(loadedInnkeeper)
    expect(loadedHall).toBeDefined()

    loaded.tick(REAL_MS_PER_GAME_DAY * 10)
    expect(loadedInnkeeper.morale).toBe(0)
    loaded.tick(REAL_MS_PER_GAME_DAY)
    expect(loadedInnkeeper.morale).toBe(0)
})

test('visits respect the 25/60 thresholds and priority task protection', () => {
    const { game, player, hall, tavern } = createTavernFixture()
    const visitor = game.spawnActor(HumanActor, player, tavern.getWorkPosition())!
    hall.goldStock = 100
    tavern.moraleStock = 100

    // Above 60%: no visit.
    visitor.morale = 61
    for (let i = 0; i < 5; i++) game.tick()
    expect(visitor.morale).toBe(61)
    expect(hall.goldStock).toBe(100)
    expect(tavern.moraleStock).toBe(100)

    // 25–60%: idle/unemployed resident may visit.
    visitor.morale = 60
    tickUntil(game, () => visitor.morale === 100, 100)
    expect(hall.goldStock).toBe(96)
    expect(tavern.moraleStock).toBe(96)

    // Extra ticks at full morale do not double-charge.
    for (let i = 0; i < 5; i++) game.tick()
    expect(hall.goldStock).toBe(96)
    expect(tavern.moraleStock).toBe(96)

    // An employed worker in 25–60% range does not abandon work for a visit.
    visitor.morale = 40
    visitor.setProfession(new FarmerProfession(game, visitor))
    for (let i = 0; i < 5; i++) game.tick()
    expect(visitor.morale).toBe(40)
    expect(hall.goldStock).toBe(96)
    expect(tavern.moraleStock).toBe(96)

    // Below 25% is a priority visit and preempts ordinary work.
    visitor.morale = 24
    visitor.position = [...tavern.getWorkPosition()]
    tickUntil(game, () => visitor.morale === 100, 20)
    expect(visitor.morale).toBe(100)
    expect(hall.goldStock).toBe(88)
    expect(tavern.moraleStock).toBe(88)

    // Protected construction, mining, defense and combat tasks are not interrupted.
    const protectedCases: Array<() => void> = [
        () => visitor.setProfession(new BuilderProfession(game, visitor)),
        () => visitor.setProfession(new MinerProfession(game, visitor)),
        () => visitor.setProfession(new GuardianProfession(game, visitor)),
        () => visitor.setProfession(new HunterProfession(game, visitor)),
    ]
    for (const setup of protectedCases) {
        visitor.morale = 24
        visitor.position = [...tavern.getWorkPosition()]
        setup()
        for (let i = 0; i < 5; i++) game.tick()
        expect(visitor.morale).toBe(24)
    }
    visitor.clearProfession()
    expect(visitor.profession).toBeUndefined()

    // No gold or no tavern morale blocks the visit.
    {
        visitor.morale = 20
        visitor.position = [...tavern.getWorkPosition()]
        hall.goldStock = 0
        tavern.moraleStock = 50
        for (let i = 0; i < 3; i++) game.tick()
        expect(visitor.morale).toBe(20)

        hall.goldStock = 50
        tavern.moraleStock = 0
        for (let i = 0; i < 3; i++) game.tick()
        expect(visitor.morale).toBe(20)
    }
})

test('completes the full cycle from hauling through production to a resident visit', () => {
    const { game, player, hall, fishHut, hunterHut, tavern } =
        createTavernFixture()
    hall.goldStock = 20
    hall.meatStock = 200
    hall.vegetableStock = 200
    fishHut.fishStock = 200
    hunterHut.meatStock = 0

    tickUntil(game, () => tavern.moraleStock >= 8, 1000)
    expect(tavern.fishStock + tavern.meatStock + tavern.vegetableStock).toBeLessThan(
        45,
    )
    const visitor = game.spawnActor(
        HumanActor,
        player,
        [...tavern.getWorkPosition()],
    )!

    // Stop further production so the exact visit cost is observable.
    tavern.fishStock = 0
    tavern.meatStock = 0
    tavern.vegetableStock = 0
    tavern.productionElapsedMs = 0
    const moraleBefore = tavern.moraleStock
    const goldBefore = hall.goldStock
    visitor.morale = 20
    game.tick()

    expect(visitor.morale).toBe(100)
    expect(hall.goldStock).toBe(goldBefore - 8)
    expect(tavern.moraleStock).toBe(moraleBefore - 8)
})

test('reassigns a free resident when the innkeeper dies and survives save/load', () => {
    const { game, player, tavern, innkeeper } = createTavernFixture()
    const replacement = game.spawnActor(HumanActor, player, [32, 43])!
    expect(replacement.profession).toBeUndefined()

    innkeeper.hp = 0
    innkeeper.death()
    expect(game.getActorById(innkeeper.id)).toBeUndefined()
    expect(tavern.getAssignedInnkeeper()).toBe(replacement)
    expect(replacement.profession?.type).toBe(ProfessionType.Innkeeper)

    const loaded = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())))
    const loadedTavern = loaded.getActorById(tavern.id) as TavernActor
    const loadedReplacement = loaded.getActorById(replacement.id) as HumanActor
    expect(loadedTavern.getAssignedInnkeeper()).toBe(loadedReplacement)
    expect(loadedReplacement.profession).toBeInstanceOf(InnkeeperProfession)
})
