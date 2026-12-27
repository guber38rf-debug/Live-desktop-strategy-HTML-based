import { readFileSync } from 'node:fs'

type Position = [number, number]
const root = '/home/dmitru/Projects/Live-desktop-strategy-HTML-based/src/game/actors/buildings/'

function extractGrid(file: string, marker = 'grid') {
    const src = readFileSync(root + file, 'utf8')
    const idx = src.indexOf(marker)
    if (idx < 0) throw new Error('no grid in ' + file)
    const start = src.indexOf('[', idx)
    let depth = 0
    let end = -1
    let quote: string | null = null
    for (let i = start; i < src.length; i++) {
        const c = src[i]
        if (quote) {
            if (c === quote && src[i - 1] !== '\\') quote = null
            continue
        }
        if (c === "'" || c === '"') { quote = c; continue }
        if (c === '[') depth++
        else if (c === ']') { depth--; if (depth === 0) { end = i; break } }
    }
    const block = src.slice(start, end + 1)
    const rows: string[][] = []
    let row: string[] | null = null
    const re = /\[|\]|'([^']*)'|"([^"]*)"/g
    let m
    while ((m = re.exec(block))) {
        const tok = m[0]
        if (tok === '[') {
            row = []
        } else if (tok === ']') {
            if (row && row.length) rows.push(row)
            row = null
        } else {
            const s = m[1] ?? m[2] ?? ''
            if (row) row.push(s)
        }
    }
    return rows
}

const files: Record<string, [string, string?]> = {
    House: ['house/HouseBlueprint.ts', 'grid: TileCodeGrid'],
    Guildhall: ['guildhall/GuildhallBlueprint.ts', 'grid: TileCodeGrid'],
    Barracks: ['barracks/BarracksBlueprint.ts', 'grid: TileCodeGrid'],
    HunterHut: ['hunterHut/HunterHutBlueprint.ts', 'grid: TileCodeGrid'],
    FishingHut: ['fishingHut/FishingHutBlueprint.ts', 'grid: TileCodeGrid'],
    WoodCamp: ['woodCamp/WoodCampBlueprint.ts', 'grid: TileCodeGrid'],
    StoneMine: ['stoneMine/StoneMineBlueprint.ts', 'const grid: TileCodeGrid'],
    VegetableGarden: ['vegetableGarden/VegetableGardenBlueprint.ts', 'const grid: TileCodeGrid'],
    Tavern: ['tavern/TavernBlueprint.ts', 'const grid: TileCodeGrid'],
    MageTower: ['mageTower/MageTowerBlueprint.ts', 'const grid: TileCodeGrid'],
    ClockTower: ['clockTower/ClockTowerBlueprint.ts', 'const grid: TileCodeGrid'],
}
// override grids for those with const grid where marker "grid" finds const grid fine except strings in comments? use grid
for (const key of Object.keys(files)) {
    files[key] = [files[key]![0]]
}

const occupiedCodes = new Set(['=', '🧱', '!', '🛖', 'W', '🌊'])
const grids: Record<string, string[][]> = {}
for (const key of Object.keys(files)) {
    const [file] = files[key]!
    const g = extractGrid(file, key === 'StoneMine' || key === 'VegetableGarden' || key === 'Tavern' || key === 'MageTower' || key === 'ClockTower' ? 'const grid' : 'grid')
    grids[key] = g
    const xs: number[] = []
    const ys: number[] = []
    g.forEach((row, y) => row.forEach((c, x) => {
        if (occupiedCodes.has(c)) { xs.push(x); ys.push(y) }
    }))
    console.log(key, `${g[0]!.length}x${g.length}`, 'occ', xs.length, 'bbox', Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys))
}
grids['Stakewall'] = [['🧱']]
grids['StoneWall'] = [['🧱']]
grids['TimberGate'] = [['🧱', '🛖', '🧱']]
grids['StoneGate'] = [['🧱', '🛖', '🧱'], ['🧱', '🛖', '🧱']]

function rotateGrid<T>(grid: T[][], rotation = 0): T[][] {
    if (rotation === 0) return grid
    const rotated: T[][] = []
    for (let y = 0; y < grid[0]!.length; y++) {
        rotated.push([])
        for (let x = 0; x < grid.length; x++) rotated[y]!.push(grid[grid.length - 1 - x]![y]!)
    }
    return rotateGrid(rotated, rotation - 1)
}
function centerFor(xLen: number, yLen: number, rotation: number): Position {
    // applyTileGrid at rot0 uses floor(xLen/2),floor(yLen/2) and getPointPositionOnRotatedGridByCeterPoint
    // that helper for rotation 1 returns [ceil(xLength/2)-1, y]. Wait code passes xLength=rotated x length, point=[floor(xLen/2),floor(yLen/2)].
    const x = Math.floor(xLen / 2), y = Math.floor(yLen / 2)
    if (rotation === 1) return [Math.ceil(xLen / 2) - 1, y]
    if (rotation === 2) return [Math.ceil(xLen / 2) - 1, Math.ceil(yLen / 2) - 1]
    if (rotation === 3) return [x, Math.ceil(yLen / 2) - 1]
    return [x, y]
}
function footprint(type: string, position: Position, rotation: number): Position[] {
    const g = rotateGrid(grids[type]!, rotation)
    const [cx, cy] = centerFor(g[0]!.length, g.length, rotation)
    const out: Position[] = []
    g.forEach((row, y) => row.forEach((c, x) => {
        if (occupiedCodes.has(c)) out.push([position[0] + x - cx, position[1] + y - cy])
    }))
    return out
}

const spacing = 4
type Placed = { type: string; position: Position; rotation: number; footprint: Position[] }
const placed: Placed[] = []
const blocked = new Set<string>()
function addBlocked(p: Placed) {
    for (const [x, y] of p.footprint)
        for (let dy = -spacing; dy <= spacing; dy++)
            for (let dx = -spacing; dx <= spacing; dx++)
                blocked.add(`${x + dx},${y + dy}`)
}
function collides(fp: Position[]): boolean {
    for (const [x, y] of fp) if (blocked.has(`${x},${y}`)) return true
    return false
}
function findPlacement(origin: Position, type: string, minRadius: number, width = 300, height = 300): Position | undefined {
    const step = type === 'StoneMine' ? 1 : 2
    const maxRadius = 90
    for (let radius = minRadius; radius < maxRadius; radius += 2) {
        const candidates: { position: Position; distance: number }[] = []
        for (let y = Math.max(1, Math.floor(origin[1] - radius)); y < Math.min(height - 1, origin[1] + radius); y += step) {
            for (let x = Math.max(1, Math.floor(origin[0] - radius)); x < Math.min(width - 1, origin[0] + radius); x += step) {
                const distance = Math.hypot(x - origin[0], y - origin[1])
                if (distance < radius - 2 || distance > radius + 2) continue
                candidates.push({ position: [x, y], distance })
            }
        }
        candidates.sort((a, b) => a.distance - b.distance)
        for (const { position } of candidates) {
            for (let rotation = 0; rotation < 4; rotation++) {
                const fp = footprint(type, position, rotation)
                if (!collides(fp)) {
                    const pp = { type, position, rotation, footprint: fp }
                    placed.push(pp); addBlocked(pp)
                    return position
                }
            }
        }
    }
}
function place(type: string, count: number, origin: Position, minRadius: number) {
    for (let i = 0; i < count; i++) {
        const p = findPlacement(origin, type, minRadius)
        if (!p) { console.log('FAILED', type, i); return }
        if (i===0 || i===count-1) console.log('  placed', type, i, p)
    }
}
function simulate(origin: Position, label: string) {
    placed.length = 0
    // guildhall placed at origin rotation 0
    const gh = { type: 'Guildhall', position: origin, rotation: 0, footprint: footprint('Guildhall', origin, 0) }; placed.push(gh); addBlocked(gh)
    // goals level4 in BUILD_ORDER
    place('WoodCamp', 2, origin, 8)
    place('HunterHut', 5, origin, 8)
    place('FishingHut', 4, origin, 8)
    place('House', 25, origin, 34)
    place('VegetableGarden', 8, origin, 8)
    place('StoneMine', 4, origin, 8)
    place('Tavern', 1, origin, 8)
    place('ClockTower', 1, origin, 8)
    place('MageTower', 1, origin, 8)
    place('Barracks', 1, origin, 8)
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    for (const p of placed) for (const [x, y] of p.footprint) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x)
        minY = Math.min(minY, y); maxY = Math.max(maxY, y)
    }
    console.log(label, 'origin', origin, 'bounds rel', minX - origin[0], maxX - origin[0], minY - origin[1], maxY - origin[1], 'size', maxX - minX + 1, maxY - minY + 1)
    // farthest anchor distance and breakdown per type
    const byType: Record<string, { minX: number; maxX: number; minY: number; maxY: number; maxDist: number }> = {}
    for (const p of placed) {
        const b = byType[p.type] ?? (byType[p.type] = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, maxDist: 0 })
        b.maxDist = Math.max(b.maxDist, Math.hypot(p.position[0] - origin[0], p.position[1] - origin[1]))
        for (const [x, y] of p.footprint) {
            b.minX = Math.min(b.minX, x - origin[0]); b.maxX = Math.max(b.maxX, x - origin[0])
            b.minY = Math.min(b.minY, y - origin[1]); b.maxY = Math.max(b.maxY, y - origin[1])
        }
    }
    for (const [t, b] of Object.entries(byType)) console.log(' ', t, b.maxDist.toFixed(1), 'x', b.minX, b.maxX, 'y', b.minY, b.maxY)
}

simulate([150, 150], 'even center')
