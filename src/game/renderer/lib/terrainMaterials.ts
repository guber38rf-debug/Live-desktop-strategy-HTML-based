import { config } from '+config'

import {
    BackSide,
    DoubleSide,
    LinearFilter,
    LinearMipmapLinearFilter,
    RepeatWrapping,
    SRGBColorSpace,
    type Texture,
    TextureLoader,
} from 'three'
import {
    attribute,
    bumpMap,
    float,
    mix,
    positionLocal,
    positionView,
    smoothstep,
    texture,
    vec3,
} from 'three/tsl'
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu'

import { roadTextureUv, type RoadTextureInfo } from './roadTexture'
import dirtUrl from '../textures/terrain/dirt.jpg'
import grassDryUrl from '../textures/terrain/grass_dry.jpg'
import grassGreenUrl from '../textures/terrain/grass_green.jpg'
import rockHeightUrl from '../textures/terrain/rock_height.jpg'
import rockUrl from '../textures/terrain/rock.jpg'
import stoneUrl from '../textures/terrain/stone.jpg'

export interface TerrainTextures {
    grassGreen: Texture
    grassDry: Texture
    dirt: Texture
    stone: Texture
    rock: Texture
    rockHeight: Texture
}

export function loadTerrainTextures(): TerrainTextures {
    const loader = new TextureLoader()
    const load = (url: string, color: boolean) => {
        const map = loader.load(url)
        map.wrapS = RepeatWrapping
        map.wrapT = RepeatWrapping
        map.minFilter = LinearMipmapLinearFilter
        map.magFilter = LinearFilter
        if (color) map.colorSpace = SRGBColorSpace
        return map
    }
    return {
        grassGreen: load(grassGreenUrl, true),
        grassDry: load(grassDryUrl, true),
        dirt: load(dirtUrl, true),
        stone: load(stoneUrl, true),
        rock: load(rockUrl, true),
        rockHeight: load(rockHeightUrl, false),
    }
}

export function disposeTerrainTextures(textures: TerrainTextures) {
    for (const map of Object.values(textures)) map.dispose()
}

// Convert a linear palette color into a texture tint around white. The texture
// carries the surface luminance; the palette keeps its hue and relative value.
function terrainTint(color: Node<'vec3'>) {
    const luma = color.dot(vec3(0.2126, 0.7152, 0.0722)).max(0.001)
    const hue = color.div(luma)
    const tint = mix(vec3(1), hue, 0.55)
    const brightness = luma.div(0.22).pow(0.35).clamp(0.7, 1.3)
    return tint.mul(brightness)
}

// Cheap low-frequency variation hides obvious repetition of the tiled maps.
function macroVariation(position: Node<'vec3'>, scale: number) {
    const wave = position.x
        .mul(0.73)
        .sin()
        .mul(position.z.mul(0.57).cos())
        .mul(0.07)
        .add(1)
    return mix(float(1), wave, scale)
}

export function createGroundMaterial(
    textures?: TerrainTextures,
    road?: RoadTextureInfo,
) {
    if (!textures) {
        return new MeshStandardNodeMaterial({
            side: DoubleSide,
            shadowSide: BackSide,
            metalness: 0.1,
            roughness: 0.9,
            vertexColors: true,
        })
    }

    const material = new MeshStandardNodeMaterial({
        side: DoubleSide,
        shadowSide: BackSide,
        metalness: 0.05,
        roughness: 0.95,
    })
    const vertexColor = attribute('color', 'vec3')
    const tileSize = config.renderer.tileSize
    const uv = positionLocal.xz.div(tileSize)
    const weights = attribute('surface', 'vec4')
    const rockWeight = weights.x
        .add(weights.y)
        .add(weights.z)
        .add(weights.w)
        .oneMinus()
        .saturate()

    const grass = texture(textures.grassGreen, uv.div(14)).rgb
    const dry = texture(textures.grassDry, uv.div(16)).rgb
    const dirt = texture(textures.dirt, uv.div(12)).rgb
    const stone = texture(textures.stone, uv.div(20)).rgb
    const rock = texture(textures.rock, uv.div(24)).rgb

    const blended = grass
        .mul(weights.x)
        .add(dry.mul(weights.y))
        .add(dirt.mul(weights.z))
        .add(stone.mul(weights.w))
        .add(rock.mul(rockWeight))

    if (road) {
        const p = positionLocal.xz.div(tileSize)
        const roadSample = texture(road.texture, roadTextureUv(p, road))
        const strength = roadSample.r
            .mul(roadSample.g.mul(0.5).add(1))
            .saturate()
        const terrainMask = smoothstep(
            0.2,
            0.5,
            weights.x.add(weights.y).add(weights.z).saturate(),
        )
        const traces = smoothstep(0.04, 0.24, strength).mul(terrainMask)
        const worn = smoothstep(0.2, 0.5, strength).mul(terrainMask)
        const packed = smoothstep(0.5, 0.8, strength).mul(terrainMask)
        const developed = smoothstep(0.72, 0.94, strength).mul(terrainMask)
        const wheelTracks = smoothstep(0.04, 0.3, roadSample.g)
            .mul(worn)
            .mul(terrainMask)
        const footprintSurface = mix(dry, dirt, float(0.22)).mul(0.94)
        const packedSurface = mix(dirt, stone, float(0.12)).mul(0.86)
        const trackSurface = dirt.mul(0.68)
        const roadSurface = mix(
            mix(
                mix(
                    mix(blended, footprintSurface, traces.mul(0.42)),
                    dirt,
                    worn,
                ),
                packedSurface,
                packed.mul(0.5).add(developed.mul(0.18)).saturate(),
            ),
            trackSurface,
            wheelTracks.mul(0.4),
        )
        material.colorNode = roadSurface
            .mul(terrainTint(vertexColor))
            .mul(macroVariation(positionLocal, 1))
        return material
    }

    material.colorNode = blended
        .mul(terrainTint(vertexColor))
        .mul(macroVariation(positionLocal, 1))
    return material
}

export function createRockMaterial(textures?: TerrainTextures) {
    if (!textures) {
        return new MeshStandardNodeMaterial({
            side: DoubleSide,
            shadowSide: BackSide,
            metalness: 0.1,
            roughness: 0.9,
            vertexColors: true,
        })
    }

    const material = new MeshStandardNodeMaterial({
        side: DoubleSide,
        shadowSide: BackSide,
        metalness: 0.05,
        roughness: 0.92,
    })
    const vertexColor = attribute('color', 'vec3')
    const tileSize = config.renderer.tileSize
    const normal = positionLocal.dFdx().cross(positionLocal.dFdy()).normalize()
    const weights = normal.abs().pow(4)
    const blend = weights.div(weights.x.add(weights.y).add(weights.z))
    const sampleTriplanar = (map: Texture, tileSpan: number) => {
        const position = positionLocal.div(tileSize * tileSpan)
        return texture(map, position.zy)
            .rgb.mul(blend.x)
            .add(texture(map, position.xz).rgb.mul(blend.y))
            .add(texture(map, position.xy).rgb.mul(blend.z))
    }

    const rock = sampleTriplanar(textures.rock, 22)
    material.colorNode = rock
        .mul(terrainTint(vertexColor))
        .mul(macroVariation(positionLocal, 1))

    const pixelSpan = positionView
        .dFdx()
        .length()
        .add(positionView.dFdy().length())
        .mul(0.5)
        .max(tileSize * 0.01)
    const bumpScale = float(tileSize * 0.03)
    material.normalNode = bumpMap(
        sampleTriplanar(textures.rockHeight, 20).r,
        bumpScale.div(pixelSpan),
    )
    return material
}
