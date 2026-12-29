import { config } from '+config'

import {
    BoxGeometry,
    ConeGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    SphereGeometry,
} from 'three'

export type MonsterKind = 'vampire' | 'werewolf'

const box = new BoxGeometry(1, 1, 1)
const ball = new SphereGeometry(0.5, 12, 10)
const cone = new ConeGeometry(0.5, 1, 10)

const paint = (color: number, glow = 0) =>
    new MeshStandardMaterial({ color, roughness: 0.85, emissive: color, emissiveIntensity: glow })

const black = paint(0x14121a)
const red = paint(0x8c101c, 0.25)
const pale = paint(0xd9d6e2, 0.15)
const fur = paint(0x5a4332)
const darkFur = paint(0x33251b)
const eyes = paint(0xffc400, 1)

/** Night appearance of a resident; built from shared geometry and materials. */
export const createNightForm = (kind: MonsterKind) => {
    const form = new Group()
    form.scale.setScalar(config.renderer.tileSize * 1.25)
    const add = (
        geometry: BoxGeometry | SphereGeometry | ConeGeometry,
        material: MeshStandardMaterial,
        size: [number, number, number],
        at: [number, number, number],
        tilt = 0,
    ) => {
        const mesh = new Mesh(geometry, material)
        mesh.scale.set(...size)
        mesh.position.set(...at)
        mesh.rotation.x = tilt
        mesh.castShadow = true
        form.add(mesh)
    }
    const wolf = kind === 'werewolf'
    const body = wolf ? fur : black

    for (const side of [-1, 1]) {
        add(box, wolf ? darkFur : black, [0.17, 0.55, 0.2], [side * 0.14, 0.28, 0])
        add(box, body, [wolf ? 0.2 : 0.12, 0.65, 0.18], [side * (wolf ? 0.42 : 0.32), 0.88, 0.05], -0.2)
        add(ball, eyes, [0.07, 0.07, 0.05], [side * 0.08, 1.5, wolf ? 0.25 : 0.18])
        add(cone, wolf ? darkFur : pale, [0.12, wolf ? 0.28 : 0.16, 0.1], [side * 0.15, wolf ? 1.75 : 1.52, 0])
    }
    add(box, body, [wolf ? 0.65 : 0.45, 0.65, wolf ? 0.42 : 0.28], [0, 0.88, 0], wolf ? 0.18 : 0)
    add(ball, wolf ? fur : pale, [0.42, 0.45, 0.4], [0, 1.45, 0.02])
    if (wolf) {
        add(box, darkFur, [0.2, 0.17, 0.3], [0, 1.39, 0.3])
        add(cone, darkFur, [0.2, 0.65, 0.2], [0, 0.65, -0.4], -2.2)
    } else {
        add(box, black, [0.4, 0.14, 0.38], [0, 1.66, -0.03])
        add(box, black, [0.75, 1.15, 0.05], [0, 0.72, -0.24], 0.18)
        add(box, red, [0.68, 1.08, 0.04], [0, 0.72, -0.2], 0.18)
        add(box, red, [0.1, 0.3, 0.04], [0, 1.0, 0.15])
    }
    return form
}
