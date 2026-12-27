import { config } from '+config'
import { ACTOR_MODEL_OBJECT3D_NAME } from '+game/const'
import { ActorRenderer } from '+game/renderer/lib/ActorRenderer'
import { ActorType } from '+game/types'
import { type Tile } from '+game/world/Tile'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import { type GallowsActor } from './GallowsActor'

export class GallowsRenderer extends ActorRenderer<GallowsActor> {
    public actorType = ActorType.Gallows
    private wood = new MeshStandardMaterial({ color: 0x65432b, roughness: 0.92 })
    private rope = new MeshStandardMaterial({ color: 0x9b8055, roughness: 1 })
    private postGeometry = new BoxGeometry(0.14, 2.45, 0.14)
    private beamGeometry = new BoxGeometry(2.15, 0.16, 0.16)
    private braceGeometry = new BoxGeometry(0.12, 0.82, 0.12)
    private platformGeometry = new BoxGeometry(1.55, 0.16, 1.25)
    private ropeGeometry = new BoxGeometry(0.045, 0.72, 0.045)

    public createActorModel(actor: GallowsActor, tile: Tile) {
        const { group, interactionShape } = super.createActorModel(actor, tile)
        const model = new Group()
        model.name = ACTOR_MODEL_OBJECT3D_NAME
        model.scale.setScalar(config.renderer.tileSize)
        const add = (geometry: BoxGeometry, material: MeshStandardMaterial, x: number, y: number, z: number) => {
            const part = new Mesh(geometry, material)
            part.position.set(x, y, z)
            part.castShadow = true
            part.receiveShadow = true
            model.add(part)
        }
        add(this.postGeometry, this.wood, -0.88, 1.18, 0)
        add(this.postGeometry, this.wood, 0.88, 1.18, 0)
        add(this.beamGeometry, this.wood, 0, 2.34, 0)
        add(this.braceGeometry, this.wood, -0.45, 1.88, 0)
        add(this.braceGeometry, this.wood, 0.45, 1.88, 0)
        add(this.platformGeometry, this.wood, 0, 0.18, 0)
        add(this.ropeGeometry, this.rope, 0.42, 1.88, 0.05)
        group.add(model)
        return { group, interactionShape }
    }

    public destroy() {
        super.destroy()
        for (const actor of this.actorGroupMap.keys()) this.onRemoveActor(actor)
        this.wood.dispose()
        this.rope.dispose()
        this.postGeometry.dispose()
        this.beamGeometry.dispose()
        this.braceGeometry.dispose()
        this.platformGeometry.dispose()
        this.ropeGeometry.dispose()
    }
}
