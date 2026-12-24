import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three'

/** Fenced vegetable plot with planted rows and a small tool shed. */
export function createVegetableGardenModel() {
    const root = new Group()
    root.name = 'Vegetable garden'

    const soil = new MeshStandardMaterial({ color: 0x4b3320, roughness: 1 })
    const wood = new MeshStandardMaterial({ color: 0x6a4b31, roughness: 1 })
    const leaves = new MeshStandardMaterial({ color: 0x3f7d35, roughness: 1 })
    const crop = new MeshStandardMaterial({ color: 0xd8892d, roughness: 0.9 })
    const roof = new MeshStandardMaterial({ color: 0x5a4631, roughness: 1 })

    const addBox = (
        name: string,
        material: MeshStandardMaterial,
        position: [number, number, number],
        size: [number, number, number],
    ) => {
        const mesh = new Mesh(new BoxGeometry(...size), material)
        mesh.name = name
        mesh.position.set(...position)
        mesh.castShadow = true
        mesh.receiveShadow = true
        root.add(mesh)
        return mesh
    }

    // Raised soil beds.
    for (const z of [-1.25, 0, 1.25]) {
        addBox('soil_bed', soil, [0, 0.14, z], [4.2, 0.28, 0.9])
        for (const x of [-1.55, -0.55, 0.45, 1.45]) {
            const plant = new Mesh(new CylinderGeometry(0.18, 0.25, 0.5, 6), leaves)
            plant.name = 'vegetable_plant'
            plant.position.set(x, 0.5, z)
            plant.castShadow = true
            root.add(plant)

            const produce = new Mesh(new BoxGeometry(0.2, 0.2, 0.2), crop)
            produce.name = 'vegetable_crop'
            produce.position.set(x + 0.08, 0.78, z)
            produce.castShadow = true
            root.add(produce)
        }
    }

    // Low fence around the plot.
    for (const x of [-2.35, 2.35]) {
        for (const z of [-1.8, -0.6, 0.6, 1.8]) {
            addBox('fence_post', wood, [x, 0.55, z], [0.18, 1.1, 0.18])
        }
        addBox('fence_rail', wood, [x, 0.75, 0], [0.12, 0.14, 3.8])
    }
    for (const z of [-1.8, 1.8]) {
        addBox('fence_rail', wood, [0, 0.75, z], [4.8, 0.14, 0.12])
    }

    // Small shelter for tools at the back of the plot.
    addBox('shed_wall_back', wood, [0, 0.95, -2.2], [2.1, 1.9, 0.2])
    addBox('shed_wall_left', wood, [-0.95, 0.95, -2.0], [0.2, 1.9, 0.6])
    addBox('shed_wall_right', wood, [0.95, 0.95, -2.0], [0.2, 1.9, 0.6])
    addBox('shed_roof', roof, [0, 2.0, -2.05], [2.4, 0.2, 1.0])

    return root
}
