import { BuildingModel } from '+game/renderer/lib/BuildingModel'
import { type ActorBlueprint, type Position } from '+game/types'
import { applyTileGrid, type TileCodeGrid } from '+game/world/tileCodes'
import { InsideTile, WallTile, WaterTile } from '+game/world/Tile'

import { createMageTowerModel } from './createMageTowerModel'

// Mage tower footprint: a modest stone base large enough for the tower.
const grid: TileCodeGrid = [
    ['=', '=', '=', '=', '=', '='],
    ['=', '=', '=', '=', '=', '='],
    ['=', '=', '=', '=', '=', '='],
    ['=', '=', '=', '=', '=', '='],
    ['=', '=', '=', '=', '=', '='],
    ['=', '=', '=', '=', '=', '='],
]

const isOccupiedTile = (TileClass: unknown) =>
    TileClass === WallTile || TileClass === InsideTile || TileClass === WaterTile

export class MageTowerBlueprint implements ActorBlueprint {
    public readonly height = 25
    public readonly grid = grid

    public readonly buildingModel = new BuildingModel(
        Promise.resolve(createMageTowerModel()),
    )

    public getPlaceholder(seed?: number) {
        return this.buildingModel.createModel(seed)
    }

    public getGrid() {
        return this.grid
    }

    public getFootprint(position: Position, rotation: number): Position[] {
        const footprint: Position[] = []
        applyTileGrid(
            this.grid,
            ([localX, localY], TileClass, [centerX, centerY]) => {
                if (!isOccupiedTile(TileClass)) return
                footprint.push([
                    position[0] + localX - centerX,
                    position[1] + localY - centerY,
                ])
            },
            rotation,
        )
        return footprint
    }
}

export const mageTowerBlueprint = new MageTowerBlueprint()
