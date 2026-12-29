import '+game/actors'
import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { VegetableGardenActor } from '+game/actors/buildings/vegetableGarden/VegetableGardenActor'
import { config } from '+config'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { ResourceType } from '+game/resources'
import {
    FOOD_PORTION_SIZE,
    REAL_MS_PER_GAME_MINUTE,
    STARVATION_DURATION_MS,
} from '+game/time'
import { Tile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { afterEach, expect, mock, spyOn, test } from 'bun:test'

function createTiles(width = 32, height = 32) {
    return Array.from({ length: height }, () =>
        Array.from({ length: width }, () => new Tile()),
    )
}

function nutritionFixture(residentCount = 1) {
    const player = new HumanPlayer()
    const game = new Game(new World(createTiles()), [player])
    const hall = game.spawnActor(GuildhallActor, player, [20, 20])!
    hall.traits = []
    hall.meatStock = 0
    hall.vegetableStock = 0
    Reflect.set(game, 'initialPopulationChecked', true)
    const residents = Array.from({ length: residentCount }, (_, index) =>
        game.spawnActor(HumanActor, player, [10 + index, 28])!,
    )
    return { game, player, hall, residents }
}

function tickDailyMeal(game: Game) {
    game.setTimeOfDay(11 * 60 + 59)
    game.tick(REAL_MS_PER_GAME_MINUTE)
}

function tickFamilyNight(game: Game) {
    game.setTimeOfDay(17 * 60 + 59)
    game.tick(REAL_MS_PER_GAME_MINUTE)
}

function createCouple(game: Game, player: HumanPlayer, offset: number) {
    const man = game.spawnActor(HumanActor, player, [8 + offset, 8])!
    const woman = game.spawnActor(HumanActor, player, [9 + offset, 8])!
    man.gender = 'male'
    woman.gender = 'female'
    man.setSpouse(woman)
    woman.setSpouse(man)
    return { man, woman }
}

afterEach(() => {
    mock.restore()
})

test('eight residents consume exactly forty food units per game day', () => {
    const { game, hall } = nutritionFixture(8)
    hall.vegetableStock = 100

    tickDailyMeal(game)
    expect(hall.vegetableStock).toBe(60)

    game.tick(23 * 60 * REAL_MS_PER_GAME_MINUTE)
    expect(hall.vegetableStock).toBe(60)

    game.tick(REAL_MS_PER_GAME_MINUTE)
    expect(hall.vegetableStock).toBe(20)
})

test('each resident eats one five-unit portion of only one available food kind per day', () => {
    for (const kind of ['meat', 'fish', 'vegetables'] as const) {
        const { game, player, hall, residents } = nutritionFixture()
        const hut = game.spawnActor(FishingHutActor, player, [8, 8])!
        if (kind === 'meat') hall.meatStock = 10
        if (kind === 'fish') hut.fishStock = 10
        if (kind === 'vegetables') hall.vegetableStock = 10

        tickDailyMeal(game)

        const stock =
            kind === 'meat'
                ? hall.meatStock
                : kind === 'fish'
                  ? hut.fishStock
                  : hall.vegetableStock
        expect(FOOD_PORTION_SIZE).toBe(5)
        expect(stock).toBe(5)
        expect(residents[0]!.isStarving).toBe(false)
    }
})

test('randomly chooses one available food kind', () => {
    const { game, player, hall, residents } = nutritionFixture()
    const hut = game.spawnActor(FishingHutActor, player, [8, 8])!
    hall.meatStock = 5
    hut.fishStock = 5
    hall.vegetableStock = 5
    spyOn(Math, 'random').mockReturnValue(0.5)

    tickDailyMeal(game)

    expect(hall.meatStock + hut.fishStock + hall.vegetableStock).toBe(10)
    expect(residents[0]!.isStarving).toBe(false)
})

test('does not withdraw a partial portion or combine food kinds for one meal', () => {
    const { game, player, hall, residents } = nutritionFixture()
    const hut = game.spawnActor(FishingHutActor, player, [8, 8])!
    hall.meatStock = 4
    hut.fishStock = 4
    hall.vegetableStock = 4

    tickDailyMeal(game)

    expect(hall.meatStock).toBe(4)
    expect(hut.fishStock).toBe(4)
    expect(hall.vegetableStock).toBe(4)
    expect(residents[0]!.isStarving).toBe(true)
})

test('a resident waits until the next daily meal if food arrives after the meal time', () => {
    const { game, hall, residents } = nutritionFixture()
    const human = residents[0]!
    tickDailyMeal(game)
    expect(human.isStarving).toBe(true)

    hall.vegetableStock = FOOD_PORTION_SIZE
    game.tick(2 * REAL_MS_PER_GAME_MINUTE)
    expect(human.isStarving).toBe(true)
    expect(hall.vegetableStock).toBe(FOOD_PORTION_SIZE)

    game.tick((24 * 60 - 2) * REAL_MS_PER_GAME_MINUTE)
    expect(human.isStarving).toBe(false)
    expect(hall.vegetableStock).toBe(0)
})

test('a resident dies after twenty-six game hours without food, not after one missed meal', () => {
    const { game, residents } = nutritionFixture()
    const human = residents[0]!
    tickDailyMeal(game)
    expect(human.isStarving).toBe(true)

    game.tick(25 * 60 * REAL_MS_PER_GAME_MINUTE)
    expect(human.starvationMs).toBe(25 * 60 * REAL_MS_PER_GAME_MINUTE)
    expect(human.isDead()).toBe(false)

    game.tick(60 * REAL_MS_PER_GAME_MINUTE + 1)
    expect(human.starvationMs).toBe(STARVATION_DURATION_MS)
    expect(human.hp).toBe(0)
    expect(human.isDead()).toBe(true)
})

test('family reproduction preserves a total reserve of one hundred food units', () => {
    const { game, player, hall } = nutritionFixture(0)
    const first = createCouple(game, player, 0)
    const second = createCouple(game, player, 3)
    hall.meatStock = 50
    hall.vegetableStock = 50
    const hut = game.spawnActor(FishingHutActor, player, [8, 8])!
    hut.fishStock = 50

    tickFamilyNight(game)

    expect(first.woman.pendingChildBirth).toBe(true)
    expect(second.woman.pendingChildBirth).toBe(false)
    expect(game.getFoodStock(player)).toEqual({
        meat: 0,
        fish: 50,
        vegetables: 50,
    })
})

test('family reproduction does not start when total food is below one hundred and fifty', () => {
    const { game, player, hall } = nutritionFixture(0)
    const couple = createCouple(game, player, 0)
    hall.meatStock = 149

    tickFamilyNight(game)

    expect(couple.woman.pendingChildBirth).toBe(false)
    expect(hall.meatStock).toBe(149)
})

test('does not create a Food resource', () => {
    expect(Object.values(ResourceType)).not.toContain('food')
    expect(Object.keys(ResourceType)).not.toContain('Food')
})

test('starvation clocks and garden growth pause with the game', async () => {
    const { game, player, hall, residents } = nutritionFixture()
    const human = residents[0]!
    const garden = game.spawnActor(VegetableGardenActor, player, [8, 20])!
    tickDailyMeal(game)
    expect(human.isStarving).toBe(true)

    let stopped = false
    const stop = () => {
        if (stopped) return
        stopped = true
        game.stop()
    }

    game.start()
    try {
        await Bun.sleep(config.core.tickTime * 2 + 100)
        expect(human.starvationMs).toBeGreaterThan(0)
        stop()

        const starvation = human.starvationMs
        const growth = garden.readyVegetables
        const time = game.timeOfDay
        await Bun.sleep(config.core.tickTime * 2 + 100)
        expect(human.starvationMs).toBe(starvation)
        expect(garden.readyVegetables).toBe(growth)
        expect(game.timeOfDay).toBe(time)
        expect(human.isDead()).toBe(false)
    } finally {
        stop()
    }
    hall.vegetableStock = FOOD_PORTION_SIZE
})
