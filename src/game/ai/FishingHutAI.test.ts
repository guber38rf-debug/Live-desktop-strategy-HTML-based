import '+game/actors'
import { BarracksActor } from '+game/actors/buildings/barracks/BarracksActor'
import { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { HunterHutActor } from '+game/actors/buildings/hunterHut/HunterHutActor'
import { VegetableGardenActor } from '+game/actors/buildings/vegetableGarden/VegetableGardenActor'
import { WoodCampActor } from '+game/actors/buildings/woodCamp/WoodCampActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { SettlementAI } from '+game/ai/SettlementAI'
import { Game } from '+game/Game'
import { HumanPlayer } from '+game/player/HumanPlayer'
import { BuilderProfession } from '+game/professions/BuilderProfession'
import { FarmerProfession } from '+game/professions/FarmerProfession'
import { FishingProfession } from '+game/professions/FishingProfession'
import { GuardianProfession } from '+game/professions/GuardianProfession'
import { HunterProfession } from '+game/professions/HunterProfession'
import { WoodcutterProfession } from '+game/professions/WoodcutterProfession'
import { ActorType } from '+game/types'
import { Tile, WaterTile } from '+game/world/Tile'
import { World } from '+game/world/World'

import { afterEach, expect, test } from 'bun:test'

function createTiles(width = 96, height = 72) {
    return Array.from({ length: height }, () =>
        Array.from({ length: width }, () => new Tile()),
    )
}

function fishingVillageFixture() {
    const player = new HumanPlayer()
    const tiles = createTiles()
    const game = new Game(new World(tiles), [player])
    const hall = game.spawnActor(GuildhallActor, player, [20, 20])!
    hall.traits = []
    const woodCamp = game.spawnActor(WoodCampActor, player, [8, 8])!
    const hunterHut = game.spawnActor(HunterHutActor, player, [8, 40])!
    const barracks = game.spawnActor(BarracksActor, player, [44, 14])!
    const garden1 = game.spawnActor(VegetableGardenActor, player, [30, 36])!
    const garden2 = game.spawnActor(VegetableGardenActor, player, [48, 36])!

    const farmer1 = game.spawnActor(HumanActor, player, [18, 34])!
    const farmer2 = game.spawnActor(HumanActor, player, [38, 34])!
    garden1.recruitment.equip(farmer1)
    garden2.recruitment.equip(farmer2)

    const woodcutter = game.spawnActor(HumanActor, player, [12, 12])!
    woodcutter.setProfession(new WoodcutterProfession(game, woodcutter))
    const hunter = game.spawnActor(HumanActor, player, [18, 40])!
    hunterHut.recruitment.equip(hunter)
    const guardian = game.spawnActor(HumanActor, player, [12, 28])!
    guardian.setProfession(new GuardianProfession(game, guardian))

    const ai = new SettlementAI(game, player)
    const update = () =>
        (ai as unknown as { updateSettlement(): void }).updateSettlement()
    const fishingSites = () =>
        game.actors.filter(
            (actor): actor is ConstructionSiteActor =>
                actor instanceof ConstructionSiteActor &&
                actor.buildingType === ActorType.FishingHut,
        )
    const addLake = () => {
        game.world.setMultipleTiles((set) => {
            for (let y = 30; y <= 52; y++) {
                for (let x = 66; x <= 84; x++) {
                    set([x, y], new WaterTile())
                }
            }
        })
    }
    return {
        game,
        player,
        ai,
        update,
        fishingSites,
        addLake,
        woodCamp,
        barracks,
    }
}

afterEach(() => {
    // Each test destroys its own AI instance.
})

test('the settlement AI waits for real constraints, then builds the fishing hut and assigns a fisher', () => {
    const {
        game,
        player,
        ai,
        update,
        fishingSites,
        addLake,
        woodCamp,
        barracks,
    } = fishingVillageFixture()

    // No reachable fishing shore and no builders yet: the AI waits.
    update()
    expect(fishingSites()).toHaveLength(0)

    addLake()
    update()
    expect(fishingSites()).toHaveLength(0)

    // Once a builder exists, the previous failed attempts are retried.
    const firstBuilder = game.spawnActor(HumanActor, player, [20, 28])!
    const firstProfession = new BuilderProfession(game, firstBuilder)
    firstBuilder.setProfession(firstProfession)
    const secondBuilder = game.spawnActor(HumanActor, player, [20, 29])!
    secondBuilder.setProfession(new BuilderProfession(game, secondBuilder))

    update()
    expect(fishingSites()).toHaveLength(1)
    const site = fishingSites()[0]!
    expect(site.remainingWood).toBeGreaterThan(0)

    site.deliver(firstProfession, site.remainingWood)
    const hut = game.actors.find(
        (actor): actor is FishingHutActor => actor instanceof FishingHutActor,
    )
    expect(hut).toBeDefined()
    expect(hut?.fishStock).toBe(0)

    // Existing economy buildings and their workers are preserved.
    expect(game.getActorById(woodCamp.id)).toBe(woodCamp)
    expect(game.getActorById(barracks.id)).toBe(barracks)

    const idle = game.spawnActor(HumanActor, player, [20, 30])!
    update()
    expect(idle.profession).toBeInstanceOf(FishingProfession)
    expect((idle.profession as FishingProfession).hutId).toBe(hut!.id)

    // The settlement does not build a second hut while the level limit is 1.
    update()
    expect(
        game.actors.filter(
            (actor): actor is FishingHutActor => actor instanceof FishingHutActor,
        ),
    ).toHaveLength(1)
    expect(fishingSites()).toHaveLength(0)

    // Existing farmers keep their own gardens while the fisher is preserved.
    const farmers = game.actors.filter(
        (actor): actor is HumanActor =>
            actor instanceof HumanActor &&
            actor.profession instanceof FarmerProfession,
    )
    expect(farmers).toHaveLength(2)
    ai.destroy()
})
