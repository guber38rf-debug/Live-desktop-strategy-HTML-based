import { generateWorld } from './src/game/world/generateWorld.ts'
import { TileType } from './src/game/world/types.ts'
import { expandWaterFootprint, SHORE_OVERLAP } from './src/game/world/water'

const seed = 19
const w = generateWorld(seed)
const [W, H] = w.getSize()
const river = w.waterRegions.find((r) => r.kind === 'drainage')!
const surface = new Map(river.samples.map((s) => [s[1] * W + s[0], s] as [number, any]))
let largestDrop = 0
let loc: any = null
for (const [x, y, level] of river.samples) {
    if (Math.min(x, y, W - 1 - x, H - 1 - y) < 24) continue
    if (w.tiles[y]![x]!.canWalk) continue
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nx = x + 7 * dx, ny = y + 7 * dy
        if (surface.has(ny * W + nx)) continue
        const crossesFall = [1, 2, 3, 4, 5, 6].some((distance) => {
            const sample = surface.get((y + distance * dy) * W + x + distance * dx)
            return sample && !w.getTile([sample[0], sample[1]]).canWalk && level - sample[2] > 1.25
        })
        if (crossesFall) continue
        const bank = w.tiles[ny]![nx]!
        if (bank.canWalk) {
            const drop = level - bank.height
            if (drop > largestDrop) { largestDrop = drop; loc = { x, y, level, nx, ny, bankType: bank.type, bankH: bank.height, inPlatform: nx >= 81 && nx <= 209 && ny >= 40 && ny <= 168 } }
        }
    }
}
console.log('seed', seed, 'largestDrop', largestDrop, 'loc', loc)
// Show platform area river levels
let maxRiverLevel = -Infinity, minRiverLevel = Infinity
for (const [x, y, level] of river.samples) {
    if (x >= 81 && x <= 209 && y >= 40 && y <= 168) {
        maxRiverLevel = Math.max(maxRiverLevel, level)
        minRiverLevel = Math.min(minRiverLevel, level)
    }
}
console.log('river levels inside platform rect: min', minRiverLevel.toFixed(2), 'max', maxRiverLevel.toFixed(2))
// count how many platform-interior land tiles are near water (preserved) vs flat
let nearWater = 0, flat = 0
for (let y = 40; y <= 168; y++) for (let x = 81; x <= 209; x++) {
    const t = w.tiles[y]![x]!
    if (t.type === TileType.Water) continue
    // near water?
    let nw = false
    for (let dy=-8;dy<=8&&!nw;dy++) for (let dx=-8;dx<=8&&!nw;dx++) { const t2=w.tiles[y+dy]?.[x+dx]; if(t2&&t2.type===TileType.Water) nw=true }
    if (nw) nearWater++; else flat++
}
console.log('platform land nearWater(preserved natural)=', nearWater, ' flat(0)=', flat)
