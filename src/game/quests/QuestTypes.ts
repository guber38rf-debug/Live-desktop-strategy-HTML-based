import type { HeroAttributes } from '+game/actors/units/human/HeroActor'
import type { AdventurerClass } from '+game/actors/units/human/HumanActor'
import type { Equipment } from '+game/actors/units/human/equipment'

export type QuestStatus =
    | 'available'
    | 'in-progress'
    | 'completed'
    | 'failed'
    | 'group-dead'
    | 'partial-death'
    | 'retreated'

export interface QuestHero {
    name: string
    level: number
    class: AdventurerClass
    /** Optional individual hero stats, preserved across sorties and saves. */
    heroAttributes?: HeroAttributes
    /** Alias used by some hero views for the same individual stats. */
    attributes?: HeroAttributes
    /** Optional individual equipment, preserved across sorties and saves. */
    equipment?: Equipment
}

export type QuestExpeditionResult =
    | 'completed'
    | 'failed'
    | 'retreated'
    | 'group-dead'
    | 'partial-death'

export interface QuestExpeditionLogEntry {
    title: string
    result: QuestExpeditionResult
    rewardGold: number
    heroes: QuestHero[]
    successfulQuests: number
    /** Number of heroes lost during this expedition. */
    deadHeroes?: number
    /** Number of heroes who returned from this expedition. */
    survivingHeroes?: number
}

export interface QuestTask {
    id: string
    status: QuestStatus
    title: string
    objective: string
    forestSector: string
    groupSize: number
    skeletonsRemaining: number
    durationGameMs: number
    elapsedGameMs: number
    retryCooldownRealMs: number
    result: string
    heroes: QuestHero[]
    successfulQuests: number
    costGold: number
    /** Vacant slots in the current five-hero party. */
    missingHeroes?: number
    expeditionStage?: 'arrival' | 'waiting' | 'active' | 'returning' | 'payment'
    pendingResult?: QuestExpeditionResult
    pendingKilled?: number
}

export interface QuestState extends QuestTask {
    availableQuests?: QuestTask[]
    expeditionLog: QuestExpeditionLogEntry[]
}

export interface QuestTemplate {
    id: string
    title: string
    objective: string
    requiredSettlementLevel: number
    costGold: number
}

export const QUEST_TEMPLATES: readonly QuestTemplate[] = [
    {
        id: 'forest-undead-001',
        title: 'Очистить лес от нежити',
        objective: 'Найти и уничтожить пять скелетов',
        requiredSettlementLevel: 1,
        costGold: 100,
    },
    {
        id: 'forest-undead-002',
        title: 'Зачистить восточную опушку',
        objective: 'Найти и уничтожить пять скелетов',
        requiredSettlementLevel: 1,
        costGold: 125,
    },
    {
        id: 'forest-undead-003',
        title: 'Проверить лесную тропу',
        objective: 'Найти и уничтожить пять скелетов',
        requiredSettlementLevel: 1,
        costGold: 150,
    },
    {
        id: 'forest-undead-004',
        title: 'Разведать глухую чащу',
        objective: 'Найти и уничтожить пять скелетов',
        requiredSettlementLevel: 1,
        costGold: 175,
    },
    {
        id: 'forest-undead-005',
        title: 'Очистить древний тракт',
        objective: 'Найти и уничтожить пять скелетов',
        requiredSettlementLevel: 2,
        costGold: 250,
    },
    {
        id: 'forest-undead-006',
        title: 'Выбить нежить из оврага',
        objective: 'Найти и уничтожить пять скелетов',
        requiredSettlementLevel: 2,
        costGold: 300,
    },
    {
        id: 'forest-undead-007',
        title: 'Очистить северный бор',
        objective: 'Найти и уничтожить пять скелетов',
        requiredSettlementLevel: 3,
        costGold: 400,
    },
    {
        id: 'forest-undead-008',
        title: 'Уничтожить логово нежити',
        objective: 'Найти и уничтожить пять скелетов',
        requiredSettlementLevel: 4,
        costGold: 600,
    },
]

export const FIRST_QUEST_DURATION_GAME_MS = 600 * 2000
export const HERO_GROUP_RETRY_REAL_MS = 120 * 1000
export const HERO_GROUP_SIZE = 5
export const MAX_QUESTS = 4
export const MAX_EXPEDITION_LOG_ENTRIES = 4
export const HERO_STARTING_LEVEL = 1
export const LEVEL_SUCCESS_BONUS = 0.05
export const MAX_SUCCESS_CHANCE = 0.95
export const DEFAULT_HERO_NAMES = [
    'Воин',
    'Плут',
    'Волшебник',
    'Жрец',
    'Следопыт',
] as const

export const DEFAULT_HERO_CLASSES: readonly AdventurerClass[] = [
    'fighter',
    'rogue',
    'wizard',
    'cleric',
    'ranger',
]

export function createHeroGroup(): QuestHero[] {
    return DEFAULT_HERO_NAMES.map((name, index) => ({
        name,
        level: HERO_STARTING_LEVEL,
        class: DEFAULT_HERO_CLASSES[index]!,
    }))
}

export function getLevelBonus(level: number): number {
    const safeLevel = Number.isFinite(level)
        ? Math.max(HERO_STARTING_LEVEL, Math.floor(level))
        : HERO_STARTING_LEVEL
    return (safeLevel - HERO_STARTING_LEVEL) * LEVEL_SUCCESS_BONUS
}

export function getGroupLevelBonus(heroes: readonly QuestHero[]): number {
    if (!heroes.length) return 0
    const total = heroes.reduce((sum, hero) => sum + getLevelBonus(hero.level), 0)
    return total / heroes.length
}

export function applyLevelBonus(
    baseChance: number,
    heroes: readonly QuestHero[],
): number {
    return Math.min(MAX_SUCCESS_CHANCE, baseChance + getGroupLevelBonus(heroes))
}
