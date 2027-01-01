import {
    type Color,
    ConeGeometry,
    CylinderGeometry,
    DoubleSide,
    Mesh,
    MeshStandardMaterial,
    type Object3D,
    SphereGeometry,
    Vector3,
} from 'three'

/**
 * Turns the villager model into a peasant woman. Call right after loading,
 * while the skeleton is still in its bind pose: every piece is hung on a bone,
 * so it follows the walking and working animations.
 */
export const dressAsPeasantWoman = (model: Object3D, seed: number) => {
    model.updateMatrixWorld(true)
    const bone = (name: string) => model.getObjectByName(`mixamorig${name}`)
    const hips = bone('Hips')
    const head = bone('Head')
    const crown = bone('HeadTop_End')
    const neck = bone('Neck')
    const foot = bone('LeftFoot')
    if (!hips || !head || !crown || !neck || !foot) return

    const at = (object: Object3D) => object.getWorldPosition(new Vector3())
    const waist = at(hips)
    const top = at(crown)
    const sole = at(foot).y
    const height = top.y - sole
    const face = at(head)
    const headSize = top.y - face.y

    const paint = (color: number | Color) =>
        new MeshStandardMaterial({ color, roughness: 1, side: DoubleSide })
    const variant = Math.floor(Math.abs(seed)) % 3
    const dress = paint([0x8c2f2a, 0x2f4f7a, 0x4f6b35][variant]!)
    const linen = paint(0xe8dfc8)
    const kerchief = paint([0xc9372c, 0xd9a521, 0xece6d8][variant]!)
    const hair = paint(0x7a4a22)

    const add = (
        parent: Object3D,
        geometry: ConeGeometry | CylinderGeometry | SphereGeometry,
        material: MeshStandardMaterial,
        x: number,
        y: number,
        z: number,
    ) => {
        const mesh = new Mesh(geometry, material)
        mesh.position.set(x, y, z)
        mesh.castShadow = true
        mesh.receiveShadow = true
        model.add(mesh)
        model.updateMatrixWorld(true)
        // Position was given in world space; attach() keeps it there.
        mesh.position.copy(model.worldToLocal(new Vector3(x, y, z)))
        mesh.scale.divide(model.getWorldScale(new Vector3()))
        mesh.updateMatrixWorld(true)
        parent.attach(mesh)
        return mesh
    }

    // Long skirt and apron, from the waist down to the shins.
    const hem = sole + height * 0.1
    const top0 = waist.y + height * 0.06
    const skirt = top0 - hem
    const middle = hem + skirt / 2
    add(hips, new CylinderGeometry(height * 0.115, height * 0.25, skirt, 14, 1, true), dress, waist.x, middle, waist.z)
    add(
        hips,
        new CylinderGeometry(height * 0.122, height * 0.23, skirt * 0.85, 10, 1, true, -0.6, 1.2),
        linen,
        waist.x,
        middle + skirt * 0.04,
        waist.z + height * 0.008,
    )
    add(hips, new CylinderGeometry(height * 0.118, height * 0.118, height * 0.035, 14), linen, waist.x, top0, waist.z)

    // Kerchief tied over the hair, and a braid down the back.
    const centre = face.y + headSize * 0.62
    const cap = new SphereGeometry(headSize * 0.78, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52)
    const scarf = add(head, cap, kerchief, face.x, centre, face.z - headSize * 0.04)
    scarf.rotateX(-0.45)
    add(head, new ConeGeometry(headSize * 0.3, headSize * 0.55, 8), kerchief, face.x, centre - headSize * 0.25, face.z - headSize * 0.55)
    for (let i = 0; i < 4; i++) {
        add(
            i < 2 ? head : neck,
            new SphereGeometry(headSize * (0.2 - i * 0.025), 8, 6),
            hair,
            face.x,
            centre - headSize * (0.55 + i * 0.3),
            face.z - headSize * (0.55 + i * 0.03),
        )
    }

    // Linen blouse instead of the man's shirt.
    const shirt = model.getObjectByName('Cube001_1') as Mesh | undefined
    if (shirt) shirt.material = linen
    // Trousers take the skirt's colour, so a striding leg reads as cloth.
    const trousers = model.getObjectByName('Cube001_2') as Mesh | undefined
    if (trousers) trousers.material = dress
}
