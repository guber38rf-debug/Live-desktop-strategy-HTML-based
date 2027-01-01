import { Battle } from './battle/Battle'
import { config } from '+config/config'
import { type Player, type PlayerJSON, PlayerType } from '+game/player/types'
import { removeArrayItem } from '+helpers/array'
import { addPosition, distanceBetweenPoints } from '+helpers/math'
import { Emitter } from '+lib/Emitter'

import { actorByType, actorFromJSON } from './actors'
import { ConstructionSiteActor } from './actors/buildings/construction/ConstructionSiteActor'
import { type ConstructionType } from './actors/buildings/construction/costs'
import { FishingHutActor } from './actors/buildings/fishingHut/FishingHutActor'
import { GateActor } from './actors/buildings/gate/GateActor'
import type { GuildhallActor } from './actors/buildings/guildhall/GuildhallActor'
import type { HunterHutActor } from './actors/buildings/hunterHut/HunterHutActor'
import type { StoneMineActor } from './actors/buildings/stoneMine/StoneMineActor'
import { TavernActor } from './actors/buildings/tavern/TavernActor'
import type { VegetableGardenActor } from './actors/buildings/vegetableGarden/VegetableGardenActor'
import { BushActor } from './actors/flora/bush/BushActor'
import type { TreeActor } from './actors/flora/tree/TreeActor'
import {
    isBuildingActor,
    isGuildhallActor,
    isHumanActor,
    isHunterHutActor,
    isWalkableActor,
} from './actors/helpers'
import { RockActor } from './actors/RockActor'
import { HumanActor } from './actors/units/human/HumanActor'
import { type Actor, type ActorClass, type ActorJSON } from './core/Actor'
import { type BuildingActor } from './core/BuildingActor'
import { buildingSurfaces } from './core/buildingSurfaces'
import {
    type Corpse,
    type CorpseJSON,
    corpseLifetimeMs,
    meatFromCorpse,
} from './core/Corpse'
import { HeroDefense } from './combat/HeroDefense'
import {
    type FireEntry,
    handleActorRemovedFromFire,
    restoreFireState,
    tickFireSystem,
} from './fire/fireSystem'
import { Pathfinding } from './core/Pathfinding'
import { RoadSystem, type RoadSystemJSON } from './roads/RoadSystem'
import {
    type GameOverEvent,
    type InvasionState,
    restoreInvasionState,
    SkeletonInvasion,
} from './invasion/SkeletonInvasion'
import type { WalkableActor } from './core/WalkableActor'
import type { WoodStorageBuilding } from './core/WoodStorageBuilding'
import { playerFromJSON } from './player'
import { HumanPlayer } from './player/HumanPlayer'
import { Projectiles } from './projectiles/Projectiles'
import {
    MAX_EXPEDITION_LOG_ENTRIES,
    MAX_QUESTS,
    type QuestState,
} from './quests/QuestTypes'
import {
    FOOD_PORTION_SIZE,
    MORALE_DECAY_PER_DAY,
    REAL_MS_PER_GAME_DAY,
    REAL_MS_PER_GAME_MINUTE,
    STARVATION_DURATION_MS,
} from './time'
import { type ActorBlueprint, ActorType, type Position } from './types'
import { prepareRockPlacement, rockFootprint } from './world/rockPlacement'
import { createTerrainNoise, smooth } from './world/terrainNoise'
import { InsideTile, type Tile, type TileClass, WallTile, WaterTile } from './world/Tile'
import { applyTileGrid } from './world/tileCodes'
import { TileType } from './world/types'
import { SHORE_OVERLAP } from './world/water'
import { type WildlifeJSON, WildlifePopulation } from './world/WildlifePopulation'
import { type WordJSON, World } from './world/World'

const DAY_MINUTES = 24 * 60
const MEAL_MINUTES = [12 * 60]
const FAMILY_FOOD_PORTION_SIZE = 25
const FAMILY_FOOD_COST = FAMILY_FOOD_PORTION_SIZE * 2
const FAMILY_FOOD_RESERVE = 100
type FoodKind = 'meat' | 'fish' | 'vegetables'
const BUILDING_APRON_RADIUS = 5
const constructionApproachOffsets: Position[] = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
]
const occupiesBuildingSpace = (TileClass: TileClass) =>
    TileClass === WallTile || TileClass === InsideTile || TileClass === WaterTile

export class Game {
    public pf: Pathfinding
    public readonly roads: RoadSystem
    public actors: Actor[] = []
    public readonly corpses = new Map<string, Corpse>()
    public readonly projectiles = new Projectiles()
    public readonly wildlife?: WildlifePopulation
    loop: any
    public settlementLevel = 1
    public questState?: QuestState
    public randomEventState?: { raid?: { warningMs: number }; domeHp?: number; burning?: FireEntry[]; attackWarningMs?: number; domeUp?: boolean; elapsedGameMs: number; nextEventGameMs: number; missingVillager?: { name: string; remainingGameMs: number; searchPartyIds: string[] }; capturedThiefId?: string; capturedWitchId?: string; witchExposed?: boolean; witchNight?: number; monsters?: { id: string; kind: 'vampire' | 'werewolf'; night: number }[] }
    public invasionState?: InvasionState
    public readonly invasion = new SkeletonInvasion(this)
    public readonly battle = new Battle(this)
    private readonly heroDefense = new HeroDefense(this)
    public speedMultiplier = 1
    /** Time represented by the current tick. */
    public deltaMs = 0
    private clockMinutes = 8 * 60
    private initialPopulationChecked = false
    /** Real milliseconds elapsed toward the next daily morale loss. */
    public moraleDayElapsedMs = 0
    private actorTickDepth = 0
    private actorTickSnapshots: Actor[][] = []

    public emitter = new Emitter<{
        tick: undefined
        questChanged: undefined
        timeChanged: undefined
        actorAdded: Actor
        actorRemoved: Actor
        corpseRemoved: Corpse
        treeDamaged: TreeActor
        equipmentChanged: HumanActor
        woodStockChanged: WoodStorageBuilding
        meatStockChanged: HunterHutActor | GuildhallActor
        fishStockChanged: FishingHutActor
        stoneStockChanged: StoneMineActor | GuildhallActor
        vegetableStockChanged: GuildhallActor
        goldStockChanged: GuildhallActor
        moraleChanged: HumanActor
        moraleStockChanged: TavernActor
        tavernStockChanged: TavernActor
        gardenChanged: VegetableGardenActor
        settlementLevelChanged: number
        speedChanged: undefined
        constructionProgress: ConstructionSiteActor
        professionChanged: HumanActor
        randomEvent: string
        invasionStarted: undefined
        invasionArmySpawned: undefined
        gameOver: GameOverEvent
        started: undefined
        stopped: undefined
    }>('Game')

    public setSpeedMultiplier(speed: number) {
        if (![1, 5, 10, 50].includes(speed) || speed === this.speedMultiplier) return
        this.speedMultiplier = speed
        this.emitter.emit('speedChanged')
    }

    public setSettlementLevel(level: number) {
        const nextLevel = Math.max(this.settlementLevel, Math.min(4, Math.floor(level)))
        if (nextLevel === this.settlementLevel) return
        this.settlementLevel = nextLevel
        this.emitter.emit('settlementLevelChanged', nextLevel)
    }

    constructor(
        public world: World,
        public players: Player[],
    ) {
        this.pf = new Pathfinding(world)
        this.roads = new RoadSystem(world)
        const nature = players.find((player) => player.type === PlayerType.Nature)
        if (nature) this.wildlife = new WildlifePopulation(this, nature)
    }

    public start(): void {
        this.emitter.emit('started')

        let previousTick = performance.now()
        this.loop = setInterval(() => {
            const now = performance.now()
            const elapsed = now - previousTick
            previousTick = now
            for (let step = 0; step < this.speedMultiplier; step++) {
                this.tick(elapsed)
            }
        }, config.core.tickTime)

        this.world.emitter.on('tailUpdate', this.refreshTerrain)
    }

    public stop(): void {
        this.emitter.emit('stopped')
        clearInterval(this.loop)
        this.loop = undefined

        this.world.emitter.off('tailUpdate', this.refreshTerrain)
    }

    public get timeOfDay() {
        return this.clockMinutes
    }

    public get isNight() {
        return this.clockMinutes < 5 * 60 + 30 || this.clockMinutes >= 23 * 60
    }

    // Shared, minimal game weather derived from the existing clock. No separate
    // weather simulation is created; towers and other systems read this state.
    // It is fully determined by timeOfDay, so save/load restores it automatically.
    public get temperature(): number {
        // Coldest around dawn, warmest around mid-afternoon; roughly -4..+10 °C.
        const minutes = this.clockMinutes % DAY_MINUTES
        const phase = (minutes / DAY_MINUTES) * 2 * Math.PI
        return 3 + 7 * Math.sin(phase - 0.55)
    }

    public get weather(): 'clear' | 'rain' | 'snow' {
        const temperature = this.temperature
        const phase = (this.clockMinutes % DAY_MINUTES) / DAY_MINUTES
        if (temperature < 2) return 'snow'
        if (phase >= 0.18 && phase <= 0.68) return 'rain'
        return 'clear'
    }

    public setTimeOfDay(minutes: number) {
        if (!Number.isFinite(minutes)) return
        const previousMinute = Math.floor(this.clockMinutes)
        const wrapped = minutes % DAY_MINUTES
        this.clockMinutes = wrapped < 0 ? (wrapped + DAY_MINUTES) % DAY_MINUTES : wrapped
        if (Math.floor(this.clockMinutes) !== previousMinute) {
            this.emitter.emit('timeChanged')
        }
    }

    public tick(deltaMs = config.core.tickTime): void {
        const elapsedMs = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0
        this.deltaMs = elapsedMs
        // Two real seconds equal one game minute.
        const previous = this.clockMinutes
        const next = previous + elapsedMs / REAL_MS_PER_GAME_MINUTE
        this.setTimeOfDay(next)
        if (Number.isFinite(deltaMs) && deltaMs > 0) {
            this.ensureInitialPopulation()
            this.processFamilySchedule(previous, deltaMs)
        }
        if (elapsedMs > 0) {
            this.processMoraleDecay(elapsedMs)
            this.processNutrition(previous, elapsedMs)
            this.processAging(elapsedMs)
        }
        for (const [id, corpse] of this.corpses) {
            corpse.ageMs += Math.max(0, deltaMs)
            if (corpse.ageMs < corpseLifetimeMs) continue
            this.corpses.delete(id)
            void this.emitter.emit('corpseRemoved', corpse)
        }
        this.projectiles.tick(
            deltaMs,
            (actor) => !actor.isDead() && this.getActorById(actor.id) === actor,
        )
        this.pf.tick()
        this.wildlife?.tick(deltaMs)
        this.world.tickFishing(deltaMs)
        tickFireSystem(this, elapsedMs)
        // Reuse snapshots while preserving iteration if actors are added,
        // removed, or replaced during a tick. Nested ticks get their own buffer.
        const snapshotDepth = this.actorTickDepth++
        const snapshot =
            this.actorTickSnapshots[snapshotDepth] ??
            (this.actorTickSnapshots[snapshotDepth] = [])
        snapshot.length = 0
        for (const actor of this.actors) snapshot.push(actor)

        try {
            for (const actor of snapshot) {
                if (actor.isDead() && isWalkableActor(actor)) continue
                actor.tick()
            }
        } finally {
            snapshot.length = 0
            this.actorTickDepth--
        }
        this.roads.tick(elapsedMs)
        this.heroDefense.tick()
        this.invasion.tick()
        this.battle.tick(this.deltaMs)
        this.emitter.emit('tick')
    }

    private processMoraleDecay(deltaMs: number): void {
        if (!(deltaMs > 0)) return
        this.moraleDayElapsedMs += deltaMs
        while (this.moraleDayElapsedMs >= REAL_MS_PER_GAME_DAY) {
            this.moraleDayElapsedMs -= REAL_MS_PER_GAME_DAY
            for (const actor of [...this.actors]) {
                if (!isHumanActor(actor) || actor.isAdventurer || actor.isDead()) continue
                if (this.getActorById(actor.id) !== actor) continue
                actor.morale = Math.max(0, actor.morale - MORALE_DECAY_PER_DAY)
                this.emitter.emit('moraleChanged', actor)
            }
        }
    }

    
    public getInitialPopulationChecked() {
        return this.initialPopulationChecked
    }

    private ensureInitialPopulation(): void {
        if (this.initialPopulationChecked) return

        const guildhall = this.actors.find(isGuildhallActor)
        if (!guildhall) return

        const residents = this.actors.filter(
            (actor): actor is HumanActor =>
                isHumanActor(actor) && !actor.isAdventurer && !actor.isDead(),
        )
        let maleCount = residents.filter(actor => actor.gender === 'male').length
        let femaleCount = residents.filter(actor => actor.gender === 'female').length

        if (maleCount >= 4 && femaleCount >= 4) {
            this.initialPopulationChecked = true
            return
        }

        const positions: Position[] = []
        for (let radius = 5; radius <= 16 && positions.length < 8 - Math.max(0, maleCount - 4) - Math.max(0, femaleCount - 4); radius++) {
            for (let x = -radius; x <= radius; x++) {
                for (const y of [-radius, radius]) {
                    const position: Position = [
                        Math.round(guildhall.position[0] + x),
                        Math.round(guildhall.position[1] + y),
                    ]
                    const tile = this.world.hasTile(position)
                    if (
                        tile?.canWalk &&
                        !this.actors.some(actor =>
                            actor.position[0] === position[0] &&
                            actor.position[1] === position[1]
                        ) &&
                        !positions.some(([px, py]) => px === position[0] && py === position[1])
                    ) positions.push(position)
                }
            }
            for (let y = -radius + 1; y < radius; y++) {
                for (const x of [-radius, radius]) {
                    const position: Position = [
                        Math.round(guildhall.position[0] + x),
                        Math.round(guildhall.position[1] + y),
                    ]
                    const tile = this.world.hasTile(position)
                    if (
                        tile?.canWalk &&
                        !this.actors.some(actor =>
                            actor.position[0] === position[0] &&
                            actor.position[1] === position[1]
                        ) &&
                        !positions.some(([px, py]) => px === position[0] && py === position[1])
                    ) positions.push(position)
                }
            }
        }

        const maleNames = ['Иван', 'Пётр', 'Михаил', 'Алексей']
        const femaleNames = ['Мария', 'Анна', 'Дарья', 'Алиса']

        for (const position of positions) {
            if (maleCount < 4) {
                const resident = this.spawnActor(HumanActor, guildhall.player, position)
                if (resident) {
                    resident.gender = 'male'
                    resident.name = maleNames[maleCount]
                    resident.setHome(guildhall)
                    maleCount++
                    continue
                }
            }

            if (femaleCount < 4) {
                const resident = this.spawnActor(HumanActor, guildhall.player, position)
                if (resident) {
                    resident.gender = 'female'
                    resident.name = femaleNames[femaleCount]
                    resident.setHome(guildhall)
                    femaleCount++
                }
            }
        }

        this.initialPopulationChecked = maleCount >= 4 && femaleCount >= 4
    }

    private processFamilySchedule(previousMinute: number, deltaMs: number): void {
        const endMinute = previousMinute + deltaMs / REAL_MS_PER_GAME_MINUTE
        const firstDay = Math.floor(previousMinute / DAY_MINUTES) * DAY_MINUTES

        for (let day = firstDay; day <= endMinute; day += DAY_MINUTES) {
            const dawn = day + 5 * 60 + 30
            const night = day + 23 * 60

            if (dawn > previousMinute && dawn <= endMinute) {
                this.processFamilyBirths()
            }
            if (night > previousMinute && night <= endMinute) {
                this.processFamilyNight()
            }
        }
    }

    private familyFoodPortionsAvailable(player: Player): number {
        const stock = this.getFoodStock(player)
        return (
            Math.floor((stock.meat ?? 0) / FAMILY_FOOD_PORTION_SIZE) +
            Math.floor((stock.fish ?? 0) / FAMILY_FOOD_PORTION_SIZE) +
            Math.floor((stock.vegetables ?? 0) / FAMILY_FOOD_PORTION_SIZE)
        )
    }

    private withdrawFamilyFoodPortion(player: Player): boolean {
        const stock = this.getFoodStock(player)
        for (const kind of ['meat', 'fish', 'vegetables'] as const) {
            if ((stock[kind] ?? 0) < FAMILY_FOOD_PORTION_SIZE) continue
            this.withdrawFood(player, kind, FAMILY_FOOD_PORTION_SIZE)
            return true
        }
        return false
    }

    private canAffordFamilyFood(player: Player): boolean {
        const stock = this.getFoodStock(player)
        const totalFood = stock.meat + stock.fish + stock.vegetables
        return (
            totalFood >= FAMILY_FOOD_RESERVE + FAMILY_FOOD_COST &&
            this.familyFoodPortionsAvailable(player) >= 2
        )
    }

    private processFamilyNight(): void {
        const residents = this.actors.filter(
            (actor): actor is HumanActor =>
                isHumanActor(actor) &&
                !actor.isDead() &&
                !actor.isAdventurer &&
                actor.canWork,
        )

        // Existing couples need 25 food units per partner.
        for (const woman of residents) {
            if (woman.gender !== 'female' || !woman.spouseId) continue
            const man = this.getActorById(woman.spouseId)
            if (
                !man || !isHumanActor(man) ||
                man.isDead() ||
                man.gender !== 'male' ||
                man.player !== woman.player ||
                man.spouseId !== woman.id
            ) continue

            if (!this.canAffordFamilyFood(woman.player)) continue
            if (!this.withdrawFamilyFoodPortion(woman.player)) continue
            if (!this.withdrawFamilyFoodPortion(woman.player)) continue
            woman.pendingChildBirth = true
        }

        // Pair unpartnered adults of the same settlement.
        const men = residents.filter(person =>
            person.gender === 'male' && !person.spouseId
        )
        const women = residents.filter(person =>
            person.gender === 'female' && !person.spouseId
        )

        for (const man of men) {
            const index = women.findIndex(
                woman => woman.player === man.player && !woman.spouseId
            )
            if (index < 0) continue

            const woman = women[index]!
            if (!woman) continue
            if (!this.canAffordFamilyFood(man.player)) continue
            if (!this.withdrawFamilyFoodPortion(man.player)) continue
            if (!this.withdrawFamilyFoodPortion(man.player)) continue

            man.setSpouse(woman)
            woman.setSpouse(man)
            woman.pendingChildBirth = true
            women.splice(index, 1)
        }
    }

    private processFamilyBirths(): void {
        const mothers = this.actors.filter(
            (actor): actor is HumanActor =>
                isHumanActor(actor) &&
                !actor.isDead() &&
                actor.gender === 'female' &&
                actor.pendingChildBirth === true,
        )

        const guildhall = this.actors.find(
            actor => isGuildhallActor(actor) && !actor.isDead()
        )

        for (const mother of mothers) {
            const father = mother.spouseId
                ? this.getActorById(mother.spouseId)
                : undefined

            if (
                !father || !isHumanActor(father) ||
                father.isDead() ||
                father.spouseId !== mother.id
            ) {
                mother.pendingChildBirth = false
                continue
            }

            const child = this.spawnActor(HumanActor, mother.player, mother.position)
            if (!child) continue

            child.ageGameMs = 0
            child.pendingChildBirth = false
            const home = mother.home ?? (guildhall && isBuildingActor(guildhall) ? guildhall : undefined)
            if (home) child.setHome(home as import('./core/BuildingActor').BuildingActor)
            mother.pendingChildBirth = false
        }
    }

private processAging(deltaMs: number): void {
        if (!(deltaMs > 0)) return

        for (const actor of [...this.actors]) {
            if (
                !isHumanActor(actor) ||
                actor.isAdventurer ||
                actor.isDead() ||
                this.getActorById(actor.id) !== actor
            ) continue

            if (actor.advanceAge(deltaMs)) {
                actor.death()
            }
        }
    }

    private processNutrition(previousMinutes: number, deltaMs: number): void {
        const elapsedMinutes = deltaMs / REAL_MS_PER_GAME_MINUTE
        if (!(elapsedMinutes > 0)) return

        // One five-unit ration is served per resident each day at 12:00.
        // A missed ration is not replaced by an extra meal later in the same day.

        const mealEvents: number[] = []
        for (const meal of MEAL_MINUTES) {
            let offset = (meal - previousMinutes + DAY_MINUTES) % DAY_MINUTES
            if (offset <= 0) offset += DAY_MINUTES
            for (let t = offset; t <= elapsedMinutes + 1e-9; t += DAY_MINUTES) {
                mealEvents.push(t)
            }
        }
        mealEvents.sort((a, b) => a - b)

        const eps = 1e-9
        let cursor = 0
        let mealIndex = 0
        while (cursor < elapsedMinutes - eps) {
            const nextMeal = mealEvents[mealIndex] ?? Infinity
            let nextDeath = Infinity
            for (const actor of this.actors) {
                if (
                    !isHumanActor(actor) ||
                    actor.isAdventurer ||
                    actor.isDead() ||
                    !actor.starving
                )
                    continue
                const remainingMs = Math.max(
                    0,
                    STARVATION_DURATION_MS - actor.starvationMs,
                )
                nextDeath = Math.min(
                    nextDeath,
                    cursor + remainingMs / REAL_MS_PER_GAME_MINUTE,
                )
            }

            const nextEvent = Math.min(nextMeal, nextDeath, elapsedMinutes)
            const step = Math.max(0, nextEvent - cursor)
            if (step > 0) {
                const stepMs = step * REAL_MS_PER_GAME_MINUTE
                for (const actor of this.actors) {
                    if (
                        !isHumanActor(actor) ||
                        actor.isAdventurer ||
                        actor.isDead() ||
                        !actor.starving
                    )
                        continue
                    actor.starvationMs = Math.min(
                        STARVATION_DURATION_MS,
                        actor.starvationMs + stepMs,
                    )
                }
                cursor = nextEvent
            }

            let handledEvent = false
            // Deaths at this instant happen before any later meal.
            if (nextDeath <= cursor + eps) {
                for (const actor of [...this.actors]) {
                    if (!isHumanActor(actor) || actor.isDead() || !actor.starving)
                        continue
                    if (actor.starvationMs < STARVATION_DURATION_MS - 1e-3) continue
                    actor.starvationMs = STARVATION_DURATION_MS
                    actor.hp = 0
                    actor.death()
                    handledEvent = true
                }
            }

            if (nextMeal <= cursor + eps) {
                this.feedResidents()
                mealIndex++
                handledEvent = true
            }

            if (nextEvent >= elapsedMinutes - eps) break
            if (step <= eps && !handledEvent) break
        }
    }

    private feedResidents(): void {
        for (const actor of [...this.actors]) {
            if (!isHumanActor(actor) || actor.isAdventurer || actor.isDead()) continue
            if (this.getActorById(actor.id) !== actor) continue
            if (this.feedResident(actor)) actor.receiveMeal()
            else actor.missMeal()
        }
    }

    private feedResident(actor: HumanActor): boolean {
        const stock = this.getFoodStock(actor.player)
        const available = (['meat', 'fish', 'vegetables'] as const).filter(
            (kind) => stock[kind] >= FOOD_PORTION_SIZE,
        )
        if (!available.length) return false

        const index = Math.min(
            available.length - 1,
            Math.floor(Math.random() * available.length),
        )
        const kind = available[Math.max(0, index)]!
        return (
            this.withdrawFood(actor.player, kind, FOOD_PORTION_SIZE) === FOOD_PORTION_SIZE
        )
    }

    public getFoodStock(player: Player): Record<FoodKind, number> {
        const stock: Record<FoodKind, number> = {
            meat: 0,
            fish: 0,
            vegetables: 0,
        }
        for (const actor of this.actors) {
            if (actor.player !== player || actor.isDead()) continue
            if (isGuildhallActor(actor) || isHunterHutActor(actor)) {
                stock.meat += Math.max(0, Math.floor(actor.meatStock))
            }
            if (isGuildhallActor(actor)) {
                stock.vegetables += Math.max(0, Math.floor(actor.vegetableStock))
            }
            if (actor instanceof FishingHutActor) {
                stock.fish += Math.max(0, Math.floor(actor.fishStock))
            }
        }
        return stock
    }

    public withdrawFood(player: Player, kind: FoodKind, amount: number): number {
        let remaining = Math.max(0, Math.floor(amount))
        for (const actor of this.actors) {
            if (remaining <= 0) break
            if (actor.player !== player || actor.isDead()) continue
            if (kind === 'meat' && (isGuildhallActor(actor) || isHunterHutActor(actor))) {
                remaining -= actor.withdrawMeat(remaining)
            } else if (kind === 'fish' && actor instanceof FishingHutActor) {
                remaining -= actor.withdrawFish(remaining)
            } else if (kind === 'vegetables' && isGuildhallActor(actor)) {
                remaining -= actor.withdrawVegetables(remaining)
            }
        }
        return Math.max(0, Math.floor(amount)) - remaining
    }

    public getSettlementGold(player: Player): number {
        return this.actors.reduce((total, actor) => {
            if (actor.player !== player || actor.isDead()) return total
            if (isGuildhallActor(actor)) {
                return total + Math.max(0, Math.floor(Number(actor.goldStock) || 0))
            }
            return total
        }, 0)
    }

    public withdrawSettlementGold(player: Player, amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) return 0
        const requested = Math.floor(amount)
        let remaining = requested
        for (const actor of this.actors) {
            if (remaining <= 0) break
            if (actor.player !== player || actor.isDead()) continue
            if (!isGuildhallActor(actor)) continue
            remaining -= actor.withdrawGold(remaining)
        }
        return requested - remaining
    }

    public addActor(actor: Actor): void {
        this.actors.push(actor)
        this.pf.update()
        this.registerBuildingSurfaces(actor)
        if (actor instanceof TavernActor) actor.ensureInnkeeper()
        this.emitter.emit('actorAdded', actor)
    }

    public leaveCorpse(actor: WalkableActor) {
        if (!this.actors.includes(actor)) return
        const height =
            this.pf.surfaces.height(actor.standingPosition) ??
            this.world.getTile(actor.position).height
        this.corpses.set(actor.id, {
            actor,
            height,
            ageMs: 0,
            meat: meatFromCorpse(actor.type),
        })
        this.removeActor(actor)
    }

    public removeActor(actor: Actor): void {
        const index = this.actors.indexOf(actor)
        if (index === -1) return

        handleActorRemovedFromFire(this, actor)
        if (isBuildingActor(actor)) actor.releaseWorkers?.()
        if (isWalkableActor(actor)) actor.cancelPath()
        if (actor instanceof RockActor) {
            this.world.setMultipleTiles((set, get) => {
                for (const position of rockFootprint(actor.position, actor.size)) {
                    const previous = get(position).previousTile
                    if (previous) set(position, previous)
                }
            })
        }
        if (actor instanceof ConstructionSiteActor) actor.unassign()
        if (actor instanceof GateActor) actor.setOpen(true)
        if (isBuildingActor(actor)) {
            if (!(actor instanceof ConstructionSiteActor)) {
                this.restoreBuildingTerrain(actor)
            }
            for (const unit of this.actors.filter(isHumanActor)) {
                if (unit.home === actor) unit.home = undefined
                if (unit.target === actor) {
                    unit.target = undefined
                    unit.cancelPath()
                }
            }
        }

        removeArrayItem(this.actors, actor)
        this.pf.surfaces.replace(actor.id, [])
        this.pf.update()
        this.resolveUnsupportedUnits()
        if (isHumanActor(actor)) {
            for (const tavern of this.findActorsByType(ActorType.Tavern)) {
                if (tavern instanceof TavernActor && tavern.player === actor.player) {
                    tavern.ensureInnkeeper()
                }
            }
        }
        for (const player of this.players) {
            if (!(player instanceof HumanPlayer)) continue
            if (player.constructionBuilders.includes(actor as HumanActor)) {
                player.constructionBuilders = player.constructionBuilders.filter(
                    (builder) => builder !== actor,
                )
                if (!player.constructionBuilders.length) player.unselectBuilding()
            }
            if (player.selectedActors.includes(actor)) {
                player.selectActors(
                    player.selectedActors.filter((selected) => selected !== actor),
                )
            }
        }
        this.emitter.emit('actorRemoved', actor)
    }

    public replaceBuilding(
        actor: BuildingActor,
        type: ConstructionType,
    ): BuildingActor | undefined {
        const index = this.actors.indexOf(actor)
        if (index === -1) return

        if (actor instanceof GateActor) actor.setOpen(true)
        this.restoreBuildingTerrain(actor)
        this.actors.splice(index, 1)
        this.pf.surfaces.replace(actor.id, [])

        const { actorClass } = actorByType[type]
        const replacement = new actorClass(this, actor.player, actor.position)
        if (!isBuildingActor(replacement)) {
            this.actors.splice(index, 0, actor)
            this.placeBuilding(actor)
            this.pf.update()
            this.registerBuildingSurfaces(actor)
            return
        }

        replacement.setRotation(actor.rotation)
        replacement.seed = actor.seed
        replacement.hp =
            replacement.maxHp * (actor.maxHp > 0 ? actor.hp / actor.maxHp : 1)

        if (
            !this.canPlaceBuildings(
                replacement.blueprint,
                [replacement.position],
                replacement.rotation,
            )
        ) {
            this.actors.splice(index, 0, actor)
            this.placeBuilding(actor)
            this.pf.update()
            this.registerBuildingSurfaces(actor)
            return
        }

        this.actors.splice(index, 0, replacement)
        this.placeBuilding(replacement)
        this.pf.update()
        this.registerBuildingSurfaces(replacement)
        this.resolveUnsupportedUnits()

        for (const player of this.players) {
            if (player instanceof HumanPlayer && player.selectedActors.includes(actor)) {
                player.selectActors(
                    player.selectedActors.map((selected) =>
                        selected === actor ? replacement : selected,
                    ),
                )
            }
        }

        this.emitter.emit('actorRemoved', actor)
        this.emitter.emit('actorAdded', replacement)
        return replacement
    }

    public getActorById(id: string): Actor | undefined {
        return this.actors.find((actor) => actor.id === id)
    }

    public findActorByRange(
        position: Position,
        range: number,
        additionalCondition?: (actor: Actor) => boolean,
    ): Actor | undefined {
        return this.actors.find((actor) => {
            if (distanceBetweenPoints(actor.position, position) > range) return false
            return additionalCondition?.(actor) ?? true
        })
    }

    public findActorsByType(type: ActorType, isAlive = true): Actor[] {
        return this.actors.filter((actor) => {
            if (isAlive && actor.isDead()) return false
            return actor.type === type
        })
    }

    public findActorsByPosition(
        position: Position,
        range: number,
        isAlive = true,
    ): Actor[] {
        return this.actors.filter((actor) => {
            if (isAlive && actor.hp <= 0) return false
            return distanceBetweenPoints(actor.position, position) <= range
        })
    }

    public findClosestActorByType(
        type: ActorType,
        position: Position,
        isAlive = true,
    ): Actor | undefined {
        const actors = this.findActorsByType(type, isAlive)
        if (!actors[0]) return

        return actors.reduce((prev, curr) => {
            const prevDist = distanceBetweenPoints(prev.position, position)
            const currDist = distanceBetweenPoints(curr.position, position)

            return currDist < prevDist ? curr : prev
        }, actors[0])
    }

    public spawnActors<T extends Actor>(
        ActorClass: ActorClass<T>,
        player: Player,
        placements: { position: Position; seed?: number }[],
        rotation: number,
    ) {
        try {
            return this.world.batchTileUpdates(() =>
                placements.every(
                    ({ position, seed }) =>
                        !!this.spawnActor(ActorClass, player, position, rotation, seed),
                ),
            )
        } finally {
            this.pf.update()
        }
    }

    public spawnActor<T extends Actor>(
        ActorClass: ActorClass<T>,
        player: Player,
        position: Position,
        rotation: number = 0,
        seed?: number,
    ): T | undefined {
        const tile = this.world.hasTile(position)
        if (!tile) return

        const actor = new ActorClass(this, player, position)
        if (seed !== undefined) actor.seed = seed
        if (isWalkableActor(actor) && !tile.canWalk) return
        if (actor.type === ActorType.Bush && !BushActor.growsOn(tile.type)) return
        if (
            actor.type === ActorType.Tree &&
            this.actors.some(
                (site) =>
                    site instanceof ConstructionSiteActor &&
                    this.buildingTiles(site.blueprint, site.position, site.rotation).some(
                        ([[x, y], TileClass]) =>
                            x === position[0] &&
                            y === position[1] &&
                            occupiesBuildingSpace(TileClass),
                    ),
            )
        )
            return
        if (actor instanceof RockActor) {
            const replacements = prepareRockPlacement(
                this.world.tiles,
                position,
                actor.size,
                true,
            )
            if (!replacements) return
            const occupied = new Set(replacements.map(({ x, y }) => `${x},${y}`))
            if (
                this.actors.some((existing) => {
                    if (isBuildingActor(existing)) {
                        return this.buildingTiles(
                            existing.blueprint,
                            existing.position,
                            existing.rotation,
                        ).some(
                            ([position, TileClass]) =>
                                occupiesBuildingSpace(TileClass) &&
                                occupied.has(position.join(',')),
                        )
                    }
                    return occupied.has(existing.position.map(Math.round).join(','))
                })
            )
                return
            this.world.setMultipleTiles((set) => {
                for (const { x, y, tile } of replacements) set([x, y], tile)
            })
        }
        if (isBuildingActor(actor)) {
            if (!this.canPlaceBuildings(actor.blueprint, [position], rotation)) return
            actor.setRotation(rotation)
            this.placeBuilding(actor)
        }
        this.addActor(actor)
        return actor
    }

    public canPlaceBuildings(
        blueprint: ActorBlueprint,
        positions: Position[],
        rotation: number,
        minimumSpacing = 0,
    ) {
        const proposed = new Set<string>()
        for (const position of positions) {
            if (!this.world.hasTile(position)) return false
            const footprint: Position[] = []
            for (const [tilePosition, TileClass] of this.buildingTiles(
                blueprint,
                position,
                rotation,
            )) {
                if (!occupiesBuildingSpace(TileClass)) continue
                const key = tilePosition.join(',')
                const tile = this.world.hasTile(tilePosition)
                if (proposed.has(key) || !tile?.canBuild || !tile.canWalk) return false
                proposed.add(key)
                footprint.push(tilePosition)
            }
            if (
                blueprint.validatePlacement &&
                !blueprint.validatePlacement({
                    game: this,
                    position,
                    footprint,
                    rotation,
                })
            )
                return false
        }

        // Buildings may only be placed inside the guaranteed settlement
        // platform, so nothing ever gets built outside the prepared area.
        const platform = this.world.platform
        if (platform) {
            for (const key of proposed) {
                const parts = key.split(',')
                const x = Number(parts[0])
                const y = Number(parts[1])
                if (
                    x < platform.left ||
                    x > platform.right ||
                    y < platform.top ||
                    y > platform.bottom
                )
                    return false
            }
        }

        const spacing = Math.max(0, Math.floor(minimumSpacing))

        return !this.actors.some((actor) => {
            if (actor.type === ActorType.Tree)
                return proposed.has(actor.position.join(','))
            if (!isBuildingActor(actor)) return false

            return this.buildingTiles(
                actor.blueprint,
                actor.position,
                actor.rotation,
            ).some(([position, TileClass]) => {
                if (!occupiesBuildingSpace(TileClass)) return false

                const [x, y] = position
                for (let dy = -spacing; dy <= spacing; dy++) {
                    for (let dx = -spacing; dx <= spacing; dx++) {
                        if (proposed.has(`${x + dx},${y + dy}`)) return true
                    }
                }
                return false
            })
        })
    }

    public placeConstructionSites(
        builders: HumanActor | HumanActor[],
        type: ConstructionType,
        placements: { position: Position; seed?: number }[],
        rotation: number,
        minimumSpacing = 0,
    ) {
        const available = (Array.isArray(builders) ? builders : [builders]).filter(
            (builder) => !builder.isDead() && this.getActorById(builder.id) === builder,
        )
        const builder = available[0]
        if (!builder) return false
        const blueprint = actorByType[type].blueprint!
        if (
            !this.canPlaceBuildings(
                blueprint,
                placements.map(({ position }) => position),
                rotation,
                minimumSpacing,
            )
        ) {
            return false
        }

        const sites = placements.map(({ position, seed }) => {
            const site = new ConstructionSiteActor(this, builder.player, position)
            site.setBuildingType(type)
            site.setRotation(rotation)
            if (seed !== undefined) site.seed = seed
            return site
        })
        for (const site of sites) {
            this.addActor(site)
            for (const worker of available) site.assign(worker)
        }
        return true
    }

    public completeConstruction(site: ConstructionSiteActor) {
        const index = this.actors.indexOf(site)
        if (index === -1 || site.remainingWood > 0) return
        const { actorClass } = actorByType[site.buildingType]
        const building = new actorClass(this, site.player, site.position)
        if (!isBuildingActor(building))
            throw new Error(`Invalid construction type: ${site.buildingType}`)
        building.setRotation(site.rotation)
        building.seed = site.seed

        site.unassign()
        this.actors[index] = building
        this.placeBuilding(building)
        this.pf.update()
        this.registerBuildingSurfaces(building)
        if (building instanceof TavernActor) building.ensureInnkeeper()
        this.emitter.emit('actorRemoved', site)
        this.emitter.emit('actorAdded', building)
        for (const player of this.players) {
            if (player instanceof HumanPlayer && player.selectedActors.includes(site)) {
                player.selectActors(
                    player.selectedActors.map((actor) =>
                        actor === site ? building : actor,
                    ),
                )
            }
        }
    }

    public getConstructionWorkSpots(site: ConstructionSiteActor) {
        return this.getBuildingWorkSpots(site.blueprint, site.position, site.rotation)
    }

    public getBuildingWorkSpots(
        blueprint: ActorBlueprint,
        position: Position,
        rotation: number,
    ) {
        const tiles = this.buildingTiles(blueprint, position, rotation)
        const footprint = tiles.filter(([, TileClass]) =>
            occupiesBuildingSpace(TileClass),
        )
        const walls = footprint.filter(([, TileClass]) => TileClass === WallTile)
        const occupied = new Set(footprint.map(([position]) => position.join(',')))
        const spots = (walls.length ? walls : footprint).flatMap(([target]) =>
            constructionApproachOffsets.map((offset) => ({
                target,
                position: addPosition(target, offset),
            })),
        )
        return spots.filter(({ position }) => !occupied.has(position.join(',')))
    }

    public getOccupiedBuildingTiles() {
        return this.actors.filter(isBuildingActor).flatMap((actor) =>
            this.buildingTiles(actor.blueprint, actor.position, actor.rotation)
                .filter(([, TileClass]) => occupiesBuildingSpace(TileClass))
                .map(([position]) => position),
        )
    }

    private placeBuilding(actor: BuildingActor) {
        const footprint = this.buildingTiles(
            actor.blueprint,
            actor.position,
            actor.rotation,
        )
        const [[left, top]] = footprint[0]!
        const [[right, bottom]] = footprint[footprint.length - 1]!
        const noise = createTerrainNoise(actor.seed)
        const variationAt = (x: number, y: number) => noise.sample(x / 4.5, y / 4.5)
        const terrainApron: [Position, number][] = []
        actor.terrainApron = terrainApron
        const trees = new Set(
            this.actors
                .filter(({ type }) => type === ActorType.Tree)
                .map(({ position }) => position.join(',')),
        )
        // Keep terrain grading inside the platform so the surrounding natural
        // relief is preserved and no seam appears at the platform edge.
        const platform = this.world.platform
        let apronLeft = left - BUILDING_APRON_RADIUS
        let apronTop = top - BUILDING_APRON_RADIUS
        let apronRight = right + BUILDING_APRON_RADIUS
        let apronBottom = bottom + BUILDING_APRON_RADIUS
        if (platform) {
            apronLeft = Math.max(apronLeft, platform.left)
            apronTop = Math.max(apronTop, platform.top)
            apronRight = Math.min(apronRight, platform.right)
            apronBottom = Math.min(apronBottom, platform.bottom)
        }
        this.world.setMultipleTiles((set, get) => {
            const { height } = get(actor.position)
            const maxRelief = actor.blueprint.height * 0.28
            for (const [position, TileClass] of footprint) {
                const ground = this.world.hasTile(position)
                if (!ground?.canBuild || !ground.canWalk || trees.has(position.join(',')))
                    continue
                if (!occupiesBuildingSpace(TileClass) && ground.previousTile) continue
                const tile = new TileClass(ground)
                tile.buildingId = actor.id
                const relief =
                    (ground.height - height) * (0.25 + 0.15 * variationAt(...position))
                tile.height = height + maxRelief * Math.tanh(relief / maxRelief)
                set(position, tile)
            }
            for (
                let y = apronTop;
                y <= apronBottom;
                y++
            ) {
                for (
                    let x = apronLeft;
                    x <= apronRight;
                    x++
                ) {
                    const edge: Position = [
                        Math.max(left, Math.min(right, x)),
                        Math.max(top, Math.min(bottom, y)),
                    ]
                    const distance = Math.hypot(x - edge[0], y - edge[1])
                    if (distance === 0) continue

                    const variation = variationAt(x, y)
                    const reach = 3.8 + 0.7 * variation
                    if (distance >= reach) continue

                    const position: Position = [x, y]
                    const tile = this.world.hasTile(position)
                    const edgeTile = this.world.hasTile(edge)
                    if (
                        !tile?.canBuild ||
                        !tile.canWalk ||
                        tile.previousTile ||
                        !edgeTile ||
                        trees.has(position.join(',')) ||
                        this.isNearWater(position)
                    )
                        continue

                    const weight =
                        (0.8 + 0.18 * variation) * (1 - smooth(distance / reach))
                    const delta = (edgeTile.height - tile.height) * weight
                    if (!delta) continue
                    tile.height += delta
                    terrainApron.push([position, delta])
                    set(position, tile)
                }
            }
        })
        if (!this.loop) this.pf.update()
    }

    private isNearWater([x, y]: Position) {
        for (let dy = -SHORE_OVERLAP; dy <= SHORE_OVERLAP; dy++) {
            for (let dx = -SHORE_OVERLAP; dx <= SHORE_OVERLAP; dx++) {
                if (this.world.hasTile([x + dx, y + dy])?.type === TileType.Water)
                    return true
            }
        }
        return false
    }

    private buildingTiles(blueprint: ActorBlueprint, [x, y]: Position, rotation: number) {
        const tiles: [Position, TileClass][] = []
        applyTileGrid(
            blueprint.getGrid(),
            ([localX, localY], TileClass, [centerX, centerY]) => {
                tiles.push([[x + localX - centerX, y + localY - centerY], TileClass])
            },
            rotation,
        )
        return tiles
    }

    private restoreBuildingTerrain(actor: BuildingActor) {
        this.world.setMultipleTiles((set, get) => {
            for (const [position, delta] of actor.terrainApron ?? []) {
                const tile = get(position)
                let ground = tile
                // An adjacent building may now cover terrain graded by this one.
                while (ground.previousTile) ground = ground.previousTile
                ground.height -= delta
                set(position, tile)
            }
            for (const [position] of this.buildingTiles(
                actor.blueprint,
                actor.position,
                actor.rotation,
            )) {
                const current = this.world.hasTile(position)
                let tile: Tile | undefined = current
                let above: Tile | undefined
                while (tile && tile.buildingId !== actor.id) {
                    above = tile
                    tile = tile.previousTile
                }
                if (!tile?.previousTile) continue
                if (above) {
                    above.previousTile = tile.previousTile
                    set(position, get(position))
                } else set(position, tile.previousTile)
            }
        })
    }

    private restoreLegacySiteTerrain(actor: BuildingActor, index: number) {
        // Later buildings may have placed their own tiles over this footprint.
        const layersAbove = new Map<string, number>()
        for (const building of this.actors.slice(index + 1).filter(isBuildingActor)) {
            for (const [position] of this.buildingTiles(
                building.blueprint,
                building.position,
                building.rotation,
            )) {
                const key = position.join(',')
                layersAbove.set(key, (layersAbove.get(key) ?? 0) + 1)
            }
        }

        this.world.setMultipleTiles((set, get) => {
            for (const [position, TileClass] of this.buildingTiles(
                actor.blueprint,
                actor.position,
                actor.rotation,
            )) {
                if (!this.world.hasTile(position)) continue
                let tile = get(position)
                let above: typeof tile | undefined
                const depth = layersAbove.get(position.join(',')) ?? 0

                let layer = 0
                for (; layer < depth && tile.previousTile; layer++) {
                    above = tile
                    tile = tile.previousTile
                }

                if (layer !== depth || !(tile instanceof TileClass) || !tile.previousTile)
                    continue
                if (above) {
                    above.previousTile = tile.previousTile
                    set(position, get(position))
                } else set(position, tile.previousTile)
            }
        })
    }

    private assignLegacyBuildingTerrainOwners() {
        const lowerLayers = new Map<string, Tile>()
        for (const building of this.actors.slice().reverse()) {
            if (!isBuildingActor(building) || building instanceof ConstructionSiteActor)
                continue
            for (const [position, TileClass] of this.buildingTiles(
                building.blueprint,
                building.position,
                building.rotation,
            )) {
                const key = position.join(',')
                const tile = lowerLayers.get(key) ?? this.world.hasTile(position)
                if (!(tile instanceof TileClass) || !tile.previousTile) continue
                tile.buildingId = building.id
                lowerLayers.set(key, tile.previousTile)
            }
        }
    }

    public toJSON(): GameJSON {
        return {
            world: this.world.toJSON(),
            roads: this.roads.toJSON(),
            timeOfDay: this.clockMinutes,
            settlementLevel: this.settlementLevel,
            questState: this.questState
                ? {
                      ...this.questState,
                      heroes: (this.questState.heroes ?? []).map((hero) => ({
                          ...hero,
                      })),
                      availableQuests: (this.questState.availableQuests ?? [])
                          .slice(0, MAX_QUESTS - 1)
                          .map((task) => ({
                              ...task,
                              heroes: (task.heroes ?? []).map((hero) => ({
                                  ...hero,
                              })),
                          })),
                      expeditionLog: (this.questState.expeditionLog ?? [])
                          .slice(0, MAX_EXPEDITION_LOG_ENTRIES)
                          .map((entry) => ({
                              ...entry,
                              heroes: (entry.heroes ?? []).map((hero) => ({
                                  ...hero,
                              })),
                          })),
                  }
                : undefined,
            moraleDayElapsedMs: this.moraleDayElapsedMs,
            randomEventState: this.randomEventState ? { ...this.randomEventState, burning: this.randomEventState.burning?.map((fire) => ({ ...fire })), missingVillager: this.randomEventState.missingVillager ? { ...this.randomEventState.missingVillager, searchPartyIds: [...this.randomEventState.missingVillager.searchPartyIds] } : undefined } : undefined,
            invasionState: this.invasionState ? { ...this.invasionState } : undefined,
            wildlife: this.wildlife?.toJSON(),
            constructionTerrainDeferred: true,
            buildingTerrainOwners: true,
            players: this.players.map((player) => player.toJSON()),
            actors: this.actors.map((actor) => actor.toJSON()),
            corpses: this.corpses.size
                ? Array.from(this.corpses.values(), ({ actor, ...corpse }) => ({
                      ...corpse,
                      actor: actor.toJSON(),
                  }))
                : undefined,
        }
    }

    static fromJSON(json: GameJSON) {
        const world = World.fromJSON(json.world)
        const players = json.players.map((player) => playerFromJSON(player))

        const game = new Game(world, players)
        game.settlementLevel = json.settlementLevel ?? 1
        game.questState = json.questState
            ? {
                  ...json.questState,
                  heroes: (json.questState.heroes ?? []).map((hero) => ({
                      ...hero,
                  })),
                  availableQuests: (json.questState.availableQuests ?? [])
                      .slice(0, MAX_QUESTS - 1)
                      .map((task) => ({
                          ...task,
                          heroes: (task.heroes ?? []).map((hero) => ({
                              ...hero,
                          })),
                      })),
                  expeditionLog: (json.questState.expeditionLog ?? [])
                      .slice(0, MAX_EXPEDITION_LOG_ENTRIES)
                      .map((entry) => ({
                          ...entry,
                          heroes: (entry.heroes ?? []).map((hero) => ({ ...hero })),
                      })),
              }
            : undefined
        game.randomEventState = json.randomEventState ? { ...json.randomEventState, missingVillager: json.randomEventState.missingVillager ? { ...json.randomEventState.missingVillager, searchPartyIds: [...(json.randomEventState.missingVillager.searchPartyIds ?? [])] } : undefined } : undefined
        game.moraleDayElapsedMs = Number.isFinite(json.moraleDayElapsedMs)
            ? Math.max(0, Math.min(json.moraleDayElapsedMs!, REAL_MS_PER_GAME_DAY))
            : 0
        game.invasionState = restoreInvasionState(json.invasionState)
        if (json.wildlife) game.wildlife?.restore(json.wildlife)
        if (json.timeOfDay !== undefined) game.setTimeOfDay(json.timeOfDay)

        game.actors = json.actors.map((actorJson) => {
            const player = players.find((player) => player.id === actorJson.playerId)
            if (!player) {
                throw new Error(`Player not found [ID: ${actorJson.playerId}]`)
            }
            return actorFromJSON(actorJson, game, player)
        })

        if (!json.constructionTerrainDeferred) {
            // Older saves applied the finished terrain when the site was placed.
            game.actors.forEach((actor, index) => {
                if (actor instanceof ConstructionSiteActor) {
                    game.restoreLegacySiteTerrain(actor, index)
                }
            })
            if (world.tileRevision) game.pf.update()
        }
        if (!json.buildingTerrainOwners) game.assignLegacyBuildingTerrainOwners()
        game.actors.forEach((actor) => game.registerBuildingSurfaces(actor))
        game.resolveUnsupportedUnits()
        restoreFireState(game)
        game.roads.fromJSON(json.roads)
        for (const { actor: saved, ...corpse } of json.corpses ?? []) {
            const player = players.find(({ id }) => id === saved.playerId)
            if (
                !player ||
                !world.hasTile(saved.position) ||
                corpse.ageMs >= corpseLifetimeMs
            )
                continue
            const actor = actorFromJSON(saved, game, player)
            if (isWalkableActor(actor) && actor.isDead())
                game.corpses.set(actor.id, { ...corpse, actor })
        }

        return game
    }

    private registerBuildingSurfaces(actor: Actor) {
        if (isBuildingActor(actor) && !(actor instanceof ConstructionSiteActor))
            this.pf.surfaces.replace(actor.id, buildingSurfaces(actor))
    }

    private resolveUnsupportedUnits() {
        const { surfaces } = this.pf
        for (const unit of this.actors.filter(isWalkableActor)) {
            const oldSurface = unit.surface
            const lostSurface =
                oldSurface !== undefined &&
                surfaces.height(unit.standingPosition) === undefined
            if (lostSurface) {
                unit.surface = undefined
                unit.cancelPath()
            } else if (
                unit.path.some(
                    (step) => step.surface && surfaces.height(step) === undefined,
                )
            ) {
                unit.cancelPath()
            }

            const onCliff =
                this.world.hasTile(unit.position)?.type === TileType.Step ||
                oldSurface?.startsWith('cliff:') ||
                oldSurface?.startsWith('cliff-face:')
            if (
                (onCliff || lostSurface) &&
                !unit.surface &&
                !this.pf.canStandOnGround(unit.position)
            ) {
                unit.position = this.pf.findNearestGround(unit.position) ?? unit.position
                unit.cancelPath()
            }
        }
    }

    public refreshTerrain = () => {
        this.pf.update()
        this.actors.forEach((actor) => this.registerBuildingSurfaces(actor))
        this.resolveUnsupportedUnits()
    }
}

export interface GameJSON {
    world: WordJSON
    roads?: RoadSystemJSON
    corpses?: CorpseJSON[]
    timeOfDay?: number
    settlementLevel?: number
    moraleDayElapsedMs?: number
    randomEventState?: Game['randomEventState']
    invasionState?: InvasionState
    wildlife?: WildlifeJSON
    constructionTerrainDeferred?: true
    buildingTerrainOwners?: true
    players: PlayerJSON[]
    actors: ActorJSON[]
    questState?: QuestState
}
