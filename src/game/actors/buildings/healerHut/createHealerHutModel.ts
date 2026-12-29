import {
    BoxGeometry,
    ConeGeometry,
    CylinderGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    SphereGeometry,
} from 'three'

/** House of the herbalist and healer, in tile units: white walls, green roof, red cross. */
export function createHealerHutModel() {
    const root = new Group()
    root.name = 'Healer hut'
    const paint = (color: number) => new MeshStandardMaterial({ color, roughness: 1 })
    const wall = paint(0xe6dcc3)
    const wood = paint(0x6b4a2f)
    const roof = paint(0x3f6b3a)
    const red = paint(0xb3202a)
    const herb = paint(0x5f9c45)
    const flower = paint(0xa56bc4)
    const stone = paint(0x8b8880)

    const add = (
        geometry: BoxGeometry | ConeGeometry | CylinderGeometry | SphereGeometry,
        material: MeshStandardMaterial,
        x: number,
        y: number,
        z: number,
        roll = 0,
    ) => {
        const mesh = new Mesh(geometry, material)
        mesh.position.set(x, y, z)
        mesh.rotation.z = roll
        mesh.castShadow = true
        mesh.receiveShadow = true
        root.add(mesh)
    }
    const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d)

    add(box(3.9, 0.25, 3.5), stone, 0, 0.12, -0.3)
    add(box(3.6, 1.8, 3.2), wall, 0, 1.15, -0.3)
    for (const x of [-1.8, -0.62, 0.62, 1.8]) add(box(0.16, 1.85, 0.12), wood, x, 1.17, 1.32)
    for (const side of [-1, 1]) add(box(2.55, 0.18, 3.9), roof, side * 1.02, 2.68, -0.3, -side * 0.68)
    add(box(0.22, 0.22, 4), wood, 0, 3.47, -0.3)
    for (const z of [-1.8, 1.22]) {
        add(box(2.4, 0.55, 0.12), wall, 0, 2.3, z)
        add(box(1.2, 0.55, 0.12), wall, 0, 2.82, z)
    }
    add(box(0.75, 1.35, 0.12), wood, 0, 0.92, 1.36)
    add(box(0.8, 0.8, 0.1), wall, 1.2, 1.35, 1.4)
    add(box(0.56, 0.18, 0.08), red, 1.2, 1.35, 1.48)
    add(box(0.18, 0.56, 0.08), red, 1.2, 1.35, 1.48)
    add(box(0.55, 0.55, 0.06), wood, -1.2, 1.3, 1.34)
    add(box(0.35, 1.3, 0.35), stone, 1.15, 3.2, -1.1)
    // Bundles of herbs drying under the eave.
    for (const x of [-1.55, -1.2, -0.85]) {
        add(new CylinderGeometry(0.02, 0.02, 0.35, 5), wood, x, 1.95, 1.45)
        add(new ConeGeometry(0.15, 0.42, 7), herb, x, 1.65, 1.45)
    }
    // Herb beds in front of the house.
    for (const x of [-1.5, 1.5]) {
        add(box(1.3, 0.22, 0.9), wood, x, 0.11, 2.35)
        for (let i = 0; i < 6; i++) {
            const bx = x - 0.4 + (i % 3) * 0.4
            const bz = 2.12 + Math.floor(i / 3) * 0.44
            add(new SphereGeometry(0.17, 7, 6), herb, bx, 0.34, bz)
            if (i % 2) add(new SphereGeometry(0.06, 6, 5), flower, bx, 0.53, bz)
        }
    }
    return root
}
