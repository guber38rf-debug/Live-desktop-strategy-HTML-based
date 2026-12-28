import type { Game } from '+game/Game'
import {
    createHeroGroup,
    HERO_GROUP_RETRY_REAL_MS,
    HERO_GROUP_SIZE,
} from '+game/quests/QuestTypes'
import type { QuestHero, QuestState } from '+game/quests/QuestTypes'
import { Emitter } from '+lib/Emitter'

import { afterEach, expect, mock, spyOn, test } from 'bun:test'

import { QuestManager } from './QuestManager'

function createFakeGame(questState?: QuestState) {
    const emitter = new Emitter<{
        tick: undefined
        questChanged: undefined
        settlementLevelChanged: number
    }>('Test')
    const game = {
        emitter,
        actors: [],
        settlementLevel: 1,
        deltaMs: 0,
        speedMultiplier: 1,
        questState,
        spawnActor: () => undefined,
        removeActor: () => undefined,
        getActorById: () => undefined,
        getSettlementGold: () => 0,
        withdrawSettlementGold: () => 0,
    }
    return game as unknown as Game & { emitter: typeof emitter }
}

function createFixture() {
    const game = createFakeGame()
    const manager = new QuestManager(game)
    return { game, manager }
}

async function tick(game: Game, deltaMs: number) {
    game.deltaMs = deltaMs
    await game.emitter.emit('tick')
}

function percentChanceRoll(roll: number) {
    return Math.min(0.999999, Math.max(0, roll))
}

function triggerResolution(manager: QuestManager) {
    ;(manager as unknown as { resolveQuest: () => void }).resolveQuest()
}

function partialOutcomeSpy(...afterPartial: number[]) {
    // 0.5 -> not wiped/retreated; five 0.9 skeleton rolls; 0.05 -> partial death.
    return spyOn(Math, 'random')
        .mockReturnValueOnce(0.5)
        .mockReturnValueOnce(0.9)
        .mockReturnValueOnce(0.9)
        .mockReturnValueOnce(0.9)
        .mockReturnValueOnce(0.9)
        .mockReturnValueOnce(0.9)
        .mockReturnValueOnce(0.05)
        .mockReturnValueOnce(afterPartial[0] ?? 0)
        .mockReturnValue(afterPartial[1] ?? 0)
}

function setFullPartyQuest(game: Game) {
    const quest = game.questState!
    quest.status = 'in-progress'
    quest.expeditionStage = 'active'
    quest.elapsedGameMs = quest.durationGameMs
    quest.retryCooldownRealMs = 0
    quest.heroes = [
        {
            name: 'Воин',
            level: 4,
            class: 'fighter',
            heroAttributes: { strength: 19, agility: 8, intelligence: 7, vitality: 17 },
            equipment: { Hands: 'sword', Armor: 'paddedArmor' },
        },
        {
            name: 'Плут',
            level: 3,
            class: 'rogue',
            heroAttributes: { strength: 12, agility: 20, intelligence: 11, vitality: 9 },
            equipment: { Hands: 'sword', Armor: null },
        },
        {
            name: 'Волшебник',
            level: 5,
            class: 'wizard',
            heroAttributes: { strength: 6, agility: 10, intelligence: 22, vitality: 8 },
            equipment: { Hands: null, Armor: null },
        },
        {
            name: 'Жрец',
            level: 2,
            class: 'cleric',
            heroAttributes: { strength: 10, agility: 9, intelligence: 16, vitality: 15 },
            equipment: { Hands: null, Armor: 'paddedArmor' },
        },
        {
            name: 'Следопыт',
            level: 6,
            class: 'ranger',
            heroAttributes: { strength: 14, agility: 18, intelligence: 12, vitality: 11 },
            equipment: { Hands: 'spear', Armor: null },
        },
    ]
    quest.missingHeroes = 0
    return quest
}

afterEach(() => {
    mock.restore()
})

test('partial death removes 1..4 random heroes, preserves survivors and records counts', () => {
    const { game, manager } = createFixture()
    const quest = setFullPartyQuest(game)
    const original = quest.heroes
    // Partial-death roll 0.05, then 0 -> 1 death, 0 -> first hero.
    const random = partialOutcomeSpy(percentChanceRoll(0), percentChanceRoll(0))

    triggerResolution(manager)

    expect(quest.status).toBe('partial-death')
    expect(quest.heroes).toHaveLength(4)
    expect(quest.missingHeroes).toBe(1)
    expect(quest.retryCooldownRealMs).toBe(HERO_GROUP_RETRY_REAL_MS)
    expect(quest.heroes.map((hero) => hero.name)).toEqual([
        'Плут',
        'Волшебник',
        'Жрец',
        'Следопыт',
    ])
    expect(quest.heroes).toEqual(original.slice(1))
    expect(quest.heroes[0]?.equipment).toEqual({ Hands: 'sword', Armor: null })
    expect(quest.heroes[1]?.heroAttributes?.intelligence).toBe(22)
    expect(quest.expeditionLog[0]).toMatchObject({
        result: 'partial-death',
        deadHeroes: 1,
        survivingHeroes: 4,
        rewardGold: 0,
    })
    expect(quest.result).toContain('погибло')
    expect(quest.result).toContain('выжило')
    expect(random).toHaveBeenCalled()
})

test('partial death can lose up to four heroes and always leaves at least one survivor', () => {
    const { game, manager } = createFixture()
    const quest = setFullPartyQuest(game)
    partialOutcomeSpy(0.999999, 0)

    triggerResolution(manager)

    expect(quest.status).toBe('partial-death')
    expect(quest.heroes).toHaveLength(1)
    expect(quest.heroes[0]?.name).toBe('Следопыт')
    expect(quest.heroes[0]?.level).toBe(6)
    expect(quest.missingHeroes).toBe(4)
    expect(quest.expeditionLog[0]?.deadHeroes).toBe(4)
    expect(quest.expeditionLog[0]?.survivingHeroes).toBe(1)
})

test('recruits newcomers into free slots after cooldown without replacing survivors', async () => {
    const { game, manager } = createFixture()
    const quest = setFullPartyQuest(game)
    partialOutcomeSpy(
        0.01, // 1 death
        0.99, // kills the last hero: Следопыт
    )
    triggerResolution(manager)

    const survivorsBefore = quest.heroes.map((hero) => ({ ...hero }))
    expect(survivorsBefore.map((hero) => hero.name)).toEqual([
        'Воин',
        'Плут',
        'Волшебник',
        'Жрец',
    ])
    expect(quest.missingHeroes).toBe(1)

    // Next quest cannot start while the group is incomplete.
    await tick(game, 0)
    expect(quest.status).toBe('partial-death')
    expect(quest.heroes).toHaveLength(4)

    await tick(game, HERO_GROUP_RETRY_REAL_MS)

    expect(quest.heroes).toHaveLength(HERO_GROUP_SIZE)
    expect(quest.missingHeroes).toBe(0)
    expect(quest.status).toBe('available')

    const survivorsAfter = quest.heroes.filter((hero) =>
        survivorsBefore.some((survivor) => survivor.name === hero.name),
    )
    expect(survivorsAfter).toHaveLength(survivorsBefore.length)
    expect(survivorsAfter).toEqual(survivorsBefore)
    expect(new Set(quest.heroes.map((hero) => hero.name)).size).toBe(5)
    expect(new Set(quest.heroes.map((hero) => hero.class)).size).toBe(5)

    const newcomer = quest.heroes.find((hero) => hero.name === 'Следопыт')
    expect(newcomer).toEqual({
        name: 'Следопыт',
        level: 1,
        class: 'ranger',
    })
})

test('full party wipe outcome remains unchanged', () => {
    const { game, manager } = createFixture()
    const quest = setFullPartyQuest(game)
    spyOn(Math, 'random').mockReturnValue(0.1)

    triggerResolution(manager)

    expect(quest.status).toBe('group-dead')
    expect(quest.heroes).toHaveLength(HERO_GROUP_SIZE)
    expect(quest.heroes.every((hero) => hero.level === 1)).toBe(true)
    expect(quest.retryCooldownRealMs).toBe(HERO_GROUP_RETRY_REAL_MS)
    expect(quest.expeditionLog[0]).toMatchObject({
        result: 'group-dead',
        deadHeroes: 5,
        survivingHeroes: 0,
    })
    expect(quest.result).toBe(
        'Группа героев погибла. Оплата не списана. Новая группа прибудет через 120 секунд.',
    )
})

test('success, normal failure and retreat still resolve as before', () => {
    {
        const { game, manager } = createFixture()
        const quest = setFullPartyQuest(game)
        spyOn(Math, 'random').mockReturnValue(0.5)
        triggerResolution(manager)
        expect(quest.pendingResult).toBe('completed')
        expect(quest.pendingKilled).toBe(5)
        expect(quest.heroes).toHaveLength(HERO_GROUP_SIZE)
        mock.restore()
    }
    {
        const { game, manager } = createFixture()
        const quest = setFullPartyQuest(game)
        spyOn(Math, 'random').mockReturnValue(0.9)
        triggerResolution(manager)
        expect(quest.pendingResult).toBe('failed')
        expect(quest.pendingKilled).toBe(0)
        mock.restore()
    }
    {
        const { game, manager } = createFixture()
        const quest = setFullPartyQuest(game)
        spyOn(Math, 'random').mockReturnValue(0.17)
        triggerResolution(manager)
        expect(quest.pendingResult).toBe('retreated')
        expect(quest.heroes).toHaveLength(HERO_GROUP_SIZE)
        mock.restore()
    }
})

test('save/load preserves partial roster, cooldown, journal counts and hero data', () => {
    const { game, manager } = createFixture()
    const quest = setFullPartyQuest(game)
    partialOutcomeSpy(
        0.3, // 2 deaths
        0, // pick index 0 (Воин)
        0, // pick index 0 of remaining (Плут)
    )
    triggerResolution(manager)
    expect(quest.heroes.map((hero) => hero.name)).toEqual([
        'Волшебник',
        'Жрец',
        'Следопыт',
    ])
    const saved = JSON.parse(JSON.stringify({ questState: quest }))
        .questState as QuestState
    expect(saved.status).toBe('partial-death')
    expect(saved.heroes.map((hero) => hero.name)).toEqual([
        'Волшебник',
        'Жрец',
        'Следопыт',
    ])
    expect(saved.expeditionLog[0]).toMatchObject({
        result: 'partial-death',
        deadHeroes: 2,
        survivingHeroes: 3,
    })

    const loadedGame = createFakeGame(saved)
    const loadedManager = new QuestManager(loadedGame)
    const normalized = loadedGame.questState as QuestState
    expect(normalized.heroes).toHaveLength(3)
    expect(normalized.missingHeroes).toBe(2)
    expect(normalized.retryCooldownRealMs).toBe(HERO_GROUP_RETRY_REAL_MS)
    expect(normalized.heroes[0]).toMatchObject({
        name: 'Волшебник',
        level: 5,
        class: 'wizard',
        equipment: { Hands: null, Armor: null },
        heroAttributes: { intelligence: 22 },
    })
    expect(normalized.heroes.map((hero) => hero.name)).toEqual([
        'Волшебник',
        'Жрец',
        'Следопыт',
    ])
    expect(normalized.expeditionLog[0]).toMatchObject({
        result: 'partial-death',
        deadHeroes: 2,
        survivingHeroes: 3,
    })
    loadedManager.destroy()
    manager.destroy()
})

test('newcomers fill only vacant slots and never duplicate surviving heroes', async () => {
    const { game, manager } = createFixture()
    const quest = game.questState as QuestState
    quest.status = 'partial-death'
    quest.heroes = [
        {
            name: 'Воин',
            level: 7,
            class: 'fighter',
            equipment: { Hands: 'sword', Armor: 'paddedArmor' },
        },
        {
            name: 'Жрец',
            level: 4,
            class: 'cleric',
            equipment: { Hands: null, Armor: 'paddedArmor' },
        },
        {
            name: 'Следопыт',
            level: 2,
            class: 'ranger',
            equipment: { Hands: 'spear', Armor: null },
        },
    ]
    quest.missingHeroes = 2
    quest.retryCooldownRealMs = HERO_GROUP_RETRY_REAL_MS

    await tick(game, HERO_GROUP_RETRY_REAL_MS)

    expect(quest.heroes.map((hero) => hero.name)).toEqual([
        'Воин',
        'Плут',
        'Волшебник',
        'Жрец',
        'Следопыт',
    ])
    expect(quest.heroes[0]?.level).toBe(7)
    expect(quest.heroes[0]?.equipment).toEqual({
        Hands: 'sword',
        Armor: 'paddedArmor',
    })
    expect(quest.heroes[3]?.level).toBe(4)
    expect(quest.heroes[4]?.level).toBe(2)
    expect(quest.heroes[1]).toEqual({
        name: 'Плут',
        level: 1,
        class: 'rogue',
    })
    expect(quest.heroes[2]).toEqual({
        name: 'Волшебник',
        level: 1,
        class: 'wizard',
    })
    expect(quest.missingHeroes).toBe(0)
    manager.destroy()
})

test('fresh group helper is still complete', () => {
    expect(createHeroGroup()).toHaveLength(HERO_GROUP_SIZE)
})
