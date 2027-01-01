import { BanditActor } from '+game/actors/units/bandit/BanditActor'
import { routeToHall } from '+game/actors/units/human/arrival'
import type { Game } from '+game/Game'
import { PlayerType } from '+game/player/types'
import { ActorType, type Position } from '+game/types'

/** One game hour between the warning and the attack. */
export const RAID_WARNING_MS = 120_000
const BURN_MS = 40_000
const BURN_DAMAGE_PER_SECOND = 4

export const bandits = (game: Game) =>
    game.actors.filter((actor) => actor.type === ActorType.Bandit && !actor.isDead())

export const isRaidActive = (game: Game) => {
    const raid = game.randomEventState?.raid
    return !!raid && (raid.warningMs > 0 || bandits(game).length > 0)
}

export const startRaid = (game: Game) => {
    const state = game.randomEventState
    if (!state || isRaidActive(game)) return false
    state.raid = { warningMs: RAID_WARNING_MS }
    game.emitter.emit('randomEvent', 'Разведчики предупреждают: через час на поселение нападут разбойники!')
    return true
}

export const ignite = (game: Game, buildingId: string) => {
    const state = game.randomEventState
    if (!state) return
    const others = (state.burning ?? []).filter((fire) => fire.id !== buildingId)
    state.burning = [...others, { id: buildingId, ms: BURN_MS, tick: 0 }]
}

const spawnBandits = (game: Game) => {
    const enemy = game.players.find((player) => player.type === PlayerType.Nature)
    const [width, height] = game.world.getSize()
    if (!enemy) return 0
    const wanted = 2 + Math.floor(Math.random() * 4)
    let spawned = 0
    for (let attempt = 0; attempt < 60 && spawned < wanted; attempt++) {
        const along = Math.random()
        const side = Math.floor(Math.random() * 4)
        const x = side === 0 ? 1 : side === 1 ? width - 2 : Math.floor(along * (width - 2)) + 1
        const y = side === 2 ? 1 : side === 3 ? height - 2 : Math.floor(along * (height - 2)) + 1
        const start: Position = [x, y]
        if (!game.pf.canStandOnGround(start)) continue
        const path = routeToHall(game, start)
        if (!path) continue
        const bandit = new BanditActor(game, enemy, start)
        bandit.path = path
        game.addActor(bandit)
        spawned++
    }
    return spawned
}

/** Counts down the warning, brings the raiders and keeps fires burning. */
export const tickRaid = (game: Game, delta: number) => {
    const state = game.randomEventState!
    const raid = state.raid
    if (raid && raid.warningMs > 0) {
        raid.warningMs = Math.max(0, raid.warningMs - delta)
        if (raid.warningMs === 0) {
            const count = spawnBandits(game)
            game.emitter.emit('randomEvent', count ? `Разбойники идут на поселение: ${count}!` : 'Разбойники не нашли дороги к поселению.')
        }
    } else if (raid && !bandits(game).length) {
        state.raid = undefined
        game.emitter.emit('randomEvent', 'Разбойники разбиты. Поселение отстояли.')
    }

    state.burning = state.burning?.filter((fire) => {
        const building = game.getActorById(fire.id)
        if (!building || building.isDead()) return false
        fire.ms -= delta
        fire.tick += delta
        // Fire is already inside: the dome cannot put it out.
        for (; fire.tick >= 1000; fire.tick -= 1000) building.hit(BURN_DAMAGE_PER_SECOND)
        return fire.ms > 0 && !building.isDead()
    })
}
