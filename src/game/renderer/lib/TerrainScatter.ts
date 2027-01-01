import { config } from '+config'
import { normalizeTerrainTint } from '+game/renderer/lib/terrainTint'
import { createTerrainNoise } from '+game/world/terrainNoise'
import { TileType } from '+game/world/types'
import { type World } from '+game/world/World'

import {
    BufferGeometry,
    Color,
    DoubleSide,
    Float32BufferAttribute,
    Group,
    InstancedBufferAttribute,
    InstancedMesh,
    LinearSRGBColorSpace,
    Object3D,
} from 'three'
import {
    attribute,
    cameraPosition,
    float,
    mix,
    modelWorldMatrix,
    positionLocal,
    smoothstep,
    texture,
    vec3,
    vec4,
} from 'three/tsl'
import { MeshLambertNodeMaterial } from 'three/webgpu'

import { roadTextureUv, type RoadTextureInfo } from './roadTexture'

const CHUNK_TILES = 64
const MAX_GRASS_INSTANCES = 16000
const MAX_DECOR_INSTANCES = 900
const BLADE_COUNT = 4
const FLOWER_COLORS = [0xf2e8c9, 0xe7c95d, 0xb9a4e0, 0xe3a8c0, 0xf5f2e6]
// Linear base color for blades; the tile palette supplies the local hue.
const GRASS_BASE = new Color().setRGB(0.27, 0.42, 0.1)

const GRASS_DENSITY: Partial<Record<TileType, number>> = {
    [TileType.Meadow]: 0.11,
    [TileType.Forest]: 0.045,
    [TileType.Overgrown]: 0.09,
}

const FLOWER_DENSITY: Partial<Record<TileType, number>> = {
    [TileType.Meadow]: 0.0036,
    [TileType.Overgrown]: 0.0014,
    [TileType.Forest]: 0.0006,
}

// A small tuft of crossed triangular blades. Normals point up so the blades are
// lit like the terrain beneath them instead of flashing dark on one side.
function createTuftGeometry() {
    const positions: number[] = []
    const normals: number[] = []
    const colors: number[] = []
    for (let blade = 0; blade < BLADE_COUNT; blade++) {
        const angle = (blade / BLADE_COUNT) * Math.PI
        const dirX = Math.cos(angle)
        const dirZ = Math.sin(angle)
        const normalX = -dirZ
        const normalZ = dirX
        const halfWidth = 0.16
        const height = blade % 2 === 0 ? 1 : 0.86
        const bend = (blade % 2 === 0 ? 1 : -1) * 0.1 + 0.04
        const centerX = normalX * 0.04
        const centerZ = normalZ * 0.04
        positions.push(
            centerX - dirX * halfWidth,
            0,
            centerZ - dirZ * halfWidth,
            centerX + dirX * halfWidth,
            0,
            centerZ + dirZ * halfWidth,
            centerX + normalX * bend,
            height,
            centerZ + normalZ * bend,
        )
        for (let i = 0; i < 3; i++) normals.push(0, 1, 0)
        // Darker roots blend the tuft into the ground; brighter tips catch light.
        colors.push(0.68, 0.68, 0.68, 0.68, 0.68, 0.68, 1, 1, 1)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    geometry.computeBoundingSphere()
    return geometry
}

interface ScatterChunk {
    col: number
    row: number
    matrices: number[]
    colors: number[]
}

export class TerrainScatter {
    public readonly group = new Group()
    private readonly grassGroup = new Group()
    private readonly decorGroup = new Group()
    private readonly width: number
    private readonly height: number
    private readonly tileSize: number
    private readonly seed: number
    private readonly patchNoise: ReturnType<typeof createTerrainNoise>
    private readonly material: MeshLambertNodeMaterial
    private readonly grassGeometry: BufferGeometry
    private readonly decorGeometry: BufferGeometry
    private readonly chunks: ScatterChunk[] = []
    private readonly dummy = new Object3D()
    private readonly color = new Color()
    private grassMesh?: InstancedMesh
    private grassBase?: InstancedBufferAttribute
    private decorMesh?: InstancedMesh
    private decorBase?: InstancedBufferAttribute
    private grassInstanceCount = 0
    private decorInstanceCount = 0
    private grassBuilt = false
    private decorDirty = false

    constructor(
        private readonly world: World,
        tileSize: number,
        road?: RoadTextureInfo,
    ) {
        const [width, height] = world.getSize()
        this.width = width
        this.height = height
        this.tileSize = tileSize
        this.seed = world.seed ?? 0
        this.patchNoise = createTerrainNoise(this.seed ^ 0x2c9e33)
        this.material = new MeshLambertNodeMaterial({
            vertexColors: true,
            side: DoubleSide,
        })
        this.grassGeometry = createTuftGeometry()
        this.decorGeometry = createTuftGeometry()

        // Every grass instance lives in one draw call. Blades collapse into the
        // ground when they are far from the camera, avoiding distant sub-pixel
        // overdraw without extra CPU-side culling work.
        const base = attribute('grassBase', 'vec3')
        const bladePosition = positionLocal.sub(base)
        const baseWorld = modelWorldMatrix.mul(vec4(base, 1)).xyz
        const distance = baseWorld.distance(cameraPosition)
        const cutoff = cameraPosition.y.mul(2).max(3.5)
        const fade = float(1).sub(smoothstep(cutoff.mul(0.65), cutoff, distance))
        if (road) {
            const roadUv = roadTextureUv(
                baseWorld.xz.div(this.tileSize),
                road,
            )
            const roadSample = texture(road.texture, roadUv)
            const wear = roadSample.r
                .mul(roadSample.g.mul(0.5).add(1))
                .saturate()
            const flatten = smoothstep(0.02, 0.18, wear)
            const collapse = float(1).sub(smoothstep(0.16, 0.34, wear))
            const heightScale = mix(float(1), float(0.32), flatten).mul(collapse)
            const widthScale = mix(float(1), float(1.08), flatten)
            const roadScale = vec3(widthScale, heightScale, widthScale)
            this.material.positionNode = base.add(
                bladePosition.mul(roadScale).mul(fade),
            )
        } else {
            this.material.positionNode = base.add(bladePosition.mul(fade))
        }

        this.grassBase = new InstancedBufferAttribute(
            new Float32Array(MAX_GRASS_INSTANCES * 3),
            3,
        )
        this.grassGeometry.setAttribute('grassBase', this.grassBase)
        this.decorBase = new InstancedBufferAttribute(
            new Float32Array(MAX_DECOR_INSTANCES * 3),
            3,
        )
        this.decorGeometry.setAttribute('grassBase', this.decorBase)
        this.group.add(this.grassGroup, this.decorGroup)

        const chunkCols = Math.ceil(width / CHUNK_TILES)
        const chunkRows = Math.ceil(height / CHUNK_TILES)
        for (let row = 0; row < chunkRows; row++) {
            for (let col = 0; col < chunkCols; col++) {
                this.chunks.push({ col, row, matrices: [], colors: [] })
            }
        }
    }

    public init() {
        if (config.renderer.terrainGrass) this.buildAllGrass()
        if (config.renderer.terrainDecorations) this.buildDecor()
    }

    public sync() {
        const grassEnabled = config.renderer.terrainGrass
        if (grassEnabled && !this.grassBuilt) this.buildAllGrass()
        this.grassGroup.visible = grassEnabled && this.grassInstanceCount > 0

        const decorEnabled = config.renderer.terrainDecorations
        if (decorEnabled && (!this.decorMesh || this.decorDirty)) this.buildDecor()
        this.decorGroup.visible = decorEnabled && this.decorInstanceCount > 0
    }

    public updateTiles(indices?: Iterable<number>) {
        if (this.grassBuilt) {
            if (indices === undefined) {
                this.buildAllGrass()
            } else {
                const chunks = new Set<ScatterChunk>()
                const chunkCols = Math.ceil(this.width / CHUNK_TILES)
                for (const index of indices) {
                    const x = index % this.width
                    const y = Math.floor(index / this.width)
                    for (let dy = -1; dy <= 1; dy++) {
                        for (let dx = -1; dx <= 1; dx++) {
                            const nx = x + dx
                            const ny = y + dy
                            if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height)
                                continue
                            const chunk =
                                this.chunks[
                                    Math.floor(ny / CHUNK_TILES) * chunkCols +
                                        Math.floor(nx / CHUNK_TILES)
                                ]
                            if (chunk) chunks.add(chunk)
                        }
                    }
                }
                for (const chunk of chunks) this.collectChunk(chunk)
                this.uploadGrass()
            }
        }
        if (this.decorMesh) this.decorDirty = true
    }

    private buildAllGrass() {
        for (const chunk of this.chunks) this.collectChunk(chunk)
        this.uploadGrass()
        this.grassBuilt = true
    }

    private uploadGrass() {
        if (!this.grassMesh || !this.grassBase) {
            this.grassMesh = new InstancedMesh(
                this.grassGeometry,
                this.material,
                MAX_GRASS_INSTANCES,
            )
            this.grassMesh.instanceColor = new InstancedBufferAttribute(
                new Float32Array(MAX_GRASS_INSTANCES * 3),
                3,
            )
            this.grassMesh.castShadow = false
            this.grassMesh.receiveShadow = false
            this.grassMesh.frustumCulled = false
            this.grassGroup.add(this.grassMesh)
        }
        const mesh = this.grassMesh
        const matrixArray = mesh.instanceMatrix.array as Float32Array
        const colorArray = mesh.instanceColor!.array as Float32Array
        const baseArray = this.grassBase!.array as Float32Array
        let total = 0
        for (const chunk of this.chunks) {
            const count = chunk.matrices.length / 16
            if (count === 0) continue
            matrixArray.set(chunk.matrices, total * 16)
            colorArray.set(chunk.colors, total * 3)
            for (let i = 0; i < count; i++) {
                const matrixOffset = i * 16
                const baseOffset = (total + i) * 3
                baseArray[baseOffset] = chunk.matrices[matrixOffset + 12]!
                baseArray[baseOffset + 1] = chunk.matrices[matrixOffset + 13]!
                baseArray[baseOffset + 2] = chunk.matrices[matrixOffset + 14]!
            }
            total += count
        }
        this.grassInstanceCount = total
        mesh.count = total
        mesh.visible = total > 0
        mesh.instanceMatrix.needsUpdate = true
        mesh.instanceColor!.needsUpdate = true
        this.grassBase!.needsUpdate = true
    }

    private collectChunk(chunk: ScatterChunk) {
        const matrices: number[] = []
        const colors: number[] = []
        const x0 = chunk.col * CHUNK_TILES
        const x1 = Math.min(this.width, x0 + CHUNK_TILES)
        const y0 = chunk.row * CHUNK_TILES
        const y1 = Math.min(this.height, y0 + CHUNK_TILES)
        let otherCount = 0
        for (const other of this.chunks) {
            if (other !== chunk) otherCount += other.matrices.length / 16
        }
        const budget = MAX_GRASS_INSTANCES - otherCount
        const { dummy, color } = this
        outer: for (let y = y0; y < y1; y++) {
            const row = this.world.tiles[y]
            if (!row) continue
            for (let x = x0; x < x1; x++) {
                if (matrices.length / 16 >= budget) break outer
                const tile = row[x]
                if (!tile) continue
                const wornPath =
                    tile.type === TileType.ImportantFootpath ||
                    (tile.type === TileType.Footpath && tile.buildingId !== undefined)
                if (wornPath) continue
                const density = GRASS_DENSITY[tile.type]
                if (!density) continue
                const patch = 0.72 + 0.28 * this.patchNoise.layered(x / 5, y / 5)
                if (this.tileRandom(x, y, 0) >= density * patch) continue

                const jitterX = (this.tileRandom(x, y, 1) - 0.5) * 0.8
                const jitterY = (this.tileRandom(x, y, 2) - 0.5) * 0.8
                const px = x + 0.5 + jitterX
                const py = y + 0.5 + jitterY
                const height = this.sampleHeight(px, py)
                const scaleY = this.tileSize * (0.85 + this.tileRandom(x, y, 3) * 0.85)
                const scaleXZ = this.tileSize * (0.7 + this.tileRandom(x, y, 4) * 0.65)
                dummy.position.set(px * this.tileSize, height, py * this.tileSize)
                dummy.rotation.set(0, this.tileRandom(x, y, 5) * Math.PI * 2, 0)
                dummy.scale.set(scaleXZ, scaleY, scaleXZ)
                dummy.updateMatrix()
                const matrix = dummy.matrix.elements
                for (let i = 0; i < 16; i++) matrices.push(matrix[i]!)
                color.setHex(tile.color, LinearSRGBColorSpace)
                normalizeTerrainTint(color)
                color
                    .multiply(GRASS_BASE)
                    .multiplyScalar(0.62 + this.tileRandom(x, y, 6) * 0.42)
                colors.push(color.r, color.g, color.b)
            }
        }
        chunk.matrices = matrices
        chunk.colors = colors
    }

    private buildDecor() {
        const matrices: number[] = []
        const colors: number[] = []
        const { dummy, color } = this
        outer: for (let y = 0; y < this.height; y++) {
            const row = this.world.tiles[y]
            if (!row) continue
            for (let x = 0; x < this.width; x++) {
                if (matrices.length / 16 >= MAX_DECOR_INSTANCES) break outer
                const tile = row[x]
                if (!tile) continue
                const wornPath =
                    tile.type === TileType.ImportantFootpath ||
                    (tile.type === TileType.Footpath && tile.buildingId !== undefined)
                if (wornPath) continue
                const density = FLOWER_DENSITY[tile.type]
                if (!density) continue
                const patch = 0.72 + 0.28 * this.patchNoise.layered(x / 7, y / 7)
                if (this.tileRandom(x, y, 11) >= density * patch) continue

                const px = x + 0.15 + this.tileRandom(x, y, 12) * 0.7
                const py = y + 0.15 + this.tileRandom(x, y, 13) * 0.7
                const height = this.sampleHeight(px, py) + this.tileSize * 0.01
                const scaleY = this.tileSize * (0.32 + this.tileRandom(x, y, 14) * 0.3)
                const scaleXZ = this.tileSize * (0.45 + this.tileRandom(x, y, 15) * 0.35)
                dummy.position.set(px * this.tileSize, height, py * this.tileSize)
                dummy.rotation.set(0, this.tileRandom(x, y, 16) * Math.PI * 2, 0)
                dummy.scale.set(scaleXZ, scaleY, scaleXZ)
                dummy.updateMatrix()
                const matrix = dummy.matrix.elements
                for (let i = 0; i < 16; i++) matrices.push(matrix[i]!)
                const palette =
                    FLOWER_COLORS[
                        Math.floor(this.tileRandom(x, y, 17) * FLOWER_COLORS.length)
                    ]!
                color
                    .setHex(palette, LinearSRGBColorSpace)
                    .multiplyScalar(0.8 + this.tileRandom(x, y, 18) * 0.3)
                colors.push(color.r, color.g, color.b)
            }
        }
        const count = matrices.length / 16
        this.decorDirty = false
        this.decorInstanceCount = count
        if (count === 0) {
            if (this.decorMesh) this.decorMesh.count = 0
            return
        }
        if (!this.decorMesh || !this.decorBase) {
            this.decorMesh = new InstancedMesh(
                this.decorGeometry,
                this.material,
                MAX_DECOR_INSTANCES,
            )
            this.decorMesh.instanceColor = new InstancedBufferAttribute(
                new Float32Array(MAX_DECOR_INSTANCES * 3),
                3,
            )
            this.decorMesh.castShadow = false
            this.decorMesh.receiveShadow = false
            this.decorMesh.frustumCulled = false
            this.decorGroup.add(this.decorMesh)
        }
        const mesh = this.decorMesh
        const matrixArray = mesh.instanceMatrix.array as Float32Array
        const colorArray = mesh.instanceColor!.array as Float32Array
        const baseArray = this.decorBase!.array as Float32Array
        matrixArray.set(matrices, 0)
        colorArray.set(colors, 0)
        for (let i = 0; i < count; i++) {
            const matrixOffset = i * 16
            const baseOffset = i * 3
            baseArray[baseOffset] = matrices[matrixOffset + 12]!
            baseArray[baseOffset + 1] = matrices[matrixOffset + 13]!
            baseArray[baseOffset + 2] = matrices[matrixOffset + 14]!
        }
        mesh.count = count
        mesh.visible = true
        mesh.instanceMatrix.needsUpdate = true
        mesh.instanceColor!.needsUpdate = true
        this.decorBase!.needsUpdate = true
    }

    private sampleHeight(x: number, y: number) {
        const x0 = Math.min(this.width - 1, Math.max(0, Math.floor(x)))
        const y0 = Math.min(this.height - 1, Math.max(0, Math.floor(y)))
        const x1 = Math.min(this.width - 1, x0 + 1)
        const y1 = Math.min(this.height - 1, y0 + 1)
        const fx = x - x0
        const fy = y - y0
        const h00 = this.world.tiles[y0]?.[x0]?.height ?? 0
        const h10 = this.world.tiles[y0]?.[x1]?.height ?? 0
        const h01 = this.world.tiles[y1]?.[x0]?.height ?? 0
        const h11 = this.world.tiles[y1]?.[x1]?.height ?? 0
        const top = h00 + (h10 - h00) * fx
        const bottom = h01 + (h11 - h01) * fx
        return (top + (bottom - top) * fy) * this.tileSize - this.tileSize * 0.01
    }

    private tileRandom(x: number, y: number, salt: number) {
        let hash =
            (this.seed ^
                Math.imul(x + 1, 0x9e3779b1) ^
                Math.imul(y + 1, 0x85ebca6b) ^
                Math.imul(salt + 1, 0xc2b2ae35)) |
            0
        hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b)
        hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b)
        return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296
    }

    public destroy() {
        this.grassMesh?.dispose()
        this.decorMesh?.dispose()
        this.group.clear()
        this.grassGeometry.dispose()
        this.decorGeometry.dispose()
        this.material.dispose()
    }
}
