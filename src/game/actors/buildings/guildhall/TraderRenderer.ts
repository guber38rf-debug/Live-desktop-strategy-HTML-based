import { config } from '+config'
import { ACTOR_MODEL_OBJECT3D_NAME } from '+game/const'
import { WalkableActorRenderer } from '+game/renderer/lib/WalkableActorRenderer'
import { ActorType, type ClockInfo } from '+game/types'
import { type Tile } from '+game/world/Tile'

import {
    BoxGeometry,
    type BufferGeometry,
    type Camera,
    ConeGeometry,
    CylinderGeometry,
    Euler,
    Group,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    OctahedronGeometry,
    Quaternion,
    SphereGeometry,
    TorusGeometry,
    Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

import { type TraderActor } from './TraderActor'

type Vec3 = readonly [number, number, number]

const UP = new Vector3(0, 1, 0)
const WHEEL_AXLE: Vec3 = [0, 0.34, -0.1]
const MARKER_BASE_Y = 2.04

/** Build a single low-poly mesh per material and keep only the wheels separate. */
function createTraderParts() {
    const materials = {
        wood: new MeshStandardMaterial({ color: 0x6b4525, roughness: 0.95 }),
        woodLight: new MeshStandardMaterial({ color: 0x96663a, roughness: 0.9 }),
        iron: new MeshStandardMaterial({
            color: 0x30271f,
            roughness: 0.82,
            metalness: 0.25,
        }),
        canvas: new MeshStandardMaterial({ color: 0xd6c49b, roughness: 1 }),
        cloth: new MeshStandardMaterial({ color: 0x8f2e24, roughness: 0.92 }),
        skin: new MeshStandardMaterial({ color: 0xd9a77b, roughness: 0.9 }),
        horse: new MeshStandardMaterial({ color: 0x70452a, roughness: 0.95 }),
        horseDark: new MeshStandardMaterial({ color: 0x2c1d15, roughness: 0.95 }),
        gold: new MeshStandardMaterial({
            color: 0xd4a63f,
            roughness: 0.55,
            metalness: 0.35,
            emissive: 0x3a2a08,
            emissiveIntensity: 0.35,
        }),
    }

    const parts: Record<keyof typeof materials, BufferGeometry[]> = {
        wood: [],
        woodLight: [],
        iron: [],
        canvas: [],
        cloth: [],
        skin: [],
        horse: [],
        horseDark: [],
        gold: [],
    }

    const transform = (
        geometry: BufferGeometry,
        position: Vec3,
        rotation: Vec3 = [0, 0, 0],
        scale: Vec3 = [1, 1, 1],
    ) => {
        const matrix = new Matrix4().compose(
            new Vector3(...position),
            new Quaternion().setFromEuler(new Euler(...rotation)),
            new Vector3(...scale),
        )
        geometry.applyMatrix4(matrix)
        return geometry
    }
    const box = (
        material: keyof typeof materials,
        size: Vec3,
        position: Vec3,
        rotation?: Vec3,
    ) => {
        parts[material].push(transform(new BoxGeometry(...size), position, rotation))
    }
    const cylinder = (
        material: keyof typeof materials,
        radiusTop: number,
        radiusBottom: number,
        height: number,
        segments: number,
        position: Vec3,
        rotation?: Vec3,
        scale?: Vec3,
    ) => {
        parts[material].push(
            transform(
                new CylinderGeometry(radiusTop, radiusBottom, height, segments),
                position,
                rotation,
                scale,
            ),
        )
    }
    const sphere = (
        material: keyof typeof materials,
        radius: number,
        position: Vec3,
        scale?: Vec3,
    ) => {
        parts[material].push(
            transform(new SphereGeometry(radius, 6, 4), position, undefined, scale),
        )
    }
    const rod = (
        material: keyof typeof materials,
        radiusStart: number,
        radiusEnd: number,
        start: Vec3,
        end: Vec3,
        segments = 5,
    ) => {
        const a = new Vector3(...start)
        const b = new Vector3(...end)
        const direction = b.clone().sub(a)
        const length = direction.length()
        if (length < 1e-4) return
        const geometry = new CylinderGeometry(radiusEnd, radiusStart, length, segments)
        const quaternion = new Quaternion().setFromUnitVectors(UP, direction.normalize())
        const matrix = new Matrix4().compose(
            a.lerp(b, 0.5),
            quaternion,
            new Vector3(1, 1, 1),
        )
        geometry.applyMatrix4(matrix)
        parts[material].push(geometry)
    }

    // --- Cart -------------------------------------------------------------
    // Plank bed with a darker frame and raised sides.
    box('wood', [1.02, 0.12, 1.42], [0, 0.5, -0.05])
    for (const x of [-0.36, -0.12, 0.12, 0.36]) {
        box('woodLight', [0.22, 0.05, 1.38], [x, 0.575, -0.05])
    }
    for (const side of [-1, 1]) {
        box('wood', [0.08, 0.3, 1.34], [side * 0.5, 0.68, -0.05])
    }
    box('wood', [1.0, 0.3, 0.08], [0, 0.69, 0.64])
    box('wood', [1.0, 0.36, 0.08], [0, 0.72, -0.74])

    // Driver bench at the front and the axle underneath.
    box('woodLight', [0.64, 0.1, 0.2], [0, 0.66, 0.5])
    cylinder(
        'iron',
        0.05,
        0.05,
        1.24,
        6,
        [0, WHEEL_AXLE[1], WHEEL_AXLE[2]],
        [0, 0, Math.PI / 2],
    )

    // Shafts running along both sides of the horse.
    for (const side of [-1, 1]) {
        box('wood', [0.06, 0.075, 1.08], [side * 0.27, 0.52, 1.12], [0.08, 0, 0])
        box('iron', [0.09, 0.09, 0.09], [side * 0.27, 0.48, 0.68])
    }

    // Wheels: symmetric rims stay static, the spoked wood wheel spins.
    const wheelParts: BufferGeometry[] = []
    for (const side of [-1, 1]) {
        const x = side * 0.57
        // Iron tire ring around the axle in the YZ plane.
        parts.iron.push(
            transform(
                new TorusGeometry(0.325, 0.028, 5, 12),
                [x, WHEEL_AXLE[1], WHEEL_AXLE[2]],
                [0, Math.PI / 2, 0],
            ),
        )
        wheelParts.push(
            transform(
                new TorusGeometry(0.275, 0.05, 5, 12),
                [x, 0, 0],
                [0, Math.PI / 2, 0],
            ),
        )
        for (let spoke = 0; spoke < 3; spoke++) {
            const angle = (spoke * Math.PI) / 3
            wheelParts.push(
                transform(new BoxGeometry(0.035, 0.5, 0.035), [x, 0, 0], [angle, 0, 0]),
            )
        }
        wheelParts.push(
            transform(
                new CylinderGeometry(0.075, 0.075, 0.16, 7),
                [x, 0, 0],
                [0, 0, Math.PI / 2],
            ),
        )
    }

    // Cargo: barrels and canvas sacks in the bed.
    cylinder('wood', 0.16, 0.18, 0.4, 7, [-0.26, 0.78, -0.36])
    cylinder('wood', 0.15, 0.17, 0.36, 7, [0.27, 0.76, -0.54])
    for (const x of [-0.27, 0.27]) {
        for (const y of [0.67, 0.96]) {
            parts.iron.push(
                transform(
                    new TorusGeometry(0.166, 0.018, 4, 8),
                    [x, y + (x < 0 ? 0.14 : 0.12), x < 0 ? -0.36 : -0.54],
                    [Math.PI / 2, 0, 0],
                ),
            )
        }
    }
    sphere('canvas', 0.19, [0.0, 0.71, -0.3], [1, 0.78, 1.05])
    sphere('canvas', 0.16, [-0.32, 0.7, -0.62], [1, 0.8, 1])
    sphere('canvas', 0.15, [0.3, 0.69, -0.68], [1.05, 0.82, 1])

    // --- Merchant sitting on the bench -----------------------------------
    cylinder('cloth', 0.14, 0.17, 0.42, 7, [0, 0.94, 0.5])
    sphere('cloth', 0.17, [0, 0.77, 0.48], [1.05, 0.6, 0.85])
    // Shoulders / cloak mantle.
    sphere('cloth', 0.18, [0, 1.1, 0.5], [1.12, 0.45, 0.85])
    for (const side of [-1, 1]) {
        // Arms holding the reins.
        rod('cloth', 0.055, 0.045, [side * 0.16, 1.08, 0.5], [side * 0.2, 0.9, 0.66], 5)
        sphere('skin', 0.05, [side * 0.2, 0.89, 0.68])
        // Hanging legs and boots.
        rod(
            'horseDark',
            0.062,
            0.052,
            [side * 0.11, 0.68, 0.6],
            [side * 0.11, 0.38, 0.68],
            5,
        )
        rod(
            'horseDark',
            0.058,
            0.05,
            [side * 0.11, 0.4, 0.68],
            [side * 0.11, 0.22, 0.68],
            5,
        )
        box('horseDark', [0.13, 0.09, 0.2], [side * 0.11, 0.18, 0.72])
        // Reins from the hand toward the horse's neck.
        rod('iron', 0.012, 0.012, [side * 0.2, 0.89, 0.68], [side * 0.1, 1.08, 1.5], 4)
    }
    // Head, neck and wide merchant hat.
    sphere('skin', 0.145, [0, 1.26, 0.52])
    cylinder('cloth', 0.17, 0.19, 0.08, 7, [0, 1.39, 0.52])
    cylinder('cloth', 0.04, 0.17, 0.17, 7, [0, 1.51, 0.52])
    sphere('gold', 0.035, [0, 1.41, 0.68], [1.4, 0.7, 0.6])

    // --- Horse ------------------------------------------------------------
    // Barrel-shaped chest and rump facing +Z.
    cylinder('horse', 0.18, 0.21, 0.92, 7, [0, 0.82, 1.3], [Math.PI / 2, 0, 0])
    sphere('horse', 0.215, [0, 0.82, 0.86], [0.98, 1, 0.75])
    sphere('horse', 0.2, [0, 0.83, 1.7], [1, 1, 0.72])
    // Neck and head angled forward.
    rod('horse', 0.17, 0.115, [0, 0.94, 1.64], [0, 1.22, 1.86], 6)
    box('horse', [0.18, 0.2, 0.32], [0, 1.24, 1.98], [0.32, 0, 0])
    box('horse', [0.13, 0.14, 0.18], [0, 1.16, 2.13], [0.45, 0, 0])
    // Ears and dark mane along the crest.
    for (const side of [-1, 1]) {
        parts.horseDark.push(
            transform(
                new ConeGeometry(0.035, 0.12, 4),
                [side * 0.07, 1.4, 1.89],
                [-0.15, 0, side * -0.12],
            ),
        )
    }
    rod('horseDark', 0.04, 0.03, [0, 1.02, 1.68], [0, 1.27, 1.86], 5)
    sphere('horseDark', 0.055, [0.0, 1.35, 1.86], [0.7, 0.8, 1])
    // Tail falling behind the rump.
    rod('horseDark', 0.055, 0.04, [0, 0.88, 0.86], [0, 0.6, 0.76], 5)
    rod('horseDark', 0.04, 0.012, [0, 0.6, 0.76], [0, 0.4, 0.72], 5)
    // Four legs with dark hooves.
    for (const side of [-1, 1]) {
        for (const [z, footZ] of [
            [1.54, 1.56],
            [1.06, 1.02],
        ] as const) {
            rod('horse', 0.07, 0.05, [side * 0.13, 0.68, z], [side * 0.13, 0.1, footZ], 5)
            box('horseDark', [0.125, 0.1, 0.16], [side * 0.13, 0.05, footZ + 0.01])
        }
    }
    // Simple harness straps around the body.
    for (const z of [1.24, 1.58]) {
        cylinder('iron', 0.2, 0.2, 0.045, 7, [0, 0.82, z], [Math.PI / 2, 0, 0])
    }

    const mergedParts: { geometry: BufferGeometry; material: MeshStandardMaterial }[] = []
    for (const key of Object.keys(materials) as (keyof typeof materials)[]) {
        const meshes = parts[key]
        if (!meshes.length) continue
        const geometry = mergeGeometries(meshes, false)
        for (const mesh of meshes) mesh.dispose()
        if (!geometry) throw new Error(`Unable to merge trader ${key} geometry`)
        mergedParts.push({ geometry, material: materials[key] })
    }

    const wheelGeometry = mergeGeometries(wheelParts, false)
    for (const part of wheelParts) part.dispose()
    if (!wheelGeometry) throw new Error('Unable to merge trader wheel geometry')

    const markerGeometry = new OctahedronGeometry(0.16)
    return {
        parts: mergedParts,
        wheelGeometry,
        markerGeometry,
        materials: Object.values(materials),
        wheelMaterial: materials.woodLight,
        markerMaterial: materials.gold,
    }
}

interface TraderAnimation {
    wheels: Mesh
    marker: Mesh
    phase: number
}

export class TraderRenderer extends WalkableActorRenderer<TraderActor> {
    public actorType = ActorType.Trader

    protected override getActorLabel() {
        return 'Торговец'
    }

    private readonly model = createTraderParts()
    private readonly animations = new Map<TraderActor, TraderAnimation>()

    public destroy() {
        super.destroy()
        for (const { geometry } of this.model.parts) geometry.dispose()
        this.model.wheelGeometry.dispose()
        this.model.markerGeometry.dispose()
        for (const material of this.model.materials) material.dispose()
        this.animations.clear()
    }

    protected override onRemoveActor(actor: TraderActor) {
        this.animations.delete(actor)
        super.onRemoveActor(actor)
    }

    public createActorModel(actor: TraderActor, tile: Tile) {
        const { group, interactionShape } = super.createActorModel(actor, tile)
        const model = new Group()
        model.name = ACTOR_MODEL_OBJECT3D_NAME
        model.scale.setScalar(config.renderer.tileSize)

        for (const { geometry, material } of this.model.parts) {
            const mesh = new Mesh(geometry, material)
            mesh.castShadow = true
            mesh.receiveShadow = true
            model.add(mesh)
        }

        const wheels = new Mesh(this.model.wheelGeometry, this.model.wheelMaterial)
        wheels.position.set(...WHEEL_AXLE)
        wheels.castShadow = true
        wheels.receiveShadow = true
        model.add(wheels)

        const marker = new Mesh(this.model.markerGeometry, this.model.markerMaterial)
        marker.position.set(0, MARKER_BASE_Y, 0.1)
        marker.castShadow = false
        marker.receiveShadow = false
        model.add(marker)

        group.add(model)
        this.animations.set(actor, { wheels, marker, phase: 0 })
        return { group, interactionShape }
    }

    public override render(clockInfo: ClockInfo, camera?: Camera) {
        super.render(clockInfo, camera)
        const dt = Math.min(clockInfo.deltaTime, 0.1)
        for (const [actor, animation] of this.animations) {
            const group = this.actorGroupMap.get(actor)
            if (!group) continue
            // Wheel spin follows the cart's actual movement along its path.
            if (actor.hasPath() && !actor.isDead()) {
                animation.phase += dt * 9
                animation.wheels.rotation.x = animation.phase
            }
            const bob = Math.sin(clockInfo.elapsedTime * 2.1 + actor.seed) * 0.05
            animation.marker.position.y = MARKER_BASE_Y + bob
            animation.marker.rotation.y = clockInfo.elapsedTime * 1.3
        }
    }
}
