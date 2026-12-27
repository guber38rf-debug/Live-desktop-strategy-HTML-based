import type { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import type { VegetableGardenActor } from '+game/actors/buildings/vegetableGarden/VegetableGardenActor'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { VEGETABLE_GARDEN_HARVEST_WORK_MS } from '+game/time'
import { ActorType, type Path, type Position } from '+game/types'
import { isSamePosition } from '+helpers/math'

import { Profession, type ProfessionJSON } from './Profession'
import { ProfessionType } from './types'

const retryTicks = 8

type FarmerRoute = {
    targetId: string
    destination: Position
    path: Path
    revision: number
}

export class FarmerProfession extends Profession {
    public type = ProfessionType.Farmer
    public gardenId?: string
    public carriedVegetables = 0

    private route?: FarmerRoute
    private harvestWorkMs = 0
    private retryIn = 0
    private movingByOrder = false
    private workPosition?: Position

    constructor(game: HumanActor['game'], actor: HumanActor) {
        super(game, actor)
    }

    public setGarden(garden: VegetableGardenActor) {
        this.gardenId = garden.id
        this.actor.target = undefined
        this.actor.cancelPath()
        this.route = undefined
        this.harvestWorkMs = 0
        this.movingByOrder = false
        this.retryIn = 0
        this.workPosition = undefined
    }

    public clearGarden() {
        this.gardenId = undefined
        this.actor.target = undefined
        this.actor.cancelPath()
        this.clearGardenTarget()
        this.movingByOrder = false
        this.retryIn = 0
    }

    public onMoveOrder() {
        this.route = undefined
        this.harvestWorkMs = 0
        this.movingByOrder = true
    }

    public reset() {
        super.reset()
        this.route = undefined
        this.harvestWorkMs = 0
        this.retryIn = 0
    }

    public getGarden(): VegetableGardenActor | undefined {
        if (!this.gardenId) return
        const actor = this.game.getActorById(this.gardenId)
        if (actor?.type !== ActorType.VegetableGarden || actor.isDead()) return
        return actor as VegetableGardenActor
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
            this.harvestWorkMs = 0
            return
        }

        if (this.retryIn > 0) {
            this.retryIn--
            return
        }

        if (this.carriedVegetables > 0) {
            this.deliver()
            return
        }

        const garden = this.getGarden()
        if (!garden) {
            this.clearGardenTarget()
            this.retryIn = retryTicks
            return
        }

        const destination = garden.getWorkPosition()
        if (!isSamePosition(this.actor.position, destination)) {
            if (!this.routeIsCurrent(garden.id, destination)) {
                const route = this.game.pf.findRoute(
                    this.actor.position,
                    [{ target: garden, positions: [destination] }],
                    false,
                )
                if (!route) {
                    this.clearGardenTarget()
                    this.retryIn = retryTicks
                    return
                }
                this.setRoute(garden.id, destination, route.path)
            }
            if (!this.moveAlongRoute()) {
                this.clearGardenTarget()
                this.retryIn = retryTicks
            }
            return
        }

        if (garden.readyVegetables <= 0) {
            this.harvestWorkMs = 0
            return
        }

        if (this.harvestWorkMs === 0) this.actor.recordAction('pickup', garden.position)
        this.harvestWorkMs = Math.min(
            VEGETABLE_GARDEN_HARVEST_WORK_MS,
            this.harvestWorkMs + Math.max(0, this.game.deltaMs),
        )
        if (this.harvestWorkMs < VEGETABLE_GARDEN_HARVEST_WORK_MS) return

        this.harvestWorkMs = 0
        const harvested = garden.harvestVegetables()
        this.actor.cancelResourceAction()
        if (harvested <= 0) {
            this.retryIn = retryTicks
            return
        }
        this.carriedVegetables += harvested
        this.route = undefined
    }

    private halls() {
        return this.game
            .findActorsByType(ActorType.Guildhall)
            .filter((actor): actor is GuildhallActor => {
                if (
                    actor.type !== ActorType.Guildhall ||
                    actor.player !== this.actor.player ||
                    actor.isDead()
                )
                    return false
                return (
                    (actor as GuildhallActor).getFreeVegetableStorage() > 0
                )
            })
    }

    private deliver() {
        const halls = this.halls()
        if (!halls.length) {
            this.retryIn = retryTicks
            return
        }

        let route: FarmerRoute | undefined
        if (
            !this.route ||
            this.route.revision !== this.game.world.tileRevision ||
            !halls.some((hall) => hall.id === this.route!.targetId)
        ) {
            const found = this.game.pf.findRoute(
                this.actor.position,
                halls.flatMap((hall) =>
                    hall.getDeliveryPositions().map((position) => ({
                        target: hall,
                        positions: [position],
                    })),
                ),
                false,
            )
            if (!found) {
                this.route = undefined
                this.retryIn = retryTicks
                return
            }
            const destination = found.path.length
                ? ([found.path.at(-1)!.x, found.path.at(-1)!.y] as Position)
                : ([...this.actor.position] as Position)
            this.setRoute(found.target.id, destination, found.path)
        }
        route = this.route!

        const hall = this.game.getActorById(route.targetId)
        if (
            !hall ||
            hall.type !== ActorType.Guildhall ||
            hall.player !== this.actor.player ||
            hall.isDead()
        ) {
            this.route = undefined
            this.retryIn = retryTicks
            return
        }
        const guildhall = hall as GuildhallActor
        if (isSamePosition(this.actor.position, route.destination)) {
            const delivered = guildhall.collectVegetables(this.carriedVegetables)
            this.carriedVegetables -= delivered
            this.route = undefined
            if (this.carriedVegetables > 0) this.retryIn = retryTicks
            return
        }
        if (!this.moveAlongRoute()) {
            this.route = undefined
            this.retryIn = retryTicks
        }
    }

    private clearGardenTarget() {
        this.route = undefined
        this.harvestWorkMs = 0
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

    public toJSON(): FarmerProfessionJSON {
        return {
            ...super.toJSON(),
            gardenId: this.gardenId,
            carriedVegetables: this.carriedVegetables,
            harvestWorkMs: this.harvestWorkMs,
            workPosition: this.workPosition,
        }
    }

    public fromJSON({
        gardenId,
        carriedVegetables,
        harvestWorkMs,
        workPosition,
        ...json
    }: FarmerProfessionJSON) {
        super.fromJSON(json)
        this.gardenId = gardenId
        this.carriedVegetables = Number.isFinite(carriedVegetables)
            ? Math.max(0, Math.floor(carriedVegetables!))
            : 0
        this.harvestWorkMs = Number.isFinite(harvestWorkMs)
            ? Math.max(0, Math.min(harvestWorkMs!, VEGETABLE_GARDEN_HARVEST_WORK_MS))
            : 0
        this.workPosition = workPosition
        this.route = undefined
        this.harvestWorkMs = 0
        this.retryIn = 0
        this.movingByOrder = false
    }
}

interface FarmerProfessionJSON extends ProfessionJSON {
    gardenId?: string
    carriedVegetables?: number
    harvestWorkMs?: number
    workPosition?: Position
}
