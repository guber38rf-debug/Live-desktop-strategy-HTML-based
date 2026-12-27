import { type BufferAttribute } from 'three'

// Smooth normals derived from the height grid. Keeping them analytic avoids
// recomputing every triangle normal when only a few tiles change.
export function updateTerrainNormals(
    position: BufferAttribute,
    normal: BufferAttribute,
    width: number,
    height: number,
    tileSize: number,
    indices?: Iterable<number>,
) {
    const update = (index: number) => {
        const x = index % width
        const y = Math.floor(index / width)
        const left = y * width + Math.max(0, x - 1)
        const right = y * width + Math.min(width - 1, x + 1)
        const top = Math.max(0, y - 1) * width + x
        const bottom = Math.min(height - 1, y + 1) * width + x
        const spanX = x === 0 || x === width - 1 ? tileSize : tileSize * 2
        const spanZ = y === 0 || y === height - 1 ? tileSize : tileSize * 2
        const dx = (position.getY(right) - position.getY(left)) / spanX
        const dz = (position.getY(bottom) - position.getY(top)) / spanZ
        const length = Math.hypot(dx, 1, dz)
        normal.setXYZ(index, -dx / length, 1 / length, -dz / length)
    }

    if (!indices) {
        for (let index = 0; index < position.count; index++) update(index)
        normal.needsUpdate = true
        return
    }

    const dirty = new Set<number>()
    for (const index of indices) {
        const x = index % width
        const y = Math.floor(index / width)
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx
                const ny = y + dy
                if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
                dirty.add(ny * width + nx)
            }
        }
    }
    for (const index of dirty) {
        update(index)
        normal.addUpdateRange(index * 3, 3)
    }
    normal.needsUpdate = true
}
