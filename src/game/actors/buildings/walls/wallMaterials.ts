import { config } from '+config'

import { type MeshStandardMaterial } from 'three'
import {
    cameraViewMatrix,
    fwidth,
    materialColor,
    mix,
    mx_noise_float,
    normalWorldGeometry,
    positionWorld,
    vec2,
    vec3,
} from 'three/tsl'

type WallSurface = 'wood' | 'masonry' | 'coping'

export function worldWallMaterial(
    source: MeshStandardMaterial,
    surface: WallSurface,
): MeshStandardMaterial {
    if (surface === 'coping') {
        // Keep the tops of adjoining slabs evenly lit across small changes in grade.
        const normalNode = normalWorldGeometry.y
            .greaterThan(0.9)
            .select(vec3(0, 1, 0), normalWorldGeometry)
            .transformDirection(cameraViewMatrix)
        return Object.assign(source.clone(), { normalNode })
    }

    const p = positionWorld.div(config.renderer.tileSize)
    if (surface === 'wood') {
        const broad = p.x
            .mul(0.57)
            .add(p.z.mul(0.43))
            .sin()
            .mul(0.06)
            .add(p.z.mul(0.21).sub(p.x.mul(0.31)).sin().mul(0.09))
        const fibers = p.x.mul(57).add(p.z.mul(83)).add(p.y.mul(0.8).sin().mul(1.7))
        const strength = fwidth(fibers).smoothstep(0.4, 2).oneMinus()
        const variation = fibers.sin().mul(strength).mul(0.065).add(broad).add(1)
        return Object.assign(source.clone(), { colorNode: materialColor.mul(variation) })
    }

    const normal = normalWorldGeometry.abs()
    const diagonal = normal.x.min(normal.z).greaterThan(normal.x.max(normal.z).mul(0.5))
    const oppositeSigns = normalWorldGeometry.x.mul(normalWorldGeometry.z).lessThan(0)
    const diagonalAxis = oppositeSigns
        .select(p.x.add(p.z), p.x.sub(p.z))
        .mul(Math.SQRT1_2)
    const straightAxis = normal.x.greaterThan(normal.z).select(p.z, p.x)
    const horizontal = diagonal.select(diagonalAxis, straightAxis)

    // World-space courses continue across instances. Fade joints and tones below pixel size.
    const courses = vec2(horizontal.mul(0.75), p.y.mul(2.6))
    const pixel = fwidth(courses).max(0.001)
    const row = courses.y.floor()
    const pair = courses.x.add(row.mul(0.34).fract())
    const cell = pair.floor()
    const across = pair.fract()
    // Each pair shares one straight joint whose position varies by pair and course.
    const joint = cell.mul(0.7549).add(row.mul(0.5698)).fract().mul(0.42).add(0.29)
    const rowFraction = courses.y.fract()
    const edge = vec2(
        across.min(across.oneMinus()).min(across.sub(joint).abs()),
        rowFraction.min(rowFraction.oneMinus()),
    )
    const width = vec2(0.014, 0.025)
    const mortar = edge.smoothstep(width, pixel.add(width).min(0.5))
    const stone = cell
        .mul(0.618)
        .add(row.mul(0.381))
        .add(across.greaterThan(joint).select(0.47, 0))
        .fract()
        .mul(0.14)
        .add(0.93)
    const visible = pixel.x.mul(2).max(pixel.y).smoothstep(0.2, 0.75).oneMinus()
    const faceTone = mix(0.97, mix(0.76, stone, mortar.x.mul(mortar.y)), visible)
    const top = normal.y.smoothstep(0.75, 0.95)
    const tone = mix(faceTone, 1, top)

    // Sample one broad 2D noise layer so the stains do not repeat in bands.
    const along = horizontal.mul(0.84).add(p.x.mul(0.17)).sub(p.z.mul(0.13))
    const dirt = mx_noise_float(vec2(along, p.y.mul(1.07)))
        .smoothstep(-0.15, 0.43)
        .mul(top.oneMinus())
    const weathered = mix(vec3(1), vec3(0.78, 0.81, 0.77), dirt)
    return Object.assign(source.clone(), {
        colorNode: materialColor.mul(tone).mul(weathered),
    })
}
