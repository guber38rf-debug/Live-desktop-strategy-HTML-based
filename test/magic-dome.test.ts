import { expect, test } from 'bun:test'
import { damageDome, domedHall, isUnderDome } from '+game/magic/magicDome'

const player = {}
const world = (actors: any[], state: any = {}) =>
    ({ actors, randomEventState: state, emitter: { emit() {} } }) as any
const actor = (type: string, position = [0, 0], more: object = {}) =>
    ({ type, position, player, isDead: () => false, ...more }) as any
const wizard = () => actor('Hero', [1, 1], { adventurerClass: 'wizard' })

test('the dome stands during the warning and while bandits live, until broken', () => {
    const hall = actor('Guildhall')
    expect(domedHall(world([hall, wizard()]))).toBeUndefined()
    expect(domedHall(world([hall, wizard()], { raid: { warningMs: 5 } }))).toBe(hall)
    const game = world([hall, wizard(), actor('Bandit', [20, 0])])
    expect(domedHall(game)).toBe(hall)
    damageDome(game, 499)
    expect(domedHall(game)).toBe(hall)
    damageDome(game, 1)
    expect(domedHall(game)).toBeUndefined()
})

test('only friendly buildings within 15 tiles are covered', () => {
    const game = world([actor('Guildhall'), wizard(), actor('Dragon')])
    expect(isUnderDome(game, actor('House', [15, 0]))).toBe(true)
    expect(isUnderDome(game, actor('House', [16, 0]))).toBe(false)
    expect(isUnderDome(game, actor('House', [2, 0], { player: {} }))).toBe(false)
})
