import { BuildingModel } from '+game/renderer/lib/BuildingModel'
import { type ActorBlueprint, type Position } from '+game/types'
import { type TileCodeGrid } from '+game/world/tileCodes'

import { createHealerHutModel } from './createHealerHutModel'

export class HealerHutBlueprint implements ActorBlueprint {
    public readonly config = { deliveryPoint: [4, 7] as Position }
    public readonly height = 3.6
    public readonly grid: TileCodeGrid = [
        [' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' '],
        [' ', ' ', '=', '=', '=', '=', '=', ' ', ' '],
        [' ', ' ', '=', '!', '!', '!', '=', ' ', ' '],
        [' ', ' ', '=', '!', '!', '!', '=', ' ', ' '],
        [' ', ' ', '=', '!', '!', '!', '=', ' ', ' '],
        [' ', ' ', '=', '=', ',', '=', '=', ' ', ' '],
        [' ', ' ', '=', ',', ',', ',', '=', ' ', ' '],
        [' ', ' ', ' ', ',', ',', ',', ' ', ' ', ' '],
        [' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' '],
    ]
    public readonly buildingModel = new BuildingModel(Promise.resolve(createHealerHutModel()))

    public getPlaceholder(seed?: number) {
        return this.buildingModel.createModel(seed)
    }

    public getGrid() {
        return this.grid
    }
}

export const healerHutBlueprint = new HealerHutBlueprint()
