import { type BuildingPrimitive } from '+game/renderer/lib/BuildingModel'
import { rotationIndexToDeg } from '+helpers/math'

import { BoxGeometry, Matrix4 } from 'three'

import {
    stoneDeckSurface,
    stoneWallCopingTop,
    stoneWallCopingWidth,
    stoneWallMasonry,
} from '../walls/wallLinkModels'
import { type WallLink } from '../walls/wallLinks'

const railHeight = 0.27
const merlonHeight = 0.43
const depth = stoneWallCopingWidth
const box = new BoxGeometry()
const masonry = {
    geometry: box,
    material: stoneWallMasonry,
    castShadow: true,
    receiveShadow: true,
}
const coping = { ...masonry, material: stoneDeckSurface }
export const stoneWallCrownTop = stoneWallCopingTop + railHeight + merlonHeight

export function stoneWallParapetPieces(
    links: readonly WallLink[],
    rotation: number,
): BuildingPrimitive[] {
    const yaw = rotationIndexToDeg(rotation)
    const isolated = links.length === 0
    const edges = isolated
        ? [{ dx: Math.cos(yaw) * 0.67, dz: -Math.sin(yaw) * 0.67, rise: 0 }]
        : links

    return edges.flatMap(({ dx, dz, rise }) => {
        const run = Math.hypot(dx, dz)
        const x = dx / run
        const z = dz / run
        const end = run / 2
        const start = isolated ? -end : edges.length === 1 ? -0.22 : 0
        const orientation = new Matrix4().makeRotationY(-Math.atan2(z, x))
        const grade = (distance: number) => (Math.max(0, distance) / run) * rise
        const piece = (
            from: number,
            to: number,
            bottom: number,
            height: number,
            mesh = masonry,
        ): BuildingPrimitive => {
            const center = (from + to) / 2
            const matrix = new Matrix4().makeScale(to - from, height, depth)
            matrix.elements[1] = grade(to) - grade(from)
            matrix.premultiply(orientation)
            matrix.setPosition(
                center * x,
                stoneWallCopingTop + bottom + height / 2 + (grade(from) + grade(to)) / 2,
                center * z,
            )
            return { mesh, matrix }
        }

        const rail = piece(start, end, -0.025, railHeight + 0.025)
        const toothStart = isolated ? -0.22 : Math.max(start, end - 0.265)
        const toothEnd = isolated ? 0.22 : end
        const cap = 0.035
        const tooth = piece(toothStart, toothEnd, railHeight, merlonHeight - cap)
        const top = piece(
            toothStart,
            toothEnd,
            railHeight + merlonHeight - cap,
            cap,
            coping,
        )
        return [rail, tooth, top]
    })
}
