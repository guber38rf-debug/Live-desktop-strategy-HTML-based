import { expect, test } from 'bun:test'

import { applyTileGrid, type TileCodeGrid } from '+game/world/tileCodes'
import { InsideTile, WallTile, WaterTile } from '+game/world/Tile'
import { createSettlementPlatform, SETTLEMENT_PLATFORM_HALF } from './createSettlementPlatform'
import { DEFAULT_WORLD_SEED, generateWorld } from './generateWorld'
import { MeadowTile, RockTile, StepTile } from './Tile'
import { TileType } from './types'
import { World } from './World'

import { houseBlueprint } from '../actors/buildings/house/HouseBlueprint'
import { guildhallBlueprint } from '../actors/buildings/guildhall/GuildhallBlueprint'
import { barracksBlueprint } from '../actors/buildings/barracks/BarracksBlueprint'
import { hunterHutBlueprint } from '../actors/buildings/hunterHut/HunterHutBlueprint'
import { fishingHutBlueprint } from '../actors/buildings/fishingHut/FishingHutBlueprint'
import { woodCampBlueprint } from '../actors/buildings/woodCamp/WoodCampBlueprint'
import { stoneMineBlueprint } from '../actors/buildings/stoneMine/StoneMineBlueprint'
import { vegetableGardenBlueprint } from '../actors/buildings/vegetableGarden/VegetableGardenBlueprint'
import { tavernBlueprint } from '../actors/buildings/tavern/TavernBlueprint'
import { clockTowerBlueprint } from '../actors/buildings/clockTower/ClockTowerBlueprint'
import { mageTowerBlueprint } from '../actors/buildings/mageTower/MageTowerBlueprint'

const isOccupiedTile = (TileClass: unknown) =>
    TileClass === WallTile || TileClass === InsideTile || TileClass === WaterTile

function footprintOf(blueprint: { getGrid(): TileCodeGrid }, [cx, cy]: [number, number], rotation = 0) {
    const out: [number, number][] = []
    applyTileGrid(
        blueprint.getGrid(),
        ([localX, localY], TileClass) => {
            if (!isOccupiedTile(TileClass)) return
            out.push([cx + localX, cy + localY])
        },
        rotation,
    )
    // applyTileGrid passes center as the third arg; normalize so footprint is
    // relative to the given centre point [cx, cy].
    return out
}

// applyTileGrid already offsets by the rotated centre, so passing [0,0] and
// reading raw local offsets gives the footprint relative to the building's
// centre. We shift by the placement position manually below.
function localFootprint(blueprint: { getGrid(): TileCodeGrid }, rotation = 0) {
    const out: [number, number][] = []
    applyTileGrid(
        blueprint.getGrid(),
        ([localX, localY], TileClass, [centerX, centerY]) => {
            if (!isOccupiedTile(TileClass)) return
            out.push([localX - centerX, localY - centerY])
        },
        rotation,
    )
    return out
}

const BUILD_ORDER: [string, { getGrid(): TileCodeGrid }, number][] = [
    ['WoodCamp', woodCampBlueprint, 2],
    ['HunterHut', hunterHutBlueprint, 5],
    ['FishingHut', fishingHutBlueprint, 4],
    ['House', houseBlueprint, 25],
    ['VegetableGarden', vegetableGardenBlueprint, 8],
    ['StoneMine', stoneMineBlueprint, 4],
    ['Tavern', tavernBlueprint, 1],
    ['ClockTower', clockTowerBlueprint, 1],
    ['MageTower', mageTowerBlueprint, 1],
    ['Barracks', barracksBlueprint, 1],
]

test('generateWorld creates a flat settlement platform at the map centre', () => {
    const world = generateWorld(DEFAULT_WORLD_SEED)
    const [width, height] = world.getSize()
    expect(world.platform).toBeDefined()
    const { platform } = world!
    expect(platform!.left).toBe(Math.floor(width / 2) - SETTLEMENT_PLATFORM_HALF)
    expect(platform!.top).toBe(Math.floor(height / 2) - SETTLEMENT_PLATFORM_HALF)
    expect(platform!.right).toBe(Math.floor(width / 2) + SETTLEMENT_PLATFORM_HALF)
    expect(platform!.bottom).toBe(Math.floor(height / 2) + SETTLEMENT_PLATFORM_HALF)
    expect(platform!.right - platform!.left).toBe(2 * SETTLEMENT_PLATFORM_HALF)
    expect(platform!.bottom - platform!.top).toBe(2 * SETTLEMENT_PLATFORM_HALF)
})

test('platform land is flat, buildable, walkable and free of obstacles', () => {
    for (const seed of [0, 2, 11, 18, 19, 23]) {
        const world = generateWorld(seed)
        const { platform } = world
        expect(platform).toBeDefined()
        let landTiles = 0
        for (let y = platform!.top; y <= platform!.bottom; y++) {
            for (let x = platform!.left; x <= platform!.right; x++) {
                const tile = world.getTile([x, y])
                if (tile.type === TileType.Water) continue
                landTiles++
                expect(tile).toBeInstanceOf(MeadowTile)
                expect(tile.height).toBe(0)
                expect(tile.canBuild).toBe(true)
                expect(tile.canWalk).toBe(true)
                expect(tile.treeChance).toBe(0)
                expect(tile).not.toBeInstanceOf(RockTile)
                expect(tile).not.toBeInstanceOf(StepTile)
                expect(tile).not.toBeInstanceOf(WaterTile)
            }
        }
        expect(landTiles).toBeGreaterThan(0)
    }
})

test('platform survives save/load round-trip', () => {
    const world = generateWorld(DEFAULT_WORLD_SEED)
    const restored = World.fromJSON(JSON.parse(JSON.stringify(world.toJSON())))
    expect(restored.platform).toEqual(world.platform)
})

test('all level-4 settlement buildings fit inside the platform with spacing 4', () => {
    const spacing = 4
    for (const seed of [0, 2, 11, 18, 19, 23]) {
        const world = generateWorld(seed)
        if (!world) throw new Error('World generation failed')
        const platform = world.platform
        if (!platform) throw new Error('Generated world has no settlement platform')
        const cx = Math.floor(world.getSize()[0] / 2)
        const cy = Math.floor(world.getSize()[1] / 2)

        // Greedy placement mirroring SettlementAI spacing rules.
        const blocked = new Set<string>()
        const place = (footprint: [number, number][], [px, py]: [number, number]) => {
            for (const [dx, dy] of footprint) blocked.add(`${px + dx},${py + dy}`)
            for (const [dx, dy] of footprint)
                for (let dy2 = -spacing; dy2 <= spacing; dy2++)
                    for (let dx2 = -spacing; dx2 <= spacing; dx2++)
                        blocked.add(`${px + dx + dx2},${py + dy + dy2}`)
        }
        const fits = (footprint: [number, number][], [px, py]: [number, number]) =>
            footprint.every(([dx, dy]) => !blocked.has(`${px + dx},${py + dy}`))

        const guildhallFp = localFootprint(guildhallBlueprint)
        place(guildhallFp, [cx, cy])

        let failed: string[] = []
        for (const [name, blueprint, count] of BUILD_ORDER) {
            const fp0 = localFootprint(blueprint, 0)
            let placed = 0
            outer: for (let i = 0; i < count; i++) {
                let found = false
                for (let y = platform.top; y <= platform.bottom && !found; y++) {
                    for (let x = platform.left; x <= platform.right && !found; x++) {
                        for (let r = 0; r < 4; r++) {
                            const fp = localFootprint(blueprint, r)
                            // All occupied tiles must lie inside the platform.
                            if (fp.some(([dx, dy]) => {
                                const nx = x + dx, ny = y + dy
                                return nx < platform.left || nx > platform.right ||
                                    ny < platform.top || ny > platform.bottom
                            })) continue
                            if (fits(fp, [x, y])) {
                                place(fp, [x, y])
                                placed++
                                found = true
                                break
                            }
                        }
                    }
                }
                if (!found) failed.push(`${name}[${i}]`)
            }
            expect(failed).toEqual([])
        }
    }
})

test('buildings cannot be placed outside the platform', () => {
    import('./Tile').then(() => null)
    const { Game } = require('./Game')
    const world = generateWorld(DEFAULT_WORLD_SEED)
    if (!world) {
        throw new Error('World generation failed')
    }
    const platform = world.platform!
    if (!platform) {
        throw new Error('Generated world has no settlement platform')
    }
    const game = new Game(world, []) as any
    const [px, py] = [platform.left - 5, platform.top - 5] // outside platform
    // Outside the platform: must be rejected.
    expect(
        game.canPlaceBuildings(guildhallBlueprint, [[px, py]], 0),
    ).toBe(false)
    // Inside the platform, on flat meadow: should be accepted (geometry-wise).
    const [cx, cy] = [Math.floor(world.getSize()[0] / 2), Math.floor(world.getSize()[1] / 2)]
    expect(game.canPlaceBuildings(guildhallBlueprint, [[cx, cy]], 0)).toBe(true)
})
