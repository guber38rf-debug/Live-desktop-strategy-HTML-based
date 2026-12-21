import { config } from '+config'
import { BuildingActor } from '+game/core/BuildingActor'
import { InstancedBuildingRenderer } from '+game/renderer/lib/InstancedBuildingRenderer'
import { ActorType } from '+game/types'

import { Matrix4 } from 'three'

import { largeStoneTowerBlueprint, stoneTowerBlueprint } from './stoneTowerBlueprint'
import { towerEntrances } from './towerEntrances'

export class StoneTowerActor extends BuildingActor {
    public type = ActorType.StoneTower
    public blueprint = stoneTowerBlueprint

    public maxHp = config.wall.hp * 4
    public hp = this.maxHp
}

export class StoneTowerRenderer extends InstancedBuildingRenderer<
    StoneTowerActor,
    string
> {
    public actorType = ActorType.StoneTower
    protected buildingModel = stoneTowerBlueprint.buildingModel

    protected getModelState(actor: StoneTowerActor, level: number) {
        if (level >= 2) return undefined
        return towerEntrances(actor)
            .map(({ slot, rise, type }) => `${slot}:${rise}:${type}`)
            .join('|')
    }

    protected getActorPrimitives(
        actor: StoneTowerActor,
        level: number,
        state: string | undefined,
    ) {
        const base = super.getActorPrimitives(actor, level, state)
        if (level >= 2) return base

        const size = config.renderer.tileSize
        const scale = new Matrix4().makeScale(size, size, size)
        return [
            ...base,
            ...actor.blueprint
                .wallPieces(towerEntrances(actor), level)
                .map(({ mesh, matrix }) => ({
                    mesh,
                    matrix: matrix.premultiply(scale),
                })),
        ]
    }

    protected createInteractionMesh(actor: StoneTowerActor) {
        const mesh = super.createInteractionMesh(actor)
        mesh.position.x = mesh.position.z = -config.renderer.tileSize / 2
        return mesh
    }
}

export class LargeStoneTowerActor extends StoneTowerActor {
    public override type = ActorType.LargeStoneTower
    public override blueprint = largeStoneTowerBlueprint
    public override maxHp = config.wall.hp * 8
    public override hp = this.maxHp
}

export class LargeStoneTowerRenderer extends StoneTowerRenderer {
    public override actorType = ActorType.LargeStoneTower
    protected override buildingModel = largeStoneTowerBlueprint.buildingModel
}
