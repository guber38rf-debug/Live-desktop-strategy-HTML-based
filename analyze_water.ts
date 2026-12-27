import { generateWorld } from '/home/dmitru/Projects/Live-desktop-strategy-HTML-based/src/game/world/generateWorld.ts'
import { TileType } from '/home/dmitru/Projects/Live-desktop-strategy-HTML-based/src/game/world/types.ts'

const cx = 145, cy = 104
const half = 60
const left = cx - half, right = cx + half
const top = cy - half, bottom = cy + half

for (const seed of [0, 2, 3, 11, 14, 18, 19, 23, 1, 4, 5, 6, 7, 8, 9, 10]) {
    const w = generateWorld(seed)
    const [W, H] = w.getSize()
    let waterInside = 0, waterInsideRiver = 0, waterInsideLake = 0
    let stepInside = 0, rockInside = 0, forestInside = 0
    let centerType = w.tiles[cy]![cx]!.type
    let centerHeight = w.tiles[cy]![cx]!.height
    const river = w.waterRegions.find((r) => r.kind === 'drainage')
    const riverSamples = river ? river.samples : []
    const lakeTiles = new Set<number>()
    for (const r of w.waterRegions) {
        if (r.kind === 'lake') for (const [x, y] of r.tiles) lakeTiles.add(y * W + x)
    }
    for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
            const t = w.tiles[y]![x]!
            if (t.type === TileType.Water) {
                waterInside++
                const key = y * W + x
                if (lakeTiles.has(key)) waterInsideLake++
                else waterInsideRiver++
            } else if (t.type === TileType.Step) stepInside++
            else if (t.type === TileType.Rock) rockInside++
            else if (t.type === TileType.Forest) forestInside++
        }
    }
    // river samples inside platform rect
    let riverSamplesInside = 0
    for (const [x, y, e] of riverSamples) {
        if (x >= left && x <= right && y >= top && y <= bottom) riverSamplesInside++
    }
    console.log(`seed ${seed}: size ${W}x${H} center ${centerType} h=${centerHeight.toFixed(2)} | waterInRect=${waterInside}(river=${waterInsideRiver},lake=${waterInsideLake}) riverSamplesInside=${riverSamplesInside} step=${stepInside} rock=${rockInside} forest=${forestInside}`)
}
