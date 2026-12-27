// Hardcoded occupied-footprint bounding boxes (width x height) from actual blueprints.
// Center of building = placement position; footprint spans roughly +/- half dims.
const BUILDINGS: Record<string, {w: number, h: number}> = {
    House: {w: 8, h: 8},
    Guildhall: {w: 9, h: 9},
    Barracks: {w: 11, h: 9},
    HunterHut: {w: 7, h: 6},
    FishingHut: {w: 7, h: 6},
    WoodCamp: {w: 7, h: 6},
    StoneMine: {w: 7, h: 6},
    VegetableGarden: {w: 7, h: 6},
    Tavern: {w: 7, h: 6},
    MageTower: {w: 6, h: 6},
    ClockTower: {w: 6, h: 6},
}
const WALL = {w: 1, h: 1}

const spacing = 4
type Placed = { type: string; position: [number, number]; w: number; h: number }
const placed: Placed[] = []
// blocked zones: for each placed building, all tiles within Chebyshev `spacing` of its occupied footprint
const blocked = new Set<string>()
function addBlocked(p: Placed) {
    const { position: [px, py], w, h } = p
    const cx = Math.floor(w / 2), cy = Math.floor(h / 2)
    for (let dy = -cy; dy < h - cy; dy++)
        for (let dx = -cx; dx < w - cx; dx++)
            for (let sdy = -spacing; sdy <= spacing; sdy++)
                for (let sdx = -spacing; sdx <= spacing; sdx++)
                    blocked.add(`${px + dx + sdx},${py + dy + sdy}`)
}
function collides(p: Placed): boolean {
    const { position: [px, py], w, h } = p
    const cx = Math.floor(w / 2), cy = Math.floor(h / 2)
    for (let dy = -cy; dy < h - cy; dy++)
        for (let dx = -cx; dx < w - cx; dx++)
            if (blocked.has(`${px + dx},${py + dy}`)) return true
    return false
}

function findPlacement(origin: [number, number], type: string, minRadius: number, maxRadius: number): Placed | undefined {
    const b = BUILDINGS[type]!
    const step = type === 'StoneMine' ? 1 : 2
    for (let radius = minRadius; radius <= maxRadius; radius += 2) {
        const cand: {p: [number, number], d: number}[] = []
        for (let y = origin[1] - radius; y <= origin[1] + radius; y += step)
            for (let x = origin[0] - radius; x <= origin[0] + radius; x += step) {
                const d = Math.hypot(x - origin[0], y - origin[1])
                if (d < radius - 2 || d > radius + 2) continue
                cand.push({p: [x, y], d})
            }
        cand.sort((a, b) => a.d - b.d)
        for (const {p} of cand) {
            const pp: Placed = {type, position: p, w: b.w, h: b.h}
            if (!collides(pp)) { placed.push(pp); addBlocked(pp); return pp }
        }
    }
    return undefined
}

function simulate(origin: [number, number], maxRadius: number, label: string) {
    placed.length = 0; blocked.clear()
    const gh: Placed = {type: 'Guildhall', position: origin, w: 9, h: 9}
    placed.push(gh); addBlocked(gh)
    const plan: [string, number, number][] = [
        ['WoodCamp', 2, 8], ['HunterHut', 5, 8], ['FishingHut', 4, 8],
        ['House', 25, 34], ['VegetableGarden', 8, 8], ['StoneMine', 4, 8],
        ['Tavern', 1, 8], ['ClockTower', 1, 8], ['MageTower', 1, 8], ['Barracks', 1, 8],
    ]
    const failed: string[] = []
    for (const [type, count, minR] of plan) {
        for (let i = 0; i < count; i++) {
            const p = findPlacement(origin, type, minR, maxRadius)
            if (!p) { failed.push(`${type}[${i}]`); break }
        }
    }
    // radius-30 wall ring (1x1 walls, spacing 0, just record extent)
    const r = 30
    for (let i = 0; i <= 2 * r; i++) {
        placed.push({type: 'Wall', position: [origin[0] - r + i, origin[1] - r], w: 1, h: 1})
        placed.push({type: 'Wall', position: [origin[0] + r, origin[1] - r + i], w: 1, h: 1})
        placed.push({type: 'Wall', position: [origin[0] + r - i, origin[1] + r], w: 1, h: 1})
        placed.push({type: 'Wall', position: [origin[0] - r, origin[1] + r - i], w: 1, h: 1})
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, maxCenterDist = 0, maxFootDist = 0
    for (const p of placed) {
        const [px, py] = p.position
        const cx = Math.floor(p.w / 2), cy = Math.floor(p.h / 2)
        maxCenterDist = Math.max(maxCenterDist, Math.hypot(px - origin[0], py - origin[1]))
        for (let dy = -cy; dy < p.h - cy; dy++) for (let dx = -cx; dx < p.w - cx; dx++) {
            minX = Math.min(minX, px + dx); maxX = Math.max(maxX, px + dx)
            minY = Math.min(minY, py + dy); maxY = Math.max(maxY, py + dy)
            maxFootDist = Math.max(maxFootDist, Math.hypot(px + dx - origin[0], py + dy - origin[1]))
        }
    }
    console.log(label, 'origin', origin,
        'maxCenterDist', maxCenterDist.toFixed(1),
        'maxFootprintDist', maxFootDist.toFixed(1),
        'bounds rel', minX - origin[0], maxX - origin[0], minY - origin[1], maxY - origin[1],
        'footprint size', maxX - minX + 1, 'x', maxY - minY + 1,
        'failed', failed.length ? failed.join(',') : 'none')
}

for (const o of [[145, 104], [145, 103], [144, 104]]) simulate(o, 70, `center(${o[0]},${o[1]})`)
