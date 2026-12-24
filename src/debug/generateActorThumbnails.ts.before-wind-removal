import { config } from '+config'
import { actorByType, actorRenderers } from '+game/actors'
import {
    galleryAngle,
    galleryLinkPieces,
    isGalleryType,
} from '+game/actors/buildings/gallery/galleryJoins'
import { palisadeLinkPieces } from '+game/actors/buildings/stakewall/StakewallBlueprint'
import { stoneWallBlueprint } from '+game/actors/buildings/stoneWall/StoneWallBlueprint'
import { stoneWallParapetPieces } from '+game/actors/buildings/stoneWall/stoneWallParapet'
import { supportsLinePlacement } from '+game/actors/buildings/walls/linePlacement'
import { stoneWallLinkPieces } from '+game/actors/buildings/walls/wallLinkModels'
import { BushRenderer } from '+game/actors/flora/bush/BushRenderer'
import { TreeRenderer } from '+game/actors/flora/tree/TreeRenderer'
import { RockActor } from '+game/actors/RockActor'
import { type Actor } from '+game/core/Actor'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { EnvironmentRenderer } from '+game/renderer/EnvironmentRenderer'
import { GroundRenderer } from '+game/renderer/GroundRenderer'
import { type ActorRenderer } from '+game/renderer/lib/ActorRenderer'
import { TerrainRocks } from '+game/renderer/lib/TerrainRocks'
import { SelectionPortraitRenderer } from '+game/renderer/SelectionPortraitRenderer'
import { ActorType, actorTypesByCategory } from '+game/types'
import { MeadowTile } from '+game/world/Tile'
import { World } from '+game/world/World'

import {
    Group,
    Mesh,
    PerspectiveCamera,
    ReinhardToneMapping,
    Scene,
    SRGBColorSpace,
} from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'

const tileSize = config.renderer.tileSize
const seed = 8
const types = Object.values(actorTypesByCategory).flat()
const clock = { elapsedTime: 0, deltaTime: 0 }

function createFixture() {
    const world = new World(
        Array.from({ length: 10 }, () =>
            Array.from({ length: 10 }, () => new MeadowTile()),
        ),
        [],
        seed,
    )
    const player = new HumanPlayer()
    return { world, player, game: new Game(world, [player]) }
}

async function waitFor<T>(description: string, read: () => T | undefined | null) {
    const until = performance.now() + 15_000
    do {
        const value = read()
        if (value) return value
        await new Promise((resolve) => setTimeout(resolve, 25))
    } while (performance.now() < until)
    throw new Error(`Timed out loading ${description}`)
}

async function createPortraitModel(type: ActorType) {
    const { blueprint, actorClass } = actorByType[type]
    if (blueprint) {
        if (!supportsLinePlacement(type)) {
            const { model, promise } = blueprint.getPlaceholder(seed)
            await promise
            return model
        }

        const root = new Group()
        const link = { dx: 1, dz: 0, rise: 0 }
        const segments = await Promise.all(
            Array.from({ length: 4 }, async (_, index) => {
                const { model, promise } = type === ActorType.StoneWall
                    ? stoneWallBlueprint.buildingModel.createModel()
                    : blueprint.getPlaceholder(seed + index)
                await promise
                model.position.x = index * tileSize
                if (isGalleryType(type)) model.rotation.y = galleryAngle([link]) ?? 0
                return model
            }),
        )
        root.add(...segments)
        const pieces = isGalleryType(type)
            ? galleryLinkPieces(link, type, type)
            : type === ActorType.Stakewall
              ? palisadeLinkPieces(link)
              : stoneWallLinkPieces(link)
        for (const [index, segment] of segments.entries()) {
            const following = index < segments.length - 1
            const parts = following ? [...pieces] : []
            if (type === ActorType.StoneWall) {
                const links = [
                    ...(index > 0 ? [{ ...link, dx: -1 }] : []),
                    ...(following ? [link] : []),
                ]
                parts.push(...stoneWallParapetPieces(links, 0))
            }
            const join = new Group()
            join.position.x = segment.position.x
            join.scale.setScalar(tileSize)
            for (const { mesh, matrix } of parts) {
                const part = new Mesh(mesh.geometry, mesh.material)
                part.applyMatrix4(matrix)
                join.add(part)
            }
            root.add(join)
        }
        return root
    }

    const { game, world, player } = createFixture()
    const actor = game.spawnActor(actorClass, player, [3, 3], 0, seed)
    if (!actor) throw new Error(`Could not spawn ${type}`)

    if (actor instanceof RockActor) {
        const rocks = new TerrainRocks(
            world,
            tileSize,
            new MeshStandardNodeMaterial({
                vertexColors: true,
                flatShading: true,
                roughness: 0.9,
            }),
        )
        rocks.update(true)
        return rocks.group
    }
    if (type === ActorType.Tree) {
        const renderer = new TreeRenderer(game)
        renderer.render(clock)
        return renderer.group
    }
    if (type === ActorType.Bush) {
        const renderer = new BushRenderer(game)
        renderer.render()
        return renderer.group
    }
    for (const Renderer of actorRenderers) {
        const renderer: ActorRenderer<Actor> = new Renderer(game, player)
        if (renderer.actorType !== type) {
            renderer.destroy()
            continue
        }
        renderer.init()
        return waitFor(type, () => renderer.getPortraitModel(actor))
    }
    throw new Error(`No portrait model for ${type}`)
}

function captureThumbnail(canvas: HTMLCanvasElement, type: ActorType) {
    const { width, height } = canvas
    const pixels = document.createElement('canvas')
    pixels.width = width
    pixels.height = height
    const reader = pixels.getContext('2d', { willReadFrequently: true })!
    reader.drawImage(canvas, 0, 0)
    const { data } = reader.getImageData(0, 0, width, height)
    let left = width,
        top = height,
        right = -1,
        bottom = -1
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3]! < 12) continue
            left = Math.min(left, x)
            right = Math.max(right, x)
            top = Math.min(top, y)
            bottom = Math.max(bottom, y)
        }
    }
    if (right < left) throw new Error(`Blank thumbnail for ${type}`)

    const output = document.createElement('canvas')
    output.width = 224
    output.height = 168
    const portraitWidth = right - left + 1
    const portraitHeight = bottom - top + 1
    const scale = Math.min(
        (output.width - 16) / portraitWidth,
        (output.height - 16) / portraitHeight,
    )
    const drawWidth = portraitWidth * scale
    const drawHeight = portraitHeight * scale
    output
        .getContext('2d')!
        .drawImage(
            pixels,
            left,
            top,
            portraitWidth,
            portraitHeight,
            (output.width - drawWidth) / 2,
            (output.height - drawHeight) / 2,
            drawWidth,
            drawHeight,
        )
    return output.toDataURL('image/png').split(',')[1]!
}

async function generateThumbnails() {
    config.renderer.dayAndNightMode = false
    config.renderer.treeWaving = false
    const { game } = createFixture()
    const scene = new Scene()
    const ground = new GroundRenderer(game)
    const lighting = new EnvironmentRenderer(game, scene, new PerspectiveCamera(), ground)
    lighting.render()
    await waitFor('portrait environment map', () => scene.environment)

    const canvas = document.createElement('canvas')
    const view = new SelectionPortraitRenderer(canvas, true)
    try {
        await view.ready
        const color = {
            toneMapping: ReinhardToneMapping,
            toneMappingExposure: config.renderer.exposure ** 4,
            outputColorSpace: SRGBColorSpace,
        }
        const images: Record<string, string> = {}
        for (const type of types) {
            const model = await createPortraitModel(type)
            view.render(type, model, color, scene, lighting.portraitSun, lighting.ambient)
            images[type] = captureThumbnail(canvas, type)
        }
        return images
    } finally {
        view.destroy()
        lighting.destroy()
        ground.destroy()
    }
}

let result
try {
    result = { images: await generateThumbnails() }
} catch (error) {
    result = {
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
    }
}
await fetch(location.href, { method: 'POST', body: JSON.stringify(result) })
