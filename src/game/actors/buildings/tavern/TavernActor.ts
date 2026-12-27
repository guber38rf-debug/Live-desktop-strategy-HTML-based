import { config } from '+config'
import { isHumanActor } from '+game/actors/helpers'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { type Actor } from '+game/core/Actor'
import { BuildingActor, type BuildingActorJSON } from '+game/core/BuildingActor'
import { InnkeeperProfession } from '+game/professions/InnkeeperProfession'
import { ProfessionType } from '+game/professions/types'
import {
    MORALE_PRIORITY_THRESHOLD,
    MORALE_RESTORE_GOLD_COST,
    MORALE_RESTORE_STEP,
    MORALE_RESTORE_STOCK_COST,
    MORALE_VISIT_MAX,
    TAVERN_PRODUCTION_INTERVAL_MS,
} from '+game/time'
import { ActorType, type Position } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

import { tavernBlueprint } from './TavernBlueprint'

export class TavernActor extends BuildingActor {
    public type = ActorType.Tavern
    public blueprint = tavernBlueprint

    public maxHp = config.tavern.hp
    public hp = this.maxHp

    public readonly fishCapacity = 500
    public fishStock = 0
    public readonly meatCapacity = 500
    public meatStock = 0
    public readonly vegetableCapacity = 500
    public vegetableStock = 0

    /** Finished morale available to residents at the tavern warehouse. */
    public readonly moraleCapacity = 1000
    public moraleStock = 0

    /** In-game milliseconds accumulated toward the next morale unit. */
    public productionElapsedMs = 0

    /** Last automatically assigned innkeeper. */
    public innkeeperId?: string

    public readonly workerAssignmentLabel: string = `Assign as ${ProfessionType.Innkeeper}`

    public readonly recruitment = {
        destination: () => {
            const [x, y] = this.getWorkPosition()
            return { x, y }
        },
        equip: (human: HumanActor) => {
            const existing = this.getAssignedInnkeeper()
            if (existing && existing !== human) existing.clearProfession()
            const profession =
                human.profession instanceof InnkeeperProfession
                    ? human.profession
                    : new InnkeeperProfession(this.game, human)
            profession.setTavern(this)
            human.setProfession(profession)
            this.innkeeperId = human.id
        },
    }

    public getWorkPosition(): Position {
        return this.blueprint.getWorkPosition(this.position, this.rotation)
    }

    public getDeliveryPosition(): Position {
        return this.getWorkPosition()
    }

    public getDeliveryPositions(): Position[] {
        return [this.getWorkPosition()]
    }

    public getAssignedInnkeeper(): HumanActor | undefined {
        for (const actor of this.game.findActorsByType(ActorType.Human)) {
            if (!isHumanActor(actor) || actor.isDead()) continue
            if (actor.player !== this.player) continue
            const profession = actor.profession
            if (
                profession instanceof InnkeeperProfession &&
                profession.tavernId === this.id
            ) {
                this.innkeeperId = actor.id
                return actor
            }
        }
        return undefined
    }

    public ensureInnkeeper(): HumanActor | undefined {
        const existing = this.getAssignedInnkeeper()
        if (existing) return existing

        const candidates = this.game
            .findActorsByType(ActorType.Human)
            .filter(
                (actor): actor is HumanActor =>
                    isHumanActor(actor) &&
                    !actor.isAdventurer &&
                    !actor.isDead() &&
                    actor.player === this.player &&
                    !actor.profession,
            )
            .sort(
                (a, b) =>
                    distanceBetweenPoints(a.position, this.position) -
                    distanceBetweenPoints(b.position, this.position),
            )

        const human = candidates[0]
        if (!human) {
            this.innkeeperId = undefined
            return undefined
        }

        const profession = new InnkeeperProfession(this.game, human)
        profession.setTavern(this)
        human.setProfession(profession)
        this.innkeeperId = human.id
        return human
    }

    public override canAssignWorker(actor: Actor): actor is HumanActor {
        if (!super.canAssignWorker(actor)) return false
        const existing = this.getAssignedInnkeeper()
        return !existing || existing === actor
    }

    public override releaseWorkers() {
        for (const actor of this.game.findActorsByType(ActorType.Human)) {
            if (!isHumanActor(actor)) continue
            const profession = actor.profession
            if (
                profession instanceof InnkeeperProfession &&
                profession.tavernId === this.id
            ) {
                profession.clearTavern()
                actor.clearProfession()
            }
        }
        this.innkeeperId = undefined
    }

    public override tick(): void {
        super.tick()
        if (this.isDead()) return
        this.ensureInnkeeper()
        this.updateProduction(this.game.deltaMs)
    }

    public updateProduction(deltaMs = this.game.deltaMs) {
        const elapsed = Math.max(0, Number(deltaMs) || 0)
        if (!elapsed) return 0

        const canProduce = () =>
            this.fishStock > 0 &&
            this.meatStock > 0 &&
            this.vegetableStock > 0 &&
            this.moraleStock < this.moraleCapacity

        if (!canProduce()) {
            this.productionElapsedMs = 0
            return 0
        }

        this.productionElapsedMs += elapsed
        let produced = 0
        while (
            this.productionElapsedMs >= TAVERN_PRODUCTION_INTERVAL_MS &&
            canProduce()
        ) {
            this.productionElapsedMs -= TAVERN_PRODUCTION_INTERVAL_MS
            this.fishStock -= 1
            this.meatStock -= 1
            this.vegetableStock -= 1
            this.moraleStock += 1
            produced += 1
        }
        if (!canProduce()) this.productionElapsedMs = 0
        if (produced > 0) {
            this.game.emitter.emit('tavernStockChanged', this)
            this.game.emitter.emit('moraleStockChanged', this)
        }
        return produced
    }

    /**
     * Restores a resident's morale in 10% steps, spending one gold and one
     * tavern morale unit per step and never going above 100%.
     */
    public restoreMorale(human: HumanActor): number {
        if (human.isDead() || human.player !== this.player) return 0
        const current = Number.isFinite(human.morale)
            ? Math.max(0, Math.min(100, Number(human.morale)))
            : 100
        human.morale = current
        let restored = 0

        while (human.morale < 100) {
            if (
                this.moraleStock < MORALE_RESTORE_STOCK_COST ||
                this.game.getSettlementGold(human.player) <
                    MORALE_RESTORE_GOLD_COST
            ) {
                break
            }

            const stockWithdrawn = this.withdrawMorale(
                MORALE_RESTORE_STOCK_COST,
            )
            if (stockWithdrawn < MORALE_RESTORE_STOCK_COST) break

            const goldWithdrawn = this.game.withdrawSettlementGold(
                human.player,
                MORALE_RESTORE_GOLD_COST,
            )
            if (goldWithdrawn < MORALE_RESTORE_GOLD_COST) {
                this.moraleStock = Math.min(
                    this.moraleCapacity,
                    this.moraleStock + stockWithdrawn,
                )
                this.game.emitter.emit('moraleStockChanged', this)
                break
            }

            const gain = Math.min(
                MORALE_RESTORE_STEP,
                100 - human.morale,
            )
            human.morale += gain
            restored += gain
            this.game.emitter.emit('moraleChanged', human)
        }

        return restored
    }

    public restoreMoraleFor(human: HumanActor): number {
        return this.restoreMorale(human)
    }

    public needsVisit(morale: number) {
        return morale <= MORALE_VISIT_MAX
    }

    public isPriorityVisit(morale: number) {
        return morale < MORALE_PRIORITY_THRESHOLD
    }

    public getFreeFishStorage() {
        return Math.max(0, this.fishCapacity - this.fishStock)
    }

    public getFreeMeatStorage() {
        return Math.max(0, this.meatCapacity - this.meatStock)
    }

    public getFreeVegetableStorage() {
        return Math.max(0, this.vegetableCapacity - this.vegetableStock)
    }

    public getFreeMoraleStorage() {
        return Math.max(0, this.moraleCapacity - this.moraleStock)
    }

    public collectFish(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const accepted = Math.min(
            Math.floor(amount),
            this.getFreeFishStorage(),
        )
        if (accepted <= 0) return 0
        this.fishStock += accepted
        this.game.emitter.emit('tavernStockChanged', this)
        return accepted
    }

    public withdrawFish(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const withdrawn = Math.min(
            this.fishStock,
            Math.floor(amount),
        )
        if (withdrawn <= 0) return 0
        this.fishStock -= withdrawn
        this.game.emitter.emit('tavernStockChanged', this)
        return withdrawn
    }

    public collectMeat(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const accepted = Math.min(
            Math.floor(amount),
            this.getFreeMeatStorage(),
        )
        if (accepted <= 0) return 0
        this.meatStock += accepted
        this.game.emitter.emit('tavernStockChanged', this)
        return accepted
    }

    public withdrawMeat(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const withdrawn = Math.min(
            this.meatStock,
            Math.floor(amount),
        )
        if (withdrawn <= 0) return 0
        this.meatStock -= withdrawn
        this.game.emitter.emit('tavernStockChanged', this)
        return withdrawn
    }

    public collectVegetables(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const accepted = Math.min(
            Math.floor(amount),
            this.getFreeVegetableStorage(),
        )
        if (accepted <= 0) return 0
        this.vegetableStock += accepted
        this.game.emitter.emit('tavernStockChanged', this)
        return accepted
    }

    public withdrawVegetables(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const withdrawn = Math.min(
            this.vegetableStock,
            Math.floor(amount),
        )
        if (withdrawn <= 0) return 0
        this.vegetableStock -= withdrawn
        this.game.emitter.emit('tavernStockChanged', this)
        return withdrawn
    }

    public collectMorale(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const accepted = Math.min(
            Math.floor(amount),
            this.getFreeMoraleStorage(),
        )
        if (accepted <= 0) return 0
        this.moraleStock += accepted
        this.game.emitter.emit('moraleStockChanged', this)
        return accepted
    }

    public withdrawMorale(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const withdrawn = Math.min(
            this.moraleStock,
            Math.floor(amount),
        )
        if (withdrawn <= 0) return 0
        this.moraleStock -= withdrawn
        this.game.emitter.emit('moraleStockChanged', this)
        return withdrawn
    }

    public toJSON(): TavernJSON {
        return {
            ...super.toJSON(),
            fishStock: this.fishStock,
            meatStock: this.meatStock,
            vegetableStock: this.vegetableStock,
            moraleStock: this.moraleStock,
            productionElapsedMs: this.productionElapsedMs,
            innkeeperId: this.innkeeperId,
        }
    }

    public fromJSON(json: TavernJSON) {
        super.fromJSON(json)
        const clamp = (value: unknown, max: number) =>
            Number.isFinite(value)
                ? Math.max(0, Math.min(Math.floor(Number(value)), max))
                : 0
        this.fishStock = clamp(json.fishStock, this.fishCapacity)
        this.meatStock = clamp(json.meatStock, this.meatCapacity)
        this.vegetableStock = clamp(json.vegetableStock, this.vegetableCapacity)
        this.moraleStock = clamp(json.moraleStock, this.moraleCapacity)
        this.productionElapsedMs = Number.isFinite(json.productionElapsedMs)
            ? Math.max(0, Number(json.productionElapsedMs))
            : 0
        this.innkeeperId = json.innkeeperId
    }
}

interface TavernJSON extends BuildingActorJSON {
    fishStock?: number
    meatStock?: number
    vegetableStock?: number
    moraleStock?: number
    productionElapsedMs?: number
    innkeeperId?: string
}
