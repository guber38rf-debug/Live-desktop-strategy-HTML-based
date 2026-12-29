import { config } from '+config'
import { ACTOR_MODEL_OBJECT3D_NAME } from '+game/const'
import { WalkableActorRenderer } from '+game/renderer/lib/WalkableActorRenderer'
import { ActorType } from '+game/types'
import { type Tile } from '+game/world/Tile'

import {
    ConeGeometry,
    CylinderGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    type Object3D,
    SphereGeometry,
} from 'three'

import { type WitchActor } from './WitchActor'

export class WitchRenderer extends WalkableActorRenderer<WitchActor> {
    public actorType = ActorType.Witch

    private readonly robe = new MeshStandardMaterial({ color: 0x3b1f52, roughness: 0.9 })
    private readonly black = new MeshStandardMaterial({ color: 0x15121a, roughness: 0.9 })
    private readonly skin = new MeshStandardMaterial({ color: 0x8fae5a, roughness: 0.8 })
    private readonly hair = new MeshStandardMaterial({ color: 0xb8b4ac, roughness: 1 })
    private readonly wood = new MeshStandardMaterial({ color: 0x6b4a2b, roughness: 1 })
    private readonly straw = new MeshStandardMaterial({ color: 0xc9a24a, roughness: 1 })
    private readonly eye = new MeshStandardMaterial({ color: 0xffdd33, emissive: 0xffaa00 })
    private readonly cone = new ConeGeometry(1, 1, 14)
    private readonly ball = new SphereGeometry(1, 12, 10)
    private readonly stick = new CylinderGeometry(1, 1, 1, 8)

    public createActorModel(actor: WitchActor, tile: Tile) {
        const { group, interactionShape } = super.createActorModel(actor, tile)
        const model = new Group()
        model.name = ACTOR_MODEL_OBJECT3D_NAME
        model.scale.setScalar(config.renderer.tileSize * 1.2)

        const add = (
            geometry: ConeGeometry | SphereGeometry | CylinderGeometry,
            material: MeshStandardMaterial,
            size: [number, number, number],
            at: [number, number, number],
            tiltX = 0,
            tiltZ = 0,
        ) => {
            const mesh = new Mesh(geometry, material)
            mesh.scale.set(...size)
            mesh.position.set(...at)
            mesh.rotation.set(tiltX, 0, tiltZ)
            mesh.castShadow = true
            model.add(mesh)
        }

        add(this.cone, this.robe, [0.42, 1.15, 0.42], [0, 0.58, 0])
        add(this.ball, this.skin, [0.2, 0.22, 0.2], [0, 1.24, 0.02])
        add(this.cone, this.skin, [0.05, 0.2, 0.05], [0, 1.21, 0.26], Math.PI / 2)
        add(this.ball, this.hair, [0.23, 0.25, 0.14], [0, 1.18, -0.12])
        add(this.stick, this.black, [0.42, 0.04, 0.42], [0, 1.4, 0])
        add(this.cone, this.black, [0.23, 0.65, 0.23], [0, 1.72, -0.06], -0.18)
        for (const side of [-1, 1]) {
            add(this.ball, this.eye, [0.035, 0.035, 0.035], [side * 0.08, 1.28, 0.19])
            add(this.stick, this.robe, [0.07, 0.55, 0.07], [side * 0.3, 0.82, 0.05], 0, side * 0.5)
        }
        add(this.stick, this.wood, [0.03, 1.5, 0.03], [0.46, 0.75, 0.1])
        add(this.cone, this.straw, [0.17, 0.42, 0.17], [0.46, 0.19, 0.1])

        group.add(model)
        return { group, interactionShape }
    }

    protected override poseCorpse(_actor: WitchActor, model: Object3D, progress: number) {
        model.rotation.x = (-Math.PI / 2) * progress
    }

    public override destroy() {
        super.destroy()
        for (const item of [this.cone, this.ball, this.stick, this.robe, this.black, this.skin, this.hair, this.wood, this.straw, this.eye])
            item.dispose()
    }
}
