import type { StoneMineActor } from '+game/actors/buildings/stoneMine/StoneMineActor'
import type { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { STONE_MINING_CYCLE_MS } from '+game/time'
import { ActorType, type Path, type Position } from '+game/types'
import { isSamePosition } from '+helpers/math'

import { Profession, type ProfessionJSON } from './Profession'
import { ProfessionType } from './types'

const retryTicks = 8
const stonePerAction = 20

type MiningRoute = {
    targetId: string
    destination: Position
    path: Path
    revision: number
}

export class MinerProfession extends Profession {
    public type = ProfessionType.Miner
    public mineId?: string
    public carriedStone = 0

    private route?: MiningRoute
    private miningElapsedMs = 0
    private retryIn = 0
    private movingByOrder = false
    private workPosition?: Position

    constructor(game: HumanActor['game'], actor: HumanActor) {
        super(game, actor)
    }

    public setMine(mine: StoneMineActor) {
        this.mineId = mine.id
        this.actor.target = undefined
        this.actor.cancelPath()
        this.route = undefined
        this.movingByOrder = false
        this.retryIn = 0
        this.miningElapsedMs = 0
    }

    public clearMine() {
        this.mineId = undefined
        this.actor.target = undefined
        this.actor.cancelPath()
        this.route = undefined
        this.movingByOrder = false
        this.retryIn = 0
        this.miningElapsedMs = 0
    }

    public onMoveOrder() {
        this.route = undefined
        this.movingByOrder = true
    }

    public reset() {
        super.reset()
        this.route = undefined
        this.retryIn = 0
        this.miningElapsedMs = 0
        this.movingByOrder = false
    }

    public getMine(): StoneMineActor | undefined {
        if (!this.mineId) return
        const actor = this.game.getActorById(this.mineId)
        if (actor?.type !== ActorType.StoneMine || actor.isDead()) return
        return actor as StoneMineActor
    }

    private getGuildhall(): GuildhallActor | undefined {
        return this.game.actors
            .filter(
                (actor): actor is GuildhallActor =>
                    actor.type === ActorType.Guildhall &&
                    actor.player === this.actor.player &&
                    !actor.isDead(),
            )
            .sort(
                (a, b) =>
                    Math.hypot(
                        a.position[0] - this.actor.position[0],
                        a.position[1] - this.actor.position[1],
                    ) -
                    Math.hypot(
                        b.position[0] - this.actor.position[0],
                        b.position[1] - this.actor.position[1],
                    ),
            )[0]
    }

    public async tick() {
        super.tick()
        if (this.actor.isDead()) return

        if (this.actor.isFindingPath || this.actor.hasPath()) {
            if (!this.movingByOrder) this.onMoveOrder()
            if (!this.actor.isFindingPath) this.actor.move()
            return
        }
        if (this.movingByOrder) {
            this.movingByOrder = false
            this.workPosition = [...this.actor.position]
            this.route = undefined
        }
        if (this.actor.target) {
            this.route = undefined
            return
        }
        if (this.retryIn > 0) {
            this.retryIn--
            return
        }

        if (this.carriedStone > 0) {
            this.deliverStone()
            return
        }

        const mine = this.getMine()
        if (!mine) return
        if (mine.stoneStock <= 0) {
            this.miningElapsedMs = 0
            return
        }

        const destination = mine.getWorkPosition()
        if (!isSamePosition(this.actor.position, destination)) {
            if (!this.routeIsCurrent(mine.id, destination)) {
                const route = this.game.pf.findRoute(
                    this.actor.position,
                    [{ target: mine, positions: [destination] }],
                    false,
                )
                if (!route) {
                    this.route = undefined
                    this.retryIn = retryTicks
                    return
                }
                this.setRoute(mine.id, destination, route.path)
            }
            if (!this.moveAlongRoute()) {
                this.route = undefined
                this.retryIn = retryTicks
            }
            return
        }

        this.route = undefined
        this.miningElapsedMs += Math.max(0, this.game.deltaMs)
        if (this.miningElapsedMs < STONE_MINING_CYCLE_MS) return

        this.miningElapsedMs = 0
        this.carriedStone = mine.mineStone(stonePerAction)
        this.actor.cancelResourceAction()
        if (this.carriedStone <= 0) this.retryIn = retryTicks
    }

    private deliverStone() {
        const guildhall = this.getGuildhall()
        if (!guildhall) {
            this.retryIn = retryTicks
            return
        }
        const positions = guildhall.getDeliveryPositions()
        if (!positions.length) {
            this.retryIn = retryTicks
            return
        }

        if (
            this.route &&
            this.route.targetId === guildhall.id &&
            this.route.revision === this.game.world.tileRevision
        ) {
            if (isSamePosition(this.actor.position, this.route.destination)) {
                this.route = undefined
                this.carriedStone -= guildhall.collectStone(this.carriedStone)
                if (this.carriedStone > 0) this.retryIn = retryTicks
                return
            }
            if (this.moveAlongRoute()) return
            this.route = undefined
        }

        const found = this.game.pf.findRoute(
            this.actor.position,
            positions.map((destination) => ({ target: guildhall, positions: [destination] })),
            false,
        )
        if (!found) {
            this.retryIn = retryTicks
            return
        }
        const destination = found.path.length
            ? ([found.path.at(-1)!.x, found.path.at(-1)!.y] as Position)
            : ([...this.actor.position] as Position)
        this.setRoute(guildhall.id, destination, found.path)
        if (isSamePosition(this.actor.position, destination)) {
            this.route = undefined
            this.carriedStone -= guildhall.collectStone(this.carriedStone)
            if (this.carriedStone > 0) this.retryIn = retryTicks
            return
        }
        if (!this.moveAlongRoute()) {
            this.route = undefined
            this.retryIn = retryTicks
        }
    }

    private setRoute(targetId: string, destination: Position, path: Path) {
        this.route = {
            targetId,
            destination: [...destination],
            path,
            revision: this.game.world.tileRevision,
        }
    }

    private routeIsCurrent(targetId: string, destination: Position) {
        return (
            this.route?.targetId === targetId &&
            this.route.revision === this.game.world.tileRevision &&
            isSamePosition(this.route.destination, destination)
        )
    }

    private moveAlongRoute() {
        const next = this.route?.path.shift()
        if (!next) return false
        return this.actor.moveStep(next)
    }

    public toJSON(): MinerProfessionJSON {
        return {
            ...super.toJSON(),
            mineId: this.mineId,
            workPosition: this.workPosition,
            carriedStone: this.carriedStone,
            miningElapsedMs: this.miningElapsedMs,
            movingByOrder: this.movingByOrder || undefined,
        }
    }

    public fromJSON({
        mineId,
        workPosition,
        carriedStone,
        miningElapsedMs,
        movingByOrder = false,
        ...json
    }: MinerProfessionJSON) {
        super.fromJSON(json)
        this.mineId = mineId
        this.workPosition = workPosition
        this.carriedStone = Math.max(0, Math.floor(carriedStone ?? 0))
        this.miningElapsedMs = Math.max(
            0,
            Math.min(STONE_MINING_CYCLE_MS, miningElapsedMs ?? 0),
        )
        this.route = undefined
        this.retryIn = 0
        this.movingByOrder = movingByOrder
    }
}

interface MinerProfessionJSON extends ProfessionJSON {
    mineId?: string
    workPosition?: Position
    carriedStone?: number
    miningElapsedMs?: number
    movingByOrder?: boolean
}
