import '+game/actors'
import { FishingHutActor } from './FishingHutActor'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { ActorType } from '+game/types'
import { Tile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { expect, test } from 'bun:test'

test('registers a fishing hut and preserves its fish stock in saves', () => {
    const player = new HumanPlayer()
    const world = new World(
        Array.from({ length: 30 }, () =>
            Array.from({ length: 30 }, () => new Tile()),
        ),
    )
    const game = new Game(world, [player])
    const hut = game.spawnActor(FishingHutActor, player, [15, 15])

    expect(hut).toBeDefined()
    expect(hut?.type).toBe(ActorType.FishingHut)
    expect(hut?.fishStock).toBe(0)

    expect(hut?.collectFish(120)).toBe(120)
    expect(hut?.fishStock).toBe(120)
    expect(hut?.collectFish(1000)).toBe(380)
    expect(hut?.fishStock).toBe(hut?.fishCapacity)
    expect(hut?.withdrawFish(75)).toBe(75)
    expect(hut?.fishStock).toBe(425)

    const loaded = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())))
    const restored = loaded.getActorById(hut!.id) as FishingHutActor

    expect(restored).toBeInstanceOf(FishingHutActor)
    expect(restored.type).toBe(ActorType.FishingHut)
    expect(restored.fishStock).toBe(425)
    expect(restored.fishCapacity).toBe(500)
})
