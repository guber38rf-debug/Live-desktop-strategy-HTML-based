import { WalkableActor } from '+game/core/WalkableActor'
import { type GuildhallActor } from './GuildhallActor'
import { ActorType, type Position } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

/** Maximum resource units a single trader can carry. */
export const TRADER_CAPACITY = 40

/** Exchange rates: units of resource per 1 gold. */
export const TRADE_RATES = {
    vegetables: 10,
    meat: 5,
    fish: 15,
} as const

export type TraderState = 'travelingToHall' | 'trading' | 'leaving' | 'done'

export class TraderActor extends WalkableActor {
    public type = ActorType.Trader

    public state: TraderState = 'travelingToHall'

    /** Guildhall the trader is visiting. */
    public targetHall?: GuildhallActor

    /** Edge position the trader walks to after trading before despawning. */
    public exitPosition?: Position

    /** Resources carried by this trader, keyed by resource kind. */
    public carried: Record<string, number> = {
        meat: 0,
        fish: 0,
        vegetables: 0,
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

    private handleTravelingToHall(): void {
        this.move()
        if (this.hasPath() || this.isFindingPath) return

        const hall = this.targetHall
        if (!hall) {
            this.state = 'done'
            this.game.removeActor(this)
            return
        }

        const dist = distanceBetweenPoints(this.position, hall.position)
        if (dist <= 6) {
            this.beginTrading(hall)
        } else {
            void this.game.pf
                .findMovementPath(
                    this.standingPosition,
                    { x: hall.position[0], y: hall.position[1] },
                )
                .then((path) => {
                    if (path) this.path = path
                })
        }
    }

    private beginTrading(hall: GuildhallActor): void {
        this.state = 'trading'
        this.targetHall = hall
        this.path = []
        this.performTrade(hall)
    }

    private performTrade(hall: GuildhallActor): void {
        let remainingCapacity = TRADER_CAPACITY

        const kinds: (keyof typeof this.carried)[] = ['meat', 'vegetables', 'fish']
        for (const kind of kinds) {
            if (remainingCapacity <= 0) break
            const available =
                kind === 'meat'
                    ? hall.meatStock
                    : kind === 'vegetables'
                      ? hall.vegetableStock
                      : 0
            const take = Math.min(Math.floor(available), remainingCapacity)
            if (take <= 0) continue

            this.carried[kind] = take
            remainingCapacity -= take

            if (kind === 'meat') hall.withdrawMeat(take)
            else if (kind === 'vegetables') hall.withdrawVegetables(take)
        }

        const gold =
            Math.floor((this.carried.meat ?? 0) / TRADE_RATES.meat) +
            Math.floor((this.carried.vegetables ?? 0) / TRADE_RATES.vegetables) +
            Math.floor((this.carried.fish ?? 0) / TRADE_RATES.fish)

        if (gold > 0) hall.depositGold(gold)

        this.exitPosition = this.pickExitPosition()
        this.state = 'leaving'
    }

    private pickExitPosition(): Position | undefined {
        const [width, height] = this.game.world.getSize()
        const candidates: Position[] = [
            [3, 3],
            [width - 4, 3],
            [3, height - 4],
            [width - 4, height - 4],
            [Math.floor(width / 4), 3],
            [Math.floor((3 * width) / 4), 3],
            [Math.floor(width / 4), height - 4],
            [Math.floor((3 * width) / 4), height - 4],
        ]

        for (const pos of candidates) {
            if (this.game.pf.canStandOnGround(pos)) return pos
        }
        return undefined
    }

    private handleLeaving(): void {
        if (!this.exitPosition) {
            this.state = 'done'
            this.game.removeActor(this)
            return
        }

        if (distanceBetweenPoints(this.position, this.exitPosition) <= 1.5) {
            this.state = 'done'
            this.game.removeActor(this)
            return
        }

        this.move()
        if (this.hasPath() || this.isFindingPath) return

        void this.game.pf
            .findMovementPath(
                this.standingPosition,
                { x: this.exitPosition[0], y: this.exitPosition[1] },
            )
            .then((path) => {
                if (path) this.path = path
            })
    }
}
