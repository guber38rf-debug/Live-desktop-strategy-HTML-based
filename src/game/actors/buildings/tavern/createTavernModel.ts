import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three'

/** Timber tavern with a warm roof, chimney, sign and barrels. */
export function createTavernModel() {
    const root = new Group()
    root.name = 'Tavern'

    const walls = new MeshStandardMaterial({ color: 0xc9a574, roughness: 1 })
    const timber = new MeshStandardMaterial({ color: 0x5b3a24, roughness: 1 })
    const roof = new MeshStandardMaterial({ color: 0x7d3427, roughness: 1 })
    const stone = new MeshStandardMaterial({ color: 0x777069, roughness: 1 })
    const glow = new MeshStandardMaterial({
        color: 0xffc56b,
        emissive: 0xff9b2f,
        emissiveIntensity: 0.45,
        roughness: 0.8,
    })
    const barrel = new MeshStandardMaterial({ color: 0x6f4a2e, roughness: 1 })
    const sign = new MeshStandardMaterial({ color: 0xe0b95c, roughness: 0.8 })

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

    // Main timber-framed hall.
    addBox('tavern_walls', walls, [0, 1.5, -0.25], [4.2, 3, 2.7])
    addBox('tavern_base', stone, [0, 0.18, -0.25], [4.5, 0.36, 3])

    // Corner posts and cross beams.
    for (const x of [-2.15, 2.15]) {
        for (const z of [-1.6, 1.1]) {
            addBox('tavern_post', timber, [x, 1.5, z], [0.22, 3.1, 0.22])
        }
    }
    addBox('tavern_beam', timber, [0, 2.9, 1.15], [4.5, 0.22, 0.24])
    addBox('tavern_beam_mid', timber, [0, 1.7, 1.15], [4.5, 0.18, 0.2])

    // Steep roof.
    addBox('tavern_roof', roof, [0, 3.4, -0.25], [4.9, 0.32, 3.3])
    addBox('tavern_roof_upper', roof, [0, 3.85, -0.25], [3.2, 0.34, 2.6])
    addBox('tavern_roof_top', roof, [0, 4.25, -0.25], [1.4, 0.32, 1.7])

    // Chimney.
    addBox('tavern_chimney', stone, [1.45, 4.1, -1.0], [0.65, 2.2, 0.65])
    addBox('tavern_chimney_cap', timber, [1.45, 5.22, -1.0], [0.8, 0.16, 0.8])

    // Door, windows and a hanging sign.
    addBox('tavern_door', timber, [0, 1.05, 1.16], [0.95, 2.0, 0.12])
    for (const x of [-1.45, 1.45]) {
        addBox('tavern_window', glow, [x, 1.9, 1.16], [0.72, 0.82, 0.1])
        addBox('tavern_window_frame', timber, [x, 1.9, 1.12], [0.88, 0.98, 0.1])
        addBox('tavern_window_glow', glow, [x, 1.9, 1.18], [0.66, 0.76, 0.08])
    }
    addBox('tavern_signpost', timber, [-2.5, 2.2, 1.15], [0.16, 2.1, 0.16])
    addBox('tavern_sign_arm', timber, [-2.82, 2.8, 1.15], [0.78, 0.12, 0.12])
    addBox('tavern_sign_board', sign, [-2.95, 2.45, 1.15], [0.58, 0.46, 0.1])

    // Barrels by the entrance.
    for (const [x, z] of [
        [2.3, 1.35],
        [2.3, 2.05],
        [-1.9, 1.9],
    ] as const) {
        const mesh = new Mesh(new CylinderGeometry(0.32, 0.35, 0.72, 10), barrel)
        mesh.name = 'tavern_barrel'
        mesh.position.set(x, 0.36, z)
        mesh.castShadow = true
        mesh.receiveShadow = true
        root.add(mesh)
    }

    return root
}
