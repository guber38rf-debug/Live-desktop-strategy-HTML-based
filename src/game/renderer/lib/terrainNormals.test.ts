import { expect, it } from 'bun:test'
import { BufferAttribute } from 'three'

import { updateTerrainNormals } from './terrainNormals'

function createGrid(width: number, height: number, tileSize: number) {
    const position = new BufferAttribute(new Float32Array(width * height * 3), 3)
    const normal = new BufferAttribute(new Float32Array(width * height * 3), 3)
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            position.setXYZ(y * width + x, x * tileSize, x * tileSize, y * tileSize)
        }
    }
    return { position, normal }
}

it('derives smooth analytic normals from the height grid', () => {
    const width = 3
    const height = 3
    const tileSize = 0.1
    const { position, normal } = createGrid(width, height, tileSize)

    updateTerrainNormals(position, normal, width, height, tileSize)

    // A constant slope along x produces the same normalized normal everywhere.
    const expected = 1 / Math.sqrt(2)
    for (let index = 0; index < width * height; index++) {
        expect(normal.getX(index)).toBeCloseTo(-expected, 5)
        expect(normal.getY(index)).toBeCloseTo(expected, 5)
        expect(normal.getZ(index)).toBeCloseTo(0, 5)
    }
})

it('updates only the neighborhood of locally changed heights', () => {
    const width = 5
    const height = 5
    const tileSize = 0.1
    const { position, normal } = createGrid(width, height, tileSize)
    updateTerrainNormals(position, normal, width, height, tileSize)
    const cornerBefore = normal.getY(0)

    const center = 2 * width + 2
    position.setY(center, 0.5)
    updateTerrainNormals(position, normal, width, height, tileSize, [center])

    // The raised center tilts its own normal and its neighbors, but not the far corner.
    expect(normal.getY(center)).toBeLessThan(0.95)
    expect(normal.getY(center - 1)).toBeLessThan(0.999)
    expect(normal.getY(0)).toBeCloseTo(cornerBefore, 6)
})
