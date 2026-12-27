import { createTerrainNoise, smooth } from '+game/world/terrainNoise'
import { TileType } from '+game/world/types'
import { type World } from '+game/world/World'

import { type BufferAttribute } from 'three'

const BLUR_RADIUS = 2
const BLUR_KERNEL = [1, 4, 6, 4, 1] as const

// Per-vertex surface weights: grass, dry grass, dirt, stone. The remaining
// weight is rock, so the four channels always sum to at most one.
export class TerrainSurfaceWeights {
    private readonly width: number
    private readonly height: number
    private readonly raw: Float32Array
    private readonly noise: ReturnType<typeof createTerrainNoise>

    constructor(private readonly world: World) {
        const [width, height] = world.getSize()
        this.width = width
        this.height = height
        this.raw = new Float32Array(width * height * 4)
        this.noise = createTerrainNoise((world.seed ?? 0) ^ 0x5f3a91)
    }

    public computeAll(attribute: BufferAttribute) {
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) this.computeRaw(x, y)
        }
        // Separable 5x5 blur: two 5-tap passes instead of 25 taps per vertex.
        const temp = new Float32Array(this.width * this.height * 4)
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                let grass = 0
                let dry = 0
                let dirt = 0
                let stone = 0
                for (let dx = -BLUR_RADIUS; dx <= BLUR_RADIUS; dx++) {
                    const nx = Math.min(this.width - 1, Math.max(0, x + dx))
                    const weight = BLUR_KERNEL[dx + BLUR_RADIUS]!
                    const offset = (y * this.width + nx) * 4
                    grass += this.raw[offset]! * weight
                    dry += this.raw[offset + 1]! * weight
                    dirt += this.raw[offset + 2]! * weight
                    stone += this.raw[offset + 3]! * weight
                }
                const offset = (y * this.width + x) * 4
                temp[offset] = grass / 16
                temp[offset + 1] = dry / 16
                temp[offset + 2] = dirt / 16
                temp[offset + 3] = stone / 16
            }
        }
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                let grass = 0
                let dry = 0
                let dirt = 0
                let stone = 0
                for (let dy = -BLUR_RADIUS; dy <= BLUR_RADIUS; dy++) {
                    const ny = Math.min(this.height - 1, Math.max(0, y + dy))
                    const weight = BLUR_KERNEL[dy + BLUR_RADIUS]!
                    const offset = (ny * this.width + x) * 4
                    grass += temp[offset]! * weight
                    dry += temp[offset + 1]! * weight
                    dirt += temp[offset + 2]! * weight
                    stone += temp[offset + 3]! * weight
                }
                attribute.setXYZW(
                    y * this.width + x,
                    grass / 16,
                    dry / 16,
                    dirt / 16,
                    stone / 16,
                )
            }
        }
        attribute.needsUpdate = true
    }

    public update(indices: Iterable<number>, attribute: BufferAttribute) {
        const changed = Array.from(indices)
        const rawDirty = new Set<number>()
        const vertexDirty = new Set<number>()
        for (const index of changed) {
            const x = index % this.width
            const y = Math.floor(index / this.width)
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const nx = x + dx
                    const ny = y + dy
                    if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height)
                        continue
                    rawDirty.add(ny * this.width + nx)
                }
            }
            for (let dy = -BLUR_RADIUS - 1; dy <= BLUR_RADIUS + 1; dy++) {
                for (let dx = -BLUR_RADIUS - 1; dx <= BLUR_RADIUS + 1; dx++) {
                    const nx = x + dx
                    const ny = y + dy
                    if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height)
                        continue
                    vertexDirty.add(ny * this.width + nx)
                }
            }
        }
        for (const index of rawDirty) {
            this.computeRaw(index % this.width, Math.floor(index / this.width))
        }
        for (const index of vertexDirty) {
            const x = index % this.width
            const y = Math.floor(index / this.width)
            this.writeBlurred(x, y, attribute)
            attribute.addUpdateRange(index * 4, 4)
        }
        attribute.needsUpdate = true
    }

    private computeRaw(x: number, y: number) {
        const tile = this.world.tiles[y]![x]!
        const wornPath =
            tile.type === TileType.ImportantFootpath ||
            (tile.type === TileType.Footpath && tile.buildingId !== undefined)
        const ground = wornPath ? (tile.previousTile ?? tile) : tile
        const variation = smooth(
            0.5 + 0.5 * this.noise.layered(x / 11, y / 11),
        )

        let grass = 0
        let dry = 0
        let dirt = 0
        let stone = 0
        switch (ground.type) {
            case TileType.Meadow:
                dry = 0.1 + 0.22 * variation
                grass = 1 - dry
                break
            case TileType.Forest:
                dirt = 0.28 + 0.18 * variation
                dry = 0.08
                grass = 1 - dirt - dry
                break
            case TileType.Overgrown:
                dirt = 0.2 + 0.1 * variation
                grass = 1 - dirt
                break
            case TileType.Sand:
                dry = 0.62 + 0.16 * variation
                dirt = 1 - dry
                break
            case TileType.Step:
                stone = 0.52 + 0.12 * variation
                break
            case TileType.Rock:
                stone = 0.22 + 0.1 * variation
                break
            case TileType.Water:
                dirt = 0.55
                stone = 0.45
                break
            case TileType.Wall:
            case TileType.Inside:
                dirt = 0.7
                stone = 0.3
                break
            case TileType.Footpath:
            case TileType.ImportantFootpath:
                dirt = 0.84 + 0.08 * variation
                dry = 1 - dirt
                break
            default:
                dirt = 0.55 + 0.15 * variation
                grass = 1 - dirt
                break
        }

        if (ground.type !== TileType.Step && ground.type !== TileType.Rock) {
            const height = tile.height
            let slope = 0
            for (const [dx, dy] of [
                [-1, 0],
                [1, 0],
                [0, -1],
                [0, 1],
            ] as const) {
                const neighbor = this.world.hasTile([x + dx, y + dy])
                if (neighbor) slope = Math.max(slope, Math.abs(height - neighbor.height))
            }
            const rockiness = Math.max(
                smooth((slope - 0.85) / 1.4),
                smooth((height - 21) / 8) * 0.65,
            )
            if (rockiness > 0) {
                const keep = 1 - rockiness * 0.85
                grass *= keep
                dry *= keep
                dirt *= keep
                stone = stone * keep + rockiness * 0.35
            }
        }

        const sum = grass + dry + dirt + stone
        if (sum > 1) {
            grass /= sum
            dry /= sum
            dirt /= sum
            stone /= sum
        }
        const offset = (y * this.width + x) * 4
        this.raw[offset] = grass
        this.raw[offset + 1] = dry
        this.raw[offset + 2] = dirt
        this.raw[offset + 3] = stone
    }

    private writeBlurred(x: number, y: number, attribute: BufferAttribute) {
        let grass = 0
        let dry = 0
        let dirt = 0
        let stone = 0
        let total = 0
        for (let dy = -BLUR_RADIUS; dy <= BLUR_RADIUS; dy++) {
            const ny = Math.min(this.height - 1, Math.max(0, y + dy))
            const wy = BLUR_KERNEL[dy + BLUR_RADIUS]!
            for (let dx = -BLUR_RADIUS; dx <= BLUR_RADIUS; dx++) {
                const nx = Math.min(this.width - 1, Math.max(0, x + dx))
                const weight = wy * BLUR_KERNEL[dx + BLUR_RADIUS]!
                const offset = (ny * this.width + nx) * 4
                grass += this.raw[offset]! * weight
                dry += this.raw[offset + 1]! * weight
                dirt += this.raw[offset + 2]! * weight
                stone += this.raw[offset + 3]! * weight
                total += weight
            }
        }
        const index = y * this.width + x
        attribute.setXYZW(
            index,
            grass / total,
            dry / total,
            dirt / total,
            stone / total,
        )
    }
}
