import { distanceBetweenPoints } from '+helpers/math'

import { Profession, type ProfessionJSON } from './Profession'
import { ProfessionType } from './types'

/** Keeps to the healer's house; patients come to it. Immune to the disease. */
export class HealerProfession extends Profession {
    public type = ProfessionType.Healer
    public hutId?: string

    public override async tick(): Promise<void> {
        await super.tick()
        const hut = this.hutId ? this.game.getActorById(this.hutId) : undefined
        const actor = this.actor
        if (!hut || !('getDeliveryPosition' in hut)) return
        actor.move()
        if (actor.hasPath() || actor.isFindingPath) return
        const door = (hut as any).getDeliveryPosition()
        if (distanceBetweenPoints(actor.position, door) > 2) void actor.setPathTo(door)
    }

    public toJSON(): HealerProfessionJSON {
        return { ...super.toJSON(), hutId: this.hutId }
    }
}

interface HealerProfessionJSON extends ProfessionJSON {
    hutId?: string
}
