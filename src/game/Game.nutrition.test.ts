import '+game/actors'
import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { VegetableGardenActor } from '+game/actors/buildings/vegetableGarden/VegetableGardenActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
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

function nutritionFixture() {
    const player = new HumanPlayer()
    const game = new Game(new World(createTiles()), [player])
    const hall = game.spawnActor(GuildhallActor, player, [20, 20])!
    hall.traits = []
    hall.meatStock = 0
    hall.vegetableStock = 0
    const human = game.spawnActor(HumanActor, player, [10, 28])!
    return { game, player, hall, human }
}

function tickMeal(game: Game) {
    game.setTimeOfDay(7 * 60 + 59)
    game.tick(REAL_MS_PER_GAME_MINUTE)
}

afterEach(() => {
    mock.restore()
})

test('eats a full five-unit portion of meat, fish or vegetables at mealtime', () => {
    for (const kind of ['meat', 'fish', 'vegetables'] as const) {
        const { game, player, hall, human } = nutritionFixture()
        const hut = game.spawnActor(FishingHutActor, player, [8, 8])!
        if (kind === 'meat') hall.meatStock = 10
        if (kind === 'fish') hut.fishStock = 10
        if (kind === 'vegetables') hall.vegetableStock = 10

        tickMeal(game)

        const stock =
            kind === 'meat'
                ? hall.meatStock
                : kind === 'fish'
                  ? hut.fishStock
                  : hall.vegetableStock
        expect(FOOD_PORTION_SIZE).toBe(5)
        expect(stock).toBe(5)
        expect(human.isStarving).toBe(false)
        expect(human.starvationMs).toBe(0)

        game.tick(REAL_MS_PER_GAME_MINUTE)
        expect(
            kind === 'meat'
                ? hall.meatStock
                : kind === 'fish'
                  ? hut.fishStock
                  : hall.vegetableStock,
        ).toBe(5)
    }
})

test.each([
    [0, 'meat'],
    [0.5, 'fish'],
    [0.999, 'vegetables'],
] as const)(
    'randomly chooses an available food kind (roll %s picks %s)',
    (roll, chosen) => {
        const { game, player, hall, human } = nutritionFixture()
        const hut = game.spawnActor(FishingHutActor, player, [8, 8])!
        hall.meatStock = 5
        hut.fishStock = 5
        hall.vegetableStock = 5
        spyOn(Math, 'random').mockReturnValue(roll)

        tickMeal(game)

        expect({
            meat: hall.meatStock,
            fish: hut.fishStock,
            vegetables: hall.vegetableStock,
        }).toEqual({
            meat: chosen === 'meat' ? 0 : 5,
            fish: chosen === 'fish' ? 0 : 5,
            vegetables: chosen === 'vegetables' ? 0 : 5,
        })
        expect(human.isStarving).toBe(false)
    },
)

test('skips a kind with less than five and never withdraws a partial portion', () => {
    const { game, player, hall, human } = nutritionFixture()
    const hut = game.spawnActor(FishingHutActor, player, [8, 8])!
    hall.meatStock = 4
    hut.fishStock = 5
    hall.vegetableStock = 3
    spyOn(Math, 'random').mockReturnValue(0)

    tickMeal(game)

    expect(hall.meatStock).toBe(4)
    expect(hut.fishStock).toBe(0)
    expect(hall.vegetableStock).toBe(3)
    expect(human.isStarving).toBe(false)
})

test('starts starvation without full portions and keeps stocks non-negative', () => {
    const { game, player, hall, human } = nutritionFixture()
    const hut = game.spawnActor(FishingHutActor, player, [8, 8])!
    hall.meatStock = 4
    hut.fishStock = 4
    hall.vegetableStock = 4

    tickMeal(game)

    expect(hall.meatStock).toBe(4)
    expect(hut.fishStock).toBe(4)
    expect(hall.vegetableStock).toBe(4)
    expect(human.isStarving).toBe(true)
    expect(human.starvationMs).toBe(0)
    expect(human.isDead()).toBe(false)

    expect(hall.withdrawVegetables(0)).toBe(0)
    expect(hall.withdrawVegetables(-5)).toBe(0)
    expect(hall.withdrawVegetables(999)).toBe(4)
    expect(hall.withdrawVegetables(1)).toBe(0)
    expect(hall.vegetableStock).toBe(0)
})

test('does not create a Food resource', () => {
    expect(Object.values(ResourceType)).not.toContain('food')
    expect(Object.keys(ResourceType)).not.toContain('Food')
})

test('resets starvation on a full portion and dies after two game hours without food', () => {
    const { game, hall, human } = nutritionFixture()
    game.setTimeOfDay(7 * 60 + 59)
    game.tick(REAL_MS_PER_GAME_MINUTE)
    expect(human.isStarving).toBe(true)
    expect(human.starvationMs).toBe(0)

    game.tick(90 * REAL_MS_PER_GAME_MINUTE)
    expect(human.isStarving).toBe(true)
    expect(human.starvationMs).toBe(90 * REAL_MS_PER_GAME_MINUTE)
    expect(human.isDead()).toBe(false)

    hall.vegetableStock = FOOD_PORTION_SIZE
    game.tick(1_000)
    expect(human.isStarving).toBe(false)
    expect(human.starvationMs).toBe(0)
    expect(hall.vegetableStock).toBe(0)
    expect(human.isDead()).toBe(false)

    game.setTimeOfDay(11 * 60 + 59)
    game.tick(REAL_MS_PER_GAME_MINUTE)
    expect(human.isStarving).toBe(true)
    expect(human.starvationMs).toBe(0)

    game.tick(119 * REAL_MS_PER_GAME_MINUTE)
    expect(human.isStarving).toBe(true)
    expect(human.starvationMs).toBeLessThan(STARVATION_DURATION_MS)
    expect(human.isDead()).toBe(false)

    game.tick(REAL_MS_PER_GAME_MINUTE + 1)
    expect(human.starvationMs).toBe(STARVATION_DURATION_MS)
    expect(human.hp).toBe(0)
    expect(human.isDead()).toBe(true)
    expect(game.getActorById(human.id)).toBeUndefined()
})

test('feeds each resident once per meal without double withdrawal', () => {
    const { game, hall, human } = nutritionFixture()
    const second = game.spawnActor(HumanActor, human.player, [10, 30])!
    hall.vegetableStock = 10

    tickMeal(game)

    expect(hall.vegetableStock).toBe(0)
    expect(human.isStarving).toBe(false)
    expect(second.isStarving).toBe(false)

    game.tick(REAL_MS_PER_GAME_MINUTE)
    expect(hall.vegetableStock).toBe(0)
    expect(human.isStarving).toBe(false)
    expect(second.isStarving).toBe(false)
})

test('starving clocks and garden growth pause with the game', async () => {
    const { game, player, hall, human } = nutritionFixture()
    const garden = game.spawnActor(VegetableGardenActor, player, [8, 20])!
    game.setTimeOfDay(7 * 60 + 59)
    game.tick(REAL_MS_PER_GAME_MINUTE)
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
