import { isGuildhallActor } from '+game/actors/helpers'
import { routeToHall } from '+game/actors/units/human/arrival'
import { WalkableActor } from '+game/core/WalkableActor'
import { ActorType, type Position } from '+game/types'

const HP = 200
const WANDER_PAUSE_TICKS = 12
const WANDER_TILES = 5

/** Lives in the settlement until heroes kill her or residents expose her. */
export class WitchActor extends WalkableActor {
    public type = ActorType.Witch
    public maxHp = HP
    public hp = HP
    public hpRegen = 0
    public selectImportance = 5
    private pause = 0

    public tick(): void {
        if (this.isDead()) return
        if (this.game.randomEventState?.capturedWitchId === this.id) return this.cancelPath()
        if (this.hasPath() || this.isFindingPath) return this.move()
        const way = routeToHall(this.game, this.position)
        if (way) {
            this.path = way
            return
        }
        if (++this.pause < WANDER_PAUSE_TICKS) return
        this.pause = 0

        const hall = this.game.actors.find(isGuildhallActor)
        const [x, y] = hall?.position ?? this.position
        const offset = () => Math.round((Math.random() * 2 - 1) * WANDER_TILES)
        const goal: Position = [x + offset(), y + offset()]
        if (this.game.pf.canStandOnGround(goal)) void this.setPathTo(goal)
    }

    public override death(): void {
        const captured = this.game.randomEventState?.capturedWitchId === this.id
        super.death()
        if (!captured) this.game.emitter.emit('randomEvent', 'Ведьма убита героями. Поселение спасено.')
    }
}
