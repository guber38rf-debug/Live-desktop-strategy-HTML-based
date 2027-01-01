import { BuildingActor } from '+game/core/BuildingActor'
import { WalkableActor } from '+game/core/WalkableActor'
import { damageDome, domedHall, DOME_RADIUS_TILES } from '+game/magic/magicDome'
import { ignite } from '+game/magic/raid'
import { PlayerType } from '+game/player/types'
import { ActorType, type Position } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

const HP = 150
const DOME_DAMAGE = 10
const BUILDING_DAMAGE = 12
const PERSON_DAMAGE = 25

/** Raider: breaks the dome, kills residents, sets buildings alight, goes for the hall. */
export class BanditActor extends WalkableActor {
    public type = ActorType.Bandit
    public maxHp = HP
    public hp = HP
    public hpRegen = 0
    public selectImportance = 5
    private ticks = 0
    private targetId?: string
    private burned = 0

    public tick(): void {
        if (this.isDead()) return
        const strike = ++this.ticks % 4 === 0

        const hall = domedHall(this.game)
        if (hall && distanceBetweenPoints(this.position, hall.position) <= DOME_RADIUS_TILES + 1) {
            this.cancelPath()
            if (strike) damageDome(this.game, DOME_DAMAGE)
            return
        }

        const person = this.game.actors.find(
            (actor) =>
                (actor.type === ActorType.Human || actor.type === ActorType.Hero) &&
                actor.player.type === PlayerType.Human &&
                !actor.isDead() &&
                distanceBetweenPoints(this.position, actor.position) <= 1.5,
        )
        if (person) {
            this.cancelPath()
            if (strike) person.hit(PERSON_DAMAGE, this)
            return
        }

        if (this.hasPath()) return this.move()
        const target = this.target_()
        if (!target) return
        if (distanceBetweenPoints(this.position, target.position) <= 6) {
            if (!strike) return
            target.hit(BUILDING_DAMAGE, this)
            if (this.ticks % 20 === 0) {
                ignite(this.game, target.id)
                // After two buildings the hall is the prize.
                if (target.type !== ActorType.Guildhall) {
                    this.burned++
                    this.targetId = undefined
                }
            }
            return
        }
        if (this.ticks % 4) return
        const [x, y] = target.position
        const positions: Position[] = []
        for (let dx = -5; dx <= 5; dx++) {
            for (let dy = -5; dy <= 5; dy++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) >= 2) positions.push([x + dx, y + dy])
            }
        }
        const path = this.game.pf.findRoute(this.position, [{ target, positions }])?.path
        if (path) this.path = path
        else this.targetId = undefined
    }

    /** The current building, or the nearest one; the hall once two have burned. */
    private target_() {
        const current = this.targetId ? this.game.getActorById(this.targetId) : undefined
        if (current && !current.isDead()) return current
        const buildings = this.game.actors.filter(
            (actor) => actor instanceof BuildingActor && actor.player.type === PlayerType.Human && !actor.isDead(),
        )
        const hall = buildings.find((actor) => actor.type === ActorType.Guildhall)
        const others = buildings
            .filter((actor) => actor !== hall)
            .sort((a, b) => distanceBetweenPoints(this.position, a.position) - distanceBetweenPoints(this.position, b.position))
        const next = this.burned >= 2 ? (hall ?? others[0]) : (others[this.burned % 2] ?? others[0] ?? hall)
        this.targetId = next?.id
        return next
    }

    public override death(): void {
        super.death()
    }
}
