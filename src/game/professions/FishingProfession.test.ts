import '+game/actors'
import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { Tile, WaterTile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { expect, test } from 'bun:test'

import { FishingProfession } from './FishingProfession'

function fixture() {
    const player = new HumanPlayer()
    const tiles = Array.from({ length: 36 }, () =>
        Array.from({ length: 44 }, () => new Tile()),
    )
    for (let y = 14; y <= 18; y++) {
        for (let x = 24; x <= 28; x++) tiles[y]![x] = new WaterTile()
    }
    const game = new Game(new World(tiles), [player])
    const hut = game.spawnActor(FishingHutActor, player, [8, 12])!
    const worker = game.spawnActor(HumanActor, player, [16, 16])!
    hut.recruitment.equip(worker)
    return { game, hut, worker, profession: worker.profession as FishingProfession }
}

async function tickUntil(game: Game, done: () => boolean, limit = 500) {
    for (let tick = 0; tick < limit && !done(); tick++) {
        game.tick()
        await Bun.sleep(1)
    }
    expect(done()).toBe(true)
}

test('assigns a fisher and walks to the shore to catch and deliver fish', async () => {
    const { game, hut, worker, profession } = fixture()
    expect(worker.profession).toBeInstanceOf(FishingProfession)
    expect(profession.hutId).toBe(hut.id)

    await tickUntil(game, () => hut.fishStock > 0)

    expect(hut.fishStock).toBeGreaterThan(0)
    expect(hut.fishStock).toBeLessThanOrEqual(5)
    expect(profession.carriedFish).toBe(0)
})

test('does not fabricate fish when there is no accessible water', async () => {
    const player = new HumanPlayer()
    const game = new Game(
        new World(Array.from({ length: 24 }, () =>
            Array.from({ length: 24 }, () => new Tile()),
        )),
        [player],
    )
    const hut = game.spawnActor(FishingHutActor, player, [8, 8])!
    const worker = game.spawnActor(HumanActor, player, [15, 15])!
    hut.recruitment.equip(worker)

    for (let i = 0; i < 40; i++) game.tick()

    expect(hut.fishStock).toBe(0)
    expect((worker.profession as FishingProfession).carriedFish).toBe(0)
})

test('delivers the catch across multiple huts when the assigned hut is nearly full', async () => {
    const { game, hut, worker, profession } = fixture()
    hut.fishStock = 499

    const secondHut = game.spawnActor(FishingHutActor, worker.player, [24, 24])!
    expect(secondHut).toBeDefined()

    await tickUntil(game, () => secondHut.fishStock > 0)

    expect(hut.fishStock).toBe(500)
    expect(secondHut.fishStock).toBeGreaterThan(0)
    expect(hut.fishStock + secondHut.fishStock).toBe(504)
    expect(profession.carriedFish).toBe(0)
})

