import { seededRandom } from '+helpers/random'

import { prepareRockPlacement, type RockSize } from './rockPlacement'
import { createTerrainNoise, mix, smooth } from './terrainNoise'
import { ForestTile, MeadowTile, SandTile, WaterTile } from './Tile'
import { type TileGrid, TileType } from './types'
import type { RiverSection, WaterRegion } from './water'
import { World } from './World'

export const DEFAULT_WORLD_SEED = 18

const WIDTH = 350
const HEIGHT = 250
const WATER_LEVEL = -0.28
const RIVER_BED = -0.55
const MAX_WATER_SHARE = 0.15
const MAX_VEGETATION_SHARE = 0.1
const START_CLEAR_RADIUS = 29

export function generateWorld(seed = DEFAULT_WORLD_SEED, chunkY = 0) {
    // The current game uses one complete map. Keep the argument for old callers.
    void chunkY
    const random = seededRandom(seed ^ 0x4f1bbcdc)
    const noise = createTerrainNoise(seed ^ 0x21a7d35b)
    const centerX = Math.floor(WIDTH / 2)
    const centerY = Math.floor(HEIGHT / 2)

    const maxVegetationTiles = Math.floor(WIDTH * HEIGHT * MAX_VEGETATION_SHARE)
    const forestCandidates: { x: number; y: number; cover: number; detail: number }[] = []

    for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
            if (Math.hypot(x - centerX, y - centerY) <= START_CLEAR_RADIUS) continue
            forestCandidates.push({
                x,
                y,
                cover: noise.layered(x / 28 + 9, y / 28 - 12),
                detail: noise.layered(x / 6 - 16, y / 6 + 7),
            })
        }
    }

    // Keep the highest broad-scale noise values. This creates clustered forests
    // while enforcing a hard map-wide vegetation limit for every seed.
    forestCandidates.sort((a, b) => b.cover - a.cover || a.y - b.y || a.x - b.x)
    const forestByPosition = new Map<number, { cover: number; detail: number }>()
    for (const candidate of forestCandidates.slice(0, maxVegetationTiles)) {
        forestByPosition.set(candidate.y * WIDTH + candidate.x, candidate)
    }

    const tiles: TileGrid = Array.from({ length: HEIGHT }, (_, y) =>
        Array.from({ length: WIDTH }, (_, x) => {
            const forest = forestByPosition.get(y * WIDTH + x)
            const cover = forest?.cover ?? noise.layered(x / 28 + 9, y / 28 - 12)
            const detail = forest?.detail ?? noise.layered(x / 6 - 16, y / 6 + 7)
            const tile = forest ? new ForestTile() : new MeadowTile()
            tile.height = 0
            tile.color = forest
                ? blendColor(0x22340f, 0x415324, smooth(0.49 + 0.64 * detail + 0.4 * cover))
                : blendColor(0x2b431b, 0x577938, smooth(0.49 + 0.64 * detail + 0.4 * cover))
            // Trees may spawn only inside the capped forest footprint.
            tile.treeChance = forest ? mix(0.035, 0.085, smooth(cover * 1.6)) : 0
            return tile
        }),
    )

    placeRockFormations(tiles, seed, 0)

    // Keep the starting area open. All ground, including rock formations, has
    // the same elevation. Rocks remain as stone resources, not raised terrain.
    for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
            const tile = tiles[y]![x]!
            tile.height = 0
            if (Math.hypot(x - centerX, y - centerY) <= START_CLEAR_RADIUS) {
                const meadow = new MeadowTile()
                meadow.height = 0
                meadow.color = blendColor(0x2b431b, 0x577938, 0.58)
                meadow.treeChance = 0
                tiles[y]![x] = meadow
            }
        }
    }

    const regions =
        random() < 0.5
            ? createFullMapRiver(tiles, random)
            : createLakes(tiles, random)

    return new World(tiles, regions, seed)
}

function createFullMapRiver(
    tiles: TileGrid,
    random: ReturnType<typeof seededRandom>,
): WaterRegion[] {
    const width = tiles[0]!.length
    const height = tiles.length
    const horizontal = random() < 0.5
    const crossSize = horizontal ? height : width
    const alongSize = horizontal ? width : height
    const upperBand = random() < 0.5
    const centerCross = Math.floor(crossSize / 2)
    const bandMin = upperBand ? 12 : centerCross + START_CLEAR_RADIUS + 7
    const bandMax = upperBand ? centerCross - START_CLEAR_RADIUS - 7 : crossSize - 12
    const start = random(bandMin, bandMax)
    const end = random(bandMin, bandMax)
    const phaseA = random(0, Math.PI * 2)
    const phaseB = random(0, Math.PI * 2)
    const amplitude = Math.min(13, (bandMax - bandMin) * 0.24)
    const sectionCount = 72
    const sections: RiverSection[] = []

    for (let i = 0; i < sectionCount; i++) {
        const t = i / (sectionCount - 1)
        const along = t * (alongSize - 1)
        const envelope = Math.sin(Math.PI * t)
        const cross =
            start +
            (end - start) * t +
            amplitude * Math.sin(t * Math.PI * 2 + phaseA) * envelope +
            amplitude * 0.28 * Math.sin(t * Math.PI * 4 + phaseB) * envelope
        const boundedCross = Math.max(
            bandMin + 1,
            Math.min(bandMax - 1, cross),
        )
        const halfWidth = 2.45 + 0.48 * (0.5 + 0.5 * Math.sin(t * 17 + phaseB))
        sections.push({
            center: horizontal ? [along, boundedCross] : [boundedCross, along],
            halfWidth,
            elevation: WATER_LEVEL,
        })
    }

    const edgeDistance = new Float32Array(width * height).fill(Infinity)
    for (let i = 1; i < sections.length; i++) {
        const a = sections[i - 1]!
        const b = sections[i]!
        const [ax, ay] = a.center
        const [bx, by] = b.center
        const dx = bx - ax
        const dy = by - ay
        const lengthSquared = dx * dx + dy * dy
        const radius = Math.max(a.halfWidth, b.halfWidth) + 3
        const left = Math.max(0, Math.floor(Math.min(ax, bx) - radius))
        const right = Math.min(width - 1, Math.ceil(Math.max(ax, bx) + radius))
        const top = Math.max(0, Math.floor(Math.min(ay, by) - radius))
        const bottom = Math.min(height - 1, Math.ceil(Math.max(ay, by) + radius))

        for (let y = top; y <= bottom; y++) {
            for (let x = left; x <= right; x++) {
                const t = Math.max(
                    0,
                    Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSquared),
                )
                const distance = Math.hypot(x - (ax + t * dx), y - (ay + t * dy))
                const halfWidth = mix(a.halfWidth, b.halfWidth, t)
                const index = y * width + x
                edgeDistance[index] = Math.min(edgeDistance[index]!, distance - halfWidth)
            }
        }
    }

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const distance = edgeDistance[y * width + x]!
            if (distance <= 0.35) {
                const water = new WaterTile()
                water.height = RIVER_BED
                water.color = 0x4c7880
                tiles[y]![x] = water
            } else if (distance <= 2.4 && tiles[y]![x]!.type !== TileType.Water) {
                const shore = new SandTile()
                shore.height = 0
                shore.color = 0x9b906c
                shore.treeChance = 0
                tiles[y]![x] = shore
            }
        }
    }

    return [{ kind: 'river', axis: horizontal ? 'x' : 'y', sections }]
}

function createLakes(
    tiles: TileGrid,
    random: ReturnType<typeof seededRandom>,
): WaterRegion[] {
    const width = tiles[0]!.length
    const height = tiles.length
    const maxWaterTiles = Math.floor(width * height * MAX_WATER_SHARE)
    const desiredCount = Math.floor(random(1, 4))
    const lakes: WaterRegion[] = []
    const centers: { x: number; y: number; radius: number }[] = []
    let totalWaterTiles = 0

    for (let attempt = 0; attempt < 180 && lakes.length < desiredCount; attempt++) {
        const radiusX = random(15, 25)
        const radiusY = random(12, 20)
        const x = Math.round(random(radiusX + 8, width - radiusX - 8))
        const y = Math.round(random(radiusY + 8, height - radiusY - 8))
        const centerX = Math.floor(width / 2)
        const centerY = Math.floor(height / 2)
        if (Math.hypot(x - centerX, y - centerY) < START_CLEAR_RADIUS + Math.max(radiusX, radiusY) + 8)
            continue
        if (
            centers.some(
                (center) =>
                    Math.hypot(center.x - x, center.y - y) <
                    center.radius + Math.max(radiusX, radiusY) + 12,
            )
        )
            continue

        const phase = random(0, Math.PI * 2)
        const basin: [number, number][] = []
        for (let row = Math.max(0, y - radiusY - 2); row <= Math.min(height - 1, y + radiusY + 2); row++) {
            for (let col = Math.max(0, x - radiusX - 2); col <= Math.min(width - 1, x + radiusX + 2); col++) {
                const dx = (col - x) / radiusX
                const dy = (row - y) / radiusY
                const angle = Math.atan2(dy, dx)
                const outline =
                    1 +
                    0.075 * Math.sin(3 * angle + phase) +
                    0.035 * Math.sin(5 * angle - phase)
                if (dx * dx + dy * dy <= outline * outline) basin.push([col, row])
            }
        }

        if (!basin.length || totalWaterTiles + basin.length > maxWaterTiles) continue
        const lakeTiles: [number, number][] = []
        const shoreTiles: [number, number][] = []
        for (let row = Math.max(0, y - radiusY - 4); row <= Math.min(height - 1, y + radiusY + 4); row++) {
            for (let col = Math.max(0, x - radiusX - 4); col <= Math.min(width - 1, x + radiusX + 4); col++) {
                const dx = (col - x) / radiusX
                const dy = (row - y) / radiusY
                const angle = Math.atan2(dy, dx)
                const outline =
                    1 +
                    0.075 * Math.sin(3 * angle + phase) +
                    0.035 * Math.sin(5 * angle - phase)
                const normalized = Math.sqrt(dx * dx + dy * dy) / outline
                if (normalized <= 1) lakeTiles.push([col, row])
                else if (normalized <= 1.16) shoreTiles.push([col, row])
            }
        }
        if (totalWaterTiles + lakeTiles.length > maxWaterTiles) continue

        for (const [col, row] of shoreTiles) {
            if (tiles[row]![col]!.type === TileType.Water) continue
            const shore = new SandTile()
            shore.height = 0
            shore.color = 0x9b906c
            shore.treeChance = 0
            tiles[row]![col] = shore
        }
        for (const [col, row] of lakeTiles) {
            const water = new WaterTile()
            water.height = RIVER_BED
            water.color = 0x4c7880
            tiles[row]![col] = water
        }

        lakes.push({
            kind: 'lake',
            tiles: lakeTiles,
            elevation: WATER_LEVEL,
        })
        centers.push({ x, y, radius: Math.max(radiusX, radiusY) })
        totalWaterTiles += lakeTiles.length
    }

    // A fallback keeps the lake map type valid even on an unusually constrained seed.
    if (!lakes.length) {
        const x = Math.round(width * 0.24)
        const y = Math.round(height * 0.28)
        const lakeTiles: [number, number][] = []
        for (let row = y - 10; row <= y + 10; row++) {
            for (let col = x - 13; col <= x + 13; col++) {
                if (
                    row >= 0 &&
                    row < height &&
                    col >= 0 &&
                    col < width &&
                    ((col - x) / 13) ** 2 + ((row - y) / 10) ** 2 <= 1
                ) {
                    lakeTiles.push([col, row])
                }
            }
        }
        for (const [col, row] of lakeTiles) {
            const water = new WaterTile()
            water.height = RIVER_BED
            water.color = 0x4c7880
            tiles[row]![col] = water
        }
        lakes.push({ kind: 'lake', tiles: lakeTiles, elevation: WATER_LEVEL })
    }

    return lakes
}

function placeRockFormations(tiles: TileGrid, seed: number, offsetY: number) {
    const random = seededRandom(seed ^ offsetY ^ 0x471ac83)
    const clusterRandom = seededRandom(seed ^ offsetY ^ 0x6bca531)
    const spacing = 20
    const offsets = [
        [-4, 0],
        [4, 0],
        [0, -4],
        [0, 4],
    ] as const
    const sizeRandom = seededRandom(seed ^ offsetY ^ 0x283bd1)
    const place = (x: number, y: number) => {
        const height = tiles[y]![x]!.height
        const nearCliff = offsets.some(([dx, dy]) => {
            const neighbor = tiles[y + dy]?.[x + dx]
            return (
                neighbor &&
                (neighbor.type === TileType.Step ||
                    Math.abs(neighbor.height - height) > 2)
            )
        })
        if (sizeRandom() > (nearCliff ? 0.92 : 0.24)) return false
        const sizeRoll = sizeRandom()
        const size: RockSize = sizeRoll < 0.28 ? 1 : sizeRoll < 0.79 ? 2 : 3
        const replacements = prepareRockPlacement(tiles, [x, y], size)
        if (!replacements) return false
        for (const { x, y, tile } of replacements) tiles[y]![x] = tile
        return true
    }

    for (let top = 4; top + spacing < tiles.length - 4; top += spacing) {
        for (let left = 4; left + spacing < tiles[0]!.length - 4; left += spacing) {
            if (random() > 0.48) continue
            const x = left + Math.floor(random(2, spacing - 2))
            const y = top + Math.floor(random(2, spacing - 2))
            if (!place(x, y) || clusterRandom() > 0.45) continue

            const first = Math.floor(clusterRandom(0, offsets.length))
            const target = Math.floor(clusterRandom(1, 3))
            let placed = 0
            for (let i = 0; i < offsets.length && placed < target; i++) {
                const [dx, dy] = offsets[(first + i) % offsets.length]!
                if (place(x + dx, y + dy)) placed++
            }
        }
    }
}

function blendColor(dark: number, light: number, tint: number) {
    const channel = (shift: number) =>
        Math.round(mix((dark >> shift) & 255, (light >> shift) & 255, tint)) << shift
    return channel(16) | channel(8) | channel(0)
}
