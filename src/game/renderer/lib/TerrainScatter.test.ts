import { config } from '+config'
import { MeadowTile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { expect, it } from 'bun:test'
import { type Group, InstancedMesh } from 'three'

import { TerrainScatter } from './TerrainScatter'

function createWorld(width: number, height: number) {
    return new World(
        Array.from({ length: height }, () =>
            Array.from({ length: width }, () => {
                const tile = new MeadowTile()
                tile.height = 0
                return tile
            }),
        ),
        [],
        18,
    )
}

function findInstancedMesh(group: Group) {
    return group.children.find(
        (child): child is InstancedMesh => child instanceof InstancedMesh,
    )
}

it('limits grass and decoration instances and respects config toggles', () => {
    const previousGrass = config.renderer.terrainGrass
    const previousDecorations = config.renderer.terrainDecorations
    config.renderer.terrainGrass = true
    config.renderer.terrainDecorations = true
    const scatter = new TerrainScatter(createWorld(64, 64), 0.1)
    try {
        scatter.init()
        const [grassGroup, decorGroup] = scatter.group.children as [Group, Group]
        const grass = findInstancedMesh(grassGroup)
        const decor = findInstancedMesh(decorGroup)
        expect(grassGroup.visible).toBe(true)
        expect(decorGroup.visible).toBe(true)
        expect(grass).toBeDefined()
        expect(decor).toBeDefined()
        expect(grass!.count).toBeGreaterThan(0)
        expect(grass!.count).toBeLessThanOrEqual(16000)
        expect(decor!.count).toBeGreaterThan(0)
        expect(decor!.count).toBeLessThanOrEqual(900)

        config.renderer.terrainGrass = false
        config.renderer.terrainDecorations = false
        scatter.sync()
        expect(grassGroup.visible).toBe(false)
        expect(decorGroup.visible).toBe(false)

        config.renderer.terrainGrass = true
        config.renderer.terrainDecorations = true
        scatter.sync()
        expect(grassGroup.visible).toBe(true)
        expect(decorGroup.visible).toBe(true)
    } finally {
        config.renderer.terrainGrass = previousGrass
        config.renderer.terrainDecorations = previousDecorations
        scatter.destroy()
    }
})
