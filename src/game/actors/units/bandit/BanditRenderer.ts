import { config } from '+config'
import { ACTOR_MODEL_OBJECT3D_NAME } from '+game/const'
import { WalkableActorRenderer } from '+game/renderer/lib/WalkableActorRenderer'
import { ActorType } from '+game/types'
import { type Tile } from '+game/world/Tile'

import { BoxGeometry, ConeGeometry, Group, Mesh, MeshStandardMaterial, type Object3D } from 'three'

import { type BanditActor } from './BanditActor'

export class BanditRenderer extends WalkableActorRenderer<BanditActor> {
    public actorType = ActorType.Bandit

    private readonly box = new BoxGeometry(1, 1, 1)
    private readonly cone = new ConeGeometry(0.5, 1, 8)
    private readonly paints = [0x2b2420, 0x5b3b25, 0xb98a6a, 0x8c1c1c, 0xff8a14].map(
        (color) => new MeshStandardMaterial({ color, roughness: 1 }),
    )

    public createActorModel(actor: BanditActor, tile: Tile) {
        const { group, interactionShape } = super.createActorModel(actor, tile)
        const model = new Group()
        model.name = ACTOR_MODEL_OBJECT3D_NAME
        model.scale.setScalar(config.renderer.tileSize * 1.2)
        const add = (paint: number, size: number[], at: number[], cone = false) => {
            const mesh = new Mesh(cone ? this.cone : this.box, this.paints[paint])
            mesh.scale.set(size[0]!, size[1]!, size[2]!)
            mesh.position.set(at[0]!, at[1]!, at[2]!)
            mesh.castShadow = true
            model.add(mesh)
        }
        for (const side of [-1, 1]) {
            add(0, [0.18, 0.6, 0.2], [side * 0.13, 0.3, 0])
            add(1, [0.13, 0.6, 0.16], [side * 0.34, 0.9, 0])
        }
        add(1, [0.5, 0.65, 0.3], [0, 0.92, 0])
        add(2, [0.3, 0.3, 0.28], [0, 1.4, 0])
        add(3, [0.32, 0.12, 0.3], [0, 1.33, 0.01])
        add(0, [0.5, 0.45, 0.48], [0, 1.66, -0.02], true)
        add(1, [0.07, 0.75, 0.07], [0.45, 0.85, 0.15])
        add(4, [0.2, 0.34, 0.2], [0.45, 1.38, 0.15], true)
        group.add(model)
        return { group, interactionShape }
    }

    protected override poseCorpse(_actor: BanditActor, model: Object3D, progress: number) {
        model.rotation.x = (-Math.PI / 2) * progress
    }

    public override destroy() {
        super.destroy()
        this.box.dispose()
        this.cone.dispose()
        for (const paint of this.paints) paint.dispose()
    }
}
