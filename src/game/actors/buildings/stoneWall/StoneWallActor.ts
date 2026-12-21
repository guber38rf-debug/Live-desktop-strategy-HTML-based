import { config } from '+config'
import { BuildingActor } from '+game/core/BuildingActor'
import { ActorType, type Position } from '+game/types'

import { ConnectedWallRenderer } from '../walls/ConnectedWallRenderer'
import { findStoneFootingJoins, stoneFootingJoinPieces } from '../walls/stoneFootingJoins'
import { stoneSilhouetteLinkPieces, stoneWallLinkPieces } from '../walls/wallLinkModels'
import { stoneLinkCrossesGallery, type WallLink } from '../walls/wallLinks'
import { stoneWallBlueprint } from './StoneWallBlueprint'
import { stoneWallCrownTop, stoneWallParapetPieces } from './stoneWallParapet'

export class StoneWallActor extends BuildingActor {
    public type = ActorType.StoneWall
    public blueprint = stoneWallBlueprint

    public maxHp = config.wall.hp * 2
    public hp = this.maxHp
}

export class StoneWallRenderer extends ConnectedWallRenderer<StoneWallActor> {
    public actorType = ActorType.StoneWall
    protected buildingModel = stoneWallBlueprint.buildingModel
    protected linkPieces(link: WallLink, level: number) {
        return level === 0
            ? stoneWallLinkPieces(link)
            : stoneSilhouetteLinkPieces(link, stoneWallCrownTop)
    }

    protected allowsWallLink(actor: StoneWallActor, neighbor: Position) {
        return !stoneLinkCrossesGallery(actor.position, neighbor, (position) => {
            const tile = this.game.world.hasTile(position)
            const building = tile?.buildingId
                ? this.game.getActorById(tile.buildingId)
                : undefined
            if (tile && building?.player === actor.player) {
                return { type: building.type, height: tile.height }
            }
        })
    }

    protected extraWallPieces(
        actor: StoneWallActor,
        neighbors: readonly WallLink[],
        level: number,
    ) {
        if (level > 0) return []
        return [
            ...findStoneFootingJoins(actor).flatMap(stoneFootingJoinPieces),
            ...stoneWallParapetPieces(neighbors, actor.rotation),
        ]
    }

    protected wallModelAngle(links: readonly WallLink[]) {
        // Both diagonal directions line up with the same square post.
        return links.length && links.every(({ dx, dz }) => dx !== 0 && dz !== 0)
            ? Math.PI / 4
            : 0
    }
}
