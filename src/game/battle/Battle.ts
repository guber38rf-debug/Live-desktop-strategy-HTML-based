import { BuildingActor } from '+game/core/BuildingActor'
import type { Game } from '+game/Game'
import { damageDome, DOME_RADIUS_TILES, domedHall, isUnderDome } from '+game/magic/magicDome'
import { PlayerType } from '+game/player/types'
import { ActorType } from '+game/types'

import { BattleSimulation, type Hazards, type Victim } from './BattleSimulation'
import { FORMATION_NAMES, ORDER_NAMES } from './tactics'

/** Connects the simulation to the settlement. Battles are not saved. */
export class Battle {
    public readonly sim = new BattleSimulation()
    private wasWithdrawing = false
    private sinceSurvey = 0
    /** 0 unknown, 1 open, 2 blocked; forgotten every few seconds. */
    private ground = new Uint8Array(0)

    constructor(private readonly game: Game) {}

    public get active() {
        return this.sim.phase !== 'none'
    }

    public start(perArmy = 100) {
        const hall = this.game.actors.find((actor) => actor.type === ActorType.Guildhall && !actor.isDead())
        if (this.active || !hall) return false
        this.wasWithdrawing = false
        this.sim.start(perArmy, this.game.world.getSize(), hall.position)
        const [width, height] = this.game.world.getSize()
        this.ground = new Uint8Array(width * height)
        this.sim.blocked = (x, y) => {
            const at = y * width + x
            this.ground[at] ||= this.game.pf.canStandOnGround([x, y]) ? 1 : 2
            return this.ground[at] === 2
        }
        this.say(`Битва армий! Две армии по ${perArmy} воинов идут навстречу друг другу. Жители бегут в ратушу.`)
        this.say(`Красные и синие: ${this.describe(0)} против ${this.describe(1)}.`)
        return true
    }

    public tick(deltaMs: number) {
        if (!this.active) return
        const hall = domedHall(this.game)
        this.sim.barrier = hall && { x: hall.position[0], y: hall.position[1], r: DOME_RADIUS_TILES + 1 }
        // New or ruined buildings change the way round.
        this.sinceSurvey += deltaMs
        if (this.sinceSurvey > 5000) {
            this.sinceSurvey = 0
            this.ground.fill(0)
        }
        this.sim.update(deltaMs, this.hazards)
        if (!this.wasWithdrawing && this.sim.winner >= 0) {
            this.wasWithdrawing = true
            this.say(`Битва окончена: победила ${this.sim.winner ? 'синяя' : 'красная'} армия. Войска уходят.`)
        }
        if (!this.active) {
            this.sim.stop()
            this.ground = new Uint8Array(0)
            this.say('Поле боя опустело. Жители выходят из ратуши.')
        }
    }

    public describe(army: number) {
        const general = this.sim.generals[army]
        if (!general) return ''
        const { name, formation } = general.doctrine
        return `«${name}», ${FORMATION_NAMES[formation]}, ${ORDER_NAMES[general.order]}`
    }

    private say(message: string) {
        this.game.emitter.emit('randomEvent', message)
    }

    private readonly hazards: Hazards = {
        civilians: () =>
            this.game.actors.flatMap((actor): Victim[] => {
                const human = actor as { sheltered?: boolean; isAdventurer?: boolean }
                if (actor.type !== ActorType.Human || actor.isDead() || human.sheltered || human.isAdventurer) return []
                return [{ x: actor.position[0], y: actor.position[1], hit: (damage) => void actor.hit(damage) }]
            }),
        buildings: () =>
            this.game.actors.flatMap((actor): Victim[] => {
                if (!(actor instanceof BuildingActor) || actor.player.type !== PlayerType.Human || actor.isDead()) return []
                const hit = (damage: number) => {
                    if (isUnderDome(this.game, actor)) damageDome(this.game, damage)
                    else actor.hit(damage)
                }
                return [{ x: actor.position[0], y: actor.position[1], hit }]
            }),
    }
}
