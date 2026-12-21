import { ActorType } from '+game/types'

import { findGalleryLinks } from '../gallery/galleryJoins'
import { findWallLinks } from './wallLinks'

export const lineConnections = {
    [ActorType.Stakewall]: findWallLinks,
    [ActorType.StoneWall]: findWallLinks,
    [ActorType.Gallery]: findGalleryLinks,
    [ActorType.StoneGallery]: findGalleryLinks,
}

export function supportsLinePlacement(
    type?: ActorType,
): type is keyof typeof lineConnections {
    return type !== undefined && Object.hasOwn(lineConnections, type)
}
