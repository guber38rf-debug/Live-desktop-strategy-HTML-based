import { BuildingModel } from '+game/renderer/lib/BuildingModel'
import { type ActorBlueprint, type Position } from '+game/types'
import { type TileCodeGrid } from '+game/world/tileCodes'

import { createFishingHutModel } from './createFishingHutModel'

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
        Promise.resolve(createFishingHutModel()),
    )

    public getPlaceholder(seed?: number) {
        return this.buildingModel.createModel(seed)
    }

    public getGrid() {
        return this.grid
    }
}

export const fishingHutBlueprint = new FishingHutBlueprint()
