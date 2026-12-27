import { MeadowTile, WaterTile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { expect, it } from 'bun:test'
import { BufferAttribute } from 'three'

import { TerrainSurfaceWeights } from './terrainSurface'

function createWorld(width: number, height: number) {
    return new World(
        Array.from({ length: height }, (_, y) =>
            Array.from({ length: width }, (_, x) => {
                const tile = x < width / 2 ? new MeadowTile() : new WaterTile()
                tile.height = 0
                return tile
            }),
        ),
        [],
        18,
    )
}

function weightsAt(attribute: BufferAttribute, index: number) {
    return [
        attribute.getX(index),
        attribute.getY(index),
        attribute.getZ(index),
        attribute.getW(index),
    ] as const
}

it('blends surface weights across tile boundaries and keeps them normalized', () => {
    const width = 6
    const height = 6
    const world = createWorld(width, height)
    const attribute = new BufferAttribute(new Float32Array(width * height * 4), 4)
    const surface = new TerrainSurfaceWeights(world)

    surface.computeAll(attribute)

    for (let index = 0; index < width * height; index++) {
        const [grass, dry, dirt, stone] = weightsAt(attribute, index)
        expect(grass + dry + dirt + stone).toBeLessThanOrEqual(1.0001)
    }

    const meadow = weightsAt(attribute, 2 * width + 1)
    expect(meadow[0]).toBeGreaterThan(0.5)

    const water = weightsAt(attribute, 2 * width + 4)
    expect(water[2] + water[3]).toBeGreaterThan(0.8)

    // The 5x5 blur softens the hard meadow/water seam into intermediate weights.
    const meadowEdge = weightsAt(attribute, 2 * width + 2)
    const waterEdge = weightsAt(attribute, 2 * width + 3)
    expect(meadowEdge[2] + meadowEdge[3]).toBeGreaterThan(0.01)
    expect(waterEdge[0]).toBeGreaterThan(0.01)
})

it('updates blurred weights near edited tiles without touching distant ones', () => {
    const width = 8
    const height = 8
    const world = createWorld(width, height)
    const attribute = new BufferAttribute(new Float32Array(width * height * 4), 4)
    const surface = new TerrainSurfaceWeights(world)
    surface.computeAll(attribute)
    const farBefore = weightsAt(attribute, 0)
    const edited = 5 * width + 5
    const editedBefore = weightsAt(attribute, edited)

    world.setTile([5, 5], new MeadowTile())
    surface.update([edited], attribute)

    expect(weightsAt(attribute, edited)).not.toEqual(editedBefore)
    expect(weightsAt(attribute, 0)).toEqual(farBefore)
})
