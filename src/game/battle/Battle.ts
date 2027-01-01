import { BuildingActor } from '+game/core/BuildingActor'
import type { Game } from '+game/Game'
import { damageDome, DOME_RADIUS_TILES, domedHall, isUnderDome } from '+game/magic/magicDome'
import { PlayerType } from '+game/player/types'
import { ActorType } from '+game/types'

import { BattleSimulation, type Hazards, type Victim } from './BattleSimulation'

/** Connects the simulation to the settlement. Battles are not saved. */
export class Battle {
    public readonly sim = new BattleSimulation()
    private wasWithdrawing = false

    constructor(private readonly game: Game) {}

    public get active() {
        return this.sim.phase !== 'none'
    }

    public start(perArmy = 100) {
        const hall = this.game.actors.find((actor) => actor.type === ActorType.Guildhall && !actor.isDead())
        if (this.active || !hall) return false
        this.wasWithdrawing = false
        this.sim.start(perArmy, this.game.world.getSize(), hall.position)
        this.say(`Битва армий! Две армии по ${perArmy} воинов идут навстречу друг другу. Жители бегут в ратушу.`)
        return true
    }

    public tick(deltaMs: number) {
        if (!this.active) return
        const hall = domedHall(this.game)
        this.sim.barrier = hall && { x: hall.position[0], y: hall.position[1], r: DOME_RADIUS_TILES + 1 }
        this.sim.update(deltaMs, this.hazards)
        if (!this.wasWithdrawing && this.sim.winner >= 0) {
            this.wasWithdrawing = true
            this.say(`Битва окончена: победила ${this.sim.winner ? 'синяя' : 'красная'} армия. Войска уходят.`)
        }
        if (!this.active) {
            this.sim.stop()
            this.say('Поле боя опустело. Жители выходят из ратуши.')
        }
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
