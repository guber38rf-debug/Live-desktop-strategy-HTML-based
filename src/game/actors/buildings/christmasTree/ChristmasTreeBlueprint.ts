import { BuildingModel } from '+game/renderer/lib/BuildingModel'
import { type ActorBlueprint } from '+game/types'
import { type TileCodeGrid } from '+game/world/tileCodes'

import {
    ConeGeometry,
    CylinderGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    SphereGeometry,
} from 'three'

const grid: TileCodeGrid = [
    ['🟢', '🟢', '🟢'],
    ['🟢', '🛖', '🟢'],
    ['🟢', '🟢', '🟢'],
]

function createChristmasTreeModel() {
    const group = new Group()
    const needles = new MeshStandardMaterial({ color: 0x174b2b, roughness: 0.95 })
    const trunk = new MeshStandardMaterial({ color: 0x684326, roughness: 1 })
    const gold = new MeshStandardMaterial({ color: 0xffd36a, metalness: 0.35, roughness: 0.35, emissive: 0x7a4a08, emissiveIntensity: 0.35 })
    const red = new MeshStandardMaterial({ color: 0xc52f35, roughness: 0.4, emissive: 0x390609, emissiveIntensity: 0.25 })
    const blue = new MeshStandardMaterial({ color: 0x4d9cda, roughness: 0.4, emissive: 0x102a48, emissiveIntensity: 0.25 })

    const wood = new Mesh(new CylinderGeometry(0.13, 0.18, 1.15, 7), trunk)
    wood.position.y = 0.55
    wood.castShadow = true
    group.add(wood)

    for (let i = 0; i < 4; i++) {
        const radius = 1.05 - i * 0.19
        const height = 1.65 - i * 0.12
        const layer = new Mesh(new ConeGeometry(radius, height, 8), needles)
        layer.position.y = 1.15 + i * 0.68
        layer.castShadow = true
        layer.receiveShadow = true
        group.add(layer)
    }

    const star = new Mesh(new SphereGeometry(0.19, 8, 6), gold)
    star.position.y = 4.0
    group.add(star)

    const ornaments = [
        [-0.48, 1.75, 0.72], [0.5, 1.95, 0.55], [0.12, 2.55, 0.72],
        [-0.62, 2.8, 0.25], [0.58, 3.05, 0.1], [-0.2, 3.35, 0.28],
        [0.1, 1.4, -0.78], [-0.42, 2.35, -0.5], [0.38, 2.75, -0.45],
    ] as const
    ornaments.forEach(([x, y, z], index) => {
        const ball = new Mesh(
            new SphereGeometry(0.105, 7, 5),
            index % 3 === 0 ? gold : index % 3 === 1 ? red : blue,
        )
        ball.position.set(x, y, z)
        group.add(ball)
    })
    group.scale.setScalar(0.72)
    return group
}

export class ChristmasTreeBlueprint implements ActorBlueprint {
    public readonly height = 4
    public readonly grid = grid
    public readonly buildingModel = new BuildingModel(Promise.resolve(createChristmasTreeModel()))

    public getPlaceholder(seed?: number) {
        return this.buildingModel.createModel(seed)
    }

    public getGrid() {
        return this.grid
    }
}

export const christmasTreeBlueprint = new ChristmasTreeBlueprint()
