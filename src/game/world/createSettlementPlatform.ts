import { createTerrainNoise, mix, smooth } from './terrainNoise'
import { MeadowTile, RockTile, SandTile, StepTile } from './Tile'
import { type TileGrid, TileType } from './types'
import { SHORE_OVERLAP, type WaterRegion } from './water'
import { type Position } from '../types'

/**
 * Guaranteed flat settlement platform.
 *
 * The platform is kept perfectly flat, dry, clear of obstacles and buildable.
 * Outside it, the terrain is eased from the platform height back to the
 * natural landscape over a wide, noise-warped transition so the edge of the
 * platform never looks like a cut cliff. Land near existing water keeps its
 * natural bank height while water inside the platform (and an uneven shoreline
 * fringe right around it) is filled with gently rising dry ground.
 */
export const SETTLEMENT_PLATFORM_HALF = 64
export const PLATFORM_HEIGHT = 0
// Maximum width of the terrain transition outside the platform. The map has
// 39-40 free rows above/below the platform, so this stays inside the map.
export const PLATFORM_TRANSITION = 32
// Water that would touch the platform is replaced by a dry shelf whose outer
// rim is high enough to hide the water mesh's shoreline overlap.
const BANK_SHELF = SHORE_OVERLAP + 1
const MAX_WATER_DISTANCE = 40

export interface PlatformOptions {
    centerX: number
    centerY: number
    half?: number
    height?: number
    seed?: number
    transition?: number
    waterRegions?: WaterRegion[]
}

export interface PlatformRect {
    left: number
    top: number
    right: number
    bottom: number
}

const blendColor = (dark: number, light: number, tint: number) => {
    const channel = (shift: number) =>
        Math.round(mix((dark >> shift) & 255, (light >> shift) & 255, tint)) << shift
    return channel(16) | channel(8) | channel(0)
}

export function createSettlementPlatform(
    tiles: TileGrid,
    options: PlatformOptions,
): PlatformRect | undefined {
    const height = tiles.length
    const width = tiles[0]!.length
    const cx = Math.min(Math.max(0, Math.floor(options.centerX)), width - 1)
    const cy = Math.min(Math.max(0, Math.floor(options.centerY)), height - 1)
    const half = Math.max(1, options.half ?? SETTLEMENT_PLATFORM_HALF)
    const platformHeight = typeof options.height === 'number' ? options.height : PLATFORM_HEIGHT
    const transition = Math.max(0, options.transition ?? PLATFORM_TRANSITION)

    let left = cx - half
    let top = cy - half
    let right = cx + half
    let bottom = cy + half
    if (left < 0) left = 0
    if (top < 0) top = 0
    if (right >= width) right = width - 1
    if (bottom >= height) bottom = height - 1
    if (right <= left || bottom <= top) return undefined

    const seed = options.seed ?? 0x5e771e3
    const noise = createTerrainNoise(seed ^ 0x27c4a1b9)
    const contourNoise = createTerrainNoise(seed ^ 0x6b1f95d3)
    const widthNoise = createTerrainNoise(seed ^ 0x3d9a70f1)
    const cellCount = width * height

    const original = new Float64Array(cellCount)
    const target = new Float64Array(cellCount)
    // 0 = unchanged, 1 = flat platform, 2 = transition terrain, 3 = dry shore.
    const cellKind = new Uint8Array(cellCount)
    // Replacement tile: 0 = keep original class, 1 = Meadow, 2 = Sand.
    const replaceKind = new Uint8Array(cellCount)
    const removedWater = new Set<number>()
    const clearedRocks = new Set<number>()

    const inPlatform = (x: number, y: number) =>
        x >= left && x <= right && y >= top && y <= bottom
    const rectDistance = (x: number, y: number) => {
        const dx = Math.max(left - x, 0, x - right)
        const dy = Math.max(top - y, 0, y - bottom)
        return Math.hypot(dx, dy)
    }

    const waterLevel = new Map<number, number>()
    for (const region of options.waterRegions ?? []) {
        if (region.kind === 'lake') {
            for (const [x, y] of region.tiles) {
                if (x >= 0 && x < width && y >= 0 && y < height)
                    waterLevel.set(y * width + x, region.elevation)
            }
        } else if (region.kind === 'drainage') {
            for (const [x, y, elevation] of region.samples) {
                if (x >= 0 && x < width && y >= 0 && y < height)
                    waterLevel.set(y * width + x, elevation)
            }
        }
    }

    // Snapshot the original height field and locate water bodies so the
    // transition around them can keep natural banks.
    const waterDistance = new Int16Array(cellCount).fill(-1)
    const queue = new Int32Array(cellCount)
    let head = 0
    let tail = 0
    for (let y = 0; y < height; y++) {
        const row = tiles[y]!
        for (let x = 0; x < width; x++) {
            const index = y * width + x
            const tile = row[x]!
            original[index] = tile.height
            target[index] = tile.height
            if (tile.type === TileType.Water) {
                waterDistance[index] = 0
                queue[tail++] = index
            }
        }
    }
    // Cheap multi-source Chebyshev distance to the nearest natural water tile.
    while (head < tail) {
        const index = queue[head++]!
        const distance = waterDistance[index]!
        if (distance >= MAX_WATER_DISTANCE) continue
        const x = index % width
        const y = (index - x) / width
        for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy
            if (ny < 0 || ny >= height) continue
            for (let dx = -1; dx <= 1; dx++) {
                if (!dx && !dy) continue
                const nx = x + dx
                if (nx < 0 || nx >= width) continue
                const next = ny * width + nx
                if (waterDistance[next]! >= 0) continue
                waterDistance[next] = distance + 1
                queue[tail++] = next
            }
        }
    }

    // Remove entire rock clusters that touch the platform, instead of slicing
    // a boulder along the platform edge.
    const rockSeen = new Uint8Array(cellCount)
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const start = y * width + x
            if (rockSeen[start] || tiles[y]![x]!.type !== TileType.Rock) continue
            const component: number[] = []
            const open = [start]
            rockSeen[start] = 1
            let touchesPlatform = false
            for (const index of open) {
                component.push(index)
                const cx2 = index % width
                const cy2 = (index - cx2) / width
                if (inPlatform(cx2, cy2)) touchesPlatform = true
                for (const [dx, dy] of [
                    [-1, 0],
                    [1, 0],
                    [0, -1],
                    [0, 1],
                ] as const) {
                    const nx = cx2 + dx
                    const ny = cy2 + dy
                    if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue
                    const next = ny * width + nx
                    if (rockSeen[next] || tiles[ny]![nx]!.type !== TileType.Rock)
                        continue
                    rockSeen[next] = 1
                    open.push(next)
                }
            }
            if (touchesPlatform) {
                for (const index of component) clearedRocks.add(index)
            }
        }
    }

    // Classify every cell: platform interior, transition terrain, shore fringe,
    // or untouched natural landscape.
    for (let y = 0; y < height; y++) {
        const row = tiles[y]!
        for (let x = 0; x < width; x++) {
            const index = y * width + x
            const tile = row[x]!
            if (inPlatform(x, y)) {
                cellKind[index] = 1
                replaceKind[index] = 1
                target[index] = platformHeight
                if (tile.type === TileType.Water) removedWater.add(index)
                continue
            }

            const dist = rectDistance(x, y)
            const contour = contourNoise.layered(x / 13 + 3.7, y / 13 - 8.1)
            const widthVariation = widthNoise.layered(x / 22 - 11.3, y / 22 + 4.9)
            const baseWidth = Math.max(
                1,
                transition * (0.8 + 0.2 * widthVariation),
            )

            if (tile.type === TileType.Water) {
                const level =
                    waterLevel.get(index) ??
                    (original[index] ?? platformHeight) + 0.35
                const bankTop = Math.max(platformHeight + 0.2, level + 0.3)
                const ramp =
                    Math.max(1.5, (bankTop - platformHeight) * 0.95) *
                    (0.88 + 0.24 * (0.5 + 0.5 * contour))
                const shoreWidth = ramp + BANK_SHELF
                if (dist <= shoreWidth) {
                    removedWater.add(index)
                    cellKind[index] = 3
                    const t = smooth(Math.min(1, Math.max(0, (dist - 0.6) / ramp)))
                    target[index] =
                        mix(platformHeight, bankTop, t) +
                        0.04 * contour * Math.min(1, dist / ramp)
                    replaceKind[index] = dist > ramp - 0.25 ? 2 : 1
                }
                continue
            }

            const rockCleared = clearedRocks.has(index)
            if (dist > transition + 4 && !rockCleared) continue

            const heightDiff = Math.abs(original[index]! - platformHeight)
            // Keep transitions gentle: wider for taller terrain, narrower near
            // water so natural banks keep their shape instead of being lowered.
            const heightWidth = Math.min(
                baseWidth,
                Math.max(6, heightDiff * 1.3),
            )
            const waterDist =
                waterDistance[index]! >= 0 ? waterDistance[index]! : MAX_WATER_DISTANCE
            const waterWidth = Math.min(baseWidth, 8 + 0.6 * waterDist)
            const widthHere = Math.max(heightWidth, waterWidth)
            const warp = contour * 3 * Math.min(1, dist / 8)
            const t = smooth(
                Math.min(1, Math.max(0, (dist + warp) / widthHere)),
            )

            if (dist <= widthHere + 4) {
                cellKind[index] = 2
                target[index] = mix(platformHeight, original[index]!, t)
                if (tile.type === TileType.Step || rockCleared) {
                    replaceKind[index] = 1
                }
            } else if (rockCleared) {
                replaceKind[index] = 1
            }
        }
    }

    // Soften remaining local steps (cliff faces) inside the transition with a
    // couple of small fire-averaging passes while keeping the platform,
    // untouched landscape and shoreline rim fixed.
    if (transition > 0) {
        for (let pass = 0; pass < 2; pass++) {
            const next = target.slice()
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    const index = y * width + x
                    if (cellKind[index] !== 2) continue
                    let sum = 0
                    let weights = 0
                    for (let dy = -1; dy <= 1; dy++) {
                        const ny = Math.min(height - 1, Math.max(0, y + dy))
                        for (let dx = -1; dx <= 1; dx++) {
                            const nx = Math.min(width - 1, Math.max(0, x + dx))
                            const weight =
                                (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1)
                            sum += target[ny * width + nx]! * weight
                            weights += weight
                        }
                    }
                    next[index] = sum / weights
                }
            }
            target.set(next)
        }
    }

    const meadowColor = (x: number, y: number) => {
        const cover = noise.layered(x / 28 + 9, y / 28 - 12)
        const detail = noise.layered(x / 6 - 16, y / 6 + 7)
        const tint = smooth(0.49 + 0.64 * detail + 0.44 * cover)
        return blendColor(0x2b431b, 0x577938, tint)
    }
    const sandColor = (x: number, y: number) => {
        const detail = noise.layered(x / 8 + 4, y / 8 - 3)
        const tint = smooth(0.5 + 0.4 * detail)
        return blendColor(0x736042, 0xa18c63, tint)
    }

    for (let y = 0; y < height; y++) {
        const row = tiles[y]!
        for (let x = 0; x < width; x++) {
            const index = y * width + x
            const replacementKind = replaceKind[index]!
            const originalTile = row[x]!
            if (replacementKind === 1) {
                const tile = new MeadowTile()
                tile.height = target[index]!
                tile.treeChance = 0
                tile.color =
                    originalTile.type === TileType.Step
                        ? blendColor(meadowColor(x, y), originalTile.color, 0.25)
                        : meadowColor(x, y)
                row[x] = tile
            } else if (replacementKind === 2) {
                const tile = new SandTile()
                tile.height = target[index]!
                tile.treeChance = 0
                tile.color = sandColor(x, y)
                row[x] = tile
            } else if (cellKind[index] === 2) {
                originalTile.height = target[index]!
            }
        }
    }

    // Water regions must agree with the now-dry platform and shoreline fringe.
    if (options.waterRegions) {
        const regions = options.waterRegions
        const isRemainingWater = (x: number, y: number) =>
            x >= 0 && x < width &&
            y >= 0 && y < height &&
            !removedWater.has(y * width + x) &&
            tiles[y]![x]!.type === TileType.Water

        for (const region of regions) {
            if (region.kind === 'lake') {
                region.tiles = region.tiles.filter(([x, y]) =>
                    isRemainingWater(x, y),
                )
            } else if (region.kind === 'drainage') {
                region.samples = region.samples.filter(([x, y]) =>
                    isRemainingWater(x, y),
                )
            }
        }
        for (let i = regions.length - 1; i >= 0; i--) {
            const region = regions[i]!
            if (region.kind === 'lake' && region.tiles.length === 0) {
                regions.splice(i, 1)
            }
        }
    }

    return { left, top, right, bottom }
}

export function isPositionInPlatform(position: Position, platform: PlatformRect): boolean {
    const [x, y] = position
    return x >= platform.left && x <= platform.right && y >= platform.top && y <= platform.bottom
}
