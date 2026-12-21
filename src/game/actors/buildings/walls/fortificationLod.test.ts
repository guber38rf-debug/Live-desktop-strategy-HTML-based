import { config } from '+config'
import '+game/actors'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { MeadowTile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { expect, test } from 'bun:test'
import { type InstancedMesh, PerspectiveCamera, Raycaster, Vector3 } from 'three'

import { StoneGalleryActor, StoneGalleryRenderer } from '../gallery/GalleryActor'
import {
    LargeStoneTowerActor,
    LargeStoneTowerRenderer,
    StoneTowerActor,
    StoneTowerRenderer,
} from '../stoneTower/StoneTowerActor'
import { StoneWallActor, StoneWallRenderer } from '../stoneWall/StoneWallActor'
import { stoneWallCrownTop } from '../stoneWall/stoneWallParapet'
import { stoneWallCopingTop } from './wallLinkModels'

const ts = config.renderer.tileSize
const frame = { elapsedTime: 0, deltaTime: 0 }

function fixture() {
    const player = new HumanPlayer()
    const world = new World(
        Array.from({ length: 24 }, () =>
            Array.from({ length: 24 }, () =>
                Object.assign(new MeadowTile(), { height: 0 }),
            ),
        ),
    )
    return { player, game: new Game(world, [player]) }
}

const triangles = (meshes: readonly InstancedMesh[]) =>
    meshes.reduce(
        (count, { geometry, count: instances }) =>
            count +
            ((geometry.index?.count ?? geometry.getAttribute('position').count) *
                instances) /
                3,
        0,
    )

const deckHeight = (meshes: readonly InstancedMesh[], x: number, z: number) => {
    const ray = new Raycaster(new Vector3(x * ts, 20 * ts, z * ts), new Vector3(0, -1, 0))
    return ray.intersectObjects([...meshes], false)[0]?.point.y
}

test.each([
    ['standard', StoneTowerActor, StoneTowerRenderer, 9],
    ['large', LargeStoneTowerActor, LargeStoneTowerRenderer, 8],
] as const)(
    'the %s tower sheds its interior and then renders as one box',
    async (_name, Tower, Renderer, approachX) => {
        const { game, player } = fixture()
        const tower = game.spawnActor(Tower, player, [12, 12])!
        game.spawnActor(StoneGalleryActor, player, [approachX, 11])!

        const renderer = new Renderer(game, player)
        renderer.init()
        await tower.blueprint.buildingModel.ready
        const camera = new PerspectiveCamera()
        const renderAt = (distance: number) => {
            camera.position.set(12 * ts, distance * ts, 12 * ts)
            renderer.render(frame, camera)
            renderer.group.updateMatrixWorld(true)
            return renderer.getSolidMeshes()
        }

        const [size] = tower.getSize()
        const merlons = size === 4 ? 7 : 10
        const reach = size / 2 - 0.24
        const row = 12 + size / 2 - 0.62
        const crownProfile = (meshes: readonly InstancedMesh[]) =>
            Array.from({ length: 2 * merlons - 1 }, (_, index) =>
                deckHeight(meshes, 11.5 + (index / (merlons - 1) - 1) * reach, row),
            )
        const nearMeshes = renderAt(20)
        const profile = crownProfile(nearMeshes)
        const near = triangles(nearMeshes)
        expect(triangles(renderAt(40))).toBe(near)
        const exteriorMeshes = renderAt(48)
        const exterior = triangles(exteriorMeshes)
        expect(exterior).toBeLessThan(near / 2)
        for (const [index, elevation] of crownProfile(exteriorMeshes).entries()) {
            expect(elevation).toBeCloseTo(profile[index]!, 5)
        }

        const far = renderAt(130)
        expect(far).toHaveLength(1)
        expect(triangles(far)).toBe(12)
        const roof = tower.blueprint.standingSurfaces.find(
            ({ group }) => group === 'roof',
        )!
        expect(deckHeight(far, 12, 13)).toBeCloseTo(roof.height * ts, 5)
        expect(triangles(renderAt(105))).toBe(12)
        expect(triangles(renderAt(85))).toBe(exterior)
        expect(triangles(renderAt(20))).toBe(near)
        renderer.destroy()
    },
)

test.each([
    ['defensive wall', StoneWallActor, StoneWallRenderer, stoneWallCrownTop],
    ['walkable gallery', StoneGalleryActor, StoneGalleryRenderer, stoneWallCopingTop],
] as const)(
    'the distant %s keeps a solid silhouette across a bend',
    async (_name, Wall, Renderer, top) => {
        const { game, player } = fixture()
        const positions = [
            [12, 12],
            [13, 12],
            [14, 13],
        ] as const
        const actors = positions.map(([x, z]) => game.spawnActor(Wall, player, [x, z])!)
        const renderer = new Renderer(game, player)
        renderer.init()
        await actors[0]!.blueprint.buildingModel.ready
        const camera = new PerspectiveCamera()
        camera.position.set(12 * ts, 20 * ts, 12 * ts)
        renderer.render(frame, camera)
        const near = triangles(renderer.getSolidMeshes())

        camera.position.y = 120 * ts
        renderer.render(frame, camera)
        renderer.group.updateMatrixWorld(true)
        const far = renderer.getSolidMeshes()
        expect(far).toHaveLength(1)
        expect(triangles(far)).toBe(5 * 12)
        expect(triangles(far)).toBeLessThan(near)
        expect(deckHeight(far, 12.5, 12)).toBeCloseTo(top * ts, 5)
        expect(deckHeight(far, 13.5, 12.5)).toBeCloseTo(top * ts, 5)
        renderer.destroy()
    },
)
