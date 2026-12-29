import { config } from '+config'
import { type BuildingPrimitive } from '+game/renderer/lib/BuildingModel'
import { type ActorBlueprint, ActorType } from '+game/types'
import { type TileCodeGrid } from '+game/world/tileCodes'

import { BoxGeometry, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'

import type { ConstructionType } from './costs'

export type ScaffoldStyle = 'wrap' | 'wall' | 'gate' | 'craft' | 'garden'

export interface ScaffoldLayout {
    version: 1
    style: ScaffoldStyle
    /** Outer frame bounds in local tile units, centered on the building origin. */
    minX: number
    maxX: number
    minZ: number
    maxZ: number
    height: number
    levels: number
    levelHeight: number
    margin: number
    variant: number
    seed: number
}

export interface ScaffoldPiece extends BuildingPrimitive {
    /** Normalized scaffold assembly progress (0..1) after which the piece exists. */
    assembly: number
    /** Normalized dismantling progress at which the piece is removed. */
    removal: number
    kind: string
}

export interface ScaffoldModel {
    layout: ScaffoldLayout
    pieces: ScaffoldPiece[]
}

const unitBox = new BoxGeometry(1, 1, 1)
const Y_AXIS = new Vector3(0, 1, 0)
const ts = config.renderer.tileSize

const timber = new MeshStandardMaterial({
    color: 0x66482f,
    roughness: 0.93,
})
const ledgerWood = new MeshStandardMaterial({
    color: 0x775638,
    roughness: 0.9,
})
const braceWood = new MeshStandardMaterial({
    color: 0x5f432c,
    roughness: 0.94,
})
const boardWoods = [0xa07e53, 0x927049, 0xab885b].map(
    (color) => new MeshStandardMaterial({ color, roughness: 0.9 }),
)
const paleWood = new MeshStandardMaterial({
    color: 0xb69668,
    roughness: 0.88,
})
const rope = new MeshStandardMaterial({
    color: 0x3d3327,
    roughness: 1,
})

const occupiedCodes = new Set(['🧱', '🛖', '!', '='])

const wallTypes = new Set<ActorType>([ActorType.Stakewall, ActorType.StoneWall])
const gateTypes = new Set<ActorType>([ActorType.TimberGate, ActorType.StoneGate])
const craftTypes = new Set<ActorType>([
    ActorType.Gallery,
    ActorType.StoneGallery,
    ActorType.GalleryStairs,
    ActorType.TimberSpiralStairs,
    ActorType.StoneGalleryStairs,
])

function getFootprint(codeGrid: TileCodeGrid) {
    const width = codeGrid[0]?.length ?? 1
    const height = codeGrid.length
    const centerX = Math.floor(width / 2)
    const centerY = Math.floor(height / 2)
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    codeGrid.forEach((row, y) => {
        row.forEach((code, x) => {
            if (!occupiedCodes.has(code)) return
            const left = x - centerX
            const top = y - centerY
            minX = Math.min(minX, left)
            maxX = Math.max(maxX, left + 1)
            minZ = Math.min(minZ, top)
            maxZ = Math.max(maxZ, top + 1)
        })
    })
    if (!Number.isFinite(minX)) {
        minX = -width / 2
        maxX = width / 2
        minZ = -height / 2
        maxZ = height / 2
    }
    return { minX, maxX, minZ, maxZ }
}

export function getScaffoldStyle(type: ConstructionType): ScaffoldStyle {
    if (wallTypes.has(type)) return 'wall'
    if (gateTypes.has(type)) return 'gate'
    if (craftTypes.has(type)) return 'craft'
    if (type === ActorType.VegetableGarden) return 'garden'
    return 'wrap'
}

export function getScaffoldLayout(
    type: ConstructionType,
    blueprint: ActorBlueprint,
    seed: number,
): ScaffoldLayout {
    const style = getScaffoldStyle(type)
    const footprint = getFootprint(blueprint.getGrid())
    const margin =
        style === 'wrap' ? 0.46 : style === 'gate' ? 0.4 : style === 'craft' ? 0.38 : 0.34
    const height =
        style === 'garden'
            ? Math.min(1.75, Math.max(1.25, blueprint.height))
            : Math.max(1.2, blueprint.height)
    const levels =
        style === 'garden' ? 1 : Math.max(1, Math.min(12, Math.ceil(height / 2.15)))
    return {
        version: 1,
        style,
        minX: footprint.minX - margin,
        maxX: footprint.maxX + margin,
        minZ: footprint.minZ - margin,
        maxZ: footprint.maxZ + margin,
        height,
        levels,
        levelHeight: height / levels,
        margin,
        variant: ((seed % 4) + 4) % 4,
        seed,
    }
}

interface Side {
    ax: number
    az: number
    bx: number
    bz: number
    nx: number
    nz: number
    length: number
    bays: number
}

function createSides(layout: ScaffoldLayout): Side[] {
    const { minX, maxX, minZ, maxZ, style } = layout
    const width = maxX - minX
    const depth = maxZ - minZ
    const all: Side[] = [
        {
            ax: minX,
            az: maxZ,
            bx: maxX,
            bz: maxZ,
            nx: 0,
            nz: 1,
            length: width,
            bays: 0,
        },
        {
            ax: maxX,
            az: maxZ,
            bx: maxX,
            bz: minZ,
            nx: 1,
            nz: 0,
            length: depth,
            bays: 0,
        },
        {
            ax: maxX,
            az: minZ,
            bx: minX,
            bz: minZ,
            nx: 0,
            nz: -1,
            length: width,
            bays: 0,
        },
        {
            ax: minX,
            az: minZ,
            bx: minX,
            bz: maxZ,
            nx: -1,
            nz: 0,
            length: depth,
            bays: 0,
        },
    ]
    let sides = style === 'wall' || style === 'craft' ? [all[0]!, all[2]!] : all
    if (style === 'garden') sides = all
    const maxBay = style === 'gate' ? 2.1 : style === 'wall' ? 1.6 : 2.5
    return sides.map((side) => ({
        ...side,
        bays: Math.max(
            1,
            Math.min(
                style === 'craft' || style === 'wall' ? 1 : 6,
                Math.ceil(side.length / maxBay),
            ),
        ),
    }))
}

export function isValidScaffoldLayout(value: unknown): value is ScaffoldLayout {
    if (!value || typeof value !== 'object') return false
    const layout = value as Partial<ScaffoldLayout>
    return (
        layout.version === 1 &&
        (layout.style === 'wrap' ||
            layout.style === 'wall' ||
            layout.style === 'gate' ||
            layout.style === 'craft' ||
            layout.style === 'garden') &&
        Number.isFinite(layout.minX) &&
        Number.isFinite(layout.maxX) &&
        Number.isFinite(layout.minZ) &&
        Number.isFinite(layout.maxZ) &&
        Number.isFinite(layout.height) &&
        Number.isFinite(layout.levels) &&
        Number.isFinite(layout.levelHeight) &&
        Number.isFinite(layout.margin) &&
        Number.isFinite(layout.variant) &&
        Number.isFinite(layout.seed) &&
        layout.maxX! > layout.minX! &&
        layout.maxZ! > layout.minZ! &&
        layout.height! > 0 &&
        layout.levels! >= 1 &&
        layout.levelHeight! > 0
    )
}

/**
 * Builds deterministic medieval timber scaffolding around a building footprint.
 * The layout is persisted with the construction site; only the progress values
 * determine which pieces are currently standing.
 */
export function getScaffoldModel(
    type: ConstructionType,
    blueprint: ActorBlueprint,
    seed: number,
    savedLayout?: ScaffoldLayout,
): ScaffoldModel {
    const layout =
        savedLayout && isValidScaffoldLayout(savedLayout)
            ? savedLayout
            : getScaffoldLayout(type, blueprint, seed)
    const pieces: ScaffoldPiece[] = []
    const sides = createSides(layout)
    const { style, levels, levelHeight, height } = layout
    const variant = Math.floor(layout.variant)
    const isGarden = style === 'garden'
    const boardCount = style === 'wrap' || style === 'gate' ? 3 : isGarden ? 0 : 2
    let pieceCounter = 0

    const removalFor = (assembly: number) => {
        const jitter = ((pieceCounter * 0.6180339) % 1) * 0.045
        pieceCounter++
        return Math.max(0.03, Math.min(0.99, 1 - assembly * 0.92 - jitter))
    }

    const addMatrixPiece = (
        matrix: Matrix4,
        material: MeshStandardMaterial,
        assembly: number,
        kind: string,
    ) => {
        pieces.push({
            mesh: {
                geometry: unitBox,
                material,
                castShadow: true,
                receiveShadow: true,
            },
            matrix,
            assembly: Math.max(0, Math.min(1, assembly)),
            removal: removalFor(assembly),
            kind,
        })
    }

    const addBeam = (
        from: [number, number, number],
        to: [number, number, number],
        thickness: number,
        material: MeshStandardMaterial,
        assembly: number,
        kind: string,
    ) => {
        const start = new Vector3(from[0], from[1], from[2]).multiplyScalar(ts)
        const end = new Vector3(to[0], to[1], to[2]).multiplyScalar(ts)
        const direction = end.clone().sub(start)
        const length = direction.length()
        if (length < 1e-5) return
        const quaternion = new Quaternion().setFromUnitVectors(
            Y_AXIS,
            direction.normalize(),
        )
        const center = start.add(end).multiplyScalar(0.5)
        const matrix = new Matrix4().compose(
            center,
            quaternion,
            new Vector3(thickness * ts, length, thickness * ts),
        )
        addMatrixPiece(matrix, material, assembly, kind)
    }

    const addBox = (
        center: [number, number, number],
        size: [number, number, number],
        yaw: number,
        material: MeshStandardMaterial,
        assembly: number,
        kind: string,
    ) => {
        const quaternion = new Quaternion().setFromAxisAngle(Y_AXIS, yaw)
        const matrix = new Matrix4().compose(
            new Vector3(center[0] * ts, center[1] * ts, center[2] * ts),
            quaternion,
            new Vector3(size[0] * ts, size[1] * ts, size[2] * ts),
        )
        addMatrixPiece(matrix, material, assembly, kind)
    }

    // Site preparation: survey stakes and a timber delivery pile appear first.
    const prepAssembly = 0
    const prepSide = sides[variant % sides.length]!
    const prepDirX = (prepSide.bx - prepSide.ax) / prepSide.length
    const prepDirZ = (prepSide.bz - prepSide.az) / prepSide.length
    const prepYaw = Math.atan2(-prepDirZ, prepDirX)
    const pileAnchorX =
        prepSide.ax + prepDirX * prepSide.length * 0.34 + prepSide.nx * 0.58
    const pileAnchorZ =
        prepSide.az + prepDirZ * prepSide.length * 0.34 + prepSide.nz * 0.58
    for (let i = 0; i < 4; i++) {
        addBox(
            [pileAnchorX, 0.06 + (i % 2) * 0.1, pileAnchorZ + (i - 1.5) * 0.03],
            [0.95 - i * 0.08, 0.08, 0.17],
            prepYaw + (i % 2 ? 0.16 : -0.1),
            i % 2 ? boardWoods[i % boardWoods.length]! : timber,
            prepAssembly,
            'material-pile',
        )
    }
    const surveyStakes = new Set<string>()
    for (const side of sides) {
        for (const [x, z] of [
            [side.ax, side.az],
            [side.bx, side.bz],
        ] as const) {
            const sx = x + side.nx * 0.08
            const sz = z + side.nz * 0.08
            const key = `${sx.toFixed(3)}:${sz.toFixed(3)}`
            if (surveyStakes.has(key)) continue
            surveyStakes.add(key)
            addBeam(
                [sx, 0, sz],
                [sx, 0.5, sz],
                0.055,
                paleWood,
                prepAssembly,
                'survey-stake',
            )
        }
    }

    const postMap = new Map<string, { x: number; z: number; order: number }>()
    let postOrder = 0
    for (let sideIndex = 0; sideIndex < sides.length; sideIndex++) {
        const side = sides[sideIndex]!
        for (let bay = 0; bay <= side.bays; bay++) {
            const t = bay / side.bays
            const x = side.ax + (side.bx - side.ax) * t
            const z = side.az + (side.bz - side.az) * t
            const key = `${x.toFixed(3)}:${z.toFixed(3)}`
            if (!postMap.has(key)) {
                postMap.set(key, {
                    x,
                    z,
                    order: postOrder++,
                })
            }
        }
    }
    const posts = [...postMap.values()]

    const interiorHeight = Math.max(0.6, levelHeight)
    const singleGardenHeight = isGarden ? Math.min(height, 1.4) : height

    for (let tier = 0; tier < levels; tier++) {
        const tierStart = 0.04 + (tier / levels) * 0.74
        const tierSpan = 0.74 / levels
        const yBottom = isGarden ? 0 : tier * interiorHeight
        const yTop = isGarden
            ? singleGardenHeight
            : tier === levels - 1
              ? height
              : (tier + 1) * interiorHeight
        const postTop = tier === levels - 1 && !isGarden ? yTop + 0.95 : yTop
        const railTop = isGarden ? yTop + 0.12 : yTop + 0.82
        const pieceAssembly = (fraction: number, variation = 0) =>
            tierStart + tierSpan * Math.min(0.98, fraction + variation)

        // Vertical standards appear around the perimeter first.
        posts.forEach((post, index) => {
            const along = posts.length > 1 ? index / (posts.length - 1) : 0
            addBeam(
                [post.x, yBottom - 0.04, post.z],
                [post.x, postTop, post.z],
                0.09,
                timber,
                pieceAssembly(0.02 + along * 0.18, 0),
                'post',
            )
        })

        for (let sideIndex = 0; sideIndex < sides.length; sideIndex++) {
            const side = sides[sideIndex]!
            const dirX = (side.bx - side.ax) / side.length
            const dirZ = (side.bz - side.az) / side.length
            const yaw = Math.atan2(-dirZ, dirX)
            const bayLength = side.length / side.bays
            const outward = 0.055

            for (let bay = 0; bay < side.bays; bay++) {
                const t0 = bay / side.bays
                const t1 = (bay + 1) / side.bays
                const ax = side.ax + (side.bx - side.ax) * t0
                const az = side.az + (side.bz - side.az) * t0
                const bx = side.ax + (side.bx - side.ax) * t1
                const bz = side.az + (side.bz - side.az) * t1
                const along = bay / Math.max(1, side.bays)
                const ox = side.nx * outward
                const oz = side.nz * outward

                if (tier === 0) {
                    addBeam(
                        [ax + ox * 0.4, 0.07, az + oz * 0.4],
                        [bx + ox * 0.4, 0.07, bz + oz * 0.4],
                        0.12,
                        timber,
                        pieceAssembly(0.0, along * 0.1),
                        'sole-plate',
                    )
                }

                // Horizontal ledgers at the base and deck level of the tier.
                if (!isGarden) {
                    addBeam(
                        [ax, yTop - 0.15, az],
                        [bx, yTop - 0.15, bz],
                        0.075,
                        ledgerWood,
                        pieceAssembly(0.18 + along * 0.12),
                        'ledger',
                    )
                    if (tier === 0 || tier === levels - 1) {
                        addBeam(
                            [ax, yBottom + 0.18, az],
                            [bx, yBottom + 0.18, bz],
                            0.065,
                            ledgerWood,
                            pieceAssembly(0.1 + along * 0.12),
                            'ledger',
                        )
                    }
                }

                // Diagonal braces on the outer face of every bay.
                const braceDirection = (bay + sideIndex + tier) % 2 === 0
                const braceStartX = (braceDirection ? ax : bx) + ox
                const braceStartZ = (braceDirection ? az : bz) + oz
                const braceEndX = (braceDirection ? bx : ax) + ox
                const braceEndZ = (braceDirection ? bz : az) + oz
                addBeam(
                    [
                        braceStartX,
                        isGarden ? Math.max(0.08, yBottom + 0.05) : yBottom + 0.16,
                        braceStartZ,
                    ],
                    [braceEndX, yTop - 0.2, braceEndZ],
                    0.055,
                    braceWood,
                    pieceAssembly(0.24 + along * 0.12),
                    'brace',
                )

                if (isGarden) {
                    // Low garden fence/trellis frame: rails, no working decks.
                    addBeam(
                        [ax + ox, yTop, az + oz],
                        [bx + ox, yTop, bz + oz],
                        0.055,
                        paleWood,
                        pieceAssembly(0.46 + along * 0.2),
                        'garden-rail',
                    )
                    continue
                }

                // Putlogs tie the working platform back toward the building wall.
                const putlogDepth = Math.min(0.62, Math.max(0.32, layout.margin + 0.12))
                for (const t of [0, 1]) {
                    const px = side.ax + ((side.bx - side.ax) * (bay + t)) / side.bays
                    const pz = side.az + ((side.bz - side.az) * (bay + t)) / side.bays
                    addBeam(
                        [px + side.nx * 0.02, yTop - 0.13, pz + side.nz * 0.02],
                        [
                            px - side.nx * putlogDepth,
                            yTop - 0.13,
                            pz - side.nz * putlogDepth,
                        ],
                        0.065,
                        ledgerWood,
                        pieceAssembly(0.32 + along * 0.08),
                        'putlog',
                    )
                }

                // Deck planks form a real walkable working platform per bay.
                const deckWidth = boardCount === 3 ? 0.7 : 0.46
                const boardWidth = deckWidth / boardCount
                const bayMidX = side.ax + (side.bx - side.ax) * ((t0 + t1) / 2)
                const bayMidZ = side.az + (side.bz - side.az) * ((t0 + t1) / 2)
                for (let board = 0; board < boardCount; board++) {
                    const inward = 0.1 + (board + 0.5) * boardWidth
                    const cx = bayMidX - side.nx * inward
                    const cz = bayMidZ - side.nz * inward
                    addBox(
                        [cx, yTop + 0.035, cz],
                        [Math.max(0.18, bayLength - 0.08), 0.055, boardWidth - 0.02],
                        yaw,
                        boardWoods[(board + bay + sideIndex) % boardWoods.length]!,
                        pieceAssembly(0.44 + (board / boardCount) * 0.28, along * 0.08),
                        'deck',
                    )
                }

                // Guard rail and toe board along the outer edge of the platform.
                addBeam(
                    [ax + ox, railTop, az + oz],
                    [bx + ox, railTop, bz + oz],
                    0.065,
                    ledgerWood,
                    pieceAssembly(0.74 + along * 0.12),
                    'guard-rail',
                )
                addBeam(
                    [ax + ox * 0.7, yTop + 0.42, az + oz * 0.7],
                    [bx + ox * 0.7, yTop + 0.42, bz + oz * 0.7],
                    0.055,
                    ledgerWood,
                    pieceAssembly(0.68 + along * 0.12),
                    'guard-rail',
                )
                addBox(
                    [
                        bayMidX + side.nx * (outward + 0.02) * 0.2,
                        yTop + 0.14,
                        bayMidZ + side.nz * (outward + 0.02) * 0.2,
                    ],
                    [Math.max(0.18, bayLength - 0.06), 0.15, 0.045],
                    yaw,
                    boardWoods[(bay + sideIndex) % boardWoods.length]!,
                    pieceAssembly(0.62 + along * 0.1),
                    'toe-board',
                )
            }

            // Access ladder alternates sides on each tier.
            if (!isGarden) {
                const ladderSide = sides[(tier + variant) % sides.length]!
                if (ladderSide === side) {
                    const ladderDirX = (side.bx - side.ax) / side.length
                    const ladderDirZ = (side.bz - side.az) / side.length
                    const ladderBay =
                        (tier + variant + Math.floor(side.bays / 2)) % side.bays
                    const t = (ladderBay + 0.5) / side.bays
                    const baseX = side.ax + (side.bx - side.ax) * t
                    const baseZ = side.az + (side.bz - side.az) * t
                    const bottomOut = 0.3
                    const topOut = 0.04
                    const lx = ladderDirX * 0.16
                    const lz = ladderDirZ * 0.16
                    const bottomY = yBottom + 0.04
                    const topY = yTop + 0.1
                    for (const sideSign of [-1, 1]) {
                        addBeam(
                            [
                                baseX + side.nx * bottomOut + lx * sideSign,
                                bottomY,
                                baseZ + side.nz * bottomOut + lz * sideSign,
                            ],
                            [
                                baseX + side.nx * topOut + lx * sideSign,
                                topY,
                                baseZ + side.nz * topOut + lz * sideSign,
                            ],
                            0.06,
                            paleWood,
                            pieceAssembly(0.52 + t * 0.08),
                            'ladder-rail',
                        )
                    }
                    const rungs = Math.max(3, Math.round((yTop - yBottom) / 0.33))
                    for (let rung = 1; rung < rungs; rung++) {
                        const f = rung / rungs
                        const y = bottomY + (topY - bottomY) * f
                        const out = bottomOut + (topOut - bottomOut) * f
                        addBeam(
                            [baseX + side.nx * out - lx, y, baseZ + side.nz * out - lz],
                            [baseX + side.nx * out + lx, y, baseZ + side.nz * out + lz],
                            0.045,
                            paleWood,
                            pieceAssembly(0.56 + t * 0.08 + (rung / rungs) * 0.08),
                            'ladder-rung',
                        )
                    }
                }
            }
        }
    }

    // A small timber hoist is added to the top of multi-level scaffolds.
    if (levels >= 3 && !isGarden) {
        const hoistSide = sides[(variant + 1) % sides.length]!
        const dirX = (hoistSide.bx - hoistSide.ax) / hoistSide.length
        const dirZ = (hoistSide.bz - hoistSide.az) / hoistSide.length
        const midX = (hoistSide.ax + hoistSide.bx) / 2
        const midZ = (hoistSide.az + hoistSide.bz) / 2
        const topY = height + 1.6
        const hoistAssembly = 0.86
        addBeam(
            [midX, topY, midZ],
            [midX + hoistSide.nx * 1.15, topY, midZ + hoistSide.nz * 1.15],
            0.1,
            timber,
            hoistAssembly,
            'hoist-beam',
        )
        addBeam(
            [
                midX + hoistSide.nx * 0.18 + dirX * 0.08,
                height + 0.2,
                midZ + hoistSide.nz * 0.18 + dirZ * 0.08,
            ],
            [midX + hoistSide.nx * 0.82, topY - 0.08, midZ + hoistSide.nz * 0.82],
            0.075,
            braceWood,
            hoistAssembly + 0.01,
            'hoist-brace',
        )
        addBeam(
            [midX + hoistSide.nx * 0.98, topY - 0.05, midZ + hoistSide.nz * 0.98],
            [midX + hoistSide.nx * 0.98, height + 0.85, midZ + hoistSide.nz * 0.98],
            0.028,
            rope,
            hoistAssembly + 0.02,
            'hoist-rope',
        )
        addBox(
            [midX + hoistSide.nx * 0.98, height + 1.05, midZ + hoistSide.nz * 0.98],
            [0.2, 0.22, 0.16],
            Math.atan2(-dirZ, dirX),
            timber,
            hoistAssembly + 0.02,
            'hoist-load',
        )
    }

    return { layout, pieces }
}
