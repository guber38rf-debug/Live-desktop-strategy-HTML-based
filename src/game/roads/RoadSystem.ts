import { ActorType, type Position } from '+game/types'
import { type Tile } from '+game/world/Tile'
import { TileType } from '+game/world/types'
import { type World } from '+game/world/World'

export const ROAD_GRID_SCALE = 2
export const ROAD_TRAFFIC_UPDATE_MS = 4000

const TRACK_RADIUS = 1.2
const TRACK_RADIUS_SQ = TRACK_RADIUS * TRACK_RADIUS
const TRACK_SIGMA = 0.5
const TRACK_SIGMA_SQ = TRACK_SIGMA * TRACK_SIGMA
// Matches the trader cart wheel spacing (about 1.1 tiles between wheels).
const CART_TRACK_OFFSET = 0.55
const CART_TRACK_RADIUS = 0.68
const CART_TRACK_RADIUS_SQ = CART_TRACK_RADIUS * CART_TRACK_RADIUS
const CART_TRACK_SIGMA = 0.22
const CART_TRACK_SIGMA_SQ = CART_TRACK_SIGMA * CART_TRACK_SIGMA
const FOOT_GROWTH = 0.035
const CART_GROWTH = 0.12
const ROAD_FADE_HALF_LIFE_UPDATES = 180
const FADE_PER_UPDATE = Math.pow(0.5, 1 / ROAD_FADE_HALF_LIFE_UPDATES)
const MIN_WEAR = 0.002
const MIN_CART = 0.002

export interface RoadSystemJSON {
    version: 1
    scale: number
    width: number
    height: number
    /** Flat triplets: [cellIndex, wearByte, cartByte]. */
    cells: number[]
}

interface TrafficWeights {
    foot: number
    cart: number
}

function trafficFor(actorType: ActorType): TrafficWeights {
    if (actorType === ActorType.Trader) return { foot: 4, cart: 1.4 }
    if (actorType === ActorType.Human || actorType === ActorType.Hero)
        return { foot: 1, cart: 0 }
    // Other walkers leave faint traces without dominating settlement roads.
    return { foot: 0.5, cart: 0 }
}

function isEligibleTile(tile: Tile | undefined): boolean {
    if (!tile || !tile.canWalk || tile.buildingId) return false
    switch (tile.type) {
        case TileType.Water:
        case TileType.Wall:
        case TileType.Inside:
        case TileType.Step:
        case TileType.Rock:
            return false
        default:
            return true
    }
}

function distanceToSegmentSquared(
    x: number,
    y: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
) {
    const dx = bx - ax
    const dy = by - ay
    const lengthSq = dx * dx + dy * dy
    if (lengthSq === 0) return (x - ax) * (x - ax) + (y - ay) * (y - ay)
    let t = ((x - ax) * dx + (y - ay) * dy) / lengthSq
    if (t < 0) t = 0
    else if (t > 1) t = 1
    const px = ax + dx * t
    const py = ay + dy * t
    return (x - px) * (x - px) + (y - py) * (y - py)
}

/**
 * Shared spatial grid of foot and cart traffic. Movement steps add soft
 * capsules to a pending buffer; periodic updates fold them into a slowly
 * growing/fading road field. Rendering samples the field as a data texture,
 * so no actors, geometry rebuilds, or extra draw calls are introduced.
 */
export class RoadSystem {
    public readonly scale = ROAD_GRID_SCALE
    public readonly tileWidth: number
    public readonly tileHeight: number
    public readonly gridWidth: number
    public readonly gridHeight: number
    public readonly seed: number

    /** Raw road wear and cart wear fields, sampled by tests and tooling. */
    public readonly wear: Float32Array
    public readonly cart: Float32Array
    /** RGBA bytes mirrored into the terrain shader texture. */
    public readonly textureData: Uint8Array
    public textureRevision = 0

    private readonly pendingTraffic: Float32Array
    private readonly pendingCart: Float32Array
    private readonly activeCells = new Set<number>()
    private readonly pendingCells = new Set<number>()
    private readonly eligibleTiles: Uint8Array
    private readonly changedTiles = new Set<number>()
    private readonly untrackTiles: () => void
    private readonly unsubscribeWorld: () => void
    private accumulatorMs = 0

    constructor(private readonly world: World) {
        const [width, height] = world.getSize()
        this.tileWidth = width
        this.tileHeight = height
        this.gridWidth = width * this.scale
        this.gridHeight = height * this.scale
        this.seed = world.seed ?? 0

        const cells = this.gridWidth * this.gridHeight
        this.wear = new Float32Array(cells)
        this.cart = new Float32Array(cells)
        this.pendingTraffic = new Float32Array(cells)
        this.pendingCart = new Float32Array(cells)
        this.textureData = new Uint8Array(cells * 4)
        for (let i = 3; i < this.textureData.length; i += 4)
            this.textureData[i] = 255

        this.eligibleTiles = new Uint8Array(width * height)
        this.refreshEligibility()

        this.untrackTiles = world.trackTileChanges(this.changedTiles)
        this.unsubscribeWorld = world.emitter.on(
            'tailUpdate',
            this.handleWorldUpdate,
        )
    }

    public trackMove(actorType: ActorType, from: Position, to: Position) {
        if (from[0] === to[0] && from[1] === to[1]) return
        this.syncTileChanges()
        const fromTile = this.world.hasTile(from)
        const toTile = this.world.hasTile(to)
        if (!isEligibleTile(fromTile) || !isEligibleTile(toTile)) return

        const { foot, cart } = trafficFor(actorType)
        if (foot > 0) this.stampFoot(from, to, foot)
        if (cart > 0) this.stampCart(from, to, cart)
    }

    public tick(deltaMs: number) {
        if (!Number.isFinite(deltaMs) || deltaMs <= 0) return
        this.accumulatorMs += deltaMs
        while (this.accumulatorMs >= ROAD_TRAFFIC_UPDATE_MS) {
            this.accumulatorMs -= ROAD_TRAFFIC_UPDATE_MS
            this.update()
        }
    }

    public update() {
        this.syncTileChanges()
        let changed = false
        const fadedToZero: number[] = []
        for (const index of this.activeCells) {
            const previousWear = this.wear[index]!
            const previousCart = this.cart[index]!
            let wear = previousWear * FADE_PER_UPDATE
            let cart = previousCart * FADE_PER_UPDATE
            if (wear < MIN_WEAR) wear = 0
            if (cart < MIN_CART) cart = 0
            if (wear !== previousWear || cart !== previousCart) {
                this.wear[index] = wear
                this.cart[index] = cart
                this.writeTexel(index)
                changed = true
            }
            if (wear === 0 && cart === 0) fadedToZero.push(index)
        }

        if (this.pendingCells.size) {
            for (const index of this.pendingCells) {
                const traffic = this.pendingTraffic[index]!
                const cartTraffic = this.pendingCart[index]!
                this.pendingTraffic[index] = 0
                this.pendingCart[index] = 0

                let wear = this.wear[index]! + traffic * FOOT_GROWTH
                let cart = this.cart[index]! + cartTraffic * CART_GROWTH
                if (wear > 1) wear = 1
                if (cart > 1) cart = 1
                if (wear < MIN_WEAR) wear = 0
                if (cart < MIN_CART) cart = 0
                if (wear === 0 && cart === 0) continue

                this.wear[index] = wear
                this.cart[index] = cart
                this.activeCells.add(index)
                this.writeTexel(index)
                changed = true
            }
            this.pendingCells.clear()
        }

        for (const index of fadedToZero) {
            if (this.wear[index] === 0 && this.cart[index] === 0)
                this.activeCells.delete(index)
        }
        if (changed) this.textureRevision++
    }

    /** Bilinear wear at a tile position, matching the shader sampling. */
    public getWear(x: number, y: number) {
        this.syncTileChanges()
        return this.sampleField(this.wear, x, y)
    }

    /** Bilinear cart wear at a tile position. */
    public getCart(x: number, y: number) {
        this.syncTileChanges()
        return this.sampleField(this.cart, x, y)
    }

    /** Combined strength used by the shader to widen cart routes. */
    public getRoadStrength(x: number, y: number) {
        const wear = this.getWear(x, y)
        const cart = this.getCart(x, y)
        return Math.min(1, wear * (1 + cart * 0.5))
    }

    public toJSON(): RoadSystemJSON | undefined {
        this.syncTileChanges()
        const cells: number[] = []
        for (const index of this.activeCells) {
            const wear = Math.round(this.wear[index]! * 255)
            const cart = Math.round(this.cart[index]! * 255)
            if (wear > 0 || cart > 0) cells.push(index, wear, cart)
        }
        if (!cells.length) return undefined
        return {
            version: 1,
            scale: this.scale,
            width: this.tileWidth,
            height: this.tileHeight,
            cells,
        }
    }

    public fromJSON(json?: RoadSystemJSON) {
        this.reset()
        if (
            !json ||
            json.version !== 1 ||
            json.scale !== this.scale ||
            json.width !== this.tileWidth ||
            json.height !== this.tileHeight ||
            !Array.isArray(json.cells)
        ) {
            this.textureRevision++
            return
        }
        // Buildings from older saves can add their owner ids after world load.
        this.refreshEligibility()
        for (let i = 0; i + 2 < json.cells.length; i += 3) {
            const index = json.cells[i]!
            const wearByte = json.cells[i + 1]!
            const cartByte = json.cells[i + 2]!
            if (
                !Number.isInteger(index) ||
                index < 0 ||
                index >= this.wear.length
            )
                continue
            const sx = index % this.gridWidth
            const sy = Math.floor(index / this.gridWidth)
            const tileX = Math.floor(sx / this.scale)
            const tileY = Math.floor(sy / this.scale)
            if (!this.eligibleTiles[tileY * this.tileWidth + tileX]) continue
            const wear = Math.max(0, Math.min(255, wearByte || 0)) / 255
            const cart = Math.max(0, Math.min(255, cartByte || 0)) / 255
            if (wear === 0 && cart === 0) continue
            this.wear[index] = wear
            this.cart[index] = cart
            this.activeCells.add(index)
            this.writeTexel(index)
        }
        this.textureRevision++
    }

    private reset() {
        this.wear.fill(0)
        this.cart.fill(0)
        this.pendingTraffic.fill(0)
        this.pendingCart.fill(0)
        this.activeCells.clear()
        this.pendingCells.clear()
        this.textureData.fill(0)
        for (let i = 3; i < this.textureData.length; i += 4)
            this.textureData[i] = 255
        this.accumulatorMs = 0
    }

    private stampFoot(from: Position, to: Position, weight: number) {
        const [fx, fy] = from
        const [tx, ty] = to
        const dx = tx - fx
        const dy = ty - fy
        const lengthSq = dx * dx + dy * dy
        if (lengthSq === 0) return

        const { scale, gridWidth, gridHeight, tileWidth } = this
        const sx0 = Math.max(
            0,
            Math.floor((Math.min(fx, tx) - TRACK_RADIUS + 0.5) * scale - 0.5),
        )
        const sx1 = Math.min(
            gridWidth - 1,
            Math.ceil((Math.max(fx, tx) + TRACK_RADIUS + 0.5) * scale - 0.5),
        )
        const sy0 = Math.max(
            0,
            Math.floor((Math.min(fy, ty) - TRACK_RADIUS + 0.5) * scale - 0.5),
        )
        const sy1 = Math.min(
            gridHeight - 1,
            Math.ceil((Math.max(fy, ty) + TRACK_RADIUS + 0.5) * scale - 0.5),
        )

        for (let sy = sy0; sy <= sy1; sy++) {
            const cy = -0.5 + (sy + 0.5) / scale
            const tileY = Math.floor(sy / scale)
            const rowBase = sy * gridWidth
            for (let sx = sx0; sx <= sx1; sx++) {
                if (
                    !this.eligibleTiles[
                        tileY * tileWidth + Math.floor(sx / scale)
                    ]
                )
                    continue
                const cx = -0.5 + (sx + 0.5) / scale
                const t = ((cx - fx) * dx + (cy - fy) * dy) / lengthSq
                const clamped = t < 0 ? 0 : t > 1 ? 1 : t
                const ex = cx - (fx + dx * clamped)
                const ey = cy - (fy + dy * clamped)
                const distanceSq = ex * ex + ey * ey
                if (distanceSq > TRACK_RADIUS_SQ) continue
                const value =
                    weight * Math.exp(-distanceSq / TRACK_SIGMA_SQ)
                if (value < 0.0015) continue
                const index = rowBase + sx
                this.pendingTraffic[index]! += value
                this.pendingCells.add(index)
            }
        }
    }

    private stampCart(from: Position, to: Position, weight: number) {
        const [fx, fy] = from
        const [tx, ty] = to
        const dx = tx - fx
        const dy = ty - fy
        const length = Math.hypot(dx, dy)
        if (length === 0) return
        const nx = (-dy / length) * CART_TRACK_OFFSET
        const ny = (dx / length) * CART_TRACK_OFFSET
        const ax = fx + nx
        const ay = fy + ny
        const bx = fx - nx
        const by = fy - ny
        const east = tx + nx
        const south = ty + ny
        const west = tx - nx
        const north = ty - ny

        const margin = CART_TRACK_OFFSET + CART_TRACK_RADIUS
        const { scale, gridWidth, gridHeight, tileWidth } = this
        const sx0 = Math.max(
            0,
            Math.floor((Math.min(fx, tx) - margin + 0.5) * scale - 0.5),
        )
        const sx1 = Math.min(
            gridWidth - 1,
            Math.ceil((Math.max(fx, tx) + margin + 0.5) * scale - 0.5),
        )
        const sy0 = Math.max(
            0,
            Math.floor((Math.min(fy, ty) - margin + 0.5) * scale - 0.5),
        )
        const sy1 = Math.min(
            gridHeight - 1,
            Math.ceil((Math.max(fy, ty) + margin + 0.5) * scale - 0.5),
        )

        for (let sy = sy0; sy <= sy1; sy++) {
            const cy = -0.5 + (sy + 0.5) / scale
            const tileY = Math.floor(sy / scale)
            const rowBase = sy * gridWidth
            for (let sx = sx0; sx <= sx1; sx++) {
                if (
                    !this.eligibleTiles[
                        tileY * tileWidth + Math.floor(sx / scale)
                    ]
                )
                    continue
                const cx = -0.5 + (sx + 0.5) / scale
                const da = distanceToSegmentSquared(
                    cx,
                    cy,
                    ax,
                    ay,
                    east,
                    south,
                )
                const db = distanceToSegmentSquared(
                    cx,
                    cy,
                    bx,
                    by,
                    west,
                    north,
                )
                let value = 0
                if (da <= CART_TRACK_RADIUS_SQ)
                    value +=
                        weight * Math.exp(-da / CART_TRACK_SIGMA_SQ)
                if (db <= CART_TRACK_RADIUS_SQ)
                    value +=
                        weight * Math.exp(-db / CART_TRACK_SIGMA_SQ)
                if (value < 0.001) continue
                const index = rowBase + sx
                this.pendingCart[index]! += value
                this.pendingCells.add(index)
            }
        }
    }

    private sampleField(
        field: Float32Array,
        x: number,
        y: number,
    ) {
        const { scale, gridWidth, gridHeight } = this
        const gx = Math.max(
            0,
            Math.min(gridWidth - 1, (x + 0.5) * scale - 0.5),
        )
        const gy = Math.max(
            0,
            Math.min(gridHeight - 1, (y + 0.5) * scale - 0.5),
        )
        const x0 = Math.floor(gx)
        const y0 = Math.floor(gy)
        const x1 = Math.min(gridWidth - 1, x0 + 1)
        const y1 = Math.min(gridHeight - 1, y0 + 1)
        const fx = gx - x0
        const fy = gy - y0
        const top =
            field[y0 * gridWidth + x0]! * (1 - fx) +
            field[y0 * gridWidth + x1]! * fx
        const bottom =
            field[y1 * gridWidth + x0]! * (1 - fx) +
            field[y1 * gridWidth + x1]! * fx
        return top * (1 - fy) + bottom * fy
    }

    private writeTexel(index: number) {
        const offset = index * 4
        this.textureData[offset] = Math.round(this.wear[index]! * 255)
        this.textureData[offset + 1] = Math.round(this.cart[index]! * 255)
        this.textureData[offset + 2] = 0
        this.textureData[offset + 3] = 255
    }

    private clearCell(index: number) {
        if (
            this.pendingTraffic[index]! === 0 &&
            this.pendingCart[index]! === 0 &&
            this.wear[index]! === 0 &&
            this.cart[index]! === 0 &&
            this.textureData[index * 4] === 0 &&
            this.textureData[index * 4 + 1] === 0
        )
            return false
        this.pendingTraffic[index] = 0
        this.pendingCart[index] = 0
        this.pendingCells.delete(index)
        this.wear[index] = 0
        this.cart[index] = 0
        this.activeCells.delete(index)
        this.writeTexel(index)
        return true
    }

    private handleWorldUpdate = () => {
        this.syncTileChanges()
    }

    private syncTileChanges() {
        if (!this.changedTiles.size) return
        let changed = false
        for (const tileIndex of this.changedTiles) {
            const x = tileIndex % this.tileWidth
            const y = Math.floor(tileIndex / this.tileWidth)
            if (x < 0 || y < 0 || x >= this.tileWidth || y >= this.tileHeight)
                continue
            const tile = this.world.hasTile([x, y])
            const eligible = isEligibleTile(tile)
            this.eligibleTiles[tileIndex] = eligible ? 1 : 0
            if (eligible) continue
            for (let sy = y * this.scale; sy < (y + 1) * this.scale; sy++) {
                for (let sx = x * this.scale; sx < (x + 1) * this.scale; sx++) {
                    changed =
                        this.clearCell(sy * this.gridWidth + sx) || changed
                }
            }
        }
        this.changedTiles.clear()
        if (changed) this.textureRevision++
    }

    private refreshEligibility() {
        for (let y = 0; y < this.tileHeight; y++) {
            for (let x = 0; x < this.tileWidth; x++) {
                this.eligibleTiles[y * this.tileWidth + x] = isEligibleTile(
                    this.world.tiles[y]?.[x],
                )
                    ? 1
                    : 0
            }
        }
    }
}
