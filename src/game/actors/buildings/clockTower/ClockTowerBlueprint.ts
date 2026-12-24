import { BuildingModel } from '+game/renderer/lib/BuildingModel'
import { type ActorBlueprint } from '+game/types'
import { type TileCodeGrid } from '+game/world/tileCodes'
import {
    BoxGeometry,
    CircleGeometry,
    ConeGeometry,
    CylinderGeometry,
    DoubleSide,
    Group,
    Mesh,
    MeshStandardMaterial,
} from 'three'

const grid: TileCodeGrid = [
    ['🧱', '🧱', '🧱', '🧱', '🧱', '🧱'],
    ['🧱', '🧱', '🧱', '🧱', '🧱', '🧱'],
    ['🧱', '🧱', '🧱', '🧱', '🧱', '🧱'],
    ['🧱', '🧱', '🧱', '🧱', '🧱', '🧱'],
    ['🧱', '🧱', '🧱', '🧱', '🧱', '🧱'],
    ['🧱', '🧱', '🧱', '🧱', '🧱', '🧱'],
]

function addRomanLabel(
    face: Group,
    value: string,
    centerX: number,
    centerY: number,
    material: MeshStandardMaterial,
) {
    const glyphs: Record<string, [number, number, number, number][]> = {
        I: [[0, -0.5, 0, 0.5]],
        V: [[-0.25, 0.5, 0, -0.5], [0, -0.5, 0.25, 0.5]],
        X: [[-0.25, -0.5, 0.25, 0.5], [-0.25, 0.5, 0.25, -0.5]],
    }

    const scale = 0.25
    const thickness = 0.075
    const charWidth = 0.22
    const spacing = 0.035
    const totalWidth = value.length * charWidth + (value.length - 1) * spacing

    value.split('').forEach((char, index) => {
        const charX = centerX - totalWidth / 2 + index * (charWidth + spacing) + charWidth / 2

        for (const [x1, y1, x2, y2] of glyphs[char] ?? []) {
            const dx = (x2 - x1) * scale
            const dy = (y2 - y1) * scale
            const length = Math.hypot(dx, dy)

            const stroke = new Mesh(
                new BoxGeometry(length, thickness, 0.035),
                material,
            )

            stroke.position.set(
                charX + (x1 + x2) * scale / 2,
                centerY + (y1 + y2) * scale / 2,
                0.045,
            )
            stroke.rotation.z = Math.atan2(dy, dx)
            face.add(stroke)
        }
    })
}

function createClockFace(model: Group, x: number, z: number, rotation: number) {
    const face = new Group()
    face.name = 'clock-face-group'
    face.position.set(x, 6.45, z)
    face.rotation.y = rotation

    const plateMaterial = new MeshStandardMaterial({
        color: 0xf5e8c9,
        emissive: 0xffad45,
        emissiveIntensity: 0,
        side: DoubleSide,
        roughness: 0.85,
    })

    const dark = new MeshStandardMaterial({
        color: 0x30251c,
        roughness: 0.8,
    })

    const gold = new MeshStandardMaterial({
        color: 0xc3974d,
        metalness: 0.35,
        roughness: 0.55,
    })

    // Глубокая тёмная основа и широкая золотистая окантовка.
    const backing = new Mesh(new CircleGeometry(1.48, 32), dark)
    backing.position.z = -0.075
    face.add(backing)

    const rim = new Mesh(new CircleGeometry(1.39, 32), gold)
    rim.position.z = -0.035
    face.add(rim)

    const plate = new Mesh(new CircleGeometry(1.27, 32), plateMaterial)
    plate.name = 'clock-face'
    face.add(plate)

    // Крупные часовые деления.
    for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2
        const major = i % 3 === 0

        const tick = new Mesh(
            new BoxGeometry(
                major ? 0.105 : 0.065,
                major ? 0.24 : 0.15,
                0.045,
            ),
            dark,
        )

        tick.position.set(
            Math.sin(angle) * 1.04,
            Math.cos(angle) * 1.04,
            0.04,
        )
        tick.rotation.z = -angle
        face.add(tick)
    }

    // Крупные римские цифры на четырёх основных позициях.
    addRomanLabel(face, 'XII', 0, 0.83, dark)
    addRomanLabel(face, 'III', 0.86, 0, dark)
    addRomanLabel(face, 'VI', 0, -0.84, dark)
    addRomanLabel(face, 'IX', -0.86, 0, dark)

    const hour = new Group()
    hour.name = 'clock-hour-hand'
    hour.position.z = 0.085

    const hourMesh = new Mesh(
        new BoxGeometry(0.14, 0.58, 0.055),
        dark,
    )
    hourMesh.position.y = 0.29
    hour.add(hourMesh)
    face.add(hour)

    const minute = new Group()
    minute.name = 'clock-minute-hand'
    minute.position.z = 0.11

    const minuteMesh = new Mesh(
        new BoxGeometry(0.095, 0.91, 0.05),
        dark,
    )
    minuteMesh.position.y = 0.455
    minute.add(minuteMesh)
    face.add(minute)

    const pin = new Mesh(new CircleGeometry(0.105, 16), gold)
    pin.position.z = 0.15
    face.add(pin)

    face.scale.setScalar(1.15)
    model.add(face)
}

export function createClockTowerModel() {
    const model = new Group()

    const stone = new MeshStandardMaterial({
        color: 0x89847b,
        roughness: 0.95,
    })
    const darkStone = new MeshStandardMaterial({
        color: 0x514d47,
        roughness: 1,
    })
    const roof = new MeshStandardMaterial({
        color: 0x39342f,
        roughness: 0.95,
    })

    // Массивное квадратное основание.
    const base = new Mesh(
        new BoxGeometry(4.5, 0.65, 4.5),
        darkStone,
    )
    base.position.y = 0.32
    base.castShadow = base.receiveShadow = true
    model.add(base)

    // Основной квадратный корпус.
    const body = new Mesh(
        new BoxGeometry(3.85, 8.1, 3.85),
        stone,
    )
    body.position.y = 4.65
    body.castShadow = body.receiveShadow = true
    model.add(body)

    // Массивные угловые каменные выступы.
    for (const x of [-1.85, 1.85]) {
        for (const z of [-1.85, 1.85]) {
            const pillar = new Mesh(
                new BoxGeometry(0.38, 8.65, 0.38),
                darkStone,
            )
            pillar.position.set(x, 4.65, z)
            pillar.castShadow = true
            model.add(pillar)
        }
    }

    // Горизонтальные каменные пояса.
    const lowerBand = new Mesh(
        new BoxGeometry(4.05, 0.3, 4.05),
        darkStone,
    )
    lowerBand.position.y = 1.15
    model.add(lowerBand)

    const upperBand = new Mesh(
        new BoxGeometry(4.25, 0.4, 4.25),
        darkStone,
    )
    upperBand.position.y = 8.65
    model.add(upperBand)

    // Открытый колокольный ярус.
    const bellMaterial = new MeshStandardMaterial({
        color: 0x98713e,
        metalness: 0.65,
        roughness: 0.4,
    })

    const bell = new Mesh(
        new CylinderGeometry(0.34, 0.48, 0.65, 12),
        bellMaterial,
    )
    bell.position.y = 9.35
    model.add(bell)

    // Четыре опоры колокольного яруса.
    for (const x of [-1.55, 1.55]) {
        for (const z of [-1.55, 1.55]) {
            const support = new Mesh(
                new BoxGeometry(0.22, 1.1, 0.22),
                darkStone,
            )
            support.position.set(x, 9.35, z)
            model.add(support)
        }
    }

    // Квадратная кровля и зубчатая корона.
    const roofBase = new Mesh(
        new BoxGeometry(4.5, 0.3, 4.5),
        darkStone,
    )
    roofBase.position.y = 10.05
    model.add(roofBase)

    const cap = new Mesh(
        new ConeGeometry(2.75, 1.9, 4),
        roof,
    )
    cap.position.y = 11.15
    cap.rotation.y = Math.PI / 4
    cap.castShadow = true
    model.add(cap)

    for (const x of [-1.65, 1.65]) {
        for (const z of [-1.65, 1.65]) {
            const merlon = new Mesh(
                new BoxGeometry(0.55, 0.65, 0.55),
                darkStone,
            )
            merlon.position.set(x, 10.45, z)
            model.add(merlon)
        }
    }

    // Большие циферблаты на всех четырёх сторонах.
    createClockFace(model, 0, -1.99, Math.PI)
    createClockFace(model, 0, 1.99, 0)
    createClockFace(model, 1.99, 0, Math.PI / 2)
    createClockFace(model, -1.99, 0, -Math.PI / 2)

    // Увеличиваем башню целиком, сохраняя пропорции архитектуры.
    model.scale.setScalar(1.3)

    return model
}

export class ClockTowerBlueprint implements ActorBlueprint {
    public readonly height = 16
    public readonly grid = grid
    public readonly buildingModel = new BuildingModel(
        Promise.resolve(createClockTowerModel()),
    )

    public getPlaceholder(seed?: number) {
        return this.buildingModel.createModel(seed)
    }

    public getGrid() {
        return this.grid
    }
}

export const clockTowerBlueprint = new ClockTowerBlueprint()
