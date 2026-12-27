import { generateWorld } from './src/game/world/generateWorld.ts'

for (const seed of [0, 2, 11, 18, 19, 23, 3, 14]) {
    const w = generateWorld(seed)
    const p = w.platform!
    const [W, H] = w.getSize()
    let maxHeight = 0, maxNear = 0, maxDropBoundary = 0
    const buckets = [4, 8, 12, 16, 24, 32, 40].map((r) => ({ r, max: 0, sum: 0, n: 0 }))
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const dx = Math.max(p.left - x, 0, x - p.right)
            const dy = Math.max(p.top - y, 0, y - p.bottom)
            const d = Math.hypot(dx, dy)
            const h = w.tiles[y]![x]!.height
            if (dx === 0 && dy === 0) continue
            if (d <= 4) maxNear = Math.max(maxNear, h)
            for (const b of buckets) if (d <= b.r) { b.max = Math.max(b.max, h); b.sum += h; b.n++ }
        }
    }
    // boundary height step: inside edge tile (=0) vs adjacent outside? current outside original
    for (let x = p.left; x <= p.right; x++) {
        maxDropBoundary = Math.max(maxDropBoundary, w.tiles[p.top - 1]![x]!.height, w.tiles[p.bottom + 1]![x]!.height)
    }
    for (let y = p.top; y <= p.bottom; y++) {
        maxDropBoundary = Math.max(maxDropBoundary, w.tiles[y]![p.left - 1]!.height, w.tiles[y]![p.right + 1]!.height)
    }
    console.log('seed', seed, 'maxNear4', maxNear.toFixed(1), 'boundaryMax', maxDropBoundary.toFixed(1),
        buckets.map(b => `${b.r}:max${b.max.toFixed(1)}/avg${(b.sum / Math.max(1,b.n)).toFixed(1)}`).join(' '))
}
