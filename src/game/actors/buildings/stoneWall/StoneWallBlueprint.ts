import { BuildingModel } from '+game/renderer/lib/BuildingModel'
import { type ActorBlueprint } from '+game/types'
import { type TileCodeGrid } from '+game/world/tileCodes'

import { BoxGeometry, Group, Mesh } from 'three'

import {
    stoneDeckSurface,
    stoneFootingGeometry,
    stoneSilhouetteMesh,
    stoneWallBodyBottom,
    stoneWallBodyTop,
    stoneWallCopingTop,
    stoneWallCopingWidth,
    stoneWallLevels,
    stoneWallMasonry,
    stoneWallWidth,
} from '../walls/wallLinkModels'
import { stoneWallCrownTop, stoneWallParapetPieces } from './stoneWallParapet'

function createStoneWallModel() {
    const group = new Group()
    const block = (
        width: number,
        bottom: number,
        top: number,
        material = stoneWallMasonry,
        footing = false,
    ) => {
        const depth = top - bottom
        const geometry = footing
            ? stoneFootingGeometry(width, depth)
            : new BoxGeometry(width, depth, width)
        const mesh = new Mesh(geometry, material)
        mesh.position.y = (top + bottom) / 2
        mesh.castShadow = mesh.receiveShadow = true
        group.add(mesh)
    }

    block(stoneWallWidth, stoneWallBodyBottom, stoneWallBodyTop, stoneWallMasonry, true)
    block(
        stoneWallCopingWidth,
        stoneWallBodyTop,
        stoneWallCopingTop,
        stoneDeckSurface,
        true,
    )
    return group
}

const body = createStoneWallModel()
const placeholder = body.clone()
for (const { mesh, matrix } of stoneWallParapetPieces([], 0)) {
    const piece = new Mesh(mesh.geometry, mesh.material)
    piece.applyMatrix4(matrix)
    piece.castShadow = piece.receiveShadow = true
    placeholder.add(piece)
}
const preview = new BuildingModel(Promise.resolve(placeholder))
body.name = 'near'
const far = new Group().add(stoneSilhouetteMesh(stoneWallCopingWidth, stoneWallCrownTop))
far.name = 'far'

export const stoneWallBlueprint = {
    height: stoneWallCrownTop,
    buildingModel: new BuildingModel(
        Promise.resolve(new Group().add(body, far)),
        stoneWallLevels,
    ),
    getGrid(): TileCodeGrid {
        return [['🧱']]
    },
    getPlaceholder() {
        return preview.createModel()
    },
} satisfies ActorBlueprint & { buildingModel: BuildingModel }
