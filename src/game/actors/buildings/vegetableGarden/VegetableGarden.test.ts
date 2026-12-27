import '+game/actors'
import { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { SettlementAI } from '+game/ai/SettlementAI'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { BuilderProfession } from '+game/professions/BuilderProfession'
import { FarmerProfession } from '+game/professions/FarmerProfession'
import { REAL_MS_PER_GAME_MINUTE, VEGETABLE_GARDEN_HARVEST_WORK_MS } from '+game/time'
import { ActorType, type Position } from '+game/types'
import { Tile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { afterEach, expect, mock, test } from 'bun:test'

import { VegetableGardenActor } from './VegetableGardenActor'

function createTiles(width = 48, height = 48) {
    return Array.from({ length: height }, () =>
        Array.from({ length: width }, () => new Tile()),
    )
}

function gardenFixture() {
    const player = new HumanPlayer()
    const game = new Game(new World(createTiles(60, 50)), [player])
    const hall = game.spawnActor(GuildhallActor, player, [38, 24])!
    hall.traits = []
    const garden = game.spawnActor(VegetableGardenActor, player, [12, 24])!
    const worker = game.spawnActor(
        HumanActor,
        player,
        garden.getWorkPosition(),
    )!
    const second = game.spawnActor(HumanActor, player, [18, 27])!
    garden.recruitment.equip(worker)
    return { game, player, hall, garden, worker, second }
}

afterEach(() => {
    mock.restore()
})

test('starts with 50 vegetables and refreshes to exactly 50 at 07:00 each day', () => {
    const player = new HumanPlayer()
    const game = new Game(new World(createTiles()), [player])
    const garden = game.spawnActor(VegetableGardenActor, player, [12, 12])!

    expect(garden.readyVegetables).toBe(50)
    expect(garden.harvestVegetables()).toBe(50)
    expect(garden.readyVegetables).toBe(0)

    game.setTimeOfDay(6 * 60 + 58)
    game.tick(REAL_MS_PER_GAME_MINUTE)
    expect(garden.readyVegetables).toBe(0)

    game.tick(REAL_MS_PER_GAME_MINUTE)
    expect(garden.readyVegetables).toBe(50)

    garden.harvestVegetables()
    game.tick(24 * 60 * REAL_MS_PER_GAME_MINUTE)
    expect(garden.readyVegetables).toBe(50)
})

test('a farmer harvests the garden and vegetables enter the guildhall only on delivery', () => {
    const { game, hall, garden, worker } = gardenFixture()
    const farmer = worker.profession as FarmerProfession
    expect(farmer).toBeInstanceOf(FarmerProfession)
    expect(farmer.gardenId).toBe(garden.id)
    expect(garden.getAssignedFarmer()).toBe(worker)

    expect(garden.readyVegetables).toBe(50)
    game.tick(1)
    game.tick(VEGETABLE_GARDEN_HARVEST_WORK_MS - 2)
    expect(farmer.carriedVegetables).toBe(0)
    expect(garden.readyVegetables).toBe(50)
    game.tick(1)

    let carriedBeforeDelivery = farmer.carriedVegetables === 50
    for (let tick = 0; tick < 400 && hall.vegetableStock === 0; tick++) {
        game.tick(1)
        if (farmer.carriedVegetables > 0) {
            carriedBeforeDelivery = true
            expect(hall.vegetableStock).toBe(0)
            expect(garden.readyVegetables).toBe(0)
        }
        expect(hall.vegetableStock + farmer.carriedVegetables + garden.readyVegetables)
            .toBe(50)
    }

    expect(carriedBeforeDelivery).toBe(true)
    expect(hall.vegetableStock).toBe(50)
    expect(farmer.carriedVegetables).toBe(0)
    expect(garden.readyVegetables).toBe(0)
})

test('assigns one farmer per garden, replaces a dead farmer and frees one on demolition', () => {
    const { game, player, garden, worker, second } = gardenFixture()
    expect(garden.canAssignWorker(second)).toBe(false)
    expect(garden.getAssignedFarmer()).toBe(worker)

    const ai = new SettlementAI(game, player)
    const update = () =>
        (ai as unknown as { updateSettlement(): void }).updateSettlement()

    worker.hp = 0
    worker.death()
    update()

    expect(second.profession).toBeInstanceOf(FarmerProfession)
    expect((second.profession as FarmerProfession).gardenId).toBe(garden.id)
    expect(garden.getAssignedFarmer()).toBe(second)
    expect(garden.getStatus()).toBe('ready')

    game.removeActor(garden)
    expect(second.profession).toBeUndefined()

    const empty = game.spawnActor(VegetableGardenActor, player, [12, 12])!
    expect(empty.getStatus()).toBe('waiting')
    ai.destroy()
})

test.each([1, 2, 3, 4])(
    'the settlement AI builds only the vegetable garden limit for level %i',
    (level) => {
        const player = new HumanPlayer()
        const game = new Game(new World(createTiles(64, 64)), [player])
        game.settlementLevel = level
        game.spawnActor(GuildhallActor, player, [32, 32])
        const builder = game.spawnActor(HumanActor, player, [32, 25])!
        const profession = new BuilderProfession(game, builder)
        builder.setProfession(profession)
        const ai = new SettlementAI(game, player)
        const update = () =>
            (ai as unknown as { updateSettlement(): void }).updateSettlement()

        const target = level * 2
        const gardens = () =>
            game.actors.filter(
                (actor): actor is VegetableGardenActor =>
                    actor instanceof VegetableGardenActor && !actor.isDead(),
            )
        const gardenSites = () =>
            game.actors.filter(
                (actor): actor is ConstructionSiteActor =>
                    actor instanceof ConstructionSiteActor &&
                    actor.buildingType === ActorType.VegetableGarden,
            )

        for (let step = 0; step < 60 && gardens().length < target; step++) {
            update()
            const site = gardenSites()[0]
            if (site) site.deliver(profession, site.remainingWood)
        }

        expect(gardens()).toHaveLength(target)

        for (let step = 0; step < 5; step++) update()
        expect(gardens()).toHaveLength(target)
        expect(gardenSites()).toHaveLength(0)
        ai.destroy()
    },
)

test('the settlement AI keeps existing gardens beyond the current limit', () => {
    const player = new HumanPlayer()
    const game = new Game(new World(createTiles(64, 64)), [player])
    game.spawnActor(GuildhallActor, player, [32, 32])
    const positions: Position[] = [
        [12, 12],
        [32, 12],
        [12, 32],
        [32, 50],
    ]
    for (const position of positions) {
        game.spawnActor(VegetableGardenActor, player, position)
    }
    const existing = game.actors.filter(
        (actor): actor is VegetableGardenActor =>
            actor instanceof VegetableGardenActor,
    )
    expect(existing).toHaveLength(4)

    const ai = new SettlementAI(game, player)
    const update = () =>
        (ai as unknown as { updateSettlement(): void }).updateSettlement()
    update()
    update()

    expect(
        game.actors.filter(
            (actor): actor is VegetableGardenActor =>
                actor instanceof VegetableGardenActor && !actor.isDead(),
        ),
    ).toHaveLength(4)
    ai.destroy()
})
