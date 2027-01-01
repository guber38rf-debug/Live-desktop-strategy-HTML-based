import { config } from '+config'
import { type Game } from '+game/Game'
import { createTerrainNoise } from '+game/world/terrainNoise'
import { TileType } from '+game/world/types'
import { type ClockInfo } from '+game/types'
import { getPositionByIndex } from '+helpers/array'
import { type HorizontalPlaneGeometry } from '+helpers/three'

import {
    BufferAttribute,
    Color,
    LinearSRGBColorSpace,
    Mesh,
    MeshStandardMaterial,
    Ray,
    type Raycaster,
    Vector3,
} from 'three'
import { type MeshStandardNodeMaterial } from 'three/webgpu'

import { BasicRenderer } from './lib/BasicRenderer'
import { createWordPlane } from './lib/createWordPlane'
import { raycastGround } from './lib/raycastGround'
import {
    createRoadTexture,
    syncRoadTexture,
    type RoadTextureInfo,
} from './lib/roadTexture'
import {
    createGroundMaterial,
    createRockMaterial,
    disposeTerrainTextures,
    loadTerrainTextures,
    type TerrainTextures,
} from './lib/terrainMaterials'
import { updateTerrainNormals } from './lib/terrainNormals'
import { TerrainRocks } from './lib/TerrainRocks'
import { TerrainScatter } from './lib/TerrainScatter'
import { TerrainSurfaceWeights } from './lib/terrainSurface'

export class GroundRenderer extends BasicRenderer {
    private groundMesh?: Mesh
    private groundMaterial: MeshStandardNodeMaterial
    private rockMaterial: MeshStandardNodeMaterial
    private readonly roadTexture: RoadTextureInfo
    private roadTextureRevision = -1
    private textures?: TerrainTextures
    private readonly unsubscribeTileUpdate: () => void
    private readonly untrackTileChanges: () => void
    private readonly changedTiles = new Set<number>()
    private rockRevision = -1
    private cliffRevision = -1
    private wireframeMesh?: Mesh
    private readonly leafLitter: ReturnType<typeof createTerrainNoise>
    private readonly rocks: TerrainRocks
    private readonly scatter: TerrainScatter
    private readonly surfaceWeights: TerrainSurfaceWeights
    private geometry?: HorizontalPlaneGeometry

    constructor(public game: Game) {
        super()
        this.leafLitter = createTerrainNoise((game.world.seed ?? 0) ^ 0x312c85)

        this.geometry = createWordPlane(this.game.world, config.renderer.diagonals)

        const count = this.geometry.attributes.position!.count
        this.geometry.setAttribute(
            'color',
            new BufferAttribute(new Float32Array(count * 3), 3),
        )
        this.geometry.setAttribute(
            'surface',
            new BufferAttribute(new Float32Array(count * 4), 4),
        )
        this.surfaceWeights = new TerrainSurfaceWeights(game.world)
        this.textures = config.renderer.texture ? loadTerrainTextures() : undefined
        this.roadTexture = createRoadTexture(game.roads)
        this.groundMaterial = createGroundMaterial(this.textures, this.roadTexture)
        this.rockMaterial = createRockMaterial(this.textures)

        this.groundMesh = new Mesh(this.geometry, this.groundMaterial)
        this.groundMesh.castShadow = true
        this.groundMesh.receiveShadow = true
        this.group.add(this.groundMesh)

        this.scatter = new TerrainScatter(
            game.world,
            config.renderer.tileSize,
            this.roadTexture,
        )
        this.group.add(this.scatter.group)

        this.rocks = new TerrainRocks(
            game.world,
            config.renderer.tileSize,
            this.rockMaterial,
        )
        this.group.add(this.rocks.group)

        if (config.debug.groundWireframe) {
            const groundWireframeMaterial = new MeshStandardMaterial({
                color: 0x000000,
                wireframe: true,
                transparent: true,
                opacity: 0.05,
                depthWrite: false,
            })

            const wireframeMesh = new Mesh(
                this.groundMesh.geometry,
                groundWireframeMaterial,
            )

            wireframeMesh.renderOrder = 1
            wireframeMesh.receiveShadow = true
            wireframeMesh.position.y = 0.01
            this.group.add(wireframeMesh)
            this.wireframeMesh = wireframeMesh
        }

        this.untrackTileChanges = game.world.trackTileChanges(this.changedTiles)
        this.unsubscribeTileUpdate = game.world.emitter.on('tailUpdate', () => {
            if (this.changedTiles.size) this.renderTiles(this.changedTiles)
            this.changedTiles.clear()
        })
    }

    public raycastRocks(raycaster: Raycaster) {
        return this.rocks.raycast(raycaster)
    }

    public groundDistance(raycaster: Raycaster) {
        const ground = this.focusDistance(raycaster)
        if (!this.wireframeMesh) return ground
        const wireframe = this.focusDistance(raycaster, this.wireframeMesh.position.y)
        return wireframe === undefined ? ground : Math.min(ground ?? Infinity, wireframe)
    }

    public focusDistance({ ray, near, far }: Raycaster, verticalOffset = 0) {
        if (!this.groundMesh || !this.geometry || far <= near) return
        // The ground is translated to the center of the map without rotation or scale.
        const offset = this.groundMesh.getWorldPosition(new Vector3())
        offset.y += verticalOffset
        const start = ray.at(near, new Vector3()).sub(offset)
        const [width, height] = this.game.world.getSize()
        const distance = raycastGround(
            new Ray(start, ray.direction),
            this.geometry,
            width - 1,
            height - 1,
            config.renderer.tileSize,
            far - near,
        )
        return distance === undefined ? undefined : distance + near
    }

    public override render(_clockInfo: ClockInfo) {
        this.roadTextureRevision = syncRoadTexture(
            this.roadTexture,
            this.game.roads,
            this.roadTextureRevision,
        )
        this.scatter.sync()
    }

    public init() {
        this.renderTiles()
        this.roadTextureRevision = syncRoadTexture(
            this.roadTexture,
            this.game.roads,
            this.roadTextureRevision,
        )
        this.scatter.init()
    }

    public destroy() {
        this.unsubscribeTileUpdate()
        this.untrackTileChanges()
        this.rocks.dispose()
        this.scatter.destroy()
        this.groundMaterial.dispose()
        this.rockMaterial.dispose()
        this.roadTexture.texture.dispose()
        if (this.textures) disposeTerrainTextures(this.textures)
    }

    private renderTiles(indices?: Iterable<number>) {
        if (!this.groundMesh || !this.geometry) return

        const { world } = this.game
        const [wordWidth, wordHeight] = world.getSize()

        const position = this.geometry.attributes.position as BufferAttribute
        const normal = this.geometry.attributes.normal as BufferAttribute
        const colors = this.geometry.attributes.color as BufferAttribute
        const surface = this.geometry.attributes.surface as BufferAttribute
        const color = new Color()

        let heightsChanged = false
        let rocksChanged = this.rockRevision !== world.rockRevision
        const vertex = new Vector3()
        const bounds = this.geometry.boundingSphere
        const changed = indices ? Array.from(indices) : undefined
        const iterable =
            changed ??
            Array.from({ length: position.count }, (_, index) => index)
        for (const i of iterable) {
            const positionOnMap = getPositionByIndex(i, wordWidth)
            const tile = world.getTile(positionOnMap)
            const height = Math.fround(tile.height * config.renderer.tileSize)
            if (position.getY(i) !== height) {
                position.setY(i, height)
                heightsChanged = true
                if (indices) {
                    position.addUpdateRange(i * 3, 3)
                    if (bounds) {
                        // Keep frustum culling conservative without scanning every vertex.
                        vertex.fromBufferAttribute(position, i)
                        bounds.radius = Math.max(
                            bounds.radius,
                            bounds.center.distanceTo(vertex),
                        )
                    }
                    // Rock bases sample the terrain under their footprint.
                    rocksChanged ||= world.hasTileTypeNear(
                        ...positionOnMap,
                        TileType.Rock,
                        6,
                    )
                }
            }
            // Saved tile palettes were authored as linear RGB.
            const wornPath =
                tile.type === TileType.ImportantFootpath ||
                (tile.type === TileType.Footpath && tile.buildingId !== undefined)
            const ground = wornPath ? (tile.previousTile ?? tile) : tile
            color.setHex(ground.color, LinearSRGBColorSpace)
            if (ground.type === TileType.Forest) {
                const [x, y] = positionOnMap
                // Mix fresh olive leaves and dark litter at two scales.
                const litter =
                    0.44 +
                    this.leafLitter.sample(x / 2.5, y / 2.5) * 0.24 +
                    this.leafLitter.sample(x, y) * 0.32
                const decay = Math.min(1, Math.max(0, litter))
                const brightness = color.g
                color.setRGB(
                    color.r * 0.82 * (1 - decay) + brightness * 0.68 * decay,
                    brightness * (0.82 - 0.39 * decay),
                    color.b * 0.68 * (1 - decay) + brightness * 0.21 * decay,
                )
            } else if (ground.type === TileType.Meadow) {
                color.setRGB(color.r * 0.79, color.g * 0.7, color.b * 0.41)
            }
            if (wornPath) {
                const [x, y] = positionOnMap
                const variation =
                    this.leafLitter.sample(x / 2, y / 2) * 0.22 +
                    this.leafLitter.sample(x, y) * 0.13
                const wear =
                    (tile.type === TileType.ImportantFootpath ? 0.76 : 0.56) + variation
                const { r, g, b } = color
                // Shift the original ground toward warm soil while keeping its local value.
                color.setRGB(
                    r * (1 - 0.14 * wear) + g * 0.24 * wear,
                    g * (1 - 0.46 * wear),
                    b * (1 - 0.3 * wear),
                )
            }
            colors.setXYZ(i, color.r, color.g, color.b)
            if (indices) colors.addUpdateRange(i * 3, 3)
        }

        colors.needsUpdate = true
        if (heightsChanged) position.needsUpdate = true
        if (!indices) {
            this.surfaceWeights.computeAll(surface)
            updateTerrainNormals(
                position,
                normal,
                wordWidth,
                wordHeight,
                config.renderer.tileSize,
            )
            this.geometry.computeBoundingSphere()
        } else if (indices) {
            this.surfaceWeights.update(indices, surface)
            if (heightsChanged)
                updateTerrainNormals(
                    position,
                    normal,
                    wordWidth,
                    wordHeight,
                    config.renderer.tileSize,
                    indices,
                )
            this.scatter.updateTiles(indices)
        }
        if (rocksChanged || this.cliffRevision !== world.cliffRevision) {
            this.rocks.update(rocksChanged)
            this.rockRevision = world.rockRevision
            this.cliffRevision = world.cliffRevision
        }
    }
}
