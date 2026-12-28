import { config } from '+config'
import { type Game } from '+game/Game'
import { REAL_MS_PER_GAME_MINUTE } from '+game/time'
import { ActorType, type ClockInfo } from '+game/types'

import {
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    DynamicDrawUsage,
    Mesh,
    MeshBasicMaterial,
} from 'three'

import { BasicRenderer } from './lib/BasicRenderer'

const DAY_MINUTES = 24 * 60
const DAYTIME_START_MINUTES = 6 * 60
const DAYTIME_END_MINUTES = 18 * 60

/** A flock check happens at every aligned two-hour mark of the day clock. */
export const BIRD_CHECK_INTERVAL_MINUTES = 120
export const BIRD_SPAWN_CHANCE = 0.4
export const BIRD_ALTITUDE_MIN_TILES = 15
export const BIRD_ALTITUDE_MAX_TILES = 25
export const BIRD_SPEED_TILES_PER_MINUTE = 18

const FLOCK_MIN_SIZE = 5
const FLOCK_MAX_SIZE = 8
const SPAWN_MARGIN_TILES = 4
const LANE_MARGIN_TILES = 4
const FORMATION_ROW_SPACING = 0.65
const FORMATION_SIDE_SPACING = 0.75
const FORMATION_JITTER = 0.12
const BIRD_NOSE_OFFSET_TILES = 0.34
const BIRD_WING_AMPLITUDE_TILES = 0.35
const BIRD_FLAP_SPEED = 10
const FLOCK_VERTICES_PER_BIRD = 12
const MAX_ALTITUDE_INSET = BIRD_WING_AMPLITUDE_TILES + 0.15
export const WARNING_FLOCK_BIRD_COUNT = 16
const WARNING_FLOCK_ANGULAR_SPEED = 0.55

const FLIGHT_DIRECTIONS = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
] as const

interface FlightDirection {
    x: number
    y: number
}

interface BirdUnit {
    forwardOffset: number
    lateralOffset: number
    altitudeTiles: number
    flapPhase: number
    /** Smoothed position used for rendering, in tile coordinates. */
    displayX: number
    displayY: number
    displayHeightTiles: number
}

interface BirdFlock {
    direction: FlightDirection
    perpendicular: FlightDirection
    centerX: number
    centerY: number
    birds: BirdUnit[]
    mesh: Mesh<BufferGeometry, MeshBasicMaterial>
    positionAttribute: BufferAttribute
}

interface WarningBird {
    angleOffset: number
    radius: number
    heightOffset: number
    flapPhase: number
    speedScale: number
}

interface WarningFlock {
    birds: WarningBird[]
    mesh: Mesh<BufferGeometry, MeshBasicMaterial>
    positionAttribute: BufferAttribute
}

const randomBetween = (min: number, max: number) => min + Math.random() * (max - min)

const normalizeMinutes = (minutes: number) =>
    ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES

const isDaytimeCheckpoint = (minutes: number) =>
    minutes >= DAYTIME_START_MINUTES && minutes < DAYTIME_END_MINUTES

export class BirdRenderer extends BasicRenderer {
    private readonly material = new MeshBasicMaterial({
        color: 0x24262b,
        side: DoubleSide,
    })
    private readonly flocks: BirdFlock[] = []
    private warningFlock?: WarningFlock
    private previousTimeOfDay: number

    constructor(private readonly game: Game) {
        super()
        this.previousTimeOfDay = normalizeMinutes(game.timeOfDay)
        this.game.emitter.on('tick', this.handleTick)
    }

    public get activeFlockCount() {
        return this.flocks.length
    }

    public get warningFlockActive() {
        return this.warningFlock !== undefined
    }

    public get warningBirdCount() {
        return this.warningFlock?.birds.length ?? 0
    }

    public override render({ deltaTime, elapsedTime }: ClockInfo) {
        this.syncWarningFlock()
        if (this.flocks.length) {
            const blend = deltaTime > 0 ? Math.min(1, deltaTime * 10) : 0
            for (const flock of this.flocks) {
                for (const bird of flock.birds) {
                    const target = this.birdPosition(flock, bird)
                    bird.displayX += (target.x - bird.displayX) * blend
                    bird.displayY += (target.y - bird.displayY) * blend
                    const targetHeight =
                        this.groundHeightAt(bird.displayX, bird.displayY) +
                        bird.altitudeTiles
                    bird.displayHeightTiles +=
                        (targetHeight - bird.displayHeightTiles) * blend
                }
                this.writeFlockGeometry(flock, elapsedTime)
            }
        }
        if (this.warningFlock) {
            this.writeWarningFlockGeometry(this.warningFlock, elapsedTime)
        }
    }

    public destroy() {
        this.game.emitter.off('tick', this.handleTick)
        this.removeWarningFlock()
        for (const flock of this.flocks) this.disposeFlockMesh(flock)
        this.flocks.length = 0
        this.material.dispose()
    }

    private readonly handleTick = () => {
        const currentTimeOfDay = normalizeMinutes(this.game.timeOfDay)
        const previousTimeOfDay = this.previousTimeOfDay
        this.previousTimeOfDay = currentTimeOfDay

        this.syncWarningFlock()
        this.advanceFlocks(this.game.deltaMs)
        this.removeFinishedFlocks()
        this.processSchedule(previousTimeOfDay, currentTimeOfDay)
    }

    private advanceFlocks(deltaMs: number) {
        if (!Number.isFinite(deltaMs) || deltaMs <= 0) return
        const gameMinutes = deltaMs / REAL_MS_PER_GAME_MINUTE
        const distance = gameMinutes * BIRD_SPEED_TILES_PER_MINUTE
        for (const flock of this.flocks) {
            flock.centerX += flock.direction.x * distance
            flock.centerY += flock.direction.y * distance
        }
    }

    private processSchedule(previousTimeOfDay: number, currentTimeOfDay: number) {
        let elapsed = currentTimeOfDay - previousTimeOfDay
        if (elapsed < -DAY_MINUTES / 2) elapsed += DAY_MINUTES
        else if (elapsed > DAY_MINUTES / 2) elapsed -= DAY_MINUTES
        if (elapsed <= 0) return

        const end = previousTimeOfDay + elapsed
        let checkpoint =
            (Math.floor(previousTimeOfDay / BIRD_CHECK_INTERVAL_MINUTES) + 1) *
            BIRD_CHECK_INTERVAL_MINUTES
        while (checkpoint <= end + 1e-9) {
            const clock = normalizeMinutes(checkpoint)
            if (isDaytimeCheckpoint(clock) && Math.random() < BIRD_SPAWN_CHANCE) {
                this.spawnFlock()
            }
            checkpoint += BIRD_CHECK_INTERVAL_MINUTES
        }
    }

    public spawnFlockForTesting() {
        this.spawnFlock()
    }

    private spawnFlock() {
        const [mapWidth, mapHeight] = this.game.world.getSize()
        const direction =
            FLIGHT_DIRECTIONS[Math.floor(Math.random() * FLIGHT_DIRECTIONS.length)]!
        const perpendicular = { x: -direction.y, y: direction.x }
        const birdCount =
            FLOCK_MIN_SIZE +
            Math.floor(Math.random() * (FLOCK_MAX_SIZE - FLOCK_MIN_SIZE + 1))

        let centerX: number
        let centerY: number
        if (direction.x > 0) {
            centerX = -SPAWN_MARGIN_TILES
            centerY = this.randomLane(mapHeight)
        } else if (direction.x < 0) {
            centerX = mapWidth + SPAWN_MARGIN_TILES
            centerY = this.randomLane(mapHeight)
        } else if (direction.y > 0) {
            centerX = this.randomLane(mapWidth)
            centerY = -SPAWN_MARGIN_TILES
        } else {
            centerX = this.randomLane(mapWidth)
            centerY = mapHeight + SPAWN_MARGIN_TILES
        }

        const birds: BirdUnit[] = []
        for (let index = 0; index < birdCount; index++) {
            let forwardOffset = 0
            let lateralOffset = 0
            if (index > 0) {
                const row = Math.ceil(index / 2)
                const side = index % 2 === 0 ? -1 : 1
                forwardOffset = -row * FORMATION_ROW_SPACING
                lateralOffset =
                    side * row * FORMATION_SIDE_SPACING +
                    randomBetween(-FORMATION_JITTER, FORMATION_JITTER)
            }
            const altitudeTiles = randomBetween(
                BIRD_ALTITUDE_MIN_TILES + MAX_ALTITUDE_INSET,
                BIRD_ALTITUDE_MAX_TILES - MAX_ALTITUDE_INSET,
            )
            birds.push({
                forwardOffset,
                lateralOffset,
                altitudeTiles,
                flapPhase: Math.random() * Math.PI * 2,
                displayX: 0,
                displayY: 0,
                displayHeightTiles: 0,
            })
        }

        const geometry = new BufferGeometry()
        const positions = new Float32Array(birds.length * FLOCK_VERTICES_PER_BIRD * 3)
        const positionAttribute = new BufferAttribute(positions, 3)
        positionAttribute.setUsage(DynamicDrawUsage)
        geometry.setAttribute('position', positionAttribute)
        const mesh = new Mesh(geometry, this.material)
        mesh.frustumCulled = false
        mesh.renderOrder = 1

        const flock: BirdFlock = {
            direction,
            perpendicular,
            centerX,
            centerY,
            birds,
            mesh,
            positionAttribute,
        }
        for (const bird of birds) {
            const position = this.birdPosition(flock, bird)
            bird.displayX = position.x
            bird.displayY = position.y
            bird.displayHeightTiles =
                this.groundHeightAt(position.x, position.y) + bird.altitudeTiles
        }
        this.writeFlockGeometry(flock, 0)
        this.group.add(mesh)
        this.flocks.push(flock)
    }

    private randomLane(mapSizeTiles: number) {
        const margin = Math.min(LANE_MARGIN_TILES, mapSizeTiles / 2)
        if (margin >= mapSizeTiles / 2) return mapSizeTiles / 2
        return randomBetween(margin, mapSizeTiles - margin)
    }

    private birdPosition(flock: BirdFlock, bird: BirdUnit) {
        return {
            x:
                flock.centerX +
                flock.direction.x * bird.forwardOffset +
                flock.perpendicular.x * bird.lateralOffset,
            y:
                flock.centerY +
                flock.direction.y * bird.forwardOffset +
                flock.perpendicular.y * bird.lateralOffset,
        }
    }

    private groundHeightAt(x: number, y: number) {
        const [mapWidth, mapHeight] = this.game.world.getSize()
        if (mapWidth === 0 || mapHeight === 0) return 0
        const tileX = Math.max(0, Math.min(mapWidth - 1, Math.floor(x)))
        const tileY = Math.max(0, Math.min(mapHeight - 1, Math.floor(y)))
        return this.game.world.tiles[tileY]?.[tileX]?.height ?? 0
    }

    private writeFlockGeometry(flock: BirdFlock, elapsedTime: number) {
        const positions = flock.positionAttribute.array as Float32Array
        const tileSize = config.renderer.tileSize
        const { direction, perpendicular } = flock
        let cursor = 0

        const writeVertex = (
            bird: BirdUnit,
            forward: number,
            lateral: number,
            vertical: number,
        ) => {
            const x = bird.displayX + direction.x * forward + perpendicular.x * lateral
            const z = bird.displayY + direction.y * forward + perpendicular.y * lateral
            positions[cursor++] = x * tileSize
            positions[cursor++] = (bird.displayHeightTiles + vertical) * tileSize
            positions[cursor++] = z * tileSize
        }

        const writeTriangle = (
            bird: BirdUnit,
            points: readonly [number, number, number][],
        ) => {
            for (const [forward, lateral, vertical] of points) {
                writeVertex(bird, forward, lateral, vertical)
            }
        }

        for (const bird of flock.birds) {
            const flap =
                Math.sin(elapsedTime * BIRD_FLAP_SPEED + bird.flapPhase) *
                BIRD_WING_AMPLITUDE_TILES

            // Body diamond, split into two triangles.
            writeTriangle(bird, [
                [0.34, 0, 0],
                [0.02, 0.11, 0],
                [-0.26, 0, 0],
            ])
            writeTriangle(bird, [
                [0.34, 0, 0],
                [0.02, -0.11, 0],
                [-0.26, 0, 0],
            ])

            for (const side of [-1, 1] as const) {
                writeTriangle(bird, [
                    [0.12, side * 0.08, 0],
                    [-0.16, side * 0.08, 0],
                    [-0.14, side * 0.85, flap],
                ])
            }
        }

        flock.positionAttribute.needsUpdate = true
    }

    private removeFinishedFlocks() {
        const [mapWidth, mapHeight] = this.game.world.getSize()
        for (let index = this.flocks.length - 1; index >= 0; index--) {
            const flock = this.flocks[index]!
            const finished = flock.birds.every((bird) => {
                const { x, y } = this.birdPosition(flock, bird)
                const { x: dx, y: dy } = flock.direction
                if (dx > 0) return x + BIRD_NOSE_OFFSET_TILES > mapWidth
                if (dx < 0) return x - BIRD_NOSE_OFFSET_TILES < 0
                if (dy > 0) return y + BIRD_NOSE_OFFSET_TILES > mapHeight
                return y - BIRD_NOSE_OFFSET_TILES < 0
            })
            if (!finished) continue
            this.disposeFlockMesh(flock)
            this.flocks.splice(index, 1)
        }
    }

    private disposeFlockMesh(flock: BirdFlock) {
        flock.mesh.removeFromParent()
        flock.mesh.geometry.dispose()
    }

    private syncWarningFlock() {
        const active = this.game.invasionState?.phase === 'warning'
        if (!active) {
            this.removeWarningFlock()
            return
        }
        if (this.warningFlock) return

        const birds: WarningBird[] = Array.from(
            { length: WARNING_FLOCK_BIRD_COUNT },
            (_, index) => ({
                angleOffset:
                    (index / WARNING_FLOCK_BIRD_COUNT) * Math.PI * 2 +
                    Math.sin(index * 1.7) * 0.22,
                radius:
                    4.2 +
                    (index % 5) * 1.15 +
                    Math.sin(index * 2.3) * 0.35,
                heightOffset: 6.5 + (index % 4) * 0.8,
                flapPhase: index * 1.31,
                speedScale: 0.8 + (index % 3) * 0.12,
            }),
        )
        const geometry = new BufferGeometry()
        const positions = new Float32Array(
            birds.length * FLOCK_VERTICES_PER_BIRD * 3,
        )
        const positionAttribute = new BufferAttribute(positions, 3)
        positionAttribute.setUsage(DynamicDrawUsage)
        geometry.setAttribute('position', positionAttribute)
        const mesh = new Mesh(geometry, this.material)
        mesh.frustumCulled = false
        mesh.renderOrder = 1
        this.warningFlock = { birds, mesh, positionAttribute }
        this.group.add(mesh)
        this.writeWarningFlockGeometry(this.warningFlock, 0)
    }

    private removeWarningFlock() {
        if (!this.warningFlock) return
        this.warningFlock.mesh.removeFromParent()
        this.warningFlock.mesh.geometry.dispose()
        this.warningFlock = undefined
    }

    private writeWarningFlockGeometry(flock: WarningFlock, elapsedTime: number) {
        const [mapWidth, mapHeight] = this.game.world.getSize()
        const hall = this.game.actors?.find(
            (actor) =>
                actor.type === ActorType.Guildhall && !actor.isDead(),
        )
        const centerX = hall ? hall.position[0] : mapWidth / 2
        const centerY = hall ? hall.position[1] : mapHeight / 2
        const positions = flock.positionAttribute.array as Float32Array
        const tileSize = config.renderer.tileSize
        let cursor = 0

        for (const bird of flock.birds) {
            const angle =
                elapsedTime * WARNING_FLOCK_ANGULAR_SPEED * bird.speedScale +
                bird.angleOffset
            const wobble = Math.sin(elapsedTime * 0.4 + bird.flapPhase) * 0.8
            const radius = bird.radius + wobble
            const x = centerX + Math.cos(angle) * radius
            const y = centerY + Math.sin(angle) * radius * 0.72
            const forwardX = -Math.sin(angle)
            const forwardY = Math.cos(angle) * 0.72
            const length = Math.hypot(forwardX, forwardY) || 1
            const directionX = forwardX / length
            const directionY = forwardY / length
            const perpendicularX = -directionY
            const perpendicularY = directionX
            const ground = this.groundHeightAt(x, y)
            const flap =
                Math.sin(elapsedTime * BIRD_FLAP_SPEED + bird.flapPhase) *
                BIRD_WING_AMPLITUDE_TILES

            const writeVertex = (
                forward: number,
                lateral: number,
                vertical: number,
            ) => {
                const worldX =
                    x + directionX * forward + perpendicularX * lateral
                const worldY =
                    y + directionY * forward + perpendicularY * lateral
                positions[cursor++] = worldX * tileSize
                positions[cursor++] = (ground + bird.heightOffset + vertical) * tileSize
                positions[cursor++] = worldY * tileSize
            }
            const writeTriangle = (
                points: readonly [number, number, number][],
            ) => {
                for (const [forward, lateral, vertical] of points) {
                    writeVertex(forward, lateral, vertical)
                }
            }

            writeTriangle([
                [0.34, 0, 0],
                [0.02, 0.11, 0],
                [-0.26, 0, 0],
            ])
            writeTriangle([
                [0.34, 0, 0],
                [0.02, -0.11, 0],
                [-0.26, 0, 0],
            ])
            for (const side of [-1, 1] as const) {
                writeTriangle([
                    [0.12, side * 0.08, 0],
                    [-0.16, side * 0.08, 0],
                    [-0.14, side * 0.85, flap],
                ])
            }
        }

        flock.positionAttribute.needsUpdate = true
    }
}
