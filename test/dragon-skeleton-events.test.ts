import { expect, mock, test } from 'bun:test'
import { BoxGeometry, Group, Mesh } from 'three'

// The shared setup returns empty models and happy-dom has no 2D canvas, which
// stops '+game/actors' from loading. Give both enough substance for this file.
const context: any = new Proxy({}, { get: () => () => context, set: () => true })
HTMLCanvasElement.prototype.getContext = (() => context) as any
const threeHelpers = await import('../src/helpers/three')
mock.module('../src/helpers/three', () => ({
    ...threeHelpers,
    loadGLTF: async () => {
        const model = new Group()
        model.add(new Mesh(new BoxGeometry(1, 1, 1)))
        for (const name of ['lod1', 'lod2', 'lod3', 'lod_near', 'lod_far', 'lod_very_far']) {
            const level = new Group()
            level.name = name
            level.add(new Mesh(new BoxGeometry(1, 1, 1)))
            model.add(level)
        }
        return model
    },
}))

await import('+game/actors')
const { GuildhallActor } = await import('+game/actors/buildings/guildhall/GuildhallActor')
const { spawnDragon } = await import('+game/actors/units/dragon/spawnDragon')
const { HeroActor } = await import('+game/actors/units/human/HeroActor')
const { Game } = await import('+game/Game')
const { HumanPlayer } = await import('+game/player/HumanPlayer')
const { NaturePlayer } = await import('+game/player/NaturePlayer')
const { ActorType } = await import('+game/types')
const { World } = await import('+game/world/World')
const { Tile } = await import('+game/world/Tile')

const { RandomEventManager } = await import('+game/events/RandomEventManager')

type Game = InstanceType<typeof Game>
type HumanPlayer = InstanceType<typeof HumanPlayer>

const setup = () => {
    const human = new HumanPlayer()
    const game = new Game(new World(Array.from({ length: 64 }, () => Array.from({ length: 64 }, () => new Tile()))), [human, new NaturePlayer()])
    const [w, h] = game.world.getSize()
    const centre: [number, number] = [Math.floor(w / 2), Math.floor(h / 2)]
    const spot = game.pf.findNearestGround(centre)!
    const hall = game.spawnActor(GuildhallActor, human, spot)!
    expect(hall).toBeDefined()
    return { game, human, hall }
}
const count = (game: Game, type: string) => game.actors.filter((a) => a.type === type).length
// Hero path searches resolve asynchronously, so yield between ticks.
const run = async (game: Game, ticks: number, until: () => boolean) => {
    for (let i = 0; i < ticks && !until(); i++) {
        game.tick(250)
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
}
const addHeroes = (game: Game, human: HumanPlayer, near: [number, number], n: number) => {
    for (let i = 0; i < n; i++) {
        const spot = game.pf.findNearestGround([near[0] + 4 + (i % 4), near[1] + 4])!
        const hero = new HeroActor(game, human, spot)
        hero.adventurerClass = 'ranger'
        hero.initializeHero()
        hero.maxHp = hero.hp = 100000
        game.addActor(hero)
    }
}

test('dragon appears once, burns a building and can be killed by heroes', async () => {
    const { game, human, hall } = setup()
    expect(spawnDragon(game)).toBe(true)
    expect(spawnDragon(game)).toBe(false)
    await run(game, 400, () => hall.hp < hall.maxHp)
    expect(hall.hp).toBeLessThan(hall.maxHp)
    addHeroes(game, human, hall.position, 4)
    await run(game, 600, () => count(game, ActorType.Dragon) === 0)
    expect(count(game, ActorType.Dragon)).toBe(0)
})

test('invasion warns, spawns 50 skeletons and ends when they die', async () => {
    const { game, human, hall } = setup()
    expect(game.invasion.start()).toBe(true)
    expect(game.invasion.start()).toBe(false)
    game.tick(9000)
    expect(count(game, ActorType.Skeleton)).toBe(0)
    game.tick(1000)
    expect(count(game, ActorType.Skeleton)).toBe(50)
    hall.hp = hall.maxHp = 1_000_000
    addHeroes(game, human, hall.position, 8)
    await run(game, 3000, () => !game.invasion.isActive)
    expect(count(game, ActorType.Skeleton)).toBe(0)
    expect(game.invasion.isActive).toBe(false)
})

const village = async () => {
    const world = setup()
    const { HumanActor } = await import('+game/actors/units/human/HumanActor')
    for (let i = 0; i < 8; i++)
        world.game.spawnActor(HumanActor, world.human, [world.hall.position[0] - 8 + i, world.hall.position[1] + 8])
    const manager = new RandomEventManager(world.game, world.human, { requestSpecialStructure() {} } as any)
    return { ...world, manager: manager as any }
}
const withRandom = (value: number, action: () => void) => {
    const random = Math.random
    Math.random = () => value
    action()
    Math.random = random
}

test('a vampire changes at night: unnoticed it kills, noticed it dies', async () => {
    const { game, manager } = await village()
    const residentsBefore = count(game, ActorType.Human)
    manager.triggerForTesting('vampire')
    expect(count(game, ActorType.Human)).toBe(residentsBefore + 1)
    const hostId = game.randomEventState!.monsters![0]!.id
    const before = count(game, ActorType.Human)
    const night = (roll: number) => {
        game.setTimeOfDay(12 * 60)
        manager.updateNight()
        game.setTimeOfDay(0)
        withRandom(roll, () => { for (let i = 0; i < 40; i++) manager.updateNight() })
    }
    night(0.1)
    expect(count(game, ActorType.Human)).toBe(before - 1)
    expect(game.getActorById(hostId)).toBeDefined()
    night(0.9)
    expect(game.getActorById(hostId)).toBeUndefined()
    expect(game.randomEventState!.monsters).toHaveLength(0)
    manager.destroy()
})

test('heroes leave the witch alone until she is seen', async () => {
    const { game, human, manager } = await village()
    manager.triggerForTesting('witchArrives')
    const witch = game.actors.find((a) => a.type === ActorType.Witch)!
    const [width] = game.world.getSize()
    expect(Math.min(...witch.position, width - 1 - witch.position[0], width - 1 - witch.position[1])).toBeLessThanOrEqual(2)
    witch.position = [40, 40]
    addHeroes(game, human, [witch.position[0] - 4, witch.position[1] - 4], 4)
    await run(game, 20, () => false)
    expect(witch.hp).toBe(witch.maxHp)
    withRandom(0.1, () => manager.witchAttack())
    expect(game.randomEventState!.witchExposed).toBe(true)
    await run(game, 300, () => count(game, ActorType.Witch) === 0)
    expect(count(game, ActorType.Witch)).toBe(0)
    manager.destroy()
})

test('a patient pays the healer, or dies and infects neighbours but not the healer', async () => {
    const { game, human, hall, manager } = await village()
    const { HealerHutActor } = await import('+game/actors/buildings/healerHut/HealerHutActor')
    const people = game.actors.filter((a) => a.type === ActorType.Human) as any[]
    const hut = new HealerHutActor(game, human, [hall.position[0] + 12, hall.position[1] + 12])
    game.addActor(hut)
    const [healer, patient, neighbour] = people
    healer.gender = 'female'
    hut.recruitment.equip(healer)
    expect(healer.profession?.type).toBe('Healer')

    manager.epidemic()
    expect(people.filter((p) => p.sick)).toHaveLength(1)
    expect(healer.sick).toBe(false)
    people.forEach((p) => p.cure())

    const gold = (hall as any).goldStock
    patient.infect()
    patient.position = hut.getDeliveryPosition()
    patient.tick()
    expect(patient.sick).toBe(false)
    expect((hall as any).goldStock).toBe(gold - 10)

    ;(hall as any).goldStock = 0
    patient.infect()
    neighbour.position = [patient.position[0] + 4, patient.position[1]]
    healer.position = [patient.position[0] + 1, patient.position[1]]
    game.deltaMs = 120_000
    patient.tick()
    expect(patient.hp).toBe(patient.maxHp - 5)
    game.deltaMs = 120_000 * 30
    patient.tick()
    expect(patient.isDead()).toBe(true)
    expect(neighbour.sick).toBe(true)
    expect(healer.sick).toBe(false)
    manager.destroy()
})
