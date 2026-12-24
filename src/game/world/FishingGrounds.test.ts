import { expect, test } from 'bun:test'

import { MeadowTile, WaterTile } from './Tile'
import { FishingGrounds } from './FishingGrounds'

const makeLake = () => {
    const tiles = Array.from({ length: 5 }, () =>
        Array.from({ length: 5 }, () => new MeadowTile()),
    )
    for (let y = 1; y <= 3; y++) {
        for (let x = 1; x <= 3; x++) tiles[y]![x] = new WaterTile()
    }
    return tiles
}

test('finds one shared fishing ground and its walkable shoreline', () => {
    const fishing = new FishingGrounds()
    const grounds = fishing.getGrounds(makeLake(), 0)

    expect(grounds).toHaveLength(1)
    expect(grounds[0]!.shorePositions.length).toBeGreaterThan(0)
    expect(grounds[0]!.stock).toBe(grounds[0]!.capacity)
})

test('all shore positions of one lake consume the same fish stock', () => {
    const tiles = makeLake()
    const fishing = new FishingGrounds()
    const ground = fishing.getGrounds(tiles, 0)[0]!
    const initialStock = ground.stock

    expect(fishing.takeFish(tiles, 0, ground.shorePositions[0]!)).toBe(1)
    expect(ground.stock).toBe(initialStock - 1)
})

test('fish stocks recover over time but never exceed capacity', () => {
    const tiles = makeLake()
    const fishing = new FishingGrounds()
    const ground = fishing.getGrounds(tiles, 0)[0]!

    fishing.takeFish(tiles, 0, ground.shorePositions[0]!)
    fishing.tick(tiles, 0, 60_000)
    expect(ground.stock).toBe(ground.capacity)

    fishing.tick(tiles, 0, 600_000)
    expect(ground.stock).toBe(ground.capacity)
})

test('does not expose a fishing ground without walkable shoreline', () => {
    const tiles = Array.from({ length: 3 }, () =>
        Array.from({ length: 3 }, () => new WaterTile()),
    )
    expect(new FishingGrounds().getGrounds(tiles, 0)).toHaveLength(0)
})

test('restores fish stocks from serialized data', () => {
    const tiles = makeLake()
    const original = new FishingGrounds()
    const ground = original.getGrounds(tiles, 0)[0]!
    original.takeFish(tiles, 0, ground.shorePositions[0]!)

    const restored = new FishingGrounds(original.toJSON())
    expect(restored.getGrounds(tiles, 0)[0]!.stock).toBe(ground.stock)
})
