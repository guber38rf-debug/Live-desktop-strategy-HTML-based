import { isGuildhallActor, isHumanActor } from '+game/actors/helpers'
import { type GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import {
    findHallRoute,
    getHallApproachPositions,
    getTraderEdgePositions,
} from '+game/actors/buildings/guildhall/TraderActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import type { Game } from '+game/Game'
import { type Player } from '+game/player/types'
import type { Position } from '+game/types'
import { isSamePosition } from '+helpers/math'

import {
    applyLevelBonus,
    createHeroGroup,
    DEFAULT_HERO_CLASSES,
    DEFAULT_HERO_NAMES,
    FIRST_QUEST_DURATION_GAME_MS,
    HERO_GROUP_RETRY_REAL_MS,
    HERO_GROUP_SIZE,
    HERO_STARTING_LEVEL,
    MAX_EXPEDITION_LOG_ENTRIES,
    MAX_QUESTS,
    QUEST_TEMPLATES,
    type QuestExpeditionLogEntry,
    type QuestExpeditionResult,
    type QuestHero,
    type QuestState,
    type QuestTask,
    type QuestTemplate,
} from './QuestTypes'

const SKELETON_COUNT = 5
const BASE_SURVIVAL_CHANCE = 0.7
const BASE_AVOID_RETREAT_CHANCE = 0.65
const BASE_SKELETON_KILL_CHANCE = 0.75
const BASE_PARTIAL_DEATH_CHANCE = 0.15
const GROUP_DEPARTURE_DELAY_REAL_MS = 5000
const PATH_RETRY_TICKS = 2
const VALID_HERO_CLASSES = ['fighter', 'rogue', 'wizard', 'cleric', 'ranger'] as const

type AdventurerPhase =
    | 'none'
    | 'travelingToHall'
    | 'gathering'
    | 'departing'
    | 'left'
    | 'returningToHall'
    | 'waitingForPayment'

export class QuestManager {
    private destroyed = false
    private adventurers: HumanActor[] = []
    private gatherTargets = new Map<string, Position>()
    private departureTargets = new Map<string, Position>()
    private spawnPositions = new Map<string, Position>()
    private retryTicks = new Map<string, number>()
    private departureDelayRealMs = 0
    private phase: AdventurerPhase = 'none'
    private nextTemplateCursor = 0

    private readonly onSettlementLevelChanged = () => {
        if (this.destroyed) return

        const quest = this.game.questState
        if (!quest) return
        if (this.fillAvailableQuests(quest)) {
            this.game.emitter.emit('questChanged')
        }
    }

    private readonly onTick = () => {
        if (this.destroyed) return

        const quest = this.game.questState
        if (!quest) return

        const realDelta = this.game.deltaMs / Math.max(1, this.game.speedMultiplier)

        if (quest.status === 'group-dead') {
            const remaining = Math.max(0, quest.retryCooldownRealMs - realDelta)
            quest.retryCooldownRealMs = remaining

            if (remaining <= 0) {
                this.startQuest()
            } else {
                this.game.emitter.emit('questChanged')
            }
            return
        }

        if (quest.status === 'partial-death') {
            const remaining = Math.max(0, quest.retryCooldownRealMs - realDelta)
            quest.retryCooldownRealMs = remaining

            if (remaining <= 0) {
                this.replenishHeroGroup(quest)
                this.completeActiveQuest(quest)
                this.startQuest()
            } else {
                this.game.emitter.emit('questChanged')
            }
            return
        }

        if (
            quest.status === 'completed' ||
            quest.status === 'failed' ||
            quest.status === 'retreated'
        ) {
            this.completeActiveQuest(quest)
            return
        }

        if (quest.status === 'available') {
            this.startQuest()
            return
        }

        if (quest.status !== 'in-progress') return

        this.updateAdventurers(realDelta)

        if (quest.expeditionStage === 'active' && this.phase === 'left') {
            quest.elapsedGameMs = Math.min(
                quest.durationGameMs,
                quest.elapsedGameMs + this.game.deltaMs,
            )

            if (quest.elapsedGameMs >= quest.durationGameMs) {
                this.resolveQuest()
            }
        }

        this.game.emitter.emit('questChanged')
    }

    constructor(private readonly game: Game) {
        if (!game.questState) {
            game.questState = this.createInitialQuest()
        }
        this.ensureQuestGroup(game.questState)
        this.ensureAvailableQuests(game.questState)

        if (game.questState.status === 'available') {
            this.startQuest()
        } else if (game.questState.status === 'in-progress') {
            this.restoreAdventurers()
        }

        game.emitter.on('tick', this.onTick)
        game.emitter.on('settlementLevelChanged', this.onSettlementLevelChanged)
    }

    destroy() {
        this.destroyed = true
        this.game.emitter.off('tick', this.onTick)
        this.game.emitter.off('settlementLevelChanged', this.onSettlementLevelChanged)
    }

    private createInitialQuest(): QuestState {
        const template = QUEST_TEMPLATES[0]!
        return {
            ...this.createTaskFromTemplate(template, createHeroGroup(), 0),
            availableQuests: [],
            expeditionLog: [],
        }
    }

    private ensureQuestGroup(quest: QuestState) {
        quest.heroes = this.normalizeHeroes(quest.heroes)
        quest.groupSize = HERO_GROUP_SIZE
        quest.missingHeroes = Math.max(0, HERO_GROUP_SIZE - quest.heroes.length)
        quest.successfulQuests = Number.isFinite(quest.successfulQuests)
            ? Math.max(0, Math.floor(quest.successfulQuests))
            : 0

        const template = QUEST_TEMPLATES.find((item) => item.id === quest.id)
        if (!Number.isFinite(quest.costGold) || quest.costGold < 0) {
            quest.costGold = template?.costGold ?? 100
        }

        if (quest.status === 'in-progress' && !quest.expeditionStage) {
            quest.expeditionStage = 'arrival'
        }

        this.ensureExpeditionLog(quest)
    }

    private normalizeHeroes(storedHeroes: unknown): QuestHero[] {
        if (!Array.isArray(storedHeroes) || storedHeroes.length === 0) {
            return createHeroGroup()
        }

        const fallbackGroup = createHeroGroup()
        const heroes: QuestHero[] = []

        for (
            let index = 0;
            index < Math.min(storedHeroes.length, HERO_GROUP_SIZE);
            index++
        ) {
            const raw = storedHeroes[index]
            if (!raw || typeof raw !== 'object') continue
            const hero = raw as Partial<QuestHero> & Record<string, unknown>
            const { name, level, class: heroClass, ...extra } = hero
            const fallback = fallbackGroup[index] ?? fallbackGroup[0]!
            heroes.push({
                ...extra,
                name:
                    typeof name === 'string' && name.trim()
                        ? name
                        : fallback.name,
                level: Number.isFinite(level)
                    ? Math.max(HERO_STARTING_LEVEL, Math.floor(level!))
                    : HERO_STARTING_LEVEL,
                class: VALID_HERO_CLASSES.includes(heroClass as QuestHero['class'])
                    ? (heroClass as QuestHero['class'])
                    : fallback.class,
            })
        }

        return heroes.length ? heroes : createHeroGroup()
    }

    private createTaskFromTemplate(
        template: QuestTemplate,
        heroes: readonly QuestHero[],
        successfulQuests: number,
    ): QuestTask {
        return {
            id: template.id,
            status: 'available',
            title: template.title,
            objective: template.objective,
            forestSector: this.findForestSector(),
            groupSize: HERO_GROUP_SIZE,
            skeletonsRemaining: SKELETON_COUNT,
            durationGameMs: FIRST_QUEST_DURATION_GAME_MS,
            elapsedGameMs: 0,
            retryCooldownRealMs: 0,
            result: '',
            heroes: heroes.map((hero) => ({ ...hero })),
            successfulQuests,
            costGold: template.costGold,
            missingHeroes: Math.max(0, HERO_GROUP_SIZE - heroes.length),
        }
    }

    private normalizeAvailableQuest(entry: unknown): QuestTask | undefined {
        if (!entry || typeof entry !== 'object') return undefined
        const raw = entry as Partial<QuestTask>
        const template = QUEST_TEMPLATES.find((item) => item.id === raw.id)
        if (!template) return undefined
        const heroes = this.normalizeHeroes(raw.heroes)

        return {
            id: template.id,
            status: 'available',
            title:
                typeof raw.title === 'string' && raw.title ? raw.title : template.title,
            objective:
                typeof raw.objective === 'string' && raw.objective
                    ? raw.objective
                    : template.objective,
            forestSector:
                typeof raw.forestSector === 'string' && raw.forestSector
                    ? raw.forestSector
                    : this.findForestSector(),
            groupSize: HERO_GROUP_SIZE,
            skeletonsRemaining: Number.isFinite(raw.skeletonsRemaining)
                ? Math.max(0, Math.floor(raw.skeletonsRemaining!))
                : SKELETON_COUNT,
            durationGameMs: Number.isFinite(raw.durationGameMs)
                ? Math.max(0, raw.durationGameMs!)
                : FIRST_QUEST_DURATION_GAME_MS,
            elapsedGameMs: 0,
            retryCooldownRealMs: 0,
            result: typeof raw.result === 'string' ? raw.result : '',
            heroes,
            successfulQuests: Number.isFinite(raw.successfulQuests)
                ? Math.max(0, Math.floor(raw.successfulQuests!))
                : 0,
            costGold: template.costGold,
            missingHeroes: Math.max(0, HERO_GROUP_SIZE - heroes.length),
        }
    }

    private ensureAvailableQuests(quest: QuestState) {
        const stored = Array.isArray(quest.availableQuests)
            ? quest.availableQuests
            : []
        const seen = new Set<string>([quest.id])
        const available: QuestTask[] = []

        for (const entry of stored) {
            if (available.length >= MAX_QUESTS - 1) break
            const task = this.normalizeAvailableQuest(entry)
            if (!task || seen.has(task.id)) continue
            seen.add(task.id)
            available.push(task)
        }

        quest.availableQuests = available
        this.fillAvailableQuests(quest)
    }

    private pickNextEligibleTemplate(usedIds: ReadonlySet<string>) {
        for (let offset = 0; offset < QUEST_TEMPLATES.length; offset++) {
            const index = (this.nextTemplateCursor + offset) % QUEST_TEMPLATES.length
            const template = QUEST_TEMPLATES[index]!
            if (template.requiredSettlementLevel > this.game.settlementLevel) {
                continue
            }
            if (usedIds.has(template.id)) continue
            this.nextTemplateCursor = (index + 1) % QUEST_TEMPLATES.length
            return template
        }
        return
    }

    private fillAvailableQuests(quest: QuestState): boolean {
        const available = (quest.availableQuests ??= [])
        const usedIds = new Set<string>([quest.id, ...available.map((task) => task.id)])
        let added = false

        while (1 + available.length < MAX_QUESTS) {
            const template = this.pickNextEligibleTemplate(usedIds)
            if (!template) break
            available.push(
                this.createTaskFromTemplate(
                    template,
                    quest.heroes,
                    quest.successfulQuests,
                ),
            )
            usedIds.add(template.id)
            added = true
        }

        return added
    }

    private syncGroupToAvailableQuests(quest: QuestState) {
        const missingHeroes = Math.max(0, HERO_GROUP_SIZE - quest.heroes.length)
        quest.missingHeroes = missingHeroes
        for (const task of quest.availableQuests ?? []) {
            task.heroes = quest.heroes.map((hero) => ({ ...hero }))
            task.successfulQuests = quest.successfulQuests
            task.groupSize = HERO_GROUP_SIZE
            task.missingHeroes = missingHeroes
        }
    }

    private applyTaskToQuest(quest: QuestState, task: QuestTask) {
        quest.id = task.id
        quest.status = task.status
        quest.title = task.title
        quest.objective = task.objective
        quest.forestSector = task.forestSector
        quest.groupSize = task.groupSize
        quest.skeletonsRemaining = task.skeletonsRemaining
        quest.durationGameMs = task.durationGameMs
        quest.elapsedGameMs = task.elapsedGameMs
        quest.retryCooldownRealMs = task.retryCooldownRealMs
        quest.result = task.result
        quest.heroes = task.heroes.map((hero) => ({ ...hero }))
        quest.successfulQuests = task.successfulQuests
        quest.costGold = task.costGold
        quest.missingHeroes = Math.max(0, HERO_GROUP_SIZE - quest.heroes.length)
        quest.expeditionStage = undefined
        quest.pendingResult = undefined
        quest.pendingKilled = undefined
    }

    private completeActiveQuest(quest: QuestState) {
        this.syncGroupToAvailableQuests(quest)
        const available = quest.availableQuests ?? []
        let next: QuestTask | undefined

        if (quest.status === 'failed') {
            const eligible = QUEST_TEMPLATES.filter(
                (template) =>
                    template.requiredSettlementLevel <= this.game.settlementLevel &&
                    template.id !== quest.id,
            )

            if (eligible.length > 0) {
                const selected = eligible[Math.floor(Math.random() * eligible.length)]!
                const queuedIndex = available.findIndex(
                    (task) => task.id === selected.id,
                )

                next =
                    queuedIndex >= 0
                        ? available.splice(queuedIndex, 1)[0]
                        : this.createTaskFromTemplate(
                              selected,
                              quest.heroes,
                              quest.successfulQuests,
                          )
            }
        }

        if (!next) next = available.shift()

        if (next) {
            this.applyTaskToQuest(quest, next)
        } else {
            const template = this.pickNextEligibleTemplate(new Set())
            if (template) {
                this.applyTaskToQuest(
                    quest,
                    this.createTaskFromTemplate(
                        template,
                        quest.heroes,
                        quest.successfulQuests,
                    ),
                )
            }
        }

        this.fillAvailableQuests(quest)
        this.game.emitter.emit('questChanged')
    }

    private ensureExpeditionLog(quest: QuestState) {
        const stored = Array.isArray(quest.expeditionLog)
            ? quest.expeditionLog
            : []
        const validResults: QuestExpeditionResult[] = [
            'completed',
            'failed',
            'retreated',
            'group-dead',
            'partial-death',
        ]

        quest.expeditionLog = stored
            .filter(
                (entry): entry is QuestExpeditionLogEntry =>
                    !!entry && typeof entry === 'object',
            )
            .slice(0, MAX_EXPEDITION_LOG_ENTRIES)
            .map((entry) => {
                const heroes = this.normalizeHeroes(entry.heroes)
                const result = validResults.includes(entry.result)
                    ? entry.result
                    : 'failed'
                const fallbackDead =
                    result === 'group-dead'
                        ? HERO_GROUP_SIZE
                        : result === 'partial-death'
                          ? Math.max(0, HERO_GROUP_SIZE - heroes.length)
                          : 0
                const fallbackSurviving =
                    result === 'group-dead'
                        ? 0
                        : result === 'partial-death'
                          ? heroes.length
                          : HERO_GROUP_SIZE
                const deadHeroes = Number.isFinite(entry.deadHeroes)
                    ? Math.max(
                          0,
                          Math.min(HERO_GROUP_SIZE, Math.floor(entry.deadHeroes!)),
                      )
                    : fallbackDead
                const survivingHeroes = Number.isFinite(entry.survivingHeroes)
                    ? Math.max(
                          0,
                          Math.min(
                              HERO_GROUP_SIZE,
                              Math.floor(entry.survivingHeroes!),
                          ),
                      )
                    : fallbackSurviving

                return {
                    title: typeof entry.title === 'string' ? entry.title : '',
                    result,
                    rewardGold: Number.isFinite(entry.rewardGold)
                        ? Math.max(0, Math.floor(entry.rewardGold))
                        : 0,
                    heroes,
                    successfulQuests: Number.isFinite(entry.successfulQuests)
                        ? Math.max(0, Math.floor(entry.successfulQuests))
                        : 0,
                    deadHeroes,
                    survivingHeroes,
                }
            })
    }

    private recordExpedition(
        quest: QuestState,
        result: QuestExpeditionResult,
        rewardGold: number,
        counts?: { deadHeroes: number; survivingHeroes: number },
    ) {
        const deadHeroes =
            counts?.deadHeroes ?? (result === 'group-dead' ? HERO_GROUP_SIZE : 0)
        const survivingHeroes =
            counts?.survivingHeroes ??
            (result === 'group-dead' ? 0 : quest.heroes.length)
        quest.expeditionLog = [
            {
                title: quest.title,
                result,
                rewardGold,
                heroes: quest.heroes.map((hero) => ({ ...hero })),
                successfulQuests: quest.successfulQuests,
                deadHeroes,
                survivingHeroes,
            },
            ...quest.expeditionLog,
        ].slice(0, MAX_EXPEDITION_LOG_ENTRIES)
    }

    private findForestSector(): string {
        const trees = this.game.actors.filter(
            (actor) => actor.constructor.name === 'TreeActor',
        )

        if (!trees.length) return 'Лесной сектор'

        const tree = trees[
            Math.floor(Math.random() * trees.length)
        ] as (typeof trees)[number] & { position?: Position }

        if (!tree.position) return 'Лесной сектор'

        return `Сектор ${Math.floor(tree.position[0])}:${Math.floor(tree.position[1])}`
    }

    private getQuestGuildhall(): GuildhallActor | undefined {
        return this.game.actors.find(isGuildhallActor)
    }

    private getAdventurerPlayer(): Player | undefined {
        return this.getQuestGuildhall()?.player
    }

    private collectSpawnPositions(anchor: Position, count: number): Position[] {
        const directions: Position[] = [
            [0, -1],
            [-1, 0],
            [1, 0],
            [0, 1],
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
        ]
        const positions: Position[] = []
        const visited = new Set<string>()
        const queue: Position[] = [[anchor[0], anchor[1]]]
        visited.add(`${anchor[0]}:${anchor[1]}`)

        for (
            let index = 0;
            index < queue.length && positions.length < count;
            index++
        ) {
            const position = queue[index]!
            positions.push(position)

            for (const [dx, dy] of directions) {
                const next: Position = [position[0] + dx, position[1] + dy]
                const key = `${next[0]}:${next[1]}`
                if (visited.has(key)) continue
                visited.add(key)

                if (!this.game.world.hasTile(next)) continue
                if (!this.game.pf.canStandOnGround(next)) continue
                if (!this.game.pf.canStep(position, next)) continue
                queue.push(next)
            }
        }

        return positions
    }

    private findEdgeSpawnPositions(
        hall: GuildhallActor,
        count: number,
    ): Position[] | undefined {
        this.game.pf.update()
        const [width, height] = this.game.world.getSize()
        const anchors = getTraderEdgePositions(width, height).filter(
            (position) => {
                if (!this.game.pf.canStandOnGround(position)) return false

                const outbound = findHallRoute(this.game, hall, position)
                if (!outbound) return false

                return !!this.game.pf.findRoute(outbound.target, [
                    { target: position, positions: [position] },
                ])
            },
        )

        for (const anchor of anchors) {
            const positions = this.collectSpawnPositions(anchor, count)
            if (positions.length >= count) return positions.slice(0, count)
        }

        // Narrow or segmented edges may not offer all five spots around a
        // single anchor. Combine connected spots from every valid edge anchor
        // so the whole group still arrives through the standard edge spawns.
        const positions: Position[] = []
        const used = new Set<string>()
        for (const anchor of anchors) {
            for (const position of this.collectSpawnPositions(anchor, count)) {
                const key = `${position[0]}:${position[1]}`
                if (used.has(key)) continue
                used.add(key)
                positions.push(position)
                if (positions.length >= count) return positions
            }
        }

        return
    }

    private spawnAdventurers(
        player: Player,
        spawnPositions: Position[],
        expectedCount = HERO_GROUP_SIZE,
    ): boolean {
        const quest = this.game.questState
        if (!quest) return false

        this.adventurers = []
        this.spawnPositions.clear()

        for (const position of spawnPositions) {
            if (this.adventurers.length >= expectedCount) break

            const hero = this.game.spawnActor(HumanActor, player, position)
            if (!hero) continue

            const index = this.adventurers.length
            hero.isAdventurer = true
            hero.name = quest.heroes[index]?.name ?? DEFAULT_HERO_NAMES[index]!
            hero.adventurerClass = quest.heroes[index]?.class ?? 'fighter'
            this.adventurers.push(hero)
            this.spawnPositions.set(hero.id, [position[0], position[1]])
        }

        if (this.adventurers.length !== expectedCount) {
            this.removeAdventurers()
            return false
        }
        return true
    }

    private assignGatherTargets(hall: GuildhallActor): boolean {
        this.gatherTargets.clear()
        const approaches = getHallApproachPositions(this.game, hall)
        const used = new Set<string>()

        for (const hero of this.adventurers) {
            let route: ReturnType<typeof findHallRoute>

            for (const preferred of approaches) {
                if (used.has(preferred.join(','))) continue
                const candidate = findHallRoute(
                    this.game,
                    hall,
                    hero.position,
                    preferred,
                )
                if (!candidate || !isSamePosition(candidate.target, preferred)) {
                    continue
                }
                route = candidate
                break
            }

            route ??= findHallRoute(this.game, hall, hero.position)
            if (!route) return false

            const target: Position = [route.target[0], route.target[1]]
            used.add(target.join(','))
            this.gatherTargets.set(hero.id, target)
            hero.cancelPath()
            hero.path = route.path.map((step) => ({ ...step }))
            this.retryTicks.delete(hero.id)
        }

        return true
    }

    private spawnEdgeGroup(
        player: Player,
        hall: GuildhallActor,
        expectedCount = HERO_GROUP_SIZE,
    ): boolean {
        if (expectedCount <= 0) return false
        const spawnPositions = this.findEdgeSpawnPositions(hall, expectedCount)
        if (!spawnPositions) return false

        this.removeAdventurers()
        this.phase = 'travelingToHall'
        if (
            !this.spawnAdventurers(player, spawnPositions, expectedCount) ||
            !this.assignGatherTargets(hall)
        ) {
            this.removeAdventurers()
            return false
        }
        return true
    }

    private startQuest(): boolean {
        const quest = this.game.questState
        if (!quest) return false

        const hall = this.getQuestGuildhall()
        const player = this.getAdventurerPlayer()
        if (!hall || !player) return false

        this.ensureQuestGroup(quest)
        if (quest.heroes.length < HERO_GROUP_SIZE) {
            quest.missingHeroes = HERO_GROUP_SIZE - quest.heroes.length
            if (quest.status === 'available') {
                quest.status = 'partial-death'
                quest.retryCooldownRealMs = Math.max(
                    quest.retryCooldownRealMs,
                    HERO_GROUP_RETRY_REAL_MS,
                )
            }
            return false
        }
        if (!this.spawnEdgeGroup(player, hall)) return false

        quest.status = 'in-progress'
        quest.elapsedGameMs = 0
        quest.skeletonsRemaining = SKELETON_COUNT
        quest.retryCooldownRealMs = 0
        quest.expeditionStage = 'arrival'
        quest.pendingResult = undefined
        quest.pendingKilled = undefined
        quest.result = 'Пять героев направляются к ратуше.'
        quest.forestSector = this.findForestSector()

        this.game.emitter.emit('questChanged')
        return true
    }

    private restoreAdventurers() {
        const quest = this.game.questState
        const hall = this.getQuestGuildhall()
        const player = this.getAdventurerPlayer()
        if (!quest || !hall || !player) {
            this.phase = 'none'
            return
        }

        const stage = quest.expeditionStage ?? 'arrival'
        const saved = this.game.actors.filter(
            (actor): actor is HumanActor => isHumanActor(actor) && actor.isAdventurer,
        )

        if (stage === 'active' && saved.length === 0) {
            this.phase = 'left'
            return
        }

        if (saved.length === HERO_GROUP_SIZE) {
            this.adventurers = saved
            for (const [index, hero] of this.adventurers.entries()) {
                hero.player = player
                hero.name = quest.heroes[index]?.name ?? hero.name
                hero.adventurerClass = quest.heroes[index]?.class ?? 'fighter'
            }

            if (!this.assignGatherTargets(hall)) {
                this.adventurers = []
                this.gatherTargets.clear()
                this.phase = 'none'
                return
            }

            this.spawnPositions.clear()
            this.departureTargets.clear()
            this.retryTicks.clear()
            this.departureDelayRealMs = 0

            if (stage === 'waiting') {
                this.phase = 'gathering'
            } else if (stage === 'returning') {
                this.phase = 'returningToHall'
            } else if (stage === 'payment') {
                // Герои должны физически дойти до ратуши до списания золота.
                this.phase = 'returningToHall'
            } else {
                this.phase = 'travelingToHall'
            }
            return
        }

        if (stage === 'active') {
            this.phase = 'left'
            return
        }

        if (!this.spawnEdgeGroup(player, hall)) {
            this.phase = 'none'
            return
        }

        if (stage === 'returning' || stage === 'payment') {
            this.phase = 'returningToHall'
        }
    }

    private updateAdventurers(realDelta: number) {
        if (this.phase === 'none') {
            this.restoreAdventurers()
            if (this.phase === 'none') return
        }

        this.adventurers = this.adventurers.filter((hero) => {
            if (this.game.getActorById(hero.id) === hero) return true

            this.gatherTargets.delete(hero.id)
            this.departureTargets.delete(hero.id)
            this.spawnPositions.delete(hero.id)
            this.retryTicks.delete(hero.id)
            return false
        })

        if (this.phase === 'travelingToHall') {
            this.updateArrivingAtHall()
        } else if (this.phase === 'gathering') {
            const quest = this.game.questState
            const player = this.getAdventurerPlayer()
            if (!quest || !player) return

            if (this.game.getSettlementGold(player) < quest.costGold) {
                this.departureDelayRealMs = GROUP_DEPARTURE_DELAY_REAL_MS
                const message = `Герои ждут оплаты задания: требуется ${quest.costGold} золота.`
                if (quest.result !== message) {
                    quest.result = message
                    this.game.emitter.emit('questChanged')
                }
                return
            }

            this.departureDelayRealMs = Math.max(
                0,
                this.departureDelayRealMs - realDelta,
            )
            if (this.departureDelayRealMs <= 0) this.beginDeparture()
        } else if (this.phase === 'departing') {
            this.updateDepartedHeroes()
        } else if (this.phase === 'returningToHall') {
            this.updateArrivingAtHall()
        } else if (this.phase === 'waitingForPayment') {
            this.completeReturnedQuest()
        }
    }

    private updateArrivingAtHall() {
        const hall = this.getQuestGuildhall()
        if (!hall) return

        let allArrived =
            this.adventurers.length > 0 &&
            this.adventurers.length === HERO_GROUP_SIZE

        for (const hero of this.adventurers) {
            const target = this.gatherTargets.get(hero.id)
            if (!target) {
                allArrived = false
                continue
            }
            if (isSamePosition(hero.position, target)) continue

            allArrived = false
            if (hero.hasPath() || hero.isFindingPath) continue

            const retries = this.retryTicks.get(hero.id) ?? 0
            if (retries > 0) {
                this.retryTicks.set(hero.id, retries - 1)
                continue
            }

            const route = findHallRoute(this.game, hall, hero.position, target)
            if (!route) {
                this.retryTicks.set(hero.id, PATH_RETRY_TICKS)
                continue
            }

            const nextTarget: Position = [route.target[0], route.target[1]]
            this.gatherTargets.set(hero.id, nextTarget)
            hero.path = route.path.map((step) => ({ ...step }))
        }

        if (allArrived) {
            this.retryTicks.clear()
            if (this.phase === 'returningToHall') {
                this.completeReturnedQuest()
            } else {
                this.phase = 'gathering'
                const quest = this.game.questState
                if (quest) {
                    quest.expeditionStage = 'waiting'
                    quest.result = `Герои прибыли. Для отправки требуется ${quest.costGold} золота.`
                    this.game.emitter.emit('questChanged')
                }
                this.departureDelayRealMs = GROUP_DEPARTURE_DELAY_REAL_MS
            }
        }
    }

    private findReachableEdgeExit(hero: HumanActor): Position | undefined {
        this.game.pf.update()
        const [width, height] = this.game.world.getSize()

        for (const position of getTraderEdgePositions(width, height)) {
            if (!this.game.pf.canStandOnGround(position)) continue
            const route = this.game.pf.findRoute(hero.position, [
                { target: position, positions: [position] },
            ])
            if (route) return [position[0], position[1]]
        }
        return
    }

    private beginDeparture() {
        if (this.phase === 'departing' || this.phase === 'left') return
        this.phase = 'departing'
        this.departureTargets.clear()
        this.retryTicks.clear()
        this.game.pf.update()

        for (const hero of this.adventurers) {
            const exit = this.findReachableEdgeExit(hero)
            if (!exit) continue

            const target: Position = [exit[0], exit[1]]
            this.departureTargets.set(hero.id, target)
            const route = this.game.pf.findRoute(hero.position, [
                { target, positions: [target] },
            ])
            if (!route) continue

            hero.cancelPath()
            hero.path = route.path.map((step) => ({ ...step }))
        }

        const quest = this.game.questState
        if (quest) {
            quest.result = 'Группа из пяти героев покинула поселение и направилась в лес.'
            this.game.emitter.emit('questChanged')
        }
    }

    private updateDepartedHeroes() {
        this.adventurers = this.adventurers.filter((hero) => {
            if (this.game.getActorById(hero.id) !== hero) {
                this.departureTargets.delete(hero.id)
                this.spawnPositions.delete(hero.id)
                this.retryTicks.delete(hero.id)
                return false
            }

            let target = this.departureTargets.get(hero.id)
            if (!target) {
                const exit = this.findReachableEdgeExit(hero)
                if (!exit) return true
                target = [exit[0], exit[1]]
                this.departureTargets.set(hero.id, target)
            }

            if (isSamePosition(hero.position, target)) {
                this.game.removeActor(hero)
                this.departureTargets.delete(hero.id)
                this.spawnPositions.delete(hero.id)
                this.retryTicks.delete(hero.id)
                return false
            }

            if (hero.hasPath() || hero.isFindingPath) return true

            const retries = this.retryTicks.get(hero.id) ?? 0
            if (retries > 0) {
                this.retryTicks.set(hero.id, retries - 1)
                return true
            }

            this.game.pf.update()
            const route = this.game.pf.findRoute(hero.position, [
                { target, positions: [target] },
            ])
            if (!route) {
                this.retryTicks.set(hero.id, PATH_RETRY_TICKS)
                return true
            }

            hero.path = route.path.map((step) => ({ ...step }))
            return true
        })

        if (this.phase === 'departing' && this.adventurers.length === 0) {
            this.phase = 'left'
            this.departureTargets.clear()
            this.retryTicks.clear()
            const quest = this.game.questState
            if (quest) {
                quest.expeditionStage = 'active'
                quest.elapsedGameMs = 0
                quest.result = 'Все пять героев покинули поселение. Задание началось.'
                this.game.emitter.emit('questChanged')
            }
        }
    }

    private removeAdventurers() {
        for (const hero of this.adventurers) {
            if (this.game.getActorById(hero.id) === hero) {
                this.game.removeActor(hero)
            }
        }

        const remaining = this.game.actors.filter(
            (actor): actor is HumanActor => isHumanActor(actor) && actor.isAdventurer,
        )
        for (const hero of remaining) this.game.removeActor(hero)

        this.adventurers = []
        this.gatherTargets.clear()
        this.departureTargets.clear()
        this.spawnPositions.clear()
        this.retryTicks.clear()
        this.departureDelayRealMs = 0
        this.phase = 'none'
    }

    private resolveQuest() {
        const quest = this.game.questState
        if (!quest || quest.expeditionStage !== 'active') return

        this.ensureQuestGroup(quest)
        this.removeAdventurers()

        const roll = Math.random()
        const survivalChance = applyLevelBonus(BASE_SURVIVAL_CHANCE, quest.heroes)
        const avoidRetreatChance = applyLevelBonus(
            BASE_AVOID_RETREAT_CHANCE,
            quest.heroes,
        )

        if (roll < 1 - survivalChance) {
            quest.status = 'group-dead'
            quest.expeditionStage = undefined
            quest.pendingResult = undefined
            quest.pendingKilled = undefined
            quest.retryCooldownRealMs = HERO_GROUP_RETRY_REAL_MS
            this.recordExpedition(quest, 'group-dead', 0)
            quest.heroes = createHeroGroup()
            quest.missingHeroes = 0
            quest.successfulQuests = 0
            this.syncGroupToAvailableQuests(quest)
            quest.result =
                'Группа героев погибла. Оплата не списана. Новая группа прибудет через 120 секунд.'
            this.game.emitter.emit('questChanged')
            return
        }

        if (roll < 1 - avoidRetreatChance) {
            quest.pendingResult = 'retreated'
            quest.pendingKilled = 0
            quest.result = 'Группа отступила и возвращается в поселение.'
        } else {
            const killChance = applyLevelBonus(BASE_SKELETON_KILL_CHANCE, quest.heroes)
            let killed = 0
            for (let i = 0; i < SKELETON_COUNT; i++) {
                if (Math.random() < killChance) killed++
            }

            if (
                Math.random() < BASE_PARTIAL_DEATH_CHANCE &&
                this.resolvePartialDeath(quest)
            ) {
                return
            }

            quest.pendingKilled = killed
            quest.pendingResult =
                killed === SKELETON_COUNT ? 'completed' : 'failed'
            quest.skeletonsRemaining = SKELETON_COUNT - killed
            quest.result =
                `Группа возвращается в поселение. Уничтожено скелетов: ${killed} из ${SKELETON_COUNT}.`
        }

        quest.expeditionStage = 'returning'
        quest.elapsedGameMs = quest.durationGameMs

        const hall = this.getQuestGuildhall()
        const player = this.getAdventurerPlayer()
        if (!hall || !player || !this.spawnEdgeGroup(player, hall)) {
            this.phase = 'none'
            quest.result = 'Герои завершили поход. Ожидается возможность вернуться в поселение.'
        } else {
            this.phase = 'returningToHall'
        }

        this.game.emitter.emit('questChanged')
    }

    private resolvePartialDeath(quest: QuestState): boolean {
        const roster = quest.heroes.length ? quest.heroes : createHeroGroup()
        const maxDead = Math.min(HERO_GROUP_SIZE - 1, roster.length - 1)
        if (maxDead < 1) return false

        const deadCount = Math.min(
            maxDead,
            1 + Math.floor(Math.random() * maxDead),
        )
        const aliveIndices = new Set(roster.map((_, index) => index))

        for (let lost = 0; lost < deadCount; lost++) {
            const remaining = [...aliveIndices]
            const pickIndex = Math.min(
                remaining.length - 1,
                Math.floor(Math.random() * remaining.length),
            )
            aliveIndices.delete(remaining[pickIndex]!)
        }

        const survivors = roster
            .filter((_, index) => aliveIndices.has(index))
            .map((hero) => ({ ...hero }))

        quest.heroes = survivors
        quest.missingHeroes = Math.max(0, HERO_GROUP_SIZE - survivors.length)
        quest.status = 'partial-death'
        quest.expeditionStage = undefined
        quest.pendingResult = undefined
        quest.pendingKilled = undefined
        quest.retryCooldownRealMs = HERO_GROUP_RETRY_REAL_MS
        this.recordExpedition(quest, 'partial-death', 0, {
            deadHeroes: deadCount,
            survivingHeroes: survivors.length,
        })
        this.syncGroupToAvailableQuests(quest)
        quest.result =
            `Частичная гибель отряда: погибло героев: ${deadCount}, выжило: ${survivors.length}. ` +
            `Выжившие вернулись в поселение и ожидают пополнения: не хватает ${quest.missingHeroes} героев.`

        const hall = this.getQuestGuildhall()
        const player = this.getAdventurerPlayer()
        if (
            hall &&
            player &&
            !this.spawnEdgeGroup(player, hall, survivors.length)
        ) {
            this.phase = 'none'
        }
        this.phase = 'none'

        this.game.emitter.emit('questChanged')
        return true
    }

    private replenishHeroGroup(quest: QuestState): number {
        const missing = Math.max(0, HERO_GROUP_SIZE - quest.heroes.length)
        if (missing === 0) {
            quest.missingHeroes = 0
            return 0
        }

        const newcomers = createHeroGroup()
        const slots: Array<QuestHero | undefined> = Array.from(
            { length: HERO_GROUP_SIZE },
            () => undefined,
        )
        const unmatched: QuestHero[] = []

        for (const hero of quest.heroes) {
            const slot = DEFAULT_HERO_CLASSES.indexOf(hero.class)
            if (slot >= 0 && !slots[slot]) {
                slots[slot] = { ...hero }
            } else {
                unmatched.push({ ...hero })
            }
        }

        for (let index = 0; index < HERO_GROUP_SIZE; index++) {
            if (slots[index]) continue
            slots[index] = unmatched.shift() ?? { ...newcomers[index]! }
        }

        quest.heroes = slots
            .filter((hero): hero is QuestHero => !!hero)
            .map((hero) => ({ ...hero }))
        quest.missingHeroes = Math.max(0, HERO_GROUP_SIZE - quest.heroes.length)
        this.syncGroupToAvailableQuests(quest)
        return missing
    }

    private completeReturnedQuest() {
        const quest = this.game.questState
        if (!quest || !quest.pendingResult) return

        const player = this.getAdventurerPlayer()
        if (!player) return

        const requiredGold = Math.max(0, Math.floor(quest.costGold))
        if (this.game.getSettlementGold(player) < requiredGold) {
            this.phase = 'waitingForPayment'
            quest.expeditionStage = 'payment'
            quest.result =
                `Герои вернулись. Для оплаты задания требуется ${requiredGold} золота. Герои ждут у ратуши.`
            this.game.emitter.emit('questChanged')
            return
        }

        const paidGold = this.game.withdrawSettlementGold(player, requiredGold)
        if (paidGold < requiredGold) {
            this.phase = 'waitingForPayment'
            quest.expeditionStage = 'payment'
            quest.result =
                `Герои вернулись. Не хватает золота для оплаты задания: ${requiredGold}.`
            this.game.emitter.emit('questChanged')
            return
        }

        const result = quest.pendingResult
        const killed = quest.pendingKilled ?? 0

        if (result === 'completed') {
            quest.heroes = quest.heroes.map((hero) => ({
                ...hero,
                level: hero.level + 1,
            }))
            quest.successfulQuests += 1
            quest.status = 'completed'
            quest.result =
                `Задание выполнено. Герои вернулись и получили оплату ${paidGold} золота.`
        } else if (result === 'retreated') {
            quest.status = 'retreated'
            quest.result =
                `Группа отступила и вернулась. Списано ${paidGold} золота за задание.`
        } else {
            quest.status = 'failed'
            quest.result =
                `Задание провалено. Уничтожено скелетов: ${killed} из ${SKELETON_COUNT}. Списано ${paidGold} золота.`
        }

        this.recordExpedition(quest, result, paidGold)
        quest.expeditionStage = undefined
        quest.pendingResult = undefined
        quest.pendingKilled = undefined
        this.completeActiveQuest(quest)
    }
}
