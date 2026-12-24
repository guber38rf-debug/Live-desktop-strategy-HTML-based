import { config } from '+config'
import { WalkableActorRenderer } from '+game/renderer/lib/WalkableActorRenderer'
import { ActorType } from '+game/types'
import { type Tile } from '+game/world/Tile'

import { BoxGeometry, Mesh, MeshStandardMaterial } from 'three'

import { type TraderActor } from './TraderActor'

export class TraderRenderer extends WalkableActorRenderer<TraderActor> {
    public actorType = ActorType.Trader

    private material = new MeshStandardMaterial({ color: 0x8b5a2b })
    private modelGeometry = new BoxGeometry(0.6, 0.6, 0.6)

    public destroy() {
        super.destroy()
        this.modelGeometry.dispose()
        this.material.dispose()
    }

    public createActorModel(actor: TraderActor, tile: Tile) {
        const { group, interactionShape } = super.createActorModel(actor, tile)
        const actorModel = new Mesh(this.modelGeometry, this.material)
        actorModel.name = 'actorModel'
        actorModel.castShadow = true
        actorModel.receiveShadow = true
        actorModel.scale.setScalar(config.renderer.tileSize)
        actorModel.position.y = 0.3 * config.renderer.tileSize
        group.add(actorModel)
        return { group, interactionShape }
    }
}
