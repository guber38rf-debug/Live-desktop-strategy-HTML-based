import { config } from '+config'
import { type Game } from '+game/Game'
import { REAL_MS_PER_GAME_MINUTE } from '+game/time'
import { Emitter } from '+lib/Emitter'

import { afterEach, expect, mock, spyOn, test } from 'bun:test'
import { type Mesh } from 'three'

import {
    BIRD_ALTITUDE_MAX_TILES,
    BIRD_ALTITUDE_MIN_TILES,
    BIRD_SPAWN_CHANCE,
    BIRD_SPEED_TILES_PER_MINUTE,
    BirdRenderer,
} from './BirdRenderer'

const DAY_MINUTES = 24 * 60

interface BirdTestGame {
    game: Game
    tick(deltaMs: number): Promise<void>
    setTimeOfDay(minutes: number): void
}

function createGame(width = 20, height = 12, timeOfDay = 9 * 60 + 59): BirdTestGame {
    const emitter = new Emitter<{ tick: undefined }>('TestGame')
    const state = {
        timeOfDay,
        deltaMs: 0,
        world: {
            getSize: () => [width, height] as [number, number],
            tiles: Array.from({ length: height }, () =>
                Array.from({ length: width }, () => ({ height: 0 })),
            ),
        },
        emitter,
    }
    const game = state as unknown as Game
    return {
        game,
        async tick(deltaMs: number) {
            state.deltaMs = deltaMs
            state.timeOfDay =
                (state.timeOfDay + deltaMs / REAL_MS_PER_GAME_MINUTE) % DAY_MINUTES
            await emitter.emit('tick')
        },
        setTimeOfDay(minutes: number) {
            state.timeOfDay = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES
        },
    }
}

function positions(renderer: BirdRenderer) {
    const mesh = renderer.group.children[0] as Mesh
    return mesh.geometry.getAttribute('position').array as Float32Array
}

async function spawnWith(
    game: BirdTestGame,
    renderer: BirdRenderer,
    {
        chance = 0.1,
        directionRoll = 0,
        rest = 0,
    }: { chance?: number; directionRoll?: number; rest?: number } = {},
) {
    let calls = 0
    spyOn(Math, 'random').mockImplementation(() => {
        calls++
        if (calls === 1) return chance
        if (calls === 2) return directionRoll
        return rest
    })
    await game.tick(REAL_MS_PER_GAME_MINUTE)
    expect(renderer.activeFlockCount).toBe(1)
}

afterEach(() => {
    mock.restore()
})

test('checks daytime two-hour marks with a 40 percent spawn chance and skips night', async () => {
    const fixture = createGame(20, 12, 9 * 60 + 59)
    const renderer = new BirdRenderer(fixture.game)
    const random = spyOn(Math, 'random').mockReturnValue(0.5)

    await fixture.tick(REAL_MS_PER_GAME_MINUTE)
    expect(renderer.activeFlockCount).toBe(0)

    // 10:00 -> 12:00 crosses one more daytime two-hour check.
    await fixture.tick(REAL_MS_PER_GAME_MINUTE * 120)
    expect(renderer.activeFlockCount).toBe(0)

    random.mockReturnValue(0.39)
    await fixture.tick(REAL_MS_PER_GAME_MINUTE * 120)
    expect(renderer.activeFlockCount).toBe(1)
    renderer.destroy()

    const night = createGame(20, 12, 17 * 60 + 59)
    const nightRenderer = new BirdRenderer(night.game)
    random.mockReturnValue(0)
    await night.tick(REAL_MS_PER_GAME_MINUTE)
    expect(nightRenderer.activeFlockCount).toBe(0)
    await night.tick(REAL_MS_PER_GAME_MINUTE * 7)
    expect(nightRenderer.activeFlockCount).toBe(0)
    nightRenderer.destroy()

    expect(BIRD_SPAWN_CHANCE).toBe(0.4)
})

test('starts a flock at six in the morning, the first daytime checkpoint', async () => {
    const fixture = createGame(20, 12, 5 * 60 + 59)
    const renderer = new BirdRenderer(fixture.game)
    spyOn(Math, 'random').mockReturnValue(0)
    await fixture.tick(REAL_MS_PER_GAME_MINUTE)
    expect(renderer.activeFlockCount).toBe(1)
    renderer.destroy()
})

test.each([0, 1, 2, 3])(
    'direction %i starts entirely outside the departure edge',
    async (directionIndex) => {
        const width = 20
        const height = 12
        const fixture = createGame(width, height)
        const renderer = new BirdRenderer(fixture.game)
        await spawnWith(fixture, renderer, {
            directionRoll: (directionIndex + 0.5) / 4,
        })

        const tileSize = config.renderer.tileSize
        const data = positions(renderer)
        for (let index = 0; index < data.length; index += 3) {
            const x = data[index]! / tileSize
            const y = data[index + 2]! / tileSize
            if (directionIndex === 0) expect(x).toBeLessThan(0)
            if (directionIndex === 1) expect(x).toBeGreaterThan(width)
            if (directionIndex === 2) expect(y).toBeLessThan(0)
            if (directionIndex === 3) expect(y).toBeGreaterThan(height)
        }
        renderer.destroy()
    },
)

test('flies straight across at 15-25 tiles above ground and is removed after leaving', async () => {
    const width = 12
    const height = 10
    const fixture = createGame(width, height)
    const renderer = new BirdRenderer(fixture.game)
    await spawnWith(fixture, renderer, { directionRoll: 0 })

    const tileSize = config.renderer.tileSize
    const initial = Array.from(positions(renderer))

    await fixture.tick(REAL_MS_PER_GAME_MINUTE * 0.5)
    renderer.render({ deltaTime: 1, elapsedTime: 0 })
    const moved = Array.from(positions(renderer))
    const expectedStep = BIRD_SPEED_TILES_PER_MINUTE * 0.5 * tileSize

    for (let index = 0; index < initial.length; index += 3) {
        expect(moved[index]! - initial[index]!).toBeCloseTo(expectedStep, 5)
        expect(moved[index + 2]!).toBeCloseTo(initial[index + 2]!, 5)
        const heightTiles = moved[index + 1]! / tileSize
        expect(heightTiles).toBeGreaterThanOrEqual(BIRD_ALTITUDE_MIN_TILES)
        expect(heightTiles).toBeLessThanOrEqual(BIRD_ALTITUDE_MAX_TILES)
    }

    await fixture.tick(REAL_MS_PER_GAME_MINUTE * 2)
    expect(renderer.activeFlockCount).toBe(0)
    expect(renderer.group.children.length).toBe(0)
    renderer.destroy()
})
