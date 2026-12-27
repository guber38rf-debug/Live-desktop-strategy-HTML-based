import { config } from '+config'
import type { ClockInfo } from '+game/types'
import { expandWaterFootprint, isWaterfall, SHORE_OVERLAP } from '+game/world/water'
import type { RiverSection, WaterRegion } from '+game/world/water'
import type { World } from '+game/world/World'

import {
    BufferGeometry,
    Color,
    DataTexture,
    DoubleSide,
    Float32BufferAttribute,
    Mesh,
    type Raycaster,
    RedFormat,
} from 'three'
import {
    attribute,
    cameraPosition,
    cameraViewMatrix,
    color,
    cos,
    float,
    Fn,
    mix,
    normalView,
    normalWorld,
    normalWorldGeometry,
    positionGeometry,
    positionViewDirection,
    positionWorld,
    reflect,
    sin,
    smoothstep,
    texture,
    uniform,
    vec2,
    vec3,
} from 'three/tsl'
import { MeshStandardNodeMaterial } from 'three/webgpu'

import { BasicRenderer } from './lib/BasicRenderer'
import {
    createTerrainWaterSurface,
    type TerrainWaterSurface,
} from './lib/createTerrainWaterSurface'
import { createDiagonalPicker } from './lib/DiagonalsPlaneGeometry'

const RIVER_VERTEX_SPACING = 0.8
const MAX_WAVE_HEIGHT = 0.22
const MAX_FALL_WARP = 0.16
const FALL_VERTICAL_FACTOR = 0.65
const WATER_BASE_COLOR = 0x3b5a63
const WATER_SHALLOW_COLOR = 0x4d837c
const WATER_DEEP_COLOR = 0x1c4356
const WATER_SHORE_FOAM_COLOR = 0xdce8e4
const WATER_DEPTH_SPAN = 1.15
const WATER_WAVE_NORMAL_STRENGTH = 1.25
const WATERFALL_FOAM_COLOR = 0xeef6fa
const DEFAULT_SKY_ZENITH = 0x518dcc
const DEFAULT_SKY_HORIZON = 0x9da99b

export interface WaterSkyColors {
    zenith: Color
    horizon: Color
}

export class WaterRenderer extends BasicRenderer {
    private readonly geometries: BufferGeometry[] = []
    private readonly terrainWaterMask: DataTexture
    private readonly unsubscribeTileUpdate: () => void
    private terrainWaterRevision = -1
    private paintedWater?: Mesh
    private readonly elapsedTime = uniform(0)
    private readonly skyZenith = uniform(new Color(DEFAULT_SKY_ZENITH))
    private readonly skyHorizon = uniform(new Color(DEFAULT_SKY_HORIZON))
    private readonly material = new MeshStandardNodeMaterial({
        color: WATER_BASE_COLOR,
        side: DoubleSide,
        roughness: 0.08,
        metalness: 0.45,
        flatShading: false,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
    })
    private readonly materials = [this.material, this.material]

    constructor(
        world: World,
        private readonly sky?: WaterSkyColors,
    ) {
        super()
        const scale = config.renderer.tileSize
        const size = world.getSize()
        const [width, height] = size
        const mask = new Uint8Array(width * height)
        this.terrainWaterMask = new DataTexture(mask, width, height, RedFormat)
        const time = this.elapsedTime
        const falling = attribute('falling', 'float')
        const foamSpread = attribute('foam', 'float')
        const shore = attribute('shore', 'float').saturate()
        const depth = attribute('depth', 'float').saturate()
        // Damp ripples near banks using both painted shore markers and real depth.
        const bank = shore.max(float(1).sub(smoothstep(0.02, 0.28, depth))).saturate()
        const rippleDamping = bank.mul(-0.85).add(1)
        const waterCoords = positionGeometry.div(scale)
        const wavePhaseX = waterCoords.x
            .mul(1.8)
            .add(waterCoords.z.mul(0.6))
            .add(sin(waterCoords.z.mul(1.1)).mul(0.7))
            .sub(time.mul(2.1))
        const wavePhaseZ = waterCoords.z
            .mul(1.75)
            .sub(waterCoords.x.mul(0.52))
            .add(sin(waterCoords.x.mul(1.2)).mul(0.65))
            .sub(time.mul(1.65))
        const wavePhaseDiagonal = waterCoords.x
            .mul(1.55)
            .sub(waterCoords.z.mul(1.7))
            .add(time.mul(1.4))
        // Analytic wave slope keeps shading smooth while the vertex displacement
        // adds only a slight silhouette and surface movement.
        const waveSlopeX = cos(wavePhaseX)
            .mul(0.075 * 1.8)
            .add(
                cos(wavePhaseZ)
                    .mul(
                        cos(waterCoords.x.mul(1.2))
                            .mul(1.2 * 0.65)
                            .sub(0.52),
                    )
                    .mul(0.062),
            )
            .add(cos(wavePhaseDiagonal).mul(0.031 * 1.55))
            .mul(rippleDamping)
        const waveSlopeZ = cos(wavePhaseX)
            .mul(
                cos(waterCoords.z.mul(1.1))
                    .mul(1.1 * 0.7)
                    .add(0.6),
            )
            .mul(0.075)
            .add(cos(wavePhaseZ).mul(0.062 * 1.75))
            .add(cos(wavePhaseDiagonal).mul(0.031 * -1.7))
            .mul(rippleDamping)
        const waveNormal = vec3(
            normalWorldGeometry.x.sub(waveSlopeX.mul(WATER_WAVE_NORMAL_STRENGTH)),
            normalWorldGeometry.y,
            normalWorldGeometry.z.sub(waveSlopeZ.mul(WATER_WAVE_NORMAL_STRENGTH)),
        ).normalize()
        this.material.normalNode = waveNormal.transformDirection(cameraViewMatrix)
        this.material.positionNode = Fn(() => {
            const { x, y, z } = waterCoords.toVar()
            // Crossing ripples use map coordinates, including across ribbon joins.
            const rippleX = sin(wavePhaseX).mul(0.075)
            const rippleZ = sin(wavePhaseZ).mul(0.062)
            const rippleDiagonal = sin(wavePhaseDiagonal).mul(0.031)
            const wave = rippleX.add(rippleZ).add(rippleDiagonal).mul(rippleDamping)
            const churnWeight = falling.max(foamSpread.mul(0.35))
            const fallWarp = sin(y.mul(1.45).add(time.mul(8.5)).add(x.mul(0.8)))
                .mul(sin(y.mul(0.72).add(time.mul(6.2)).add(z.mul(1.1))))
                .mul(MAX_FALL_WARP)
                .mul(churnWeight)
                .toVar()
            const offset = vec3(
                fallWarp,
                wave.add(fallWarp.mul(FALL_VERTICAL_FACTOR)),
                fallWarp.negate(),
            )
            return positionGeometry.add(offset.mul(scale))
        })()

        const fresnel = normalView
            .dot(positionViewDirection)
            .abs()
            .saturate()
            .oneMinus()
            .pow(2)
        const reflected = reflect(
            positionWorld.sub(cameraPosition).normalize(),
            normalWorld,
        )
        const skyReflection = mix(
            this.skyHorizon,
            this.skyZenith,
            smoothstep(0, 0.75, reflected.y.max(0)),
        )
        const skyMix = mix(0.5, 0.82, fresnel)
        // Natural shallow-to-deep colour gradient under the sky reflection.
        const depthTint = mix(
            color(WATER_SHALLOW_COLOR),
            color(WATER_DEEP_COLOR),
            smoothstep(0.03, 0.78, depth),
        )
        const waterTint = mix(depthTint, skyReflection, skyMix)
        const slope = normalWorld.y.abs().oneMinus().saturate()
        const steepness = smoothstep(0.12, 0.58, slope)
        const facetTilt = normalWorld.x.abs().add(normalWorld.z.abs()).saturate()
        const pulse = sin(time.mul(11).add(waterCoords.y.mul(1.1)))
            .mul(0.5)
            .add(0.5)
            .mul(0.6)
            .add(
                sin(time.mul(16).add(waterCoords.x.mul(0.7)).sub(waterCoords.z.mul(0.7)))
                    .mul(0.5)
                    .add(0.5)
                    .mul(0.4),
            )
        const facetChurn = facetTilt.mul(0.55).add(pulse.mul(0.45))
        const dropStrength = mix(0.32, 0.78, steepness)
        const foam = foamSpread
            .saturate()
            .mul(mix(0.48, dropStrength, falling.saturate()))
            .mul(mix(0.55, 1.15, facetChurn))
            .saturate()

        // Thin, gently moving foam line where the surface meets the bank.
        const bankFoam = depth
            .mul(11)
            .saturate()
            .oneMinus()
            .mul(bank)
            .mul(
                sin(time.mul(1.7).add(waterCoords.x.mul(1.4)).sub(waterCoords.z.mul(1.2)))
                    .mul(0.5)
                    .add(0.5),
            )
            .mul(0.2)
        const foamMix = foam.max(bankFoam)
        this.material.colorNode = mix(
            mix(waterTint, color(WATERFALL_FOAM_COLOR), foam),
            color(WATER_SHORE_FOAM_COLOR),
            bankFoam,
        )
        this.material.metalnessNode = mix(
            mix(mix(0.45, 0.72, fresnel), 0.06, foam),
            0.04,
            bankFoam,
        )
        this.material.roughnessNode = mix(
            mix(mix(0.08, 0.02, fresnel), 0.55, foam),
            0.68,
            bankFoam,
        )
        const cellUV = waterCoords.xz.div(vec2(width, height))
        const waterVisibility = texture(this.terrainWaterMask, cellUV).r.max(
            attribute('painted', 'float'),
        )
        // Clear shallows reveal the bed; deep water and grazing reflections stay denser.
        const depthOpacity = mix(
            mix(0.32, 0.8, smoothstep(0.02, 0.8, depth)),
            0.9,
            fresnel,
        )
        this.material.opacityNode = mix(depthOpacity, 0.92, foamMix).mul(waterVisibility)

        for (const region of world.waterRegions) {
            const geometry = createSurface(region, size, scale, world)
            this.geometries.push(geometry)
            this.group.add(new Mesh(geometry, this.materials))
        }

        const changedTiles = new Set<number>()
        const untrackTiles = world.trackTileChanges(changedTiles)
        const touchesEditedWater = (index: number) => {
            const x = index % width
            const y = Math.floor(index / width)
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (world.getTerrainWater([x + dx, y + dy]) !== undefined) return true
                }
            }
            return false
        }
        let pickDiagonal: ReturnType<typeof createDiagonalPicker> | undefined
        const updatePaintedWater = () => {
            let rebuild = this.terrainWaterRevision !== world.terrainWaterRevision
            if (!rebuild && world.hasTerrainWaterEdits) {
                for (const index of changedTiles) {
                    if (!touchesEditedWater(index)) continue
                    rebuild = true
                    break
                }
            }
            changedTiles.clear()
            if (!rebuild) return
            this.terrainWaterRevision = world.terrainWaterRevision
            mask.fill(255)
            if (this.paintedWater) {
                this.paintedWater.removeFromParent()
                this.paintedWater.geometry.dispose()
                this.paintedWater = undefined
            }
            if (world.hasTerrainWaterEdits) {
                pickDiagonal ??= createDiagonalPicker(
                    width - 1,
                    height - 1,
                    config.renderer.diagonals,
                )
                const surface = createTerrainWaterSurface(world, mask, pickDiagonal)
                if (surface.vertices.length) {
                    const geometry = createSurface(
                        { kind: 'painted', surface },
                        size,
                        scale,
                        world,
                    )
                    this.paintedWater = new Mesh(geometry, this.materials)
                    this.group.add(this.paintedWater)
                }
            }
            this.terrainWaterMask.needsUpdate = true
        }
        updatePaintedWater()
        const unsubscribe = world.emitter.on('tailUpdate', updatePaintedWater)
        this.unsubscribeTileUpdate = () => {
            unsubscribe()
            untrackTiles()
        }
    }

    public render({ elapsedTime }: ClockInfo) {
        this.elapsedTime.value = elapsedTime
        if (this.sky) {
            this.skyZenith.value.copy(this.sky.zenith)
            this.skyHorizon.value.copy(this.sky.horizon)
        }
    }

    public paintedDistance(raycaster: Raycaster) {
        if (!this.paintedWater) return
        this.paintedWater.updateWorldMatrix(true, false)
        return raycaster.intersectObject(this.paintedWater, false)[0]?.distance
    }

    public destroy() {
        this.unsubscribeTileUpdate()
        this.paintedWater?.geometry.dispose()
        this.terrainWaterMask.dispose()
        for (const geometry of this.geometries) geometry.dispose()
        this.material.dispose()
    }
}

function createSurface(
    region: WaterRegion | { kind: 'painted'; surface: TerrainWaterSurface },
    [width, height]: [number, number],
    scale: number,
    world: World,
) {
    const geometry = new BufferGeometry()
    const painted = region.kind === 'painted' ? region.surface : undefined
    const vertices: number[] = painted?.vertices ?? []
    const indices: number[] = painted?.indices ?? []
    const fallingVertices: number[] = painted?.fallingVertices ?? []

    if (region.kind === 'painted') {
        if (indices.length) geometry.addGroup(0, indices.length, 0)
        if (region.surface.falls.length) {
            geometry.addGroup(indices.length, region.surface.falls.length, 1)
            for (const index of region.surface.falls) indices.push(index)
        }
    } else if (region.kind === 'river') {
        const widest = Math.max(
            0,
            ...[region.sections, ...(region.tributaries ?? [])].flatMap((sections) =>
                sections.map(({ halfWidth }) => halfWidth),
            ),
        )
        const divisions = Math.ceil((2 * (widest + SHORE_OVERLAP)) / RIVER_VERTEX_SPACING)
        const stride = divisions + 1
        const along = region.axis === 'x' ? 0 : 1
        const cross = along === 0 ? 1 : 0
        const crossLimit = (along === 0 ? height : width) - 1
        const appendRibbon = (
            sections: RiverSection[],
            parent?: Map<number, RiverSection>,
        ) => {
            const start = vertices.length / 3
            const first = sections[0]!
            const parentStart = parent?.get(first.center[along])
            const side =
                parentStart && first.center[cross] < parentStart.center[cross] ? -1 : 1
            for (const section of sections) {
                const width = section.halfWidth + SHORE_OVERLAP
                const center = section.center[cross]
                let left = center - width
                let right = center + width
                const main = parent?.get(section.center[along])
                if (main) {
                    const seam =
                        main.center[cross] + side * (main.halfWidth + SHORE_OVERLAP)
                    // Trim the branch at the main ribbon so transparent surfaces don't overlap.
                    if (side < 0) {
                        left = Math.min(left, seam)
                        right = Math.min(right, seam)
                    } else {
                        left = Math.max(left, seam)
                        right = Math.max(right, seam)
                    }
                }
                for (let column = 0; column < stride; column++) {
                    const lateral = Math.max(
                        0,
                        Math.min(
                            crossLimit,
                            left + ((right - left) * column) / divisions,
                        ),
                    )
                    vertices.push(
                        along === 0 ? section.center[0] : lateral,
                        section.elevation,
                        along === 0 ? lateral : section.center[1],
                    )
                }
            }
            for (let row = 1; row < sections.length; row++) {
                const isFall = isWaterfall(sections[row - 1]!, sections[row]!)
                if (isFall) {
                    for (let column = 0; column < stride; column++) {
                        fallingVertices[start + (row - 1) * stride + column] = 1
                        fallingVertices[start + row * stride + column] = 1
                    }
                }
                const previousGroup = geometry.groups.at(-1)
                if (previousGroup?.materialIndex === Number(isFall)) {
                    previousGroup.count += divisions * 6
                } else {
                    geometry.addGroup(indices.length, divisions * 6, Number(isFall))
                }
                for (let column = 0; column < divisions; column++) {
                    const a = start + (row - 1) * stride + column
                    const b = a + stride
                    if ((row + column) % 2 === 0) {
                        indices.push(a, b, a + 1, a + 1, b, b + 1)
                    } else {
                        indices.push(a, b, b + 1, a, b + 1, a + 1)
                    }
                }
            }
        }
        appendRibbon(region.sections)
        if (region.tributaries?.length) {
            const main = new Map(
                region.sections.map((section) => [section.center[along], section]),
            )
            for (const tributary of region.tributaries) appendRibbon(tributary, main)
        }
    } else if (region.kind === 'drainage') {
        const sampleIndices = new Map<number, number>()
        const falling = new Uint8Array(region.samples.length)
        const falls: number[] = []
        for (const [i, [x, y, elevation, isFalling]] of region.samples.entries()) {
            sampleIndices.set(y * width + x, i)
            if (isFalling) falling[i] = 1
            vertices.push(x, elevation, y)
        }
        const triangle = (a: number, b: number | undefined, c: number | undefined) => {
            if (b === undefined || c === undefined) return
            const ya = vertices[3 * a + 1]!
            const yb = vertices[3 * b + 1]!
            const yc = vertices[3 * c + 1]!
            const steep = Math.max(ya, yb, yc) - Math.min(ya, yb, yc) > 0.45
            const triangles =
                steep && falling[a] && falling[b] && falling[c] ? falls : indices
            if (triangles === falls) {
                fallingVertices[a] = fallingVertices[b!] = fallingVertices[c!] = 1
            }
            triangles.push(a, b, c)
        }
        for (const [cell, a] of sampleIndices) {
            const x = cell % width
            if (x === width - 1) continue
            const b = sampleIndices.get(cell + width)
            const c = sampleIndices.get(cell + 1)
            const d = sampleIndices.get(cell + width + 1)
            const y = Math.floor(cell / width)
            const flip =
                ((Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495)) >>> 12) & 1
            if (d !== undefined && flip) {
                triangle(a, b, d)
                triangle(a, d, c)
            } else {
                triangle(a, b, c)
                if (c !== undefined) triangle(c, b, d)
            }
        }
        if (indices.length) geometry.addGroup(0, indices.length, 0)
        if (falls.length) {
            geometry.addGroup(indices.length, falls.length, 1)
            for (const index of falls) indices.push(index)
        }
    } else {
        const corners = new Map<string, number>()
        const corner = (x: number, z: number, elevation: number) => {
            x = Math.max(0, Math.min(width - 1, x))
            z = Math.max(0, Math.min(height - 1, z))
            const key = x + ',' + z + ',' + elevation
            const existing = corners.get(key)
            if (existing !== undefined) return existing
            const index = vertices.length / 3
            vertices.push(x, elevation, z)
            corners.set(key, index)
            return index
        }
        const addCell = (x: number, z: number, elevation: number) => {
            const a = corner(x - 0.5, z - 0.5, elevation)
            const b = corner(x - 0.5, z + 0.5, elevation)
            const c = corner(x + 0.5, z - 0.5, elevation)
            const d = corner(x + 0.5, z + 0.5, elevation)
            indices.push(a, b, c, c, b, d)
        }
        for (const cell of expandWaterFootprint(
            region.tiles,
            width,
            height,
            SHORE_OVERLAP,
        )) {
            addCell(cell % width, Math.floor(cell / width), region.elevation)
        }
        geometry.addGroup(0, indices.length, 0)
    }

    geometry.setAttribute(
        'position',
        new Float32BufferAttribute(
            vertices.map((value) => value * scale),
            3,
        ),
    )
    const vertexCount = vertices.length / 3
    const vertexPainted = new Float32Array(vertexCount)
    if (painted) vertexPainted.fill(1)
    const vertexShore = new Float32Array(vertexCount)
    if (painted) {
        for (let i = 0; i < painted.shoreVertices.length; i++) {
            if (painted.shoreVertices[i]) vertexShore[i] = 1
        }
    }
    geometry.setAttribute('painted', new Float32BufferAttribute(vertexPainted, 1))
    geometry.setAttribute('shore', new Float32BufferAttribute(vertexShore, 1))
    const vertexFalling = new Float32BufferAttribute(vertexCount, 1)
    const foamValues = new Float32Array(vertexCount)
    for (let vertex = 0; vertex < fallingVertices.length; vertex++) {
        if (fallingVertices[vertex]) {
            vertexFalling.setX(vertex, 1)
            foamValues[vertex] = 1
        }
    }
    if (fallingVertices.length) {
        const spreadPass = (minSource: number, target: number) => {
            const next = foamValues.slice()
            for (let i = 0; i < indices.length; i += 3) {
                const a = indices[i]!
                const b = indices[i + 1]!
                const c = indices[i + 2]!
                if (
                    foamValues[a]! >= minSource ||
                    foamValues[b]! >= minSource ||
                    foamValues[c]! >= minSource
                ) {
                    if (next[a]! < target) next[a] = target
                    if (next[b]! < target) next[b] = target
                    if (next[c]! < target) next[c] = target
                }
            }
            foamValues.set(next)
        }
        spreadPass(0.99, 0.58)
        spreadPass(0.5, 0.24)
    }
    geometry.setAttribute('falling', vertexFalling)
    geometry.setAttribute('foam', new Float32BufferAttribute(foamValues, 1))
    // Per-vertex depth below the water surface drives colour, opacity and bank
    // foam. Sampling the height grid once at build time keeps the shader cheap.
    const [worldWidth, worldHeight] = world.getSize()
    const tiles = world.tiles
    const terrainHeight = (x: number, z: number) => {
        const x0 = Math.max(0, Math.min(worldWidth - 1, Math.floor(x)))
        const z0 = Math.max(0, Math.min(worldHeight - 1, Math.floor(z)))
        const x1 = Math.min(worldWidth - 1, x0 + 1)
        const z1 = Math.min(worldHeight - 1, z0 + 1)
        const fx = Math.max(0, Math.min(1, x - x0))
        const fz = Math.max(0, Math.min(1, z - z0))
        const h00 = tiles[z0]?.[x0]?.height ?? 0
        const h10 = tiles[z0]?.[x1]?.height ?? 0
        const h01 = tiles[z1]?.[x0]?.height ?? 0
        const h11 = tiles[z1]?.[x1]?.height ?? 0
        const top = h00 + (h10 - h00) * fx
        const bottom = h01 + (h11 - h01) * fx
        return top + (bottom - top) * fz
    }
    const vertexDepth = new Float32Array(vertexCount)
    for (let i = 0; i < vertexCount; i++) {
        const x = vertices[i * 3]!
        const y = vertices[i * 3 + 1]!
        const z = vertices[i * 3 + 2]!
        const depth = Math.max(0, y - terrainHeight(x, z))
        vertexDepth[i] = Math.min(1, depth / WATER_DEPTH_SPAN)
    }
    geometry.setAttribute('depth', new Float32BufferAttribute(vertexDepth, 1))
    geometry.setIndex(indices)
    // Smooth interpolated normals remove per-triangle lighting jumps on the
    // surface, banks and river bends. The shader then perturbs them with waves.
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    const fallDisplacement = fallingVertices.length
        ? MAX_FALL_WARP * Math.hypot(1, FALL_VERTICAL_FACTOR, 1)
        : 0
    geometry.boundingSphere!.radius += (MAX_WAVE_HEIGHT + fallDisplacement) * scale
    return geometry
}
