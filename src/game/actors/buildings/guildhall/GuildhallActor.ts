import { config } from '+config'
import { ResidenceTrait } from '+game/actors/buildingTraits/ResidenceTrait'
import { type BuildingTrait } from '+game/actors/buildingTraits/types'
import { isHumanActor } from '+game/actors/helpers'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { type Actor } from '+game/core/Actor'
import { WoodStorageBuilding } from '+game/core/WoodStorageBuilding'
import { WoodcutterProfession } from '+game/professions/WoodcutterProfession'
import { ActorType, type Position } from '+game/types'

import { guildhallBlueprint } from './GuildhallBlueprint'

export class GuildhallActor extends WoodStorageBuilding {
    public type = ActorType.Guildhall
    public blueprint = guildhallBlueprint

    public maxHp = config.guildhall.hp
    public hp = this.maxHp

    public woodStock = this.woodCapacity
    public readonly meatCapacity = 300
    public meatStock = this.meatCapacity
    public readonly vegetableCapacity = 500
    public vegetableStock = 0

    public goldStock = 80
    public readonly stoneCapacity = 500
    public stoneStock = 500

    public traits: BuildingTrait[] = [
        new ResidenceTrait(this, {
            residentsLimit: 5,
            spawnPosition: this.position,
        }),
    ]

    protected readonly deliveryOffsets: Position[] = [
        [0, -6],
        [-1, -6],
        [1, -6],
        [-1, 5],
        [1, 5],
    ]

    public getFreeMeatStorage() {
        return this.meatCapacity - this.meatStock
    }

    public collectMeat(amount: number) {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const accepted = Math.max(
            0,
            Math.min(Math.floor(amount), this.getFreeMeatStorage()),
        )
        if (accepted > 0) {
            this.meatStock += accepted
            this.game.emitter.emit('meatStockChanged', this)
        }
        return accepted
    }

    public withdrawMeat(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const withdrawn = Math.min(
            Math.max(0, Math.floor(this.meatStock)),
            Math.floor(amount),
        )
        if (withdrawn <= 0) return 0

        this.meatStock -= withdrawn
        this.game.emitter.emit('meatStockChanged', this)
        return withdrawn
    }

    public getFreeStoneStorage() {
        return Math.max(0, this.stoneCapacity - this.stoneStock)
    }

    public collectStone(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const accepted = Math.min(
            Math.floor(amount),
            this.getFreeStoneStorage(),
        )
        if (accepted <= 0) return 0
        this.stoneStock += accepted
        this.game.emitter.emit('stoneStockChanged', this)
        return accepted
    }

    public withdrawStone(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const withdrawn = Math.min(
            Math.max(0, Math.floor(this.stoneStock)),
            Math.floor(amount),
        )
        if (withdrawn <= 0) return 0
        this.stoneStock -= withdrawn
        this.game.emitter.emit('stoneStockChanged', this)
        return withdrawn
    }

    public getFreeVegetableStorage() {
        return Math.max(0, this.vegetableCapacity - this.vegetableStock)
    }

    public collectVegetables(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const accepted = Math.min(
            Math.floor(amount),
            this.getFreeVegetableStorage(),
        )
        if (accepted <= 0) return 0
        this.vegetableStock += accepted
        this.game.emitter.emit('vegetableStockChanged', this)
        return accepted
    }

    public withdrawVegetables(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const withdrawn = Math.min(
            Math.max(0, Math.floor(this.vegetableStock)),
            Math.floor(amount),
        )
        if (withdrawn <= 0) return 0
        this.vegetableStock -= withdrawn
        this.game.emitter.emit('vegetableStockChanged', this)
        return withdrawn
    }

    public depositGold(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const accepted = Math.floor(amount)
        if (accepted <= 0) return 0
        this.goldStock += accepted
        this.game.emitter.emit('goldStockChanged', this)
        return accepted
    }

    public withdrawGold(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const withdrawn = Math.min(
            Math.max(0, Math.floor(this.goldStock)),
            Math.floor(amount),
        )
        if (withdrawn <= 0) return 0

        this.goldStock -= withdrawn
        this.game.emitter.emit('goldStockChanged', this)
        return withdrawn
    }

    public readonly workerAssignmentLabel: string = 'Set wood drop-off'

    public canAssignWorker(
        actor: Actor,
    ): actor is HumanActor & { profession: WoodcutterProfession } {
        return (
            !this.isDead() &&
            isHumanActor(actor) &&
            !actor.isAdventurer &&
            actor.player === this.player &&
            !actor.isDead() &&
            actor.profession instanceof WoodcutterProfession
        )
    }

    public interact(actors: Actor[]) {
        let assigned = false
        for (const actor of actors) {
            if (!this.canAssignWorker(actor)) continue
            actor.profession.setCamp(this)
            assigned = true
        }
        return assigned
    }

    public toJSON() {
        return {
            ...super.toJSON(),
            meatStock: this.meatStock,
            vegetableStock: this.vegetableStock,
            goldStock: this.goldStock,
            stoneStock: this.stoneStock,
        }
    }

    public fromJSON(
        json: ReturnType<WoodStorageBuilding['toJSON']> & {
            meatStock?: number
            vegetableStock?: number
            goldStock?: number
            stoneStock?: number
        },
    ) {
        super.fromJSON(json)
        this.meatStock = Math.max(
            0,
            Math.min(
                Number.isFinite(json.meatStock)
                    ? Math.floor(json.meatStock!)
                    : this.meatCapacity,
                this.meatCapacity,
            ),
        )
        this.vegetableStock = Math.max(
            0,
            Math.min(
                Number.isFinite(json.vegetableStock)
                    ? Math.floor(json.vegetableStock!)
                    : 0,
                this.vegetableCapacity,
            ),
        )
        this.goldStock = Math.max(
            0,
            Number.isFinite(json.goldStock) ? Math.floor(json.goldStock!) : 0,
        )
        this.stoneStock = Math.max(
            0,
            Math.min(
                Number.isFinite(json.stoneStock) ? Math.floor(json.stoneStock!) : 0,
                this.stoneCapacity,
            ),
        )
    }
}
