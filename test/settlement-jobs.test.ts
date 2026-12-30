import { expect, mock, test } from 'bun:test'
import { BoxGeometry, Group, Mesh } from 'three'

const context: any = new Proxy({}, { get: () => () => context, set: () => true })
HTMLCanvasElement.prototype.getContext = (() => context) as any
const threeHelpers = await import('../src/helpers/three')
mock.module('../src/helpers/three', () => ({
    ...threeHelpers,
    loadGLTF: async () => {
        const model = new Group()
        for (const name of ['lod1', 'lod2', 'lod3', 'lod_near', 'lod_far', 'lod_very_far']) {
            const level = new Group()
            level.name = name
            level.add(new Mesh(new BoxGeometry(1, 1, 1)))
            model.add(level)
        }
        return model
    },
}))

const { actorByType } = await import('+game/actors')
const { HumanActor } = await import('+game/actors/units/human/HumanActor')
const { Game } = await import('+game/Game')
const { HumanPlayer } = await import('+game/player/HumanPlayer')
const { SettlementAI } = await import('+game/ai/SettlementAI')
const { BuilderProfession } = await import('+game/professions/BuilderProfession')
const { ProfessionType } = await import('+game/professions/types')
const { World } = await import('+game/world/World')
const { Tile } = await import('+game/world/Tile')

test('four men become builder, hunter, fisher and woodcutter', () => {
    const player = new HumanPlayer()
    const world = new World(Array.from({ length: 64 }, () => Array.from({ length: 64 }, () => new Tile())))
    const game = new Game(world, [player])
    const hall = game.spawnActor(actorByType.Guildhall.actorClass as any, player, [30, 30])!
    const men = [0, 1, 2, 3].map((i) => {
        const man = game.spawnActor(HumanActor, player, [20 + i, 45])!
        man.gender = 'male'
        return man
    })
    const ai = new SettlementAI(game, player) as any
    men[0]!.setProfession(new BuilderProfession(game, men[0]!))
    // No huts yet: the other three cut wood, as in the game.
    ai.assignWorkers(men, hall)
    game.spawnActor(actorByType.HunterHut.actorClass as any, player, [45, 30])
    game.spawnActor(actorByType.FishingHut.actorClass as any, player, [15, 30])
    ai.assignWorkers(men, hall)
    ai.assignWorkers(men, hall)
    expect(men.map((man) => man.profession?.type).sort()).toEqual(
        [ProfessionType.Builder, ProfessionType.Fishing, ProfessionType.Hunter, ProfessionType.Woodcutter],
    )
})

test('a house is started before any fence', () => {
    const player = new HumanPlayer()
    const world = new World(Array.from({ length: 64 }, () => Array.from({ length: 64 }, () => new Tile())))
    const game = new Game(world, [player])
    const hall = game.spawnActor(actorByType.Guildhall.actorClass as any, player, [30, 30])! as any
    hall.woodStock = 5000
    game.spawnActor(actorByType.WoodCamp.actorClass as any, player, [45, 45])
    game.spawnActor(actorByType.HunterHut.actorClass as any, player, [45, 15])
    const man = game.spawnActor(HumanActor, player, [20, 45])!
    man.gender = 'male'
    man.setProfession(new BuilderProfession(game, man))
    ;(new SettlementAI(game, player) as any).updateSettlement()
    const sites = game.actors
        .filter((actor) => actor.type === 'ConstructionSite')
        .map((actor) => (actor as any).buildingType)
    expect(sites).toEqual(['House'])
})
