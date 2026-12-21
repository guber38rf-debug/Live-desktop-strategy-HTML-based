import { type BuildingSurface } from '+game/core/buildingSurfaces'
import { type Position } from '+game/types'

import { Group } from 'three'

import { boards, brace, plank } from '../timberModel'

export function spiralStairModel(
    height: number,
    [longSteps, shortSteps]: readonly [number, number] = [4, 2],
) {
    const model = new Group()
    const standingSurfaces: BuildingSurface[] = []
    const width = 0.63
    const thickness = 0.13
    // Even footprints follow the building grid's half-tile offset.
    const min = -1.5
    const max = 0.5
    const near = min + width / 2
    const far = max - width / 2
    const longRun = 2 - width
    const shortRun = 2 - 2 * width
    const supportInset = width / 2 - 0.085
    const flights: {
        start: Position
        direction: Position
        length: number
        steps: number
    }[] = [
        { start: [near, max], direction: [0, -1], length: longRun, steps: longSteps },
        {
            start: [min + width, near],
            direction: [1, 0],
            length: shortRun,
            steps: shortSteps,
        },
        {
            start: [far, min + width],
            direction: [0, 1],
            length: shortRun,
            steps: shortSteps,
        },
        {
            start: [max - width, far],
            direction: [-1, 0],
            length: longRun,
            steps: longSteps,
        },
    ]
    const rise = height / flights.reduce((count, flight) => count + flight.steps, 0)
    let top = 0

    const addSurface = (center: Position, spanX: number, spanZ: number) => {
        const previous = standingSurfaces.at(-1)
        const index = standingSurfaces.length
        previous?.links.push(index)
        standingSurfaces.push({
            offset: [Math.round(center[0]), Math.round(center[1])],
            center,
            height: top,
            halfWidth: spanX / 2,
            halfDepth: spanZ / 2,
            links: previous ? [index - 1] : [],
        })
    }

    for (const [
        index,
        {
            start: [x, z],
            direction: [dx, dz],
            length,
            steps,
        },
    ] of flights.entries()) {
        const depth = length / steps
        const spanX = dx ? depth : width
        const spanZ = dz ? depth : width
        for (const side of [-supportInset, supportInset]) {
            const start: [number, number, number] = [
                x + dz * side,
                top - thickness,
                z + dx * side,
            ]
            brace(
                model,
                start,
                [start[0] + dx * length, start[1] + steps * rise, start[2] + dz * length],
                0.13,
            )
        }
        for (let step = 0; step < steps; step++) {
            const distance = (step + 0.5) * depth
            const center: Position = [x + dx * distance, z + dz * distance]
            top += rise
            plank(
                model,
                spanX,
                thickness,
                spanZ,
                center[0],
                top - thickness / 2,
                center[1],
                boards[step % boards.length],
            )
            addSurface(center, spanX, spanZ)
        }
        if (index === flights.length - 1) continue

        const center: Position = [
            x + dx * (length + width / 2),
            z + dz * (length + width / 2),
        ]
        const [cx, cz] = center
        for (const [board, material] of boards.entries()) {
            const strip = width / boards.length
            plank(
                model,
                strip - 0.004,
                thickness,
                width,
                cx - width / 2 + (board + 0.5) * strip,
                top - thickness / 2,
                cz,
                material,
            )
        }
        const postHeight = top - thickness
        for (const side of [-supportInset, supportInset]) {
            plank(model, 0.12, postHeight, 0.12, cx + side, postHeight / 2, cz + side)
        }
        addSurface(center, width, width)
    }

    plank(
        model,
        0.12,
        height - thickness,
        0.12,
        min + 0.075,
        (height - thickness) / 2,
        max - 0.075,
    )
    standingSurfaces[0]!.exits = [[-1, 1]]
    standingSurfaces.at(-1)!.joins = [[-2, 0]]
    return { model, standingSurfaces }
}
