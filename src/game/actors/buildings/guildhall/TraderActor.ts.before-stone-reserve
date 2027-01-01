import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { WalkableActor, type WalkableActorJSON } from '+game/core/WalkableActor'
import { type Game } from '+game/Game'
import { type Player } from '+game/player/types'
import { ActorType, type Path, type Position } from '+game/types'
import { isSamePosition } from '+helpers/math'

import { type GuildhallActor } from './GuildhallActor'

/** Maximum resource units a single trader can carry. */
export const TRADER_CAPACITY = 50

/** Untouchable settlement reserve. Traders may sell only resources above it. */
export const TRADE_RESERVE = 150

/** Gold paid per unit of each resource. */
export const TRADE_RATES = {
    vegetables: 10,
    meat: 5,
    fish: 15,
    stone: 50,
} as const

export type TraderState = 'travelingToHall' | 'trading' | 'leaving' | 'done'

const PATH_RETRY_TICKS = 2

/**
 * The eight map-edge positions used for trader spawns and returns.
 * Coordinates use the same order at every map size so blocked edges can
 * simply be skipped while probing a round trip.
 */
export function getTraderEdgePositions(width: number, height: number): Position[] {
    const bottom = height - 4
    const leftQuarter = Math.floor(width / 4)
    const rightQuarter = Math.floor((3 * width) / 4)
    const positions: Position[] = [
        [3, 3],
        [width - 4, 3],
        [3, bottom],
        [width - 4, bottom],
        [leftQuarter, 3],
        [rightQuarter, 3],
        [leftQuarter, bottom],
        [rightQuarter, bottom],
    ]

    const seen = new Set<string>()
    return positions.filter((position) => {
        const key = position.join(',')
        if (seen.has(key)) return false
        seen.add(key)
        return true
    })
}

function uniqueWalkablePositions(
    game: Game,
    positions: Position[],
): Position[] {
    const seen = new Set<string>()
    return positions.filter((position) => {
        const key = position.join(',')
        if (seen.has(key)) return false
        seen.add(key)
        return game.pf.canStandOnGround(position)
    })
}

/** Walkable delivery positions directly outside the Guildhall. */
export function getHallDeliveryPositions(
    game: Game,
    hall: GuildhallActor,
): Position[] {
    return uniqueWalkablePositions(game, hall.getDeliveryPositions())
}

/** Any walkable position next to the Guildhall walls. */
export function getHallWorkSpotPositions(
    game: Game,
    hall: GuildhallActor,
): Position[] {
    return uniqueWalkablePositions(
        game,
        game
            .getBuildingWorkSpots(hall.blueprint, hall.position, hall.rotation)
            .map(({ position }) => position),
    )
}

/** Walkable positions from which a trader can trade with the Guildhall. */
export function getHallApproachPositions(
    game: Game,
    hall: GuildhallActor,
): Position[] {
    return uniqueWalkablePositions(game, [
        ...hall.getDeliveryPositions(),
        ...game
            .getBuildingWorkSpots(hall.blueprint, hall.position, hall.rotation)
            .map(({ position }) => position),
    ])
}

export interface TraderRoute {
    target: Position
    path: Path
}

/**
 * Find the preferred route from a point to the Guildhall.
 * Delivery spots are tried before generic wall approaches so traders stop
 * outside the building instead of walking into interior work spots.
 */
export function findHallRoute(
    game: Game,
    hall: GuildhallActor,
    start: Position,
    preferred?: Position,
): TraderRoute | undefined {
    game.pf.update()

    const findTo = (positions: Position[]) => {
        if (!positions.length) return undefined
        return game.pf.findRoute(
            start,
            positions.map((position) => ({
                target: position,
                positions: [position],
            })),
            false,
        )
    }

    if (preferred && game.pf.canStandOnGround(preferred)) {
        const route = findTo([preferred])
        if (route) return route
    }

    return (
        findTo(getHallDeliveryPositions(game, hall)) ??
        findTo(getHallWorkSpotPositions(game, hall))
    )
}

export class TraderActor extends WalkableActor {
    public type = ActorType.Trader

    public state: TraderState = 'travelingToHall'

    /** Guildhall the trader is visiting. */
    public targetHall?: GuildhallActor

    /** Edge position the trader originally spawned at and returns to. */
    public spawnPosition: Position

    /** Edge position the trader walks to after trading before despawning. */
    public exitPosition?: Position

    /** Hall approach position selected for the current trip. */
    public hallApproach?: Position

    /** Resources carried by this trader, keyed by resource kind. */
    public carried: Record<string, number> = {
        meat: 0,
        fish: 0,
        vegetables: 0,
        stone: 0,
    }

    private targetHallId?: string
    private retryTicks = 0

    constructor(game: Game, player: Player, position: Position = [0, 0]) {
        super(game, player, position)
        this.spawnPosition = [position[0], position[1]]
        this.exitPosition = [position[0], position[1]]
    }

    public override tick(): void {
        super.tick()

        if (this.state === 'done') return

        if (this.state === 'travelingToHall') {
            this.handleTravelingToHall()
        } else if (this.state === 'leaving') {
            this.handleLeaving()
        }
    }

    private resolveTargetHall(): GuildhallActor | undefined {
        if (this.targetHall) {
            if (
                !this.targetHall.isDead() &&
                this.game.getActorById(this.targetHall.id) === this.targetHall
            ) {
                return this.targetHall
            }
            this.targetHall = undefined
        }

        if (!this.targetHallId) return undefined

        const hall = this.game.getActorById(this.targetHallId)
        if (hall?.type !== ActorType.Guildhall || hall.isDead()) return undefined

        this.targetHall = hall as GuildhallActor
        return this.targetHall
    }

    private arrivedAtHall(hall: GuildhallActor): boolean {
        if (
            this.hallApproach &&
            isSamePosition(this.position, this.hallApproach)
        ) {
            return true
        }

        return getHallApproachPositions(this.game, hall).some((position) =>
            isSamePosition(this.position, position),
        )
    }

    private handleTravelingToHall(): void {
        const hall = this.resolveTargetHall()
        if (!hall) {
            this.beginLeaving()
            return
        }

        if (this.hasPath()) {
            this.move()
            if (this.hasPath()) return
        }

        if (this.arrivedAtHall(hall)) {
            this.beginTrading(hall)
            return
        }

        if (this.retryTicks > 0) {
            this.retryTicks--
            return
        }

        const route = findHallRoute(
            this.game,
            hall,
            this.position,
            this.hallApproach,
        )
        if (!route) {
            this.retryTicks = PATH_RETRY_TICKS
            return
        }

        this.hallApproach = [route.target[0], route.target[1]]
        if (isSamePosition(this.position, route.target)) {
            this.beginTrading(hall)
            return
        }

        this.path = route.path
        if (!this.path.length) this.retryTicks = PATH_RETRY_TICKS
    }

    private beginLeaving(): void {
        this.state = 'leaving'
        this.cancelPath()
        this.exitPosition = [this.spawnPosition[0], this.spawnPosition[1]]
        this.retryTicks = 0
    }

    private beginTrading(hall: GuildhallActor): void {
        this.state = 'trading'
        this.targetHall = hall
        this.cancelPath()
        this.performTrade(hall)
    }

    private performTrade(hall: GuildhallActor): void {
        let remainingCapacity = TRADER_CAPACITY
        this.carried.meat = 0
        this.carried.vegetables = 0
        this.carried.fish = 0
        this.carried.stone = 0

        const fishHuts = this.game.actors.filter(
            (actor): actor is FishingHutActor =>
                actor instanceof FishingHutActor &&
                actor.player === hall.player &&
                !actor.isDead(),
        )

        const kinds = ['meat', 'vegetables', 'fish', 'stone'] as const

        for (const kind of kinds) {
            if (remainingCapacity <= 0) break

            const available =
                kind === 'meat'
                    ? Math.max(0, hall.meatStock - TRADE_RESERVE)
                    : kind === 'vegetables'
                      ? Math.max(0, hall.vegetableStock - TRADE_RESERVE)
                      : kind === 'fish'
                      ? Math.max(
                            0,
                            fishHuts.reduce((sum, hut) => sum + hut.fishStock, 0) -
                                TRADE_RESERVE,
                        )
                      : Math.max(0, hall.stoneStock - TRADE_RESERVE)

            const rate = TRADE_RATES[kind]
            const availableUnits = Number.isFinite(available)
                ? Math.max(0, Math.floor(available))
                : 0
            // Resources are purchased only in complete bundles:
            // 5 meat, 10 vegetables, or 15 fish for each 1 gold.
            const requested =
                Math.floor(Math.min(availableUnits, remainingCapacity) / rate) *
                rate
            if (requested <= 0) continue

            let withdrawn = 0

            if (kind === 'meat') {
                withdrawn = hall.withdrawMeat(requested)
            } else if (kind === 'vegetables') {
                withdrawn = hall.withdrawVegetables(requested)
            } else if (kind === 'fish') {
                let remaining = requested
                for (const hut of fishHuts) {
                    if (remaining <= 0) break
                    const amount = hut.withdrawFish(remaining)
                    withdrawn += amount
                    remaining -= amount
                }
            } else {
                withdrawn = hall.withdrawStone(requested)
            }

            this.carried[kind] = withdrawn
            remainingCapacity -= withdrawn
        }

        const gold =
            Math.floor((this.carried.meat ?? 0) / TRADE_RATES.meat) +
            Math.floor((this.carried.vegetables ?? 0) / TRADE_RATES.vegetables) +
            Math.floor((this.carried.fish ?? 0) / TRADE_RATES.fish) +
            Math.floor((this.carried.stone ?? 0) / TRADE_RATES.stone)

        if (gold > 0) hall.depositGold(Math.floor(gold))

        this.exitPosition = [this.spawnPosition[0], this.spawnPosition[1]]
        this.state = 'leaving'
        this.retryTicks = 0
    }

    private handleLeaving(): void {
        const exit = this.exitPosition ?? this.spawnPosition
        this.exitPosition = exit

        if (this.hasPath()) {
            this.move()
            if (this.hasPath()) return
        }

        if (isSamePosition(this.position, exit)) {
            this.finish()
            return
        }

        if (this.retryTicks > 0) {
            this.retryTicks--
            return
        }

        this.game.pf.update()
        const route = this.game.pf.findRoute(this.position, [
            { target: exit, positions: [exit] },
        ])
        if (!route) {
            this.retryTicks = PATH_RETRY_TICKS
            return
        }

        this.path = route.path
        if (!this.path.length) {
            if (isSamePosition(this.position, exit)) this.finish()
            else this.retryTicks = PATH_RETRY_TICKS
        }
    }

    private finish(): void {
        this.state = 'done'
        this.cancelPath()
        this.game.removeActor(this)
    }

    public override toJSON(): TraderActorJSON {
        return {
            ...super.toJSON(),
            spawnPosition: [...this.spawnPosition] as Position,
            exitPosition: this.exitPosition
                ? ([...this.exitPosition] as Position)
                : undefined,
            state: this.state,
            carried: { ...this.carried },
            hallApproach: this.hallApproach
                ? ([...this.hallApproach] as Position)
                : undefined,
            targetHallId: this.targetHall?.id ?? this.targetHallId,
        }
    }

    public override fromJSON(json: TraderActorJSON) {
        super.fromJSON(json)
        this.spawnPosition = json.spawnPosition
            ? ([...json.spawnPosition] as Position)
            : ([this.position[0], this.position[1]] as Position)
        this.exitPosition = json.exitPosition
            ? ([...json.exitPosition] as Position)
            : undefined
        this.state = json.state ?? 'travelingToHall'
        this.carried = {
            meat: json.carried?.meat ?? 0,
            vegetables: json.carried?.vegetables ?? 0,
            fish: json.carried?.fish ?? 0,
            stone: json.carried?.stone ?? 0,
        }
        this.hallApproach = json.hallApproach
            ? ([...json.hallApproach] as Position)
            : undefined
        this.targetHallId = json.targetHallId
        if (this.state === 'leaving' && !this.exitPosition) {
            this.exitPosition = [this.spawnPosition[0], this.spawnPosition[1]]
        }
    }
}

interface TraderActorJSON extends WalkableActorJSON {
    spawnPosition?: Position
    exitPosition?: Position
    state?: TraderState
    carried?: Record<string, number>
    hallApproach?: Position
    targetHallId?: string
}
