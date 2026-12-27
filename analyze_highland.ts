import { generateWorld } from '/home/dmitru/Projects/Live-desktop-strategy-HTML-based/src/game/world/generateWorld.ts'

const cx = 145, cy = 104, half = 60
const left = cx - half, right = cx + half, top = cy - half, bottom = cy + half

function highlandShare(world: any) {
    const [width, height] = world.getSize()
    let total = 0, high = 0
    for (let y = 0; y + 40 <= height; y += 40) {
        for (let x = 0; x + 40 <= width; x += 40) {
            let sum = 0
            for (let row = y; row < y + 40; row++)
                for (let col = x; col < x + 40; col++)
                    sum += world.tiles[row]![col]!.height
            if (sum / 1600 > 9) high++
            total++
        }
    }
    return { high, total, share: high / total }
}

// Simulate flattening platform land to height 0 (leave water)
for (const seed of [0, 2, 11, 19]) {
    const w = generateWorld(seed)
    const before = highlandShare(w)
    // flatten land in platform rect
    for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
            const t = w.tiles[y]![x]!
            if (t.type !== 'Water') t.height = 0
        }
    }
    const after = highlandShare(w)
    console.log(`seed ${seed}: highlandShare before=${before.share.toFixed(2)} (${before.high}/${before.total}) after=${after.share.toFixed(2)} (${after.high}/${after.total})`)
}
