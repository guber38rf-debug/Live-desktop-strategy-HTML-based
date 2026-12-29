import { HeroActor } from '+game/actors/units/human/HeroActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import type { Actor } from '+game/core/Actor'
import type { Game } from '+game/Game'
import { ActorType } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

const DETECTION_TILES = 60
const MELEE_TILES = 1.5
const DRAGON_MELEE_TILES = 3
const RANGED_TILES = 7
const COOLDOWN_TICKS = 2
/** Heroes strike a witch who wanders close, but do not hunt her across the map. */
const WITCH_NOTICE_TILES = 4

/** Lets idle heroes notice, approach and strike the dragon and skeletons. */
export class HeroDefense {
    private readonly cooldowns = new WeakMap<Actor, number>()

    constructor(private readonly game: Game) {}

    public tick() {
        const captured = this.game.randomEventState?.capturedWitchId
        const threats = this.game.actors.filter(
            (actor) =>
                (actor.type === ActorType.Dragon ||
                    actor.type === ActorType.Skeleton ||
                    (actor.type === ActorType.Witch && actor.id !== captured)) &&
                !actor.isDead(),
        )
        if (!threats.length) return
        const prisoners = [
            this.game.randomEventState?.capturedThiefId,
            this.game.randomEventState?.capturedWitchId,
        ]
        for (const hero of [...this.game.actors]) {
            if (!(hero instanceof HumanActor) || !hero.isAdventurer || hero.isDead()) continue
            if (prisoners.includes(hero.id)) continue
            this.act(hero, threats)
        }
    }

    private reach(hero: HumanActor, threat: Actor) {
        const ranged = ['wizard', 'cleric', 'ranger'].includes(hero.adventurerClass ?? '')
        if (ranged) return RANGED_TILES
        return threat.type === ActorType.Dragon ? DRAGON_MELEE_TILES : MELEE_TILES
    }

    private act(hero: HumanActor, threats: Actor[]) {
        const cooldown = this.cooldowns.get(hero) ?? 0
        if (cooldown > 0) this.cooldowns.set(hero, cooldown - 1)

        let nearest: Actor | undefined
        let distance = DETECTION_TILES
        for (const threat of threats) {
            if (threat.isDead()) continue
            const d = distanceBetweenPoints(hero.position, threat.position)
            if (threat.type === ActorType.Witch && d > WITCH_NOTICE_TILES) continue
            if (d < distance) [nearest, distance] = [threat, d]
        }
        if (!nearest) return

        if (distance <= this.reach(hero, nearest)) {
            if (cooldown > 0) return
            hero.recordAction('attack', nearest.position)
            nearest.hit(hero.getAttackDamage(), hero)
            this.cooldowns.set(hero, COOLDOWN_TICKS - 1)
            return
        }
        // Only idle settlement heroes are moved: orders and quest routes win.
        if (hero instanceof HeroActor && !hero.hasPath() && !hero.isFindingPath) {
            const goal = this.game.pf.findNearestGround(nearest.position) ?? nearest.position
            void hero.setPathTo(goal, false)
        }
    }
}
