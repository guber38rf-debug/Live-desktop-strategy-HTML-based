import type { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { PICKUP_TICKS } from '+game/const'
import { ActorType, type Path, type Position } from '+game/types'
import { distanceBetweenPoints, isSamePosition } from '+helpers/math'

import type { FishingGround } from '+game/world/FishingGrounds'

import { Profession, type ProfessionJSON } from './Profession'
import { ProfessionType } from './types'

const retryTicks = 8
const catchSize = 5

type FishingRoute = {
    targetId: string
    destination: Position
    path: Path
    revision: number
}

export class FishingProfession extends Profession {
    public type = ProfessionType.Fishing
    public hutId?: string
    public carriedFish = 0

    private route?: FishingRoute
    private groundId?: string
    private shorePosition?: Position
    private fishingTicks?: number
    private retryIn = 0
    private movingByOrder = false
    private workPosition?: Position

    constructor(game: HumanActor['game'], actor: HumanActor) {
        super(game, actor)
    }

    public setHut(hut: FishingHutActor) {
        this.hutId = hut.id
        this.actor.target = undefined
        this.actor.cancelPath()
        this.route = undefined
        this.groundId = undefined
        this.shorePosition = undefined
        this.fishingTicks = undefined
        this.movingByOrder = false
        this.retryIn = 0
    }

    public onMoveOrder() {
        this.route = undefined
        this.groundId = undefined
        this.shorePosition = undefined
        this.fishingTicks = undefined
        this.movingByOrder = true
    }

    public reset() {
        super.reset()
        this.route = undefined
        this.groundId = undefined
        this.shorePosition = undefined
        this.fishingTicks = undefined
        this.retryIn = 0
    }

    public async tick() {
        super.tick()
        if (this.actor.isDead()) return

        // A direct player movement order temporarily suspends autonomous fishing.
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
            this.fishingTicks = undefined
            return
        }

        if (this.retryIn > 0) {
            this.retryIn--
            return
        }

        const huts = this.huts().filter((hut) => hut.getFreeFishStorage() > 0)
        if (this.carriedFish > 0) {
            this.deliver(huts)
            return
        }
        if (!huts.length) {
            this.clearFishingTarget()
            this.retryIn = retryTicks
            return
        }

        const ground = this.groundId
            ? this.game.world.getFishingGrounds().find((item) => item.id === this.groundId)
            : undefined

        if (
            !ground ||
            ground.stock < 1 ||
            !this.shorePosition ||
            !ground.shorePositions.some((position) =>
                isSamePosition(position, this.shorePosition!),
            )
        ) {
            this.clearFishingTarget()
            if (!this.findFishingGround()) this.retryIn = retryTicks
            return
        }

        if (!this.routeIsCurrent(ground.id, this.shorePosition)) {
            if (!this.findFishingGround()) this.retryIn = retryTicks
            return
        }

        if (!isSamePosition(this.actor.position, this.shorePosition)) {
            if (!this.moveAlongRoute()) {
                this.clearFishingTarget()
                this.retryIn = retryTicks
            }
            return
        }

        if (this.fishingTicks === undefined) {
            this.fishingTicks = PICKUP_TICKS
            this.actor.recordAction('pickup', this.shorePosition)
            return
        }

        if (--this.fishingTicks > 0) return

        const totalFreeStorage = huts.reduce(
            (total, hut) => total + hut.getFreeFishStorage(),
            0,
        )
        const amount = Math.min(catchSize, totalFreeStorage)
        const caught = this.game.world.takeFish(this.shorePosition, amount)
        this.fishingTicks = undefined
        this.actor.cancelResourceAction()

        if (caught > 0) {
            this.carriedFish += caught
            this.route = undefined
            this.deliver(huts)
        } else {
            this.clearFishingTarget()
            this.retryIn = retryTicks
        }
    }

    private huts() {
        return this.game
            .findActorsByType(ActorType.FishingHut)
            .filter(
                (actor): actor is FishingHutActor =>
                    actor.player === this.actor.player && !actor.isDead(),
            )
    }

    private findFishingGround() {
        const grounds = this.game.world.getFishingGrounds().filter(
            (ground) => ground.stock >= 1 && ground.shorePositions.length > 0,
        )
        if (!grounds.length) return false

        const route = this.game.pf.findRoute(
            this.actor.position,
            grounds.map((ground) => ({
                target: ground,
                positions: ground.shorePositions,
            })),
            false,
        )
        if (!route) return false

        const destination = route.path.length
            ? [route.path.at(-1)!.x, route.path.at(-1)!.y] as Position
            : [...this.actor.position] as Position

        this.groundId = route.target.id
        this.shorePosition = destination
        this.setRoute(route.target.id, destination, route.path)
        return true
    }

    private deliver(huts: FishingHutActor[]) {
        if (!huts.length) {
            this.retryIn = retryTicks
            return
        }

        const assigned = huts.find((hut) => hut.id === this.hutId)
        const candidates = assigned
            ? [assigned, ...huts.filter((hut) => hut !== assigned)]
            : huts

        let hut = candidates.find((item) => item.id === this.route?.targetId)
        if (!hut || !this.routeIsCurrent(hut.id, hut.getDeliveryPosition())) {
            const route = this.game.pf.findRoute(
                this.actor.position,
                candidates.map((item) => ({
                    target: item,
                    positions: [item.getDeliveryPosition()],
                })),
            )
            if (!route) {
                this.route = undefined
                this.retryIn = retryTicks
                return
            }
            hut = route.target
            this.hutId = hut.id
            this.setRoute(hut.id, hut.getDeliveryPosition(), route.path)
        }

        if (isSamePosition(this.actor.position, hut.getDeliveryPosition())) {
            this.carriedFish -= hut.collectFish(this.carriedFish)
            this.route = undefined
            this.groundId = undefined
            this.shorePosition = undefined
            this.fishingTicks = undefined
            if (this.carriedFish > 0) this.retryIn = retryTicks
        } else if (!this.moveAlongRoute()) {
            this.route = undefined
            this.retryIn = retryTicks
        }
    }

    private clearFishingTarget() {
        this.route = undefined
        this.groundId = undefined
        this.shorePosition = undefined
        this.fishingTicks = undefined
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

    public toJSON(): FishingProfessionJSON {
        return {
            ...super.toJSON(),
            hutId: this.hutId,
            carriedFish: this.carriedFish,
            groundId: this.groundId,
            shorePosition: this.shorePosition,
            workPosition: this.workPosition,
        }
    }

    public fromJSON({
        hutId,
        carriedFish,
        groundId,
        shorePosition,
        workPosition,
        ...json
    }: FishingProfessionJSON) {
        super.fromJSON(json)
        this.hutId = hutId
        this.carriedFish = Math.max(0, Math.floor(carriedFish ?? 0))
        this.groundId = groundId
        this.shorePosition = shorePosition
        this.workPosition = workPosition
        this.route = undefined
        this.fishingTicks = undefined
        this.retryIn = 0
    }
}

interface FishingProfessionJSON extends ProfessionJSON {
    hutId?: string
    carriedFish?: number
    groundId?: string
    shorePosition?: Position
    workPosition?: Position
}
