import {
    BoxGeometry,
    CatmullRomCurve3,
    ConeGeometry,
    CylinderGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    SphereGeometry,
    TubeGeometry,
    Vector3,
    type Object3D,
} from 'three'

import type { AdventurerClass } from './HumanActor'

const materials = {
    steel: new MeshStandardMaterial({ color: 0x9caab7, metalness: 0.72, roughness: 0.32 }),
    darkSteel: new MeshStandardMaterial({ color: 0x394653, metalness: 0.62, roughness: 0.4 }),
    leather: new MeshStandardMaterial({ color: 0x493022, roughness: 0.92 }),
    darkLeather: new MeshStandardMaterial({ color: 0x24272b, roughness: 0.96 }),
    blue: new MeshStandardMaterial({ color: 0x263f70, roughness: 0.94 }),
    blueTrim: new MeshStandardMaterial({ color: 0xb6a0d2, roughness: 0.75 }),
    ivory: new MeshStandardMaterial({ color: 0xd8d0b7, roughness: 0.95 }),
    gold: new MeshStandardMaterial({ color: 0xb58a35, metalness: 0.55, roughness: 0.42 }),
    green: new MeshStandardMaterial({ color: 0x344b2d, roughness: 0.95 }),
    cloak: new MeshStandardMaterial({ color: 0x263b2b, roughness: 1, side: 2 }),
    wood: new MeshStandardMaterial({ color: 0x65402a, roughness: 0.9 }),
}

function addBox(parent: Object3D, material: MeshStandardMaterial, size: [number, number, number], position: [number, number, number]) {
    const mesh = new Mesh(new BoxGeometry(...size), material)
    mesh.position.set(...position)
    mesh.castShadow = true
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
}

function attach(parent: Object3D, name: string, child: Object3D) {
    const bone = parent.getObjectByName(name)
    if (bone) bone.add(child)
}

function createSword() {
    const weapon = new Group()
    addBox(weapon, materials.leather, [5, 38, 5], [0, -13, 0])
    addBox(weapon, materials.gold, [20, 4, 5], [0, 7, 0])
    addBox(weapon, materials.steel, [7, 48, 3], [0, 32, 0])
    return weapon
}

function createDagger() {
    const weapon = new Group()
    addBox(weapon, materials.leather, [5, 18, 5], [0, -5, 0])
    addBox(weapon, materials.steel, [4, 29, 2], [0, 17, 0])
    return weapon
}

function createStaff() {
    const weapon = new Group()
    const shaft = new Mesh(new CylinderGeometry(2, 3, 145, 7), materials.wood)
    shaft.position.y = 48
    shaft.castShadow = true
    weapon.add(shaft)
    const orb = new Mesh(new SphereGeometry(10, 12, 10), materials.blueTrim)
    orb.position.y = 124
    orb.castShadow = true
    weapon.add(orb)
    return weapon
}

function createMace() {
    const weapon = new Group()
    const handle = new Mesh(new CylinderGeometry(2.5, 3, 65, 7), materials.wood)
    handle.position.y = 18
    weapon.add(handle)
    const head = new Mesh(new SphereGeometry(12, 8, 6), materials.gold)
    head.position.y = 57
    weapon.add(head)
    return weapon
}

function createBow() {
    const bow = new Group()
    const curve = new CatmullRomCurve3([
        new Vector3(0, -48, 0),
        new Vector3(13, -27, 0),
        new Vector3(17, 0, 0),
        new Vector3(13, 27, 0),
        new Vector3(0, 48, 0),
    ])
    const arc = new Mesh(new TubeGeometry(curve, 24, 2.5, 7, false), materials.wood)
    arc.castShadow = true
    bow.add(arc)
    const stringCurve = new CatmullRomCurve3([
        new Vector3(0, -48, 0),
        new Vector3(-1, 0, 0),
        new Vector3(0, 48, 0),
    ])
    const string = new Mesh(new TubeGeometry(stringCurve, 8, 0.55, 5, false), materials.ivory)
    bow.add(string)
    return bow
}

export function attachAdventurerClassVisuals(root: Object3D, heroClass: AdventurerClass) {
    const torso = new Group()
    const head = new Group()
    const back = new Group()

    if (heroClass === 'fighter') {
        addBox(torso, materials.steel, [46, 43, 25], [0, 5, 0])
        addBox(torso, materials.darkSteel, [50, 9, 28], [0, 29, 0])
        addBox(torso, materials.gold, [8, 34, 3], [0, 5, 14])
        addBox(back, materials.darkSteel, [43, 38, 5], [0, 8, -17])
        const helmet = new Mesh(new SphereGeometry(20, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), materials.steel)
        helmet.position.y = 6
        head.add(helmet)
        addBox(head, materials.darkSteel, [26, 5, 5], [0, 1, 17])
        const shield = addBox(new Group(), materials.darkSteel, [31, 42, 6], [0, 0, 0])
        shield.geometry.translate(0, 0, 0)
        attach(root, 'mixamorig:LeftHand', shield.parent ?? shield)
        attach(root, 'mixamorig:RightHand', createSword())
    } else if (heroClass === 'rogue') {
        addBox(torso, materials.darkLeather, [39, 43, 23], [0, 3, 0])
        addBox(torso, materials.leather, [43, 7, 25], [0, -15, 0])
        const hood = new Mesh(new SphereGeometry(21, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.72), materials.darkLeather)
        hood.position.y = 4
        head.add(hood)
        attach(root, 'mixamorig:RightHand', createDagger())
        attach(root, 'mixamorig:LeftHand', createDagger())
    } else if (heroClass === 'wizard') {
        const robe = new Mesh(new CylinderGeometry(18, 31, 62, 10), materials.blue)
        robe.position.y = -13
        torso.add(robe)
        addBox(torso, materials.blueTrim, [42, 5, 25], [0, 12, 0])
        const hat = new Mesh(new ConeGeometry(19, 38, 8), materials.blue)
        hat.position.y = 24
        head.add(hat)
        attach(root, 'mixamorig:RightHand', createStaff())
        addBox(back, materials.leather, [25, 32, 9], [0, 4, -19])
    } else if (heroClass === 'cleric') {
        const robe = new Mesh(new CylinderGeometry(19, 29, 58, 10), materials.ivory)
        robe.position.y = -11
        torso.add(robe)
        addBox(torso, materials.gold, [43, 6, 25], [0, 13, 0])
        addBox(torso, materials.gold, [5, 31, 3], [0, 2, 14])
        addBox(head, materials.ivory, [38, 9, 27], [0, 19, 0])
        attach(root, 'mixamorig:RightHand', createMace())
    } else {
        addBox(torso, materials.green, [41, 41, 24], [0, 4, 0])
        addBox(torso, materials.leather, [43, 7, 26], [0, -15, 0])
        const hood = new Mesh(new SphereGeometry(21, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), materials.green)
        hood.position.y = 4
        head.add(hood)
        addBox(back, materials.cloak, [42, 58, 7], [0, -8, -19])
        addBox(back, materials.leather, [22, 39, 8], [18, 7, -24])
        attach(root, 'mixamorig:RightHand', createBow())
    }

    attach(root, 'mixamorig:Spine1', torso)
    attach(root, 'mixamorig:Head', head)
    attach(root, 'mixamorig:Spine2', back)
}
