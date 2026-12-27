import { type TavernActor } from '+game/actors/buildings/tavern/TavernActor'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { type Actor } from '+game/core/Actor'
import type { BuildingActor } from '+game/core/BuildingActor'
import { ActorType, type Path, type Position } from '+game/types'
import {
    TAVERN_CARRY_LIMIT,
    TAVERN_RESOURCE_RESERVE,
} from '+game/time'
import { isSamePosition } from '+helpers/math'

import { Profession, type ProfessionJSON } from './Profession'
import { ProfessionType } from './types'

const retryTicks = 8

type Ingredient = 'fish' | 'meat' | 'vegetables'

const ingredients: Ingredient[] = ['fish', 'meat', 'vegetables']

type InnkeeperRoute = {
    targetId: string
    destination: Position
    path: Path
    revision: number
}

export class InnkeeperProfession extends Profession {
    public type = ProfessionType.Innkeeper
    public tavernId?: string
    public carriedFish = 0
    public carriedMeat = 0
    public carriedVegetables = 0

    private route?: InnkeeperRoute
    private retryIn = 0
    private movingByOrder = false

    constructor(game: HumanActor['game'], actor: HumanActor) {
        super(game, actor)
    }

    public setTavern(tavern: TavernActor) {
        this.tavernId = tavern.id
        this.actor.target = undefined
        this.actor.cancelPath()
        this.route = undefined
        this.retryIn = 0
        this.movingByOrder = false
    }

    public clearTavern() {
        this.tavernId = undefined
        this.actor.cancelPath()
        this.route = undefined
    }

    public onMoveOrder() {
        this.route = undefined
        this.movingByOrder = true
    }

    public reset() {
        super.reset()
        this.route = undefined
        this.retryIn = 0
        this.movingByOrder = false
    }

    public getTavern(): TavernActor | undefined {
        if (!this.tavernId) return undefined
        const actor = this.game.getActorById(this.tavernId)
        if (actor?.type !== ActorType.Tavern || actor.isDead()) return undefined
        return actor as TavernActor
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
            this.route = undefined
        }

        const tavern = this.getTavern()
        if (!tavern) {
            this.clearTavern()
            if (this.actor.profession === this) this.actor.clearProfession()
            return
        }

        if (this.hasCargo()) {
            this.deliverToTavern(tavern)
            return
        }

        if (this.retryIn > 0) {
            this.retryIn--
            return
        }

        if (!this.needsIngredients(tavern)) {
            this.route = undefined
            return
        }

        this.pickUpIngredients(tavern)
    }

    public hasCargo() {
        return (
            this.carriedFish > 0 ||
            this.carriedMeat > 0 ||
            this.carriedVegetables > 0
        )
    }

    private carriedOf(kind: Ingredient) {
        if (kind === 'fish') return this.carriedFish
        if (kind === 'meat') return this.carriedMeat
        return this.carriedVegetables
    }

    private addCarried(kind: Ingredient, amount: number) {
        if (amount <= 0) return
        if (kind === 'fish') this.carriedFish += amount
        else if (kind === 'meat') this.carriedMeat += amount
        else this.carriedVegetables += amount
    }

    private freeTavernSpace(tavern: TavernActor, kind: Ingredient) {
        if (kind === 'fish') return tavern.getFreeFishStorage()
        if (kind === 'meat') return tavern.getFreeMeatStorage()
        return tavern.getFreeVegetableStorage()
    }

    private tavernStock(tavern: TavernActor, kind: Ingredient) {
        if (kind === 'fish') return tavern.fishStock
        if (kind === 'meat') return tavern.meatStock
        return tavern.vegetableStock
    }

    private neededIngredients(tavern: TavernActor) {
        if (tavern.moraleStock >= tavern.moraleCapacity) return []
        const stock = this.game.getFoodStock(this.actor.player)
        const eligible = ingredients.filter(
            (kind) =>
                stock[kind] > TAVERN_RESOURCE_RESERVE &&
                this.freeTavernSpace(tavern, kind) > 0,
        )
        if (!eligible.length) return []
        // Restock the scarcest ingredients first so the tavern never fills
        // up on one resource while production is blocked by another.
        const lowest = Math.min(
            ...eligible.map((kind) => this.tavernStock(tavern, kind)),
        )
        return eligible.filter(
            (kind) => this.tavernStock(tavern, kind) === lowest,
        )
    }

    public needsIngredients(tavern: TavernActor) {
        return this.neededIngredients(tavern).length > 0
    }

    private stockIn(actor: Actor, kind: Ingredient) {
        const storage = actor as Actor & {
            fishStock?: number
            meatStock?: number
            vegetableStock?: number
        }
        if (kind === 'fish' && actor.type === ActorType.FishingHut) {
            return Math.max(0, Math.floor(storage.fishStock ?? 0))
        }
        if (
            kind === 'meat' &&
            (actor.type === ActorType.Guildhall ||
                actor.type === ActorType.HunterHut)
        ) {
            return Math.max(0, Math.floor(storage.meatStock ?? 0))
        }
        if (kind === 'vegetables' && actor.type === ActorType.Guildhall) {
            return Math.max(0, Math.floor(storage.vegetableStock ?? 0))
        }
        return 0
    }

    private withdrawableFromStorage(actor: Actor, kind: Ingredient) {
        const inStorage = this.stockIn(actor, kind)
        if (inStorage <= 0) return 0
        const total = this.game.getFoodStock(this.actor.player)[kind]
        return Math.max(
            0,
            Math.min(inStorage, total - TAVERN_RESOURCE_RESERVE),
        )
    }

    private withdrawFromStorage(
        actor: Actor,
        kind: Ingredient,
        amount: number,
    ) {
        const storage = actor as Actor & {
            withdrawFish?: (amount: number) => number
            withdrawMeat?: (amount: number) => number
            withdrawVegetables?: (amount: number) => number
        }
        if (kind === 'fish' && actor.type === ActorType.FishingHut) {
            return storage.withdrawFish?.(amount) ?? 0
        }
        if (
            kind === 'meat' &&
            (actor.type === ActorType.Guildhall ||
                actor.type === ActorType.HunterHut)
        ) {
            return storage.withdrawMeat?.(amount) ?? 0
        }
        if (kind === 'vegetables' && actor.type === ActorType.Guildhall) {
            return storage.withdrawVegetables?.(amount) ?? 0
        }
        return 0
    }

    private storageHasNeededIngredients(
        actor: Actor,
        needed: readonly Ingredient[],
    ) {
        if (actor.player !== this.actor.player || actor.isDead()) return false
        return needed.some(
            (kind) => this.withdrawableFromStorage(actor, kind) > 0,
        )
    }

    /**
     * Withdraws at most 15 units of each ingredient while keeping 100 in the
     * settlement. When a source storage is supplied, only that building's
     * stock is taken from.
     */
    public loadCargo(tavern: TavernActor, source?: Actor) {
        const stock = this.game.getFoodStock(this.actor.player)
        const needed = source
            ? new Set(this.neededIngredients(tavern))
            : undefined
        let loaded = 0
        for (const kind of ingredients) {
            if (needed && !needed.has(kind)) continue
            const carried = Math.max(0, this.carriedOf(kind))
            const capacity = Math.max(
                0,
                Math.min(
                    TAVERN_CARRY_LIMIT - carried,
                    this.freeTavernSpace(tavern, kind),
                ),
            )
            const available = source
                ? this.withdrawableFromStorage(source, kind)
                : Math.max(0, stock[kind] - TAVERN_RESOURCE_RESERVE)
            const amount = Math.min(capacity, available)
            if (amount <= 0) continue
            const withdrawn = source
                ? this.withdrawFromStorage(source, kind, amount)
                : this.game.withdrawFood(this.actor.player, kind, amount)
            if (withdrawn <= 0) continue
            this.addCarried(kind, withdrawn)
            loaded += withdrawn
        }
        return loaded
    }

    public deliverCargo(tavern: TavernActor) {
        let delivered = 0
        if (this.carriedFish > 0) {
            const accepted = tavern.collectFish(this.carriedFish)
            this.carriedFish -= accepted
            delivered += accepted
        }
        if (this.carriedMeat > 0) {
            const accepted = tavern.collectMeat(this.carriedMeat)
            this.carriedMeat -= accepted
            delivered += accepted
        }
        if (this.carriedVegetables > 0) {
            const accepted = tavern.collectVegetables(this.carriedVegetables)
            this.carriedVegetables -= accepted
            delivered += accepted
        }
        return delivered
    }

    private storageCandidates(tavern: TavernActor) {
        const needed = this.neededIngredients(tavern)
        if (!needed.length) return []
        return this.game.actors.filter((actor) => {
            if (
                actor.type !== ActorType.Guildhall &&
                actor.type !== ActorType.HunterHut &&
                actor.type !== ActorType.FishingHut
            ) {
                return false
            }
            return this.storageHasNeededIngredients(actor, needed)
        })
    }

    private getPositions(actor: Actor): Position[] {
        const target = actor as Actor & {
            getDeliveryPositions?: () => Position[]
            getDeliveryPosition?: () => Position
        }
        if (target.getDeliveryPositions) {
            const positions = target.getDeliveryPositions()
            if (positions.length) return positions
        }
        if (target.getDeliveryPosition) {
            return [target.getDeliveryPosition()]
        }
        const building = actor as BuildingActor
        return this.game
            .getBuildingWorkSpots(
                building.blueprint,
                building.position,
                building.rotation,
            )
            .map(({ position }) => position)
    }

    private pickUpIngredients(tavern: TavernActor) {
        const candidates = this.storageCandidates(tavern)
        if (!candidates.length) {
            this.retryIn = retryTicks
            return
        }

        const currentTarget = candidates.find(
            (actor) => actor.id === this.route?.targetId,
        )
        if (
            this.route &&
            currentTarget &&
            this.route.revision === this.game.world.tileRevision &&
            isSamePosition(this.actor.position, this.route.destination)
        ) {
            this.route = undefined
            this.loadCargo(tavern, currentTarget)
            if (!this.hasCargo()) this.retryIn = retryTicks
            return
        }

        let route = this.route
        const routeTargetId = route?.targetId
        const routeValid =
            !!route &&
            route.revision === this.game.world.tileRevision &&
            candidates.some((candidate) => candidate.id === routeTargetId)

        if (!routeValid) {
            const found = this.game.pf.findRoute(
                this.actor.position,
                candidates.flatMap((candidate) =>
                    this.getPositions(candidate).map((destination) => ({
                        target: candidate,
                        positions: [destination],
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
            route = this.route
        }

        if (!route) return
        if (isSamePosition(this.actor.position, route.destination)) {
            const target = candidates.find(
                (candidate) => candidate.id === route!.targetId,
            )
            this.route = undefined
            this.loadCargo(tavern, target)
            if (!this.hasCargo()) this.retryIn = retryTicks
            return
        }
        if (!this.moveAlongRoute()) {
            this.route = undefined
            this.retryIn = retryTicks
        }
    }

    private deliverToTavern(tavern: TavernActor) {
        const destination = tavern.getWorkPosition()
        let route = this.route
        const routeValid =
            route &&
            route.targetId === tavern.id &&
            route.revision === this.game.world.tileRevision &&
            isSamePosition(route.destination, destination)

        if (!routeValid) {
            if (isSamePosition(this.actor.position, destination)) {
                this.route = undefined
                this.deliverCargo(tavern)
                return
            }
            const found = this.game.pf.findRoute(
                this.actor.position,
                [{ target: tavern, positions: [destination] }],
                false,
            )
            if (!found) {
                this.route = undefined
                this.retryIn = retryTicks
                return
            }
            if (found.path.length) {
                const end = found.path.at(-1)!
                this.setRoute(tavern.id, [end.x, end.y], found.path)
            } else {
                this.setRoute(tavern.id, destination, [])
            }
            route = this.route
        }

        if (!route) return
        if (isSamePosition(this.actor.position, route.destination)) {
            this.route = undefined
            this.deliverCargo(tavern)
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

    private moveAlongRoute() {
        const next = this.route?.path.shift()
        if (!next) return false
        return this.actor.moveStep(next)
    }

    public toJSON(): InnkeeperProfessionJSON {
        return {
            ...super.toJSON(),
            tavernId: this.tavernId,
            carriedFish: this.carriedFish,
            carriedMeat: this.carriedMeat,
            carriedVegetables: this.carriedVegetables,
            movingByOrder: this.movingByOrder || undefined,
        }
    }

    public fromJSON({
        tavernId,
        carriedFish,
        carriedMeat,
        carriedVegetables,
        movingByOrder = false,
        ...json
    }: InnkeeperProfessionJSON) {
        super.fromJSON(json)
        this.tavernId = tavernId
        this.carriedFish = Math.max(0, Math.floor(carriedFish ?? 0))
        this.carriedMeat = Math.max(0, Math.floor(carriedMeat ?? 0))
        this.carriedVegetables = Math.max(0, Math.floor(carriedVegetables ?? 0))
        this.movingByOrder = movingByOrder
        this.route = undefined
        this.retryIn = 0
    }
}

interface InnkeeperProfessionJSON extends ProfessionJSON {
    tavernId?: string
    carriedFish?: number
    carriedMeat?: number
    carriedVegetables?: number
    movingByOrder?: boolean
}
