import type { StoneMineActor } from '+game/actors/buildings/stoneMine/StoneMineActor'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { PICKUP_TICKS } from '+game/const'
import { ActorType, type Path, type Position } from '+game/types'
import { isSamePosition } from '+helpers/math'

import { Profession, type ProfessionJSON } from './Profession'
import { ProfessionType } from './types'

const retryTicks = 8
const stonePerAction = 5

type MiningRoute = {
    targetId: string
    destination: Position
    path: Path
    revision: number
}

export class MinerProfession extends Profession {
    public type = ProfessionType.Miner
    public mineId?: string

    private route?: MiningRoute
    private miningTicks?: number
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
        this.clearMiningTarget()
        this.movingByOrder = false
        this.retryIn = 0
    }

    public clearMine() {
        this.mineId = undefined
        this.actor.target = undefined
        this.actor.cancelPath()
        this.clearMiningTarget()
        this.movingByOrder = false
        this.retryIn = 0
    }

    public onMoveOrder() {
        this.clearMiningTarget()
        this.movingByOrder = true
    }

    public reset() {
        super.reset()
        this.clearMiningTarget()
        this.retryIn = 0
    }

    public getMine(): StoneMineActor | undefined {
        if (!this.mineId) return
        const actor = this.game.getActorById(this.mineId)
        if (actor?.type !== ActorType.StoneMine || actor.isDead()) return
        return actor as StoneMineActor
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
            this.miningTicks = undefined
            return
        }

        if (this.retryIn > 0) {
            this.retryIn--
            return
        }

        const mine = this.getMine()
        if (
            !mine ||
            mine.getFreeStoneStorage() <= 0 ||
            mine.getDepositStock() <= 0
        ) {
            this.clearMiningTarget()
            this.retryIn = retryTicks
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
                    this.clearMiningTarget()
                    this.retryIn = retryTicks
                    return
                }
                this.setRoute(mine.id, destination, route.path)
            }
            if (!this.moveAlongRoute()) {
                this.clearMiningTarget()
                this.retryIn = retryTicks
            }
            return
        }

        if (this.miningTicks === undefined) {
            this.miningTicks = PICKUP_TICKS
            this.actor.recordAction('pickup', mine.position)
            return
        }

        if (--this.miningTicks > 0) return

        this.miningTicks = undefined
        const mined = mine.mineStone(stonePerAction)
        this.actor.cancelResourceAction()
        if (mined <= 0) {
            this.retryIn = retryTicks
            return
        }
        this.route = undefined
    }

    private clearMiningTarget() {
        this.route = undefined
        this.miningTicks = undefined
        this.actor.cancelResourceAction()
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
        }
    }

    public fromJSON({ mineId, workPosition, ...json }: MinerProfessionJSON) {
        super.fromJSON(json)
        this.mineId = mineId
        this.workPosition = workPosition
        this.route = undefined
        this.miningTicks = undefined
        this.retryIn = 0
        this.movingByOrder = false
    }
}

interface MinerProfessionJSON extends ProfessionJSON {
    mineId?: string
    workPosition?: Position
}
