import { type Game } from '+game/Game'
import { type Position } from '+game/types'
import { RockTile } from '+game/world/Tile'

export const MINE_ROCK_RANGE = 4

export function findNearbyRocks(
    game: Game,
    footprint: Position[],
    range = MINE_ROCK_RANGE,
): { position: Position; tile: RockTile }[] {
    if (!footprint.length) return []

    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const [x, y] of footprint) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
    }

    const [width, height] = game.world.getSize()
    const left = Math.max(0, minX - range)
    const top = Math.max(0, minY - range)
    const right = Math.min(width - 1, maxX + range)
    const bottom = Math.min(height - 1, maxY + range)
    const rocks: { position: Position; tile: RockTile }[] = []

    for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
            const tile = game.world.hasTile([x, y])
            if (!(tile instanceof RockTile)) continue
            rocks.push({ position: [x, y], tile })
        }
    }
    return rocks
}

export function getNearbyStoneStock(
    game: Game,
    footprint: Position[],
    range = MINE_ROCK_RANGE,
) {
    return findNearbyRocks(game, footprint, range).reduce(
        (total, { tile }) => total + Math.max(0, Math.floor(tile.stoneStock)),
        0,
    )
}

export function extractNearbyStone(
    game: Game,
    footprint: Position[],
    amount: number,
    range = MINE_ROCK_RANGE,
): number {
    if (!Number.isFinite(amount) || amount <= 0) return 0

    let remaining = Math.floor(amount)
    if (remaining <= 0) return 0
    let extracted = 0

    for (const { tile } of findNearbyRocks(game, footprint, range)) {
        if (remaining <= 0) break
        const available = Math.max(
            0,
            Number.isFinite(tile.stoneStock) ? Math.floor(tile.stoneStock) : 0,
        )
        if (available <= 0) {
            tile.stoneStock = 0
            continue
        }
        const taken = Math.min(available, remaining)
        tile.stoneStock = available - taken
        extracted += taken
        remaining -= taken
    }

    return extracted
}
