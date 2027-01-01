import { type RoadSystem } from '+game/roads/RoadSystem'

import {
    ClampToEdgeWrapping,
    DataTexture,
    LinearFilter,
    RGBAFormat,
    UnsignedByteType,
} from 'three'
import { cos, sin, vec2 } from 'three/tsl'
import { type Node } from 'three/webgpu'

export interface RoadTextureInfo {
    texture: DataTexture
    width: number
    height: number
    seed: number
}

/**
 * Maps terrain tile coordinates to the shared road field texture. Low-frequency
 * seed-dependent noise warps the lookup so road edges wander and vary in width
 * without changing the underlying movement grid.
 */
export function roadTextureUv(
    positionTiles: Node<'vec2'>,
    road: RoadTextureInfo,
) {
    const seedX = (Math.abs(road.seed) % 97) * 0.137
    const seedY = (Math.abs(road.seed) % 89) * 0.173
    const edgeA = sin(
        positionTiles.y.mul(0.71).add(positionTiles.x.mul(0.43)).add(seedX),
    )
        .add(
            sin(
                positionTiles.x
                    .mul(1.93)
                    .sub(positionTiles.y.mul(0.87))
                    .add(seedY),
            ).mul(0.42),
        )
        .add(
            sin(
                positionTiles.x
                    .mul(5.11)
                    .add(positionTiles.y.mul(4.37))
                    .add(seedX * 0.7),
            ).mul(0.18),
        )
    const edgeB = cos(
        positionTiles.x.mul(0.77).sub(positionTiles.y.mul(0.49)).add(seedY),
    )
        .add(
            cos(
                positionTiles.y
                    .mul(2.17)
                    .add(positionTiles.x.mul(1.07))
                    .add(seedX),
            ).mul(0.42),
        )
        .add(
            cos(
                positionTiles.x
                    .mul(5.53)
                    .sub(positionTiles.y.mul(4.01))
                    .add(seedY),
            ).mul(0.18),
        )
    return positionTiles
        .add(vec2(0.5, 0.5))
        .div(vec2(road.width, road.height))
        .add(
            vec2(edgeA, edgeB)
                .mul(0.26)
                .div(vec2(road.width, road.height)),
        )
}

export function createRoadTexture(roads: RoadSystem): RoadTextureInfo {
    const texture = new DataTexture(
        roads.textureData,
        roads.gridWidth,
        roads.gridHeight,
        RGBAFormat,
        UnsignedByteType,
    )
    texture.magFilter = LinearFilter
    texture.minFilter = LinearFilter
    texture.wrapS = ClampToEdgeWrapping
    texture.wrapT = ClampToEdgeWrapping
    texture.generateMipmaps = false
    texture.needsUpdate = true
    return {
        texture,
        width: roads.tileWidth,
        height: roads.tileHeight,
        seed: roads.seed,
    }
}

export function syncRoadTexture(
    info: RoadTextureInfo,
    roads: RoadSystem,
    renderedRevision: number,
) {
    if (renderedRevision === roads.textureRevision) return renderedRevision
    info.texture.needsUpdate = true
    return roads.textureRevision
}
