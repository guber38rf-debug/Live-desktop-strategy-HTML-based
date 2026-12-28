import { expect, test } from 'bun:test'

import { generateWorld } from './generateWorld'
import { TileType } from './types'
import { World } from './World'

test('generates the same flat world for the same seed and restores it from a save', () => {
    const world = generateWorld(18)
    const snapshot = world.toJSON()

    expect(world.getSize()).toEqual([350, 250])
    expect(JSON.stringify(generateWorld(18).toJSON())).toBe(JSON.stringify(snapshot))
    expect(
        JSON.stringify(World.fromJSON(JSON.parse(JSON.stringify(snapshot))).toJSON()),
    ).toBe(JSON.stringify(snapshot))
})

test('keeps every land tile at the same elevation', () => {
    const world = generateWorld(18)

    world.forEachTile((tile) => {
        expect(tile.height).toBe(tile.type === TileType.Water ? -0.55 : 0)
        expect(tile.type).not.toBe(TileType.Step)
    })

    const centerX = Math.floor(world.getSize()[0] / 2)
    const centerY = Math.floor(world.getSize()[1] / 2)
    for (let y = centerY - 24; y <= centerY + 24; y++) {
        for (let x = centerX - 24; x <= centerX + 24; x++) {
            if (Math.hypot(x - centerX, y - centerY) > 29) continue
            expect(world.getTile([x, y]).type).toBe(TileType.Meadow)
        }
    }
})

test('keeps all generated vegetation within ten percent of the map', () => {
    const maxVegetationTiles = Math.floor(350 * 250 * 0.1)

    for (const seed of [0, 1, 2, 3, 18, 19, 42, 99]) {
        const world = generateWorld(seed)
        let vegetationTiles = 0

        world.forEachTile((tile) => {
            if (tile.type === TileType.Forest) vegetationTiles++
            else expect(tile.treeChance).toBe(0)
        })

        expect(vegetationTiles).toBeLessThanOrEqual(maxVegetationTiles)
    }
})

test('generates either one edge-to-edge river or lakes, never both', () => {
    for (const seed of [0, 1, 2, 3, 18, 19, 42, 99]) {
        const world = generateWorld(seed)
        const kinds = world.waterRegions.map((region) => region.kind)
        const waterTiles = world.tiles.flat().filter((tile) => tile.type === TileType.Water)

        expect(waterTiles.length).toBeGreaterThan(0)
        expect(waterTiles.length / (350 * 250)).toBeLessThanOrEqual(0.15)

        if (kinds[0] === 'river') {
            expect(kinds).toEqual(['river'])
            const river = world.waterRegions[0]!
            if (river.kind !== 'river') throw new Error('Expected river region')
            const first = river.sections[0]!.center
            const last = river.sections.at(-1)!.center
            if (river.axis === 'x') {
                expect(first[0]).toBe(0)
                expect(last[0]).toBe(349)
                expect(first[1]).toBeGreaterThan(0)
                expect(last[1]).toBeLessThan(250)
            } else {
                expect(first[1]).toBe(0)
                expect(last[1]).toBe(249)
                expect(first[0]).toBeGreaterThan(0)
                expect(last[0]).toBeLessThan(350)
            }

            const width = 350
            const water = new Set(
                world.tiles.flatMap((row, y) =>
                    row.flatMap((tile, x) =>
                        tile.type === TileType.Water ? [y * width + x] : [],
                    ),
                ),
            )
            const start = water.values().next().value as number
            const connected = new Set([start])
            const open = [start]
            for (const cell of open) {
                const x = cell % width
                const y = Math.floor(cell / width)
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        if (!dx && !dy) continue
                        const nx = x + dx
                        const ny = y + dy
                        if (nx < 0 || nx >= width || ny < 0 || ny >= 250) continue
                        const next = ny * width + nx
                        if (!water.has(next) || connected.has(next)) continue
                        connected.add(next)
                        open.push(next)
                    }
                }
            }
            expect(connected.size).toBe(water.size)
        } else {
            expect(kinds.length).toBeGreaterThanOrEqual(1)
            expect(kinds.length).toBeLessThanOrEqual(3)
            expect(kinds.every((kind) => kind === 'lake')).toBe(true)
            for (const region of world.waterRegions) {
                if (region.kind !== 'lake') throw new Error('Expected lake region')
                expect(region.tiles.length).toBeGreaterThan(250)
                for (const [x, y] of region.tiles)
                    expect(world.getTile([x, y]).type).toBe(TileType.Water)
            }
        }
    }
})
