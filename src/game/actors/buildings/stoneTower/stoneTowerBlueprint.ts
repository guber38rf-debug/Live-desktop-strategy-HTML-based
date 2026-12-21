import { type BuildingSurface } from '+game/core/buildingSurfaces'
import { BuildingModel, type BuildingPrimitive } from '+game/renderer/lib/BuildingModel'
import { ActorType, type Position } from '+game/types'
import { type TileCodeGrid } from '+game/world/tileCodes'

import {
    BoxGeometry,
    type BufferGeometry,
    ExtrudeGeometry,
    Group,
    type Material,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Shape,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { fwidth, materialColor, normalWorldGeometry, uv } from 'three/tsl'

import { spiralStairModel } from '../gallery/spiralStairModel'
import { stoneWallCrownTop } from '../stoneWall/stoneWallParapet'
import { boards, iron, plank } from '../timberModel'
import {
    stoneDeckSurface,
    stoneSilhouetteMesh,
    stoneWallBodyBottom,
    stoneWallCopingTop,
    stoneWallMasonry,
} from '../walls/wallLinkModels'
import {
    towerDoorSlots,
    type TowerEntrance,
    towerEntrances,
    towerFaces,
} from './towerEntrances'

const floor = stoneWallCopingTop
const parapet = 0.22
const merlon = 0.31
const shellDepth = 0.24

const towerLevels = [
    { node: 'near', distanceInTiles: 0 },
    { node: 'exterior', distanceInTiles: 44 },
    { node: 'far', distanceInTiles: 112 },
] as const

function markStairOpening(source: MeshStandardMaterial, size: number) {
    // Both simplified roofs span the full footprint. The 2×2 opening is centered in their UVs.
    const fromCenter = uv().sub(0.5).abs()
    const edge = fromCenter.x.max(fromCenter.y)
    const border = fwidth(edge).max(0.001)
    const halfOpening = 1 / size
    const shade = edge
        .sub(halfOpening)
        .smoothstep(border.negate(), border)
        .oneMinus()
        .mul(normalWorldGeometry.y.greaterThan(0.5).select(1, 0))
    return Object.assign(source.clone(), {
        colorNode: materialColor.mul(shade.mul(-0.77).add(1)),
    })
}

function mergeTowerBody(group: Group) {
    group.updateMatrixWorld(true)
    const byMaterial = new Map<Material, BufferGeometry[]>()
    group.traverse((part) => {
        if (!(part instanceof Mesh) || Array.isArray(part.material)) return
        const geometries = byMaterial.get(part.material) ?? []
        geometries.push(part.geometry.clone().applyMatrix4(part.matrixWorld))
        byMaterial.set(part.material, geometries)
    })
    const model = new Group()
    for (const [material, geometries] of byMaterial) {
        const geometry = mergeGeometries(geometries)
        if (!geometry) throw new Error('Tower body parts have incompatible geometry')
        for (const part of geometries) part.dispose()
        const mesh = new Mesh(geometry, material)
        mesh.castShadow = mesh.receiveShadow = true
        model.add(mesh)
    }
    return model
}

function createTowerBlueprint(size: 4 | 6, roof: number) {
    const height = roof + parapet + merlon
    const min = -size / 2
    const max = size / 2 - 1
    const doorSlots = towerDoorSlots(size)
    const edge = Array.from({ length: size }, (_, index) => min + index)
    const grid: TileCodeGrid = edge.map(() => edge.map(() => '🧱'))
    const rings = edge.flatMap((x) =>
        edge
            .filter((z) => x === min || x === max || z === min || z === max)
            .map((z): Position => [x, z]),
    )

    const infill = edge.slice(1, -1).flatMap((x) =>
        edge
            .slice(1, -1)
            .filter((z) => x < -1 || x > 0 || z < -1 || z > 0)
            .map((z): Position => [x, z]),
    )
    const deck = [...rings, ...infill]
    const stairs = spiralStairModel(roof - floor, size === 6 ? [7, 5] : undefined)
    stairs.model.position.y = floor
    const stairStart = rings.length
    const roofStart = stairStart + stairs.standingSurfaces.length
    const exitStair = roofStart - 1
    const roomInfillStart = roofStart + rings.length
    const roofInfillStart = roomInfillStart + infill.length
    // Append the extra tiles so saved units on the existing decks keep their surface IDs.
    const roomId = (index: number) =>
        index < rings.length ? index : roomInfillStart + index - rings.length
    const roofId = (index: number) =>
        index < rings.length ? roofStart + index : roofInfillStart + index - rings.length
    const [entryX, entryZ] = stairs.standingSurfaces[0]!.exits![0]!
    const [exitX, exitZ] = stairs.standingSurfaces.at(-1)!.joins![0]!
    const groundEntry = deck.findIndex(([x, z]) => x === entryX && z === entryZ)
    const roofExit = deck.findIndex(([x, z]) => x === exitX && z === exitZ)

    const deckLinks = ([x, z]: Position, surfaceId: (index: number) => number) =>
        deck.flatMap(([dx, dz], target) =>
            Math.abs(x - dx) + Math.abs(z - dz) === 1 ? [surfaceId(target)] : [],
        )
    const roomSurfaces = deck.map((offset, index): BuildingSurface => {
        const [x, z] = offset
        const sockets = doorSlots.filter(({ tile }) => tile[0] === x && tile[1] === z)
        return {
            offset,
            height: floor,
            links: [
                ...deckLinks(offset, roomId),
                ...(index === groundEntry ? [stairStart] : []),
            ],
            joins: sockets.map(({ outside }) => outside),
            allowsJoin: (actor, [nx, nz]) =>
                towerEntrances(actor).some(
                    ({ neighbor }) => neighbor[0] === nx && neighbor[1] === nz,
                ),
        }
    })
    const roofSurfaces = deck.map((offset, index): BuildingSurface => ({
        offset,
        height: roof,
        halfWidth: 0.38,
        halfDepth: 0.38,
        links: [...deckLinks(offset, roofId), ...(index === roofExit ? [exitStair] : [])],
        group: 'roof',
    }))

    const standingSurfaces: BuildingSurface[] = [
        ...roomSurfaces.slice(0, rings.length),
        ...stairs.standingSurfaces.map(
            ({ exits: _exits, joins: _joins, ...surface }, index) => ({
                ...surface,
                height: floor + surface.height,
                links: [
                    ...surface.links.map((link) => stairStart + link),
                    ...(index === 0 ? [roomId(groundEntry)] : []),
                    ...(index + stairStart === exitStair ? [roofId(roofExit)] : []),
                ],
            }),
        ),
        ...roofSurfaces.slice(0, rings.length),
        ...roomSurfaces.slice(rings.length),
        ...roofSurfaces.slice(rings.length),
    ]

    function towerBody(detailed: boolean) {
        const model = new Group()
        const base = floor + 0.2 - (detailed ? 0.12 : 0)
        plank(
            model,
            size - 0.12,
            base,
            size - 0.12,
            -0.5,
            base / 2 - 0.2,
            -0.5,
            stoneWallMasonry,
        )
        if (detailed) {
            for (const y of [-0.08, floor - 0.25]) {
                plank(model, size, 0.23, size, -0.5, y, -0.5, stoneWallMasonry)
            }
            plank(model, size, 0.12, size, -0.5, floor - 0.06, -0.5, stoneDeckSurface)
            const rimWidth = size / 2 - 1
            for (const side of [-1, 1]) {
                const center = -0.5 + side * (1 + rimWidth / 2)
                plank(
                    model,
                    size,
                    0.16,
                    rimWidth,
                    -0.5,
                    roof - 0.08,
                    center,
                    stoneDeckSurface,
                )
                plank(
                    model,
                    rimWidth,
                    0.16,
                    2,
                    center,
                    roof - 0.08,
                    -0.5,
                    stoneDeckSurface,
                )
            }
        } else {
            plank(
                model,
                size,
                0.28,
                size,
                -0.5,
                roof - 0.14,
                -0.5,
                markStairOpening(stoneDeckSurface, size),
            )
        }

        for (const [face, { angle }] of towerFaces.entries()) {
            const side = new Group()
            side.position.set(-0.5, 0, -0.5)
            side.rotation.y = angle
            const outside = size / 2 - 0.12
            plank(
                side,
                size - 0.23,
                parapet,
                0.21,
                0,
                roof + parapet / 2,
                outside,
                stoneWallMasonry,
            )
            if (size === 6) {
                plank(
                    side,
                    size - 0.15,
                    0.12,
                    0.1,
                    0,
                    (floor + roof) / 2,
                    size / 2 - 0.04,
                    stoneDeckSurface,
                )
            }
            const merlons = size === 4 ? 7 : 10
            const reach = size / 2 - 0.24
            const cap = detailed ? 0.065 : 0
            const toothHeight = merlon - cap
            for (let index = 0; index < merlons; index++) {
                const x = ((index / (merlons - 1)) * 2 - 1) * reach
                plank(
                    side,
                    detailed ? 0.25 : 0.3,
                    toothHeight,
                    detailed ? 0.23 : 0.26,
                    x,
                    roof + parapet + toothHeight / 2,
                    outside,
                    stoneWallMasonry,
                )
                if (detailed)
                    plank(
                        side,
                        0.31,
                        cap,
                        0.27,
                        x,
                        height - cap / 2,
                        outside,
                        stoneDeckSurface,
                    )
            }
            model.add(side)
            if (!detailed) continue
            // The hole is guarded except at the upper end of the stairs on the west side.
            const railLength = face === 3 ? 1 : 2
            const railX = face === 3 ? -0.5 : 0
            const inside = 1.04
            plank(side, railLength, 0.08, 0.08, railX, roof + 0.36, inside, boards[1])
            for (const end of [-1, 1]) {
                plank(
                    side,
                    0.1,
                    0.42,
                    0.1,
                    railX + end * (railLength / 2 - 0.06),
                    roof + 0.21,
                    inside,
                )
            }
        }

        if (!detailed) return model

        for (const [x, z] of [
            [-0.8, -0.48],
            [-0.31, -0.51],
        ] as const) {
            plank(model, 0.41, 0.35, 0.38, x, floor + 0.175, z, boards[1])
            for (const side of [-0.13, 0.13]) {
                plank(model, 0.065, 0.36, 0.4, x + side, floor + 0.18, z, boards[0])
            }
        }
        const flame = new MeshStandardMaterial({
            color: 0xffc373,
            emissive: 0xff9a42,
            emissiveIntensity: 1.2,
        })
        for (const [x, z] of [
            [-1.42, -1.44],
            [0.43, 0.41],
        ] as const) {
            if (size === 6) plank(model, 0.09, 0.75, 0.09, x, floor + 0.375, z)
            plank(model, 0.14, 0.42, 0.14, x, floor + 0.77, z, iron)
            plank(model, 0.11, 0.17, 0.11, x, floor + 1.03, z, flame)
            plank(model, 0.17, 0.055, 0.17, x, floor + 1.14, z, iron)
        }
        model.add(stairs.model)
        return model
    }

    function wallSection(kind: 'wall' | 'window' | 'door') {
        const model = new Group()
        const outline = new Shape().moveTo(-0.5, floor)
        if (kind === 'door') {
            outline.lineTo(-0.38, floor)
            outline.lineTo(-0.38, floor + 1.62)
            outline.absellipse(0, floor + 1.62, 0.38, 0.31, Math.PI, 0, true, 0)
            outline.lineTo(0.38, floor)
        }
        outline
            .lineTo(0.5, floor)
            .lineTo(0.5, roof - 0.12)
            .lineTo(-0.5, roof - 0.12)
            .closePath()
        if (kind === 'window') {
            const windowBases = size === 6 ? [floor + 0.92, roof - 1.52] : [floor + 0.92]
            for (const bottom of windowBases) {
                const window = new Shape()
                    .moveTo(-0.07, bottom)
                    .lineTo(-0.07, bottom + 0.65)
                    .lineTo(0.07, bottom + 0.65)
                    .lineTo(0.07, bottom)
                    .closePath()
                outline.holes.push(window)
            }
        }
        const wall = new Mesh(
            new ExtrudeGeometry(outline, {
                depth: shellDepth,
                bevelEnabled: false,
                curveSegments: 4,
            }),
            stoneWallMasonry,
        )
        wall.castShadow = wall.receiveShadow = true
        model.add(wall)

        if (kind === 'door') {
            for (let board = 0; board < 5; board++) {
                plank(
                    model,
                    0.1,
                    1.67,
                    0.129,
                    -0.335,
                    floor + 0.835,
                    -(board + 0.5) * 0.129,
                    boards[board % boards.length],
                )
            }
            for (const y of [0.37, 1.24])
                plank(model, 0.13, 0.07, 0.65, -0.335, floor + y, -0.32, iron)
        }
        model.updateMatrixWorld(true)
        return model
    }

    const body = mergeTowerBody(towerBody(true))
    body.name = 'near'
    const exterior = mergeTowerBody(towerBody(false))
    exterior.name = 'exterior'
    const distantBlock = stoneSilhouetteMesh(size, roof)
    distantBlock.material = markStairOpening(distantBlock.material, size)
    distantBlock.position.x = distantBlock.position.z = -0.5
    const far = new Group().add(distantBlock)
    far.name = 'far'
    const walls = [wallSection('wall'), wallSection('window'), wallSection('door')]
    const ramp = {
        geometry: new BoxGeometry(),
        material: stoneDeckSurface,
        castShadow: true,
        receiveShadow: true,
    }

    function wallLocation(slot: number) {
        const {
            angle,
            tile: [x, z],
            outside,
        } = doorSlots[slot]!
        const distance = 0.5 - shellDepth
        return new Matrix4()
            .makeRotationY(angle)
            .setPosition(
                x + (outside[0] - x) * distance,
                0,
                z + (outside[1] - z) * distance,
            )
    }

    function towerWallPieces(entrances: readonly TowerEntrance[], level = 0) {
        const detailed = level === 0
        const doors = new Map(entrances.map((door) => [door.slot, door]))
        return doorSlots.flatMap<BuildingPrimitive>(
            ({ angle, tile: [x, z], outside }, slot) => {
                const door = doors.get(slot)
                const location = wallLocation(slot)
                const section = walls[door ? 2 : detailed && slot % size < 2 ? 1 : 0]!
                const exterior = detailed
                    ? section.children
                    : section.children.slice(0, 1)
                const parts: BuildingPrimitive[] = exterior.map((mesh) => ({
                    mesh: mesh as Mesh,
                    matrix: new Matrix4().multiplyMatrices(location, mesh.matrixWorld),
                }))
                if (door) {
                    const { rise, type } = door
                    const distance = 0.72
                    const matrix = new Matrix4().makeScale(0.66, 0.13, 0.49)
                    matrix.elements[9] = rise
                    matrix.premultiply(new Matrix4().makeRotationY(angle))
                    matrix.setPosition(
                        x + (outside[0] - x) * distance,
                        floor + rise / 2 - 0.066,
                        z + (outside[1] - z) * distance,
                    )
                    parts.push({ mesh: ramp, matrix })
                    if (detailed && type === ActorType.StoneGallery) {
                        const foundation = matrix.clone()
                        const height = floor - 0.13 - stoneWallBodyBottom
                        foundation.elements[5] = height
                        foundation.elements[13] = floor - 0.13 - height / 2 + rise / 2
                        parts.push({
                            mesh: { ...ramp, material: stoneWallMasonry },
                            matrix: foundation,
                        })
                    }
                }
                return parts
            },
        )
    }

    const preview = body.clone()
    for (const { mesh, matrix } of towerWallPieces([])) {
        const item = new Mesh(mesh.geometry, mesh.material)
        item.applyMatrix4(matrix)
        preview.add(item)
    }
    const previewModel = new BuildingModel(Promise.resolve(preview))

    return {
        height,
        standingSurfaces,
        wallPieces: towerWallPieces,
        buildingModel: new BuildingModel(
            Promise.resolve(new Group().add(body, exterior, far)),
            towerLevels,
        ),
        getGrid: () => grid,
        getPlaceholder: () => previewModel.createModel(),
    }
}

export const stoneTowerBlueprint = createTowerBlueprint(4, floor + 2.45)
export const largeStoneTowerBlueprint = createTowerBlueprint(
    6,
    stoneWallCrownTop * 2 + 0.75 - parapet - merlon,
)
