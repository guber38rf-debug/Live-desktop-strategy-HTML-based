import { config } from '+config'
import {
    type BuildingModel,
    type BuildingPrimitive,
} from '+game/renderer/lib/BuildingModel'

import {
    type BufferAttribute,
    BufferGeometry,
    Float32BufferAttribute,
    type Material,
    Matrix3,
    Matrix4,
    Vector3,
} from 'three'

export interface StagedBuildingModel {
    ready: boolean
    version: number
    /** Construction slices ordered from foundation (0) to roof (last). */
    bands: BuildingPrimitive[][]
    promise: Promise<void>
}

interface ClipVertex {
    x: number
    y: number
    z: number
    nx: number
    ny: number
    nz: number
    u: number
    v: number
}

interface Bucket {
    material: Material
    castShadow: boolean
    receiveShadow: boolean
    hasUv: boolean
    positions: number[]
    normals: number[]
    uvs: number[]
}

const cache = new WeakMap<BuildingModel, Map<string, StagedBuildingModel>>()

function createStaged(model: BuildingModel, seed: number): StagedBuildingModel {
    const staged: StagedBuildingModel = {
        ready: false,
        version: 0,
        bands: [],
        promise: Promise.resolve(),
    }
    staged.promise = model.ready
        .then(() => {
            staged.bands = sliceBuildingPrimitives(
                model.getPrimitives(0, model.usesVariant ? seed : 0),
            )
            staged.ready = true
            staged.version++
        })
        .catch((error: unknown) => {
            console.error('Unable to prepare staged construction model', error)
        })
    return staged
}

export function getStagedBuildingModel(
    model: BuildingModel | undefined,
    seed: number,
): StagedBuildingModel | undefined {
    if (!model) return undefined
    const key = model.usesVariant ? String(seed) : '0'
    let variants = cache.get(model)
    if (!variants) {
        variants = new Map()
        cache.set(model, variants)
    }
    let staged = variants.get(key)
    if (!staged) {
        staged = createStaged(model, seed)
        variants.set(key, staged)
    }
    return staged
}

export function sliceBuildingPrimitives(
    primitives: readonly BuildingPrimitive[],
): BuildingPrimitive[][] {
    if (!primitives.length) return []

    let minY = Infinity
    let maxY = -Infinity
    const corner = new Vector3()
    for (const { mesh, matrix } of primitives) {
        const geometry = mesh.geometry
        if (!geometry.boundingBox) geometry.computeBoundingBox()
        const box = geometry.boundingBox
        if (!box) continue
        for (const x of [box.min.x, box.max.x]) {
            for (const y of [box.min.y, box.max.y]) {
                for (const z of [box.min.z, box.max.z]) {
                    corner.set(x, y, z).applyMatrix4(matrix)
                    minY = Math.min(minY, corner.y)
                    maxY = Math.max(maxY, corner.y)
                }
            }
        }
    }
    if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return []
    const heightY = Math.max(0.001, maxY - minY)
    const heightTiles = heightY / config.renderer.tileSize
    const bandCount = Math.max(4, Math.min(10, Math.ceil(heightTiles * 1.35)))
    const bandHeight = heightY / bandCount

    const bucketsByBand: Map<string, Bucket>[] = Array.from(
        { length: bandCount },
        () => new Map(),
    )
    const eps = 0.00001

    const pushTriangle = (
        bandIndex: number,
        material: Material,
        castShadow: boolean,
        receiveShadow: boolean,
        hasUv: boolean,
        a: ClipVertex,
        b: ClipVertex,
        c: ClipVertex,
    ) => {
        const abx = b.x - a.x
        const aby = b.y - a.y
        const abz = b.z - a.z
        const acx = c.x - a.x
        const acy = c.y - a.y
        const acz = c.z - a.z
        const cx = aby * acz - abz * acy
        const cy = abz * acx - abx * acz
        const cz = abx * acy - aby * acx
        if (cx * cx + cy * cy + cz * cz < 1e-14) return

        const bucketMap = bucketsByBand[bandIndex]!
        const key = `${material.uuid}:${castShadow ? 1 : 0}:${receiveShadow ? 1 : 0}:${hasUv ? 1 : 0}`
        let bucket = bucketMap.get(key)
        if (!bucket) {
            bucket = {
                material,
                castShadow,
                receiveShadow,
                hasUv,
                positions: [],
                normals: [],
                uvs: [],
            }
            bucketMap.set(key, bucket)
        }
        for (const vertex of [a, b, c]) {
            bucket.positions.push(vertex.x, vertex.y, vertex.z)
            const nl = Math.hypot(vertex.nx, vertex.ny, vertex.nz)
            if (nl > 1e-6) {
                bucket.normals.push(vertex.nx / nl, vertex.ny / nl, vertex.nz / nl)
            } else {
                const fl = Math.hypot(cx, cy, cz) || 1
                bucket.normals.push(cx / fl, cy / fl, cz / fl)
            }
            if (hasUv) bucket.uvs.push(vertex.u, vertex.v)
        }
    }

    const clipPolygon = (polygon: ClipVertex[], planeY: number, keepAbove: boolean) => {
        if (!polygon.length) return polygon
        const output: ClipVertex[] = []
        const inside = (vertex: ClipVertex) =>
            keepAbove ? vertex.y >= planeY - eps : vertex.y <= planeY + eps
        const intersect = (a: ClipVertex, b: ClipVertex, y: number): ClipVertex => {
            const dy = b.y - a.y
            const t = Math.abs(dy) < 1e-9 ? 0 : (y - a.y) / dy
            return {
                x: a.x + (b.x - a.x) * t,
                y,
                z: a.z + (b.z - a.z) * t,
                nx: a.nx + (b.nx - a.nx) * t,
                ny: a.ny + (b.ny - a.ny) * t,
                nz: a.nz + (b.nz - a.nz) * t,
                u: a.u + (b.u - a.u) * t,
                v: a.v + (b.v - a.v) * t,
            }
        }
        for (let index = 0; index < polygon.length; index++) {
            const current = polygon[index]!
            const next = polygon[(index + 1) % polygon.length]!
            const currentInside = inside(current)
            const nextInside = inside(next)
            if (currentInside) output.push(current)
            if (currentInside !== nextInside) {
                output.push(intersect(current, next, planeY))
            }
        }
        return output
    }

    const normalMatrix = new Matrix3()
    const position = new Vector3()
    const normal = new Vector3()

    for (const primitive of primitives) {
        const { mesh, matrix } = primitive
        const geometry = mesh.geometry
        const positionAttr = geometry.getAttribute('position') as
            BufferAttribute | undefined
        if (!positionAttr) continue
        const normalAttr = geometry.getAttribute('normal') as BufferAttribute | undefined
        const uvAttr = geometry.getAttribute('uv') as BufferAttribute | undefined
        const indexAttr = geometry.index
        normalMatrix.getNormalMatrix(matrix)

        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        const ranges: { start: number; count: number; material: Material }[] = []
        if (Array.isArray(mesh.material) && geometry.groups.length) {
            for (const group of geometry.groups) {
                const material = materials[group.materialIndex ?? 0] ?? materials[0]
                if (material) {
                    ranges.push({
                        start: group.start,
                        count: group.count,
                        material,
                    })
                }
            }
        } else {
            const material = materials[0]
            if (!material) continue
            ranges.push({
                start: 0,
                count: indexAttr ? indexAttr.count : positionAttr.count,
                material,
            })
        }

        for (const { start, count, material } of ranges) {
            const end = Math.min(
                start + count,
                indexAttr ? indexAttr.count : positionAttr.count,
            )
            for (let offset = start; offset + 2 < end; offset += 3) {
                const triangle: ClipVertex[] = []
                let triMinY = Infinity
                let triMaxY = -Infinity
                for (let vertexIndex = 0; vertexIndex < 3; vertexIndex++) {
                    const i = indexAttr
                        ? indexAttr.getX(offset + vertexIndex)
                        : offset + vertexIndex
                    position.fromBufferAttribute(positionAttr, i).applyMatrix4(matrix)
                    if (normalAttr) {
                        normal
                            .fromBufferAttribute(normalAttr, i)
                            .applyMatrix3(normalMatrix)
                            .normalize()
                    } else {
                        normal.set(0, 0, 1)
                    }
                    triangle.push({
                        x: position.x,
                        y: position.y,
                        z: position.z,
                        nx: normal.x,
                        ny: normal.y,
                        nz: normal.z,
                        u: uvAttr ? uvAttr.getX(i) : 0,
                        v: uvAttr ? uvAttr.getY(i) : 0,
                    })
                    triMinY = Math.min(triMinY, position.y)
                    triMaxY = Math.max(triMaxY, position.y)
                }
                const a = triangle[0]!
                const b = triangle[1]!
                const c = triangle[2]!
                if (!normalAttr) {
                    const ab = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z)
                    const ac = new Vector3(c.x - a.x, c.y - a.y, c.z - a.z)
                    const face = ab.cross(ac).normalize()
                    a.nx = b.nx = c.nx = face.x
                    a.ny = b.ny = c.ny = face.y
                    a.nz = b.nz = c.nz = face.z
                }

                const flat = triMaxY - triMinY < eps
                let firstBand = Math.max(
                    0,
                    Math.min(
                        bandCount - 1,
                        Math.floor((triMinY - minY + (flat ? eps * 10 : 0)) / bandHeight),
                    ),
                )
                let lastBand = Math.max(
                    0,
                    Math.min(bandCount - 1, Math.floor((triMaxY - minY) / bandHeight)),
                )
                if (flat) lastBand = firstBand
                for (let band = firstBand; band <= lastBand; band++) {
                    const low = minY + band * bandHeight
                    const high =
                        band === bandCount - 1 ? maxY + 1 : minY + (band + 1) * bandHeight
                    let polygon = clipPolygon(triangle, low, true)
                    polygon = clipPolygon(polygon, high, false)
                    if (polygon.length < 3) continue
                    if (
                        band < bandCount - 1 &&
                        polygon.every((vertex) => vertex.y >= high - eps)
                    )
                        continue
                    for (let i = 1; i + 1 < polygon.length; i++) {
                        pushTriangle(
                            band,
                            material,
                            mesh.castShadow,
                            mesh.receiveShadow,
                            Boolean(uvAttr),
                            polygon[0]!,
                            polygon[i]!,
                            polygon[i + 1]!,
                        )
                    }
                }
            }
        }
    }

    return bucketsByBand.map((bucketMap) =>
        [...bucketMap.values()].map((bucket) => {
            const geometry = new BufferGeometry()
            geometry.setAttribute(
                'position',
                new Float32BufferAttribute(bucket.positions, 3),
            )
            geometry.setAttribute('normal', new Float32BufferAttribute(bucket.normals, 3))
            if (bucket.hasUv) {
                geometry.setAttribute('uv', new Float32BufferAttribute(bucket.uvs, 2))
            }
            geometry.computeBoundingBox()
            geometry.computeBoundingSphere()
            return {
                mesh: {
                    geometry,
                    material: bucket.material,
                    castShadow: bucket.castShadow,
                    receiveShadow: bucket.receiveShadow,
                },
                matrix: new Matrix4(),
            } satisfies BuildingPrimitive
        }),
    )
}
