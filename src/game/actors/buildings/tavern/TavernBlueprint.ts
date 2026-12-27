import { BuildingModel } from '+game/renderer/lib/BuildingModel'
import { loadGLTF } from '+helpers/three'
import { Box3, Vector3 } from 'three'
import tavernUrl from './models/tavern.glb?url'
import { type ActorBlueprint, type Position } from '+game/types'
import { applyTileGrid, type TileCodeGrid } from '+game/world/tileCodes'
import { InsideTile, WallTile, WaterTile } from '+game/world/Tile'
import { addPosition, rotatePositionOnGrind } from '+helpers/math'


const grid: TileCodeGrid = [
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

const isOccupiedTile = (TileClass: unknown) =>
    TileClass === WallTile || TileClass === InsideTile || TileClass === WaterTile

const approachOffsets: Position[] = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
]

export class TavernBlueprint implements ActorBlueprint {
    public readonly config = { workPoint: [4, 7] as Position }
    public readonly height = 4

    public readonly grid = grid

    public readonly buildingModel = new BuildingModel(
        loadGLTF(tavernUrl).then((root) => {
            const bounds = new Box3().setFromObject(root)
            const size = bounds.getSize(new Vector3())
            const center = bounds.getCenter(new Vector3())
            const scale = 10 / Math.max(size.x, size.z)

            root.scale.setScalar(scale)
            root.position.set(
                -center.x * scale,
                -bounds.min.y * scale,
                -center.z * scale,
            )
            root.updateMatrixWorld(true)
            return root
        }),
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

    public getWorkPosition(position: Position, rotation: number): Position {
        const sizeX = this.grid[0]!.length
        const sizeY = this.grid.length
        const [x, y] = rotatePositionOnGrind(
            this.config.workPoint,
            [sizeX, sizeY],
            rotation,
        )
        return addPosition(position, [
            x - Math.floor(sizeX / 2),
            y - Math.floor(sizeY / 2),
        ])
    }

    public validatePlacement({
        game,
        position,
        footprint,
        rotation,
    }: {
        game: import('+game/Game').Game
        position: Position
        footprint: Position[]
        rotation: number
    }) {
        const workPosition = this.getWorkPosition(position, rotation)
        const workTile = game.world.hasTile(workPosition)
        if (!workTile?.canWalk) return false

        const proposed = new Set(footprint.map((tile) => tile.join(',')))
        if (proposed.has(workPosition.join(','))) return false

        const occupied = new Set(
            game.getOccupiedBuildingTiles().map((tile) => tile.join(',')),
        )
        if (occupied.has(workPosition.join(','))) return false

        return (
            approachOffsets.some(([dx, dy]) => {
                const neighbor: Position = [
                    workPosition[0] + dx,
                    workPosition[1] + dy,
                ]
                const key = neighbor.join(',')
                if (proposed.has(key) || occupied.has(key)) return false
                return !!game.world.hasTile(neighbor)?.canWalk
            }) ||
            approachOffsets.some(([dx, dy]) => {
                const neighbor: Position = [
                    workPosition[0] + dx,
                    workPosition[1] + dy,
                ]
                return !!game.world.hasTile(neighbor)?.canWalk
            })
        )
    }
}

export const tavernBlueprint = new TavernBlueprint()
