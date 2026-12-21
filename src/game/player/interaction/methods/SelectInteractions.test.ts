import { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import { WoodCampActor } from '+game/actors/buildings/woodCamp/WoodCampActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import type { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import type { ControlHints } from '+game/player/interaction/ControlHints'
import type { Renderer } from '+game/Renderer'
import type {
    MoveIndicatorTarget,
    MoveIndicatorVariant,
} from '+game/renderer/MoveIndicatorRenderer'

import { expect, test } from 'bun:test'
import { BoxGeometry, Mesh, PerspectiveCamera } from 'three'

import { SelectInteractions } from './SelectInteractions'

const centerX = window.innerWidth / 2
const centerY = window.innerHeight / 2

function withSelectionCanvas(
    check: (
        canvas: HTMLCanvasElement,
        player: HumanPlayer,
        unit: HumanActor,
        hints: () => ControlHints | undefined,
        view: { camera: PerspectiveCamera; targets: Mesh[] },
    ) => void,
    Building: typeof WoodCampActor | typeof ConstructionSiteActor = WoodCampActor,
) {
    const canvas = document.createElement('canvas')
    document.body.appendChild(canvas)
    const game = {
        world: { getRealSize: () => [100, 100] },
        getActorById: (id: string) => (building.id === id ? building : undefined),
    } as Game
    const player = new HumanPlayer()
    const unit = new HumanActor(game, player)
    const target = new Mesh(new BoxGeometry())
    target.position.z = -10
    target.userData.actor = unit
    const building = new Building(game, player)
    const buildingTarget = new Mesh(new BoxGeometry())
    buildingTarget.position.set(2, 0, -10)
    buildingTarget.userData.actor = building
    const camera = new PerspectiveCamera(60, window.innerWidth / window.innerHeight)
    const targets = [target, buildingTarget]
    const renderer = {
        canvas,
        rtsCamera: { camera },
        getInteractionObjectList: () => targets,
        pickStandingSurfaceMarker: () => undefined,
        getStandingSurfaceHit: () => undefined,
        groundDistance: () => 20,
    } as unknown as Renderer
    let hints: ControlHints | undefined
    const interactions = new SelectInteractions(game, renderer, player, (value) => {
        hints = value
    })
    interactions.enable()

    try {
        check(canvas, player, unit, () => hints, { camera, targets })
    } finally {
        interactions.disable()
        canvas.remove()
    }
}

function pointer(target: EventTarget, type: string, x: number, y: number) {
    target.dispatchEvent(
        new PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
    )
}

test.each([0, 1])('box-selects a unit with %i pointer moves before release', (moves) => {
    withSelectionCanvas((canvas, player, unit) => {
        pointer(canvas, 'pointerdown', centerX - 80, centerY - 80)
        if (moves) {
            pointer(document, 'pointermove', centerX + 80, centerY + 80)
            expect(document.querySelector('.selectBox')).toHaveProperty(
                'style.width',
                '160px',
            )
        }
        pointer(document, 'pointerup', centerX + 80, centerY + 80)

        expect(player.selectedActors).toEqual([unit])
    })
})

test.each([0, 1])(
    'box-selects both units with reversed depth and %i pointer moves before release',
    (moves) => {
        withSelectionCanvas((canvas, player, unit, _hints, { camera, targets }) => {
            // WebGLRenderer sets this when it activates reversed depth on the camera.
            Object.assign(camera, { _reversedDepth: true })
            camera.updateProjectionMatrix()
            const secondUnit = new HumanActor(unit.game, player)
            const secondTarget = new Mesh(new BoxGeometry())
            secondTarget.position.set((4 * 10 * Math.tan(Math.PI / 6)) / centerY, 0, -10)
            secondTarget.userData.actor = secondUnit
            targets.push(secondTarget)

            pointer(canvas, 'pointerdown', centerX - 8, centerY - 8)
            if (moves) {
                pointer(document, 'pointermove', centerX - 2, centerY - 2)
                expect(document.querySelector('.selectBox')).toHaveProperty(
                    'style.width',
                    '6px',
                )
            }
            pointer(document, 'pointerup', centerX + 8, centerY + 8)

            expect(player.selectedActors).toEqual([unit, secondUnit])
            expect(camera.reversedDepth).toBe(true)
        })
    },
)

test.each([
    [WoodCampActor, 'Assign as Woodcutter'],
    [ConstructionSiteActor, 'Assign as Builder'],
] as const)(
    'shows the assignment hint for %p only with a worker selected',
    (Building, label) => {
        withSelectionCanvas((canvas, player, unit, hints) => {
            const buildingX = centerX + centerY * (2 / (10 * Math.tan(Math.PI / 6)))

            pointer(canvas, 'pointermove', centerX, centerY)
            expect(hints()).toEqual({ mode: 'idle', left: 'Select unit' })

            pointer(canvas, 'pointermove', buildingX, centerY)
            expect(hints()).toEqual({ mode: 'idle' })

            player.selectActors([unit])
            pointer(canvas, 'pointermove', buildingX, centerY)
            expect(hints()).toEqual({ mode: 'selection', right: label })
            expect(unit.profession).toBeUndefined()

            pointer(canvas, 'pointermove', centerX, centerY)
            expect(hints()).toEqual({ mode: 'selection' })

            pointer(canvas, 'pointermove', centerX - 80, centerY)
            expect(hints()).toEqual({
                mode: 'selection',
                left: 'Deselect',
                right: 'Move',
            })
        }, Building)
    },
)

test('picks the unit under a click despite repeated small pointer moves', () => {
    withSelectionCanvas((canvas, player, unit) => {
        pointer(canvas, 'pointerdown', centerX + 2, centerY + 2)
        for (let i = 0; i < 12; i++) {
            pointer(document, 'pointermove', centerX + (i % 2), centerY + (i % 2))
        }
        pointer(document, 'pointerup', centerX + 1, centerY + 1)

        expect(player.selectedActors).toEqual([unit])
    })
})

test('shows a ground move indicator when right-clicking a walkable tile', () => {
    const canvas = document.createElement('canvas')
    document.body.appendChild(canvas)
    const calls: {
        targets: readonly MoveIndicatorTarget[]
        variant: MoveIndicatorVariant
    }[] = []
    const tile = { canWalk: true, height: 1.5 }
    const game = {
        world: {
            getRealSize: () => [10, 10],
            hasTile: () => tile,
            getTile: () => tile,
        },
        pf: {
            findMovementPath: async () => [],
            surfaces: { all: () => [], get: () => undefined, height: () => undefined },
        },
    } as unknown as Game
    const player = new HumanPlayer()
    const unit = new HumanActor(game, player)
    player.selectActors([unit])

    const camera = new PerspectiveCamera(60, window.innerWidth / window.innerHeight)
    camera.position.set(0, 10, 0)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()

    const renderer = {
        canvas,
        rtsCamera: { camera },
        getInteractionObjectList: () => [],
        pickStandingSurfaceMarker: () => undefined,
        getStandingSurfaceHit: () => undefined,
        groundDistance: () => 10,
        showMoveIndicator: (
            targets: readonly MoveIndicatorTarget[],
            variant: MoveIndicatorVariant,
        ) => {
            calls.push({ targets, variant })
        },
    } as unknown as Renderer

    const interactions = new SelectInteractions(game, renderer, player)
    interactions.enable()

    try {
        canvas.dispatchEvent(
            new PointerEvent('pointerdown', {
                button: 2,
                clientX: centerX,
                clientY: centerY,
                bubbles: true,
            }),
        )
        document.dispatchEvent(
            new PointerEvent('pointerup', {
                button: 2,
                clientX: centerX,
                clientY: centerY,
                bubbles: true,
            }),
        )

        expect(calls).toHaveLength(1)
        expect(calls[0]!.variant).toBe('ground')
        expect(calls[0]!.targets).toEqual([{ x: 50, y: 50, height: 1.5 }])
    } finally {
        interactions.disable()
        canvas.remove()
    }
})

test('shows a surface move indicator when right-clicking a raised standing surface', () => {
    const canvas = document.createElement('canvas')
    document.body.appendChild(canvas)
    const calls: {
        targets: readonly MoveIndicatorTarget[]
        variant: MoveIndicatorVariant
    }[] = []
    const spot = {
        id: 'wall:1',
        position: [12, 14] as [number, number],
        height: 3.3,
        halfWidth: 0.45,
        ground: [],
        links: [],
    }
    const game = {
        world: { getRealSize: () => [10, 10] },
        pf: {
            findMovementPath: async () => [],
            surfaces: {
                all: () => [spot],
                get: (id: string) => (id === spot.id ? spot : undefined),
                height: (step: { surface?: string }) =>
                    step.surface === spot.id ? spot.height : undefined,
                neighbors: () => [],
                canStep: () => false,
            },
        },
    } as unknown as Game
    const player = new HumanPlayer()
    const unit = new HumanActor(game, player)
    player.selectActors([unit])

    const camera = new PerspectiveCamera(60, window.innerWidth / window.innerHeight)
    const renderer = {
        canvas,
        rtsCamera: { camera },
        getInteractionObjectList: () => [],
        pickStandingSurfaceMarker: () => ({ x: 12, y: 14, surface: spot.id }),
        getStandingSurfaceHit: () => undefined,
        groundDistance: () => 20,
        showMoveIndicator: (
            targets: readonly MoveIndicatorTarget[],
            variant: MoveIndicatorVariant,
        ) => {
            calls.push({ targets, variant })
        },
    } as unknown as Renderer

    const interactions = new SelectInteractions(game, renderer, player)
    interactions.enable()

    try {
        canvas.dispatchEvent(
            new PointerEvent('pointerdown', {
                button: 2,
                clientX: centerX,
                clientY: centerY,
                bubbles: true,
            }),
        )
        document.dispatchEvent(
            new PointerEvent('pointerup', {
                button: 2,
                clientX: centerX,
                clientY: centerY,
                bubbles: true,
            }),
        )

        expect(calls).toHaveLength(1)
        expect(calls[0]!.variant).toBe('surface')
        expect(calls[0]!.targets).toEqual([
            { x: 12, y: 14, height: 3.3, halfWidth: 0.45 },
        ])
    } finally {
        interactions.disable()
        canvas.remove()
    }
})
