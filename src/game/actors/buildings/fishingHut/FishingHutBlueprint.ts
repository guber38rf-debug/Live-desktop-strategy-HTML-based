import { BuildingModel } from '+game/renderer/lib/BuildingModel'
import { type ActorBlueprint, type Position } from '+game/types'
import { type TileCodeGrid } from '+game/world/tileCodes'

import { loadGLTF } from '+helpers/three'
import { prepareBuildingLod } from '../prepareBuildingLod'
import url from './models/fishingHut_rustic.glb?url'

const fishingHutModel = loadGLTF(url).then((root) =>
    prepareBuildingLod(root, 'lod_near', ['lod_far']),
)

export class FishingHutBlueprint implements ActorBlueprint {
    public readonly config = { deliveryPoint: [4, 7] as Position }
    public readonly height = 3.5

    public readonly grid: TileCodeGrid = [
        [' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' '],
        [' ', ' ', '=', '=', '=', '=', '=', ' ', ' '],
        [' ', ' ', '=', '!', '!', '!', '=', ' ', ' '],
        [' ', ' ', '=', '!', '!', '!', '=', ' ', ' '],
        [' ', ' ', '=', '!', '!', '!', '=', ' ', ' '],
        [' ', ' ', '=', '=', ',', '=', '=', '=', '='],
        [' ', ' ', '=', ',', ',', ',', '=', '=', '='],
        [' ', ' ', ' ', ',', ',', ',', ' ', ' ', ' '],
        [' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' '],
    ]

    public readonly buildingModel = new BuildingModel(
        fishingHutModel,
        [
            { node: 'lod_near', distanceInTiles: 0 },
            { node: 'lod_far', distanceInTiles: 100 },
        ],
    )

    public getPlaceholder(seed?: number) {
        return this.buildingModel.createModel(seed)
    }

    public getGrid() {
        return this.grid
    }
}

export const fishingHutBlueprint = new FishingHutBlueprint()
