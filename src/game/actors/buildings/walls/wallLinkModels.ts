import { TIMBER_GALLERY_HEIGHT } from '+game/core/StandingSurfaces'
import { type BuildingPrimitive } from '+game/renderer/lib/BuildingModel'

import { BoxGeometry, CylinderGeometry, Matrix4, Mesh, MeshStandardMaterial } from 'three'

import { type WallLink } from './wallLinks'
import { worldWallMaterial } from './wallMaterials'

export const stoneWallMasonry = worldWallMaterial(
    new MeshStandardMaterial({
        color: 0x81868a,
        roughness: 0.96,
    }),
    'masonry',
)
export const stoneDeckSurface = new MeshStandardMaterial({
    color: 0x969da0,
    roughness: 0.94,
})
export const stoneWallCoping = worldWallMaterial(stoneDeckSurface, 'coping')

export const stoneWallBodyTop = TIMBER_GALLERY_HEIGHT + 0.36
export const stoneWallBodyBottom = -0.2

export const stoneWallCopingTop = stoneWallBodyTop + 0.14
export const stoneWallHeight = stoneWallBodyTop + 0.72
export const stoneWallWidth = 0.67
export const stoneWallCopingWidth = 0.72
export const stoneWallSpanWidth = stoneWallWidth - 0.002

export const stoneWallLevels = [
    { node: 'near', distanceInTiles: 0 },
    { node: 'far', distanceInTiles: 96 },
] as const

const silhouette = {
    geometry: new BoxGeometry(),
    material: new MeshStandardMaterial({ color: 0x81868a, roughness: 0.96 }),
    castShadow: true,
    receiveShadow: true,
}

export function stoneSilhouetteMesh(width: number, top: number) {
    const mesh = new Mesh(silhouette.geometry, silhouette.material)
    mesh.scale.set(width, top - stoneWallBodyBottom, width)
    mesh.position.y = (top + stoneWallBodyBottom) / 2
    mesh.castShadow = silhouette.castShadow
    mesh.receiveShadow = silhouette.receiveShadow
    return mesh
}

export function stoneSilhouetteLinkPieces({ dx, dz, rise }: WallLink, top: number): BuildingPrimitive[] {
    const length = Math.hypot(dx, dz)
    const matrix = new Matrix4().makeScale(length, top - stoneWallBodyBottom, stoneWallCopingWidth)
    matrix.elements[1] = rise
    matrix.setPosition(length / 2, (top + stoneWallBodyBottom + rise) / 2, 0)
    matrix.premultiply(new Matrix4().makeRotationY(-Math.atan2(dz, dx)))
    return [{ mesh: silhouette, matrix }]
}

export function stoneFootingGeometry(width: number, height: number) {
    // Chamfer the corners so each face lines up with a cardinal or diagonal span.
    const bevelAngle = Math.PI / 8
    const radius = width / (2 * Math.cos(bevelAngle))
    const geometry = new CylinderGeometry(radius, radius, height, 8, 1, false, bevelAngle).toNonIndexed()
    geometry.computeVertexNormals()
    return geometry
}

const stoneSpan = new BoxGeometry(1, 1, stoneWallSpanWidth)
const copingSpan = new BoxGeometry(1, 1, stoneWallCopingWidth - 0.002)

export function stoneWallLinkPieces({ dx, dz, rise }: WallLink): BuildingPrimitive[] {
    const length = Math.hypot(dx, dz)
    const height = stoneWallBodyTop - stoneWallBodyBottom
    const matrix = new Matrix4().makeScale(length, height, 1)
    // The top follows the walk between posts. The world-space courses stay level.
    matrix.elements[1] = rise
    matrix.setPosition(length / 2, stoneWallBodyBottom + (height + rise) / 2, 0)
    const orientation = new Matrix4().makeRotationY(-Math.atan2(dz, dx))
    matrix.premultiply(orientation)
    const copingHeight = stoneWallCopingTop - stoneWallBodyTop - 0.001
    const coping = new Matrix4().makeScale(length, copingHeight, 1)
    coping.elements[1] = rise
    coping.setPosition(length / 2, stoneWallBodyTop + (copingHeight + rise) / 2, 0)
    coping.premultiply(orientation)
    return [
        {
            mesh: {
                geometry: stoneSpan,
                material: stoneWallMasonry,
                castShadow: true,
                receiveShadow: true,
            },
            matrix,
        },
        {
            mesh: {
                geometry: copingSpan,
                material: stoneDeckSurface,
                castShadow: true,
                receiveShadow: true,
            },
            matrix: coping,
        },
    ]
}
