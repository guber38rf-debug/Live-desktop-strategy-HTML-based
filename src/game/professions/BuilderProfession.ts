import type { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import { hasWoodStorage, isHumanActor } from '+game/actors/helpers'
import type { ItemId } from '+game/actors/units/human/equipment'
import { PICKUP_TICKS } from '+game/const'
import type { WoodStorageBuilding } from '+game/core/WoodStorageBuilding'
import type { RouteGoal } from '+game/core/Pathfinding'
import { ActorType, type Path, type PathStep, type Position } from '+game/types'

import { shuffle } from 'lodash'

import { Profession, type ProfessionJSON } from './Profession'
import { ProfessionType } from './types'

const carryCapacity = 150
const woodPerTick = 2
const retryTicks = 4

type Job = {
    site?: ConstructionSiteActor
    camp?: WoodStorageBuilding
    work?: { position: Position; target: Position }
    path: Path
    handlingTicks?: number
}

export class BuilderProfession extends Profession {
    public type = ProfessionType.Builder
    public readonly defaultHeldItem: ItemId = 'hammer'
    public queue: string[] = []
    public carriedWood = 0

    private activeSiteId?: string
    private job?: Job
    private retryIn = 0

    public enqueue(siteId: string) {
        this.queue.push(siteId)
        this.retryIn = 0
        if (!this.job?.site) this.cancelJob()
    }

    /** Immediately prioritize one construction site and discard stale orders. */
    public forceSite(site: ConstructionSiteActor) {
        // Do not interrupt a builder that is already working on this site.
        if (this.activeSiteId === site.id && this.queue.includes(site.id)) return

        this.actor.target = undefined
        this.actor.cancelPath()
        this.cancelJob()
        this.queue = [site.id]
        this.activeSiteId = site.id
        this.retryIn = 0
    }

    public removeSite(siteId: string) {
        this.queue = this.queue.filter((id) => id !== siteId)
        if (this.activeSiteId === siteId) this.activeSiteId = undefined
        if (this.job?.site?.id === siteId) this.cancelJob()
        this.retryIn = 0
    }

    public isWalking() {
        return !!this.job?.path.length
    }

    public get isBuilding() {
        const job = this.job
        return !!job?.site && !job.camp && job.path.length === 0
    }

    public reset() {
        super.reset()
        this.cancelJob()
        this.retryIn = 0
    }

    public onMoveOrder() {
        this.cancelJob()
    }

    private cancelJob() {
        this.job = undefined
        this.actor.cancelResourceAction()
    }

    public async tick() {
        super.tick()

        // Explicit movement orders already cancel the job through onMoveOrder().
        // Keep the construction job while the actor finishes any remaining path.
        if (this.actor.isFindingPath || this.actor.hasPath()) {
            if (!this.actor.isFindingPath) this.actor.move()
            return
        }

        if (this.retryIn > 0) {
            this.retryIn--
            return
        }

        if (this.job && !this.isCurrent(this.job)) this.cancelJob()
        const job = (this.job ??= this.planJob())
        if (!job) {
            if (this.queue.length || this.carriedWood) this.retryIn = retryTicks
            return
        }

        const step = job.path.shift()
        if (step) {
            if (!this.actor.moveStep(step)) this.job = undefined
            return
        }

        const { site, camp, work } = job
        if (site && work) {
            const delivered = site.deliver(this, Math.min(this.carriedWood, woodPerTick))
            this.carriedWood -= delivered
            if (delivered > 0) this.actor.recordAction('build', work.target)
            if (!this.carriedWood) this.job = undefined
            return
        }

        if (camp) {
            if (job.handlingTicks === undefined) {
                job.handlingTicks = PICKUP_TICKS
                this.actor.recordAction(site ? 'pickup' : 'dropWood', camp.position)
                return
            }
            if (--job.handlingTicks > 0) return
            if (site) {
                const amount = Math.min(
                    carryCapacity - this.carriedWood,
                    site.remainingWood,
                )
                this.carriedWood += camp.withdrawWood(amount)
            } else {
                this.carriedWood -= camp.collectTree(this.carriedWood)
            }
        }
        this.cancelJob()
    }

    private findRoute<T>(goals: RouteGoal<T>[], inOrder = true) {
        if (!this.actor.surface) {
            return this.game.pf.findRoute(this.actor.position, goals, inOrder)
        }

        // Builders can start on the Guildhall stairs or another raised surface.
        // Walk across connected surfaces to a ground exit before routing to work.
        const queue: { step: PathStep; path: Path }[] = [
            { step: this.actor.standingPosition, path: [] },
        ]
        const visited = new Set<string>([this.actor.surface])
        let best:
            | { target: T; path: Path }
            | undefined

        for (let index = 0; index < queue.length; index++) {
            const current = queue[index]!
            for (const next of this.game.pf.surfaces.neighbors(current.step)) {
                if (!this.game.pf.canMove(current.step, next)) continue
                const path = [...current.path, next]
                if (!next.surface) {
                    const route = this.game.pf.findRoute(
                        [next.x, next.y],
                        goals,
                        inOrder,
                    )
                    if (
                        route &&
                        (!best || path.length + route.path.length < best.path.length)
                    ) {
                        best = {
                            target: route.target,
                            path: [...path, ...route.path],
                        }
                    }
                    continue
                }

                if (visited.has(next.surface)) continue
                visited.add(next.surface)
                queue.push({ step: next, path })
            }
        }
        return best
    }

    private planJob(): Job | undefined {
        const sites = this.queue
            .map((id) => this.game.getActorById(id))
            .filter(
                (actor): actor is ConstructionSiteActor =>
                    actor?.type === ActorType.ConstructionSite && !actor.isDead(),
            )
            .filter((site) => site.isAssignedTo(this) && site.remainingWood > 0)
        this.queue = sites.map(({ id }) => id)
        if (!sites.length && !this.carriedWood) return

        const activeSite = sites.find((site) => site.id === this.activeSiteId)
        const candidates = activeSite
            ? [activeSite, ...sites.filter((site) => site !== activeSite)]
            : sites
        const occupied = new Set<string>()
        for (const actor of this.game.actors) {
            if (actor === this.actor || actor.isDead() || !isHumanActor(actor) || actor.isAdventurer) continue
            const profession = actor.profession
            if (profession instanceof BuilderProfession && profession.job?.work) {
                occupied.add(profession.job.work.position.join(','))
            }
        }
        const siteRoute = this.findRoute(
            candidates.flatMap((site) => {
                const spots = shuffle(this.game.getConstructionWorkSpots(site))
                // Prefer unoccupied spots while still allowing work at a narrow site.
                return [
                    ...spots.filter(({ position }) => !occupied.has(position.join(','))),
                    ...spots.filter(({ position }) => occupied.has(position.join(','))),
                ].map((work) => ({ target: { site, work }, positions: [work.position] }))
            }),
        )
        const site = siteRoute?.target.site
        this.activeSiteId = site?.id
        if (siteRoute && this.carriedWood > 0) {
            return { ...siteRoute.target, path: siteRoute.path }
        }
        if (sites.length && !siteRoute) return

        const camps = this.game.actors
            .filter(hasWoodStorage)
            .filter(
                (camp) =>
                    camp.player === this.actor.player &&
                    !camp.isDead() &&
                    (siteRoute ? camp.woodStock > 0 : camp.getFreeWoodStorage() > 0),
            )
        const campRoute = this.findRoute(
            camps.map((camp) => ({
                target: camp,
                positions: camp.getDeliveryPositions(),
            })),
            false,
        )
        if (!campRoute) return
        const camp = campRoute.target
        const deliveryRoute = this.findRoute(
            shuffle(camp.getDeliveryPositions()).map((position) => ({
                target: camp,
                positions: [position],
            })),
        )
        return {
            site,
            camp,
            path: deliveryRoute?.path ?? campRoute.path,
        }
    }

    private isCurrent({ site, camp }: Job) {
        if (site && (!site.isAssignedTo(this) || site.remainingWood <= 0)) {
            return false
        }
        if (!camp) return true
        return (
            this.game.getActorById(camp.id) === camp &&
            !camp.isDead() &&
            (site ? camp.woodStock > 0 : camp.getFreeWoodStorage() > 0)
        )
    }

    public toJSON(): BuilderProfessionJSON {
        return {
            ...super.toJSON(),
            queue: [...this.queue],
            carriedWood: this.carriedWood,
            activeSiteId: this.activeSiteId,
        }
    }

    public fromJSON(json: BuilderProfessionJSON) {
        super.fromJSON(json)
        this.queue = [...json.queue]
    }
}

interface BuilderProfessionJSON extends ProfessionJSON {
    queue: string[]
    carriedWood: number
    activeSiteId?: string
}
