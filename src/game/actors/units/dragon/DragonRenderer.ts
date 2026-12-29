import { config } from '+config'
import { ACTOR_MODEL_OBJECT3D_NAME } from '+game/const'
import { ActorRenderer } from '+game/renderer/lib/ActorRenderer'
import { ActorType, type ClockInfo } from '+game/types'
import { type Tile } from '+game/world/Tile'

import {
    AdditiveBlending,
    BufferGeometry,
    ConeGeometry,
    DoubleSide,
    Float32BufferAttribute,
    Group,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    SphereGeometry,
    Vector3,
} from 'three'

import { type DragonActor } from './DragonActor'

const FLAMES = 48

interface DragonRig {
    model: Group
    wings: { shoulder: Group; elbow: Group; side: number }[]
    neck: Group
    tail: Group[]
    mouth: Group
    fire: Mesh[]
}

const membrane = (points: number[][]) => {
    const geometry = new BufferGeometry()
    const vertices: number[] = []
    for (let i = 1; i < points.length - 1; i++) vertices.push(...points[0]!, ...points[i]!, ...points[i + 1]!)
    geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
    geometry.computeVertexNormals()
    return geometry
}

export class DragonRenderer extends ActorRenderer<DragonActor> {
    public actorType = ActorType.Dragon

    private readonly scales = new MeshStandardMaterial({ color: 0x8a1f16, roughness: 0.7 })
    private readonly belly = new MeshStandardMaterial({ color: 0xc98a3a, roughness: 0.8 })
    private readonly horn = new MeshStandardMaterial({ color: 0x2b2018 })
    private readonly skin = new MeshStandardMaterial({ color: 0x5c1410, side: DoubleSide })
    private readonly eye = new MeshBasicMaterial({ color: 0xffd21f })
    private readonly flames = [0xfff1a0, 0xff8a14, 0xd9300b].map(
        (color) =>
            new MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false, blending: AdditiveBlending }),
    )
    private readonly ball = new SphereGeometry(1, 12, 9)
    private readonly spike = new ConeGeometry(1, 1, 6)
    private readonly innerWing = membrane([[0, 0, 0.3], [1.5, 0, 0.2], [1.5, 0, -0.9], [0.8, 0, -0.55], [0, 0, -0.8]])
    private readonly outerWing = membrane([[0, 0, 0.2], [1.9, 0, -0.2], [1.3, 0, -0.55], [0.8, 0, -1.2], [0.45, 0, -0.65], [0, 0, -0.9]])
    private readonly rigs = new Map<DragonActor, DragonRig>()

    private part(parent: Group, material: MeshStandardMaterial | MeshBasicMaterial, size: number[], at: number[], cone = false) {
        const mesh = new Mesh(cone ? this.spike : this.ball, material)
        mesh.scale.set(size[0]!, size[1]!, size[2]!)
        mesh.position.set(at[0]!, at[1]!, at[2]!)
        parent.add(mesh)
        return mesh
    }

    private joint(parent: Group, x: number, y: number, z: number) {
        const group = new Group()
        group.position.set(x, y, z)
        parent.add(group)
        return group
    }

    public createActorModel(actor: DragonActor, tile: Tile) {
        const { group, interactionShape } = super.createActorModel(actor, tile)
        const model = new Group()
        model.name = ACTOR_MODEL_OBJECT3D_NAME
        model.scale.setScalar(config.renderer.tileSize * 1.3)

        this.part(model, this.scales, [0.55, 0.5, 1.1], [0, 0, 0])
        this.part(model, this.belly, [0.42, 0.35, 0.95], [0, -0.22, 0.05])
        for (let i = 0; i < 6; i++) this.part(model, this.horn, [0.08, 0.3, 0.12], [0, 0.52, 0.65 - i * 0.28], true)
        for (const x of [-0.35, 0.35]) {
            for (const z of [-0.55, 0.55]) {
                this.part(model, this.scales, [0.17, 0.4, 0.2], [x, -0.45, z])
                this.part(model, this.horn, [0.14, 0.14, 0.24], [x, -0.82, z + 0.1])
            }
        }

        const neck = this.joint(model, 0, 0.15, 0.9)
        for (let i = 0; i < 4; i++) this.part(neck, this.scales, [0.27 - i * 0.02, 0.27 - i * 0.02, 0.32], [0, i * 0.18, i * 0.3])
        const head = this.joint(neck, 0, 0.75, 1.25)
        this.part(head, this.scales, [0.3, 0.27, 0.4], [0, 0, 0])
        this.part(head, this.scales, [0.2, 0.12, 0.34], [0, -0.02, 0.4])
        this.part(head, this.belly, [0.16, 0.07, 0.3], [0, -0.2, 0.34])
        for (const side of [-1, 1]) {
            this.part(head, this.eye, [0.065, 0.065, 0.065], [side * 0.22, 0.09, 0.22])
            this.part(head, this.horn, [0.08, 0.55, 0.08], [side * 0.18, 0.3, -0.25], true).rotation.x = -0.9
        }
        const mouth = this.joint(head, 0, -0.1, 0.72)

        const tail: Group[] = []
        let tip = this.joint(model, 0, 0, -0.95)
        for (let i = 0; i < 7; i++) {
            const radius = 0.3 - i * 0.035
            this.part(tip, this.scales, [radius, radius, 0.3], [0, 0, -0.18])
            tail.push(tip)
            tip = this.joint(tip, 0, 0, -0.36)
        }
        this.part(tip, this.horn, [0.22, 0.45, 0.05], [0, 0, -0.15], true).rotation.x = -Math.PI / 2

        const wings = [-1, 1].map((side) => {
            const shoulder = this.joint(model, side * 0.4, 0.3, 0.35)
            shoulder.scale.x = side
            shoulder.add(new Mesh(this.innerWing, this.skin))
            this.part(shoulder, this.scales, [0.8, 0.08, 0.1], [0.75, 0, 0.23])
            const elbow = this.joint(shoulder, 1.5, 0, 0)
            elbow.add(new Mesh(this.outerWing, this.skin))
            this.part(elbow, this.scales, [1, 0.055, 0.07], [0.9, 0, 0])
            return { shoulder, elbow, side }
        })

        const fire = Array.from({ length: FLAMES }, (_, i) => {
            const flame = new Mesh(this.ball, this.flames[i % this.flames.length])
            flame.visible = false
            this.group.add(flame)
            return flame
        })

        group.add(model)
        for (const name of ['hp', 'hpBg']) {
            const bar = group.getObjectByName(name)
            if (bar) bar.position.y = 4 * config.renderer.tileSize
        }
        group.position.y += actor.altitude * config.renderer.tileSize
        this.rigs.set(actor, { model, wings, neck, tail, mouth, fire })
        return { group, interactionShape }
    }

    protected override updatePosition({ deltaTime, elapsedTime }: ClockInfo) {
        const ts = config.renderer.tileSize
        const blend = 1 - Math.exp(-5 * deltaTime)
        for (const [actor, group] of this.actorGroupMap) {
            const rig = this.rigs.get(actor)
            if (!rig) continue
            const ground = this.getTileAt(actor.position).height
            const [x, y] = actor.flight
            const dx = x * ts - group.position.x
            const dz = y * ts - group.position.z
            group.position.x += dx * blend
            group.position.z += dz * blend
            group.position.y = MathUtils.lerp(group.position.y, (ground + actor.altitude) * ts, blend * 0.4)

            const target = actor.mode === 'breathe' ? actor.target : undefined
            const heading = target
                ? Math.atan2(target.position[0] - x, target.position[1] - y)
                : Math.hypot(dx, dz) > 0.001 ? Math.atan2(dx, dz) : rig.model.rotation.y
            const turn = Math.atan2(Math.sin(heading - rig.model.rotation.y), Math.cos(heading - rig.model.rotation.y))
            group.rotation.y = 0
            rig.model.rotation.y += turn * blend
            rig.model.position.y = Math.sin(elapsedTime * 3.5) * 0.25 * ts

            const flap = Math.sin(elapsedTime * 5)
            for (const { shoulder, elbow, side } of rig.wings) {
                shoulder.rotation.z = side * flap * 0.6
                elbow.rotation.z = Math.sin(elapsedTime * 5 - 0.9) * 0.45
            }
            rig.neck.rotation.x = MathUtils.damp(rig.neck.rotation.x, target ? 0.55 : 0, 6, deltaTime)
            rig.tail.forEach((segment, i) => (segment.rotation.y = Math.sin(elapsedTime * 2.5 - i * 0.6) * 0.14))
            this.updateFire(rig, target?.position, elapsedTime, group)
        }
    }

    /** A stream of flames from the mouth plus fire burning on the target. */
    private updateFire(rig: DragonRig, target: [number, number] | undefined, time: number, group: Group) {
        if (!target) {
            for (const flame of rig.fire) flame.visible = false
            return
        }
        const ts = config.renderer.tileSize
        group.updateWorldMatrix(true, true)
        const from = this.group.worldToLocal(rig.mouth.getWorldPosition(new Vector3()))
        const ground = this.getTileAt(target).height
        const to = new Vector3(target[0] * ts, (ground + 1) * ts, target[1] * ts)
        rig.fire.forEach((flame, i) => {
            flame.visible = true
            const phase = (time * 1.8 + i / FLAMES) % 1
            const swirl = i * 2.4 + time * 6
            if (i < FLAMES * 0.6) {
                flame.position.lerpVectors(from, to, phase)
                flame.position.x += Math.cos(swirl) * phase * 0.5 * ts
                flame.position.z += Math.sin(swirl) * phase * 0.5 * ts
                flame.scale.setScalar((0.12 + phase * 0.55) * ts)
            } else {
                const spread = (0.3 + (i % 5) * 0.3) * ts
                flame.position.set(to.x + Math.cos(i) * spread, to.y + phase * 2.2 * ts, to.z + Math.sin(i) * spread)
                flame.scale.setScalar((1 - phase) * 0.5 * ts)
            }
        })
    }

    protected override onRemoveActor(actor: DragonActor) {
        this.rigs.get(actor)?.fire.forEach((flame) => flame.removeFromParent())
        this.rigs.delete(actor)
        super.onRemoveActor(actor)
    }

    public override destroy() {
        super.destroy()
        for (const geometry of [this.ball, this.spike, this.innerWing, this.outerWing]) geometry.dispose()
        for (const material of [this.scales, this.belly, this.horn, this.skin, this.eye, ...this.flames]) material.dispose()
    }
}
