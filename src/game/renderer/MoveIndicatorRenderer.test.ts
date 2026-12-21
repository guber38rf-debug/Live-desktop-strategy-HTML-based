import { config } from '+config'
import type { Game } from '+game/Game'

import { expect, test } from 'bun:test'
import { type Group, type Mesh, type MeshBasicMaterial, Vector3 } from 'three'

import { MoveIndicatorRenderer } from './MoveIndicatorRenderer'

function createGameStub(heights: Record<string, number> = {}) {
    return {
        world: {
            hasTile: ([x, y]: [number, number]) => {
                const key = `${x},${y}`
                if (key in heights) return { height: heights[key]! }
                return { height: 0 }
            },
        },
    } as unknown as Game
}

test('spawns expanding rings, target dots, and rising motes and cleans up after duration', () => {
    const renderer = new MoveIndicatorRenderer(createGameStub())
    const tileSize = config.renderer.tileSize

    renderer.spawn(
        [
            { x: 10, y: 12, height: 1 },
            { x: 11, y: 12, height: 1 },
        ],
        'ground',
    )

    expect(renderer.activeCount).toBe(1)
    expect(renderer.group.children.length).toBe(1)

    const effectGroup = renderer.group.children[0] as Group
    // 2 rings + 2 dots + 6 motes
    expect(effectGroup.children.length).toBe(10)

    const primaryRing = effectGroup.children[0] as Mesh
    const primaryDot = effectGroup.children[2] as Mesh
    const firstMote = effectGroup.children[4] as Mesh

    expect(primaryRing.position.x).toBeCloseTo(10 * tileSize)
    expect(primaryRing.position.z).toBeCloseTo(12 * tileSize)
    expect(primaryRing.position.y).toBeGreaterThan(1 * tileSize)
    expect(primaryDot.position.x).toBeCloseTo(10 * tileSize)

    const initialRingScale = primaryRing.scale.x
    const initialMoteY = firstMote.position.y

    renderer.render({ deltaTime: 0.1, elapsedTime: 0.1 })
    renderer.render({ deltaTime: 0.1, elapsedTime: 0.2 })

    expect(primaryRing.scale.x).toBeGreaterThan(initialRingScale)
    expect(firstMote.position.y).toBeGreaterThan(initialMoteY)
    expect((primaryRing.material as MeshBasicMaterial).opacity).toBeGreaterThan(0)

    // Advance past full duration (~0.9s)
    for (let i = 0; i < 15; i++) {
        renderer.render({ deltaTime: 0.1, elapsedTime: 0.3 + i * 0.1 })
    }

    expect(renderer.activeCount).toBe(0)
    expect(renderer.group.children.length).toBe(0)
    renderer.destroy()
})

test('renders raised surface indicators at wall elevation with distinct color and horizontal orientation', () => {
    const renderer = new MoveIndicatorRenderer(
        createGameStub({ '4,5': 0, '5,5': 0, '6,5': 2 }),
    )
    const tileSize = config.renderer.tileSize

    renderer.spawn([{ x: 5, y: 5, height: 3.3, halfWidth: 0.45 }], 'surface')
    renderer.spawn([{ x: 5, y: 5, height: 0 }], 'ground')

    const surfaceGroup = renderer.group.children[0] as Group
    const groundGroup = renderer.group.children[1] as Group

    const surfaceRing = surfaceGroup.children[0] as Mesh
    const groundRing = groundGroup.children[0] as Mesh

    // Raised surface sits at 3.3 * tileSize + lift
    expect(surfaceRing.position.y).toBeGreaterThan(3.3 * tileSize)
    expect(groundRing.position.y).toBeLessThan(0.5 * tileSize)

    // Distinct colors for surface vs ground
    const surfaceColor = (surfaceRing.material as MeshBasicMaterial).color.getHex()
    const groundColor = (groundRing.material as MeshBasicMaterial).color.getHex()
    expect(surfaceColor).not.toBe(groundColor)

    // Surface stays level while sloped ground tilts
    const surfaceUp = new Vector3(0, 1, 0).applyQuaternion(surfaceRing.quaternion)
    const groundUp = new Vector3(0, 1, 0).applyQuaternion(groundRing.quaternion)
    expect(surfaceUp.y).toBeCloseTo(1, 5)
    expect(groundUp.x).toBeLessThan(-0.1)

    renderer.destroy()
    expect(renderer.activeCount).toBe(0)
})

test('caps active effects when spammed and ignores empty targets', () => {
    const renderer = new MoveIndicatorRenderer(createGameStub())

    renderer.spawn([], 'ground')
    expect(renderer.activeCount).toBe(0)

    for (let i = 0; i < 20; i++) {
        renderer.spawn([{ x: i, y: i, height: 0 }], 'ground')
    }

    expect(renderer.activeCount).toBe(12)
    expect(renderer.group.children.length).toBe(12)

    renderer.destroy()
    expect(renderer.activeCount).toBe(0)
    expect(renderer.group.children.length).toBe(0)
})
