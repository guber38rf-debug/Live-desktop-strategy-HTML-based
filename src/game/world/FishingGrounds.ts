import type { Position } from '../types'
import type { TileGrid } from './types'
import { TileType } from './types'

export interface FishingGround {
    id: string
    shorePositions: Position[]
    stock: number
    capacity: number
}

export type FishingGroundsJSON = Record<string, number>

const neighbors: Position[] = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
]

/**
 * Shared fish stocks for connected bodies of water.
 * A fishing ground is usable only when it has at least one walkable shore tile.
 */
export class FishingGrounds {
    private revision = -1
    private grounds: FishingGround[] = []
    private readonly stocks = new Map<string, number>()

    constructor(saved?: FishingGroundsJSON) {
        for (const [id, stock] of Object.entries(saved ?? {})) {
            if (Number.isFinite(stock) && stock >= 0)
                this.stocks.set(id, stock)
        }
    }

    public getGrounds(tiles: TileGrid, revision: number): FishingGround[] {
        if (revision === this.revision) return this.grounds

        const height = tiles.length
        const width = tiles[0]?.length ?? 0
        const remaining = new Set<number>()

        tiles.forEach((row, y) =>
            row.forEach((tile, x) => {
                if (tile.type === TileType.Water)
                    remaining.add(y * width + x)
            }),
        )

        const grounds: FishingGround[] = []

        while (remaining.size) {
            const start = remaining.values().next().value as number
            remaining.delete(start)

            const water = [start]
            const queue = [start]
            const shore = new Set<number>()

            for (let cursor = 0; cursor < queue.length; cursor++) {
                const index = queue[cursor]!
                const x = index % width
                const y = Math.floor(index / width)

                for (const [dx, dy] of neighbors) {
                    const nx = x + dx
                    const ny = y + dy
                    if (nx < 0 || nx >= width || ny < 0 || ny >= height)
                        continue

                    const next = ny * width + nx
                    if (remaining.delete(next)) {
                        water.push(next)
                        queue.push(next)
                        continue
                    }

                    const tile = tiles[ny]![nx]!
                    if (
                        tile.type !== TileType.Water &&
                        tile.canWalk &&
                        !tile.buildingId
                    ) {
                        shore.add(next)
                    }
                }
            }

            if (!shore.size) continue

            const id = String(start)
            const shorePositions = [...shore].map(
                (index): Position => [index % width, Math.floor(index / width)],
            )
            const capacity = Math.max(
                8,
                Math.min(120, Math.floor(water.length / 10) + shore.size),
            )
            const stock = Math.min(
                capacity,
                Math.max(0, this.stocks.get(id) ?? capacity),
            )

            this.stocks.set(id, stock)
            grounds.push({ id, shorePositions, stock, capacity })
        }

        this.grounds = grounds
        this.revision = revision
        return this.grounds
    }

    public takeFish(
        tiles: TileGrid,
        revision: number,
        shorePosition: Position,
        amount = 1,
    ): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0

        const ground = this.getGrounds(tiles, revision).find(({ shorePositions }) =>
            shorePositions.some(
                ([x, y]) => x === shorePosition[0] && y === shorePosition[1],
            ),
        )
        if (!ground) return 0

        const collected = Math.min(Math.floor(amount), Math.floor(ground.stock))
        if (collected <= 0) return 0

        ground.stock -= collected
        this.stocks.set(ground.id, ground.stock)
        return collected
    }

    /** Restores up to one fish per minute of real game tick time. */
    public tick(tiles: TileGrid, revision: number, deltaMs: number): void {
        if (!Number.isFinite(deltaMs) || deltaMs <= 0) return

        for (const ground of this.getGrounds(tiles, revision)) {
            ground.stock = Math.min(
                ground.capacity,
                ground.stock + deltaMs / 60_000,
            )
            this.stocks.set(ground.id, ground.stock)
        }
    }

    public toJSON(): FishingGroundsJSON {
        return Object.fromEntries(this.stocks)
    }
}
