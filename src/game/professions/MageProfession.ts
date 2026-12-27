import type { MageTowerActor } from '+game/actors/buildings/mageTower/MageTowerActor'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { ActorType, type Position } from '+game/types'

import { Profession, type ProfessionJSON } from './Profession'
import { ProfessionType } from './types'

export class MageProfession extends Profession {
    public type = ProfessionType.Mage
    public mageTowerId?: string

    private workPosition?: Position

    constructor(game: HumanActor['game'], actor: HumanActor) {
        super(game, actor)
    }

    public setTower(tower: MageTowerActor) {
        this.mageTowerId = tower.id
        this.actor.target = undefined
        this.actor.cancelPath()
        this.workPosition = undefined
    }

    public clearTower() {
        this.mageTowerId = undefined
        this.actor.target = undefined
        this.actor.cancelPath()
        this.workPosition = undefined
    }

    public getTower(): MageTowerActor | undefined {
        if (!this.mageTowerId) return
        const actor = this.game.getActorById(this.mageTowerId)
        if (actor?.type !== ActorType.MageTower || actor.isDead()) return
        return actor as MageTowerActor
    }

    public getWorkPosition(): Position | undefined {
        return this.workPosition
    }

    public setWorkPosition(position: Position) {
        this.workPosition = [...position]
    }

    public override reset(): void {
        super.reset()
        this.workPosition = undefined
    }

    public toJSON(): MageProfessionJSON {
        return {
            ...super.toJSON(),
            mageTowerId: this.mageTowerId,
            workPosition: this.workPosition,
        }
    }

    public fromJSON({ mageTowerId, workPosition, ...json }: MageProfessionJSON) {
        super.fromJSON(json)
        this.mageTowerId = mageTowerId
        this.workPosition = workPosition ? [...workPosition] : undefined
    }
}

interface MageProfessionJSON extends ProfessionJSON {
    mageTowerId?: string
    workPosition?: Position
}
