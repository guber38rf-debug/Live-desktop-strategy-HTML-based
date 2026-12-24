import {
    BoxGeometry,
    CylinderGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    PlaneGeometry,
} from 'three'

/** Small wooden fishing shack with a drying net and fish barrels. */
export function createFishingHutModel() {
    const root = new Group()
    root.name = 'Fishing hut'

    const wood = new MeshStandardMaterial({ color: 0x765238, roughness: 1 })
    const darkWood = new MeshStandardMaterial({ color: 0x493326, roughness: 1 })
    const thatch = new MeshStandardMaterial({
        color: 0x8c7949,
        roughness: 1,
        side: 2,
    })
    const net = new MeshStandardMaterial({
        color: 0x9b9a7c,
        roughness: 1,
        wireframe: true,
    })
    const barrel = new MeshStandardMaterial({ color: 0x62432e, roughness: 1 })

    const addBox = (
        name: string,
        material: MeshStandardMaterial,
        position: [number, number, number],
        size: [number, number, number],
        rotationZ = 0,
    ) => {
        const mesh = new Mesh(new BoxGeometry(...size), material)
        mesh.name = name
        mesh.position.set(...position)
        mesh.rotation.z = rotationZ
        mesh.castShadow = true
        mesh.receiveShadow = true
        root.add(mesh)
        return mesh
    }

    // Raised timber floor and four supporting posts.
    addBox('wood_floor', wood, [0, 0.18, 0], [4.8, 0.22, 4.2])
    for (const x of [-1.9, 1.9]) {
        for (const z of [-1.55, 1.55]) {
            addBox('support_post', darkWood, [x, 1.25, z], [0.18, 2.3, 0.18])
        }
    }

    // Back and side walls, leaving the front open as a working porch.
    addBox('back_wall', wood, [0, 1.25, -1.55], [3.9, 2.0, 0.14])
    for (const x of [-1.9, 1.9]) {
        addBox('side_wall', wood, [x, 1.05, -0.45], [0.14, 1.65, 2.2])
    }
    addBox('front_beam', darkWood, [0, 2.15, 1.5], [3.9, 0.16, 0.16])

    // Sloping thatched roof.
    addBox('left_roof', thatch, [-1.0, 2.65, -0.05], [2.5, 0.2, 4.7], -0.48)
    addBox('right_roof', thatch, [1.0, 2.65, -0.05], [2.5, 0.2, 4.7], 0.48)
    addBox('roof_ridge', darkWood, [0, 3.25, -0.05], [0.18, 0.18, 4.8])

    // Hanging fishing net on the side of the porch.
    const netMesh = new Mesh(new PlaneGeometry(1.45, 1.25, 8, 7), net)
    netMesh.name = 'drying_fishing_net'
    netMesh.position.set(2.02, 1.35, 0.25)
    netMesh.rotation.y = Math.PI / 2
    root.add(netMesh)

    // Two barrels beside the working area.
    for (const [x, z] of [[-1.25, 1.35], [1.15, 1.25]] as const) {
        const mesh = new Mesh(new CylinderGeometry(0.38, 0.32, 0.75, 10), barrel)
        mesh.name = 'fish_barrel'
        mesh.position.set(x, 0.65, z)
        mesh.castShadow = true
        mesh.receiveShadow = true
        root.add(mesh)
    }

    // Short wooden landing at the front.
    addBox('landing', wood, [0, 0.08, 2.45], [2.6, 0.16, 1.0])
    for (let x = -1.0; x <= 1.0; x += 0.5) {
        addBox('landing_plank', darkWood, [x, 0.18, 2.45], [0.045, 0.04, 0.95])
    }

    return root
}
