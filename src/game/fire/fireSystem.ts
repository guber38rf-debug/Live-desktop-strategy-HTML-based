import { PICKUP_TICKS } from '+game/const'
import type { BuildingActor } from '+game/core/BuildingActor'
import type { Game } from '+game/Game'
import { REAL_MS_PER_GAME_MINUTE } from '+game/time'
import { ActorType, type Path, type Position } from '+game/types'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { distanceBetweenPoints, isSamePosition } from '+helpers/math'

/** Water buckets needed to put out one building fire. */
export const FIRE_BUCKETS_TO_EXTINGUISH = 20
/** One HP lost per in-game minute while a building burns. */
export const FIRE_DAMAGE_PER_GAME_MINUTE = 1
/** How long pouring one bucket takes before it counts as delivered. */
export const FIRE_POUR_TICKS = 4
const FIRE_RETRY_TICKS = 32
/** Target firefighting crew per burning building (kept inside 3-5). */
const FIREFIGHTERS_PER_FIRE = 4
const FIRE_SYNC_INTERVAL_TICKS = 8

export type FirefighterPhase = 'toWater' | 'filling' | 'toFire' | 'pouring'

export interface FirefightingState {
    fireId: string
    phase: FirefighterPhase
    carriedWater: boolean
    shorePosition?: Position
    groundId?: string
    route?: Path
    routeRevision?: number
    fillingTicks?: number
    pouringTicks?: number
    retryIn?: number
}

export interface FireEntry {
    id: string
    /** Game milliseconds accumulated toward the next HP loss. */
    burnMs: number
    /** Buckets successfully poured onto this building. */
    buckets: number
}

const fireSyncTicks = new WeakMap<Game, number>()

const burningList = (game: Game): FireEntry[] | undefined => {
    const state = game.randomEventState
    if (!state) return undefined
    state.burning ??= []
    return state.burning
}

export const isBurning = (game: Game, buildingId: string) =>
    !!game.randomEventState?.burning?.some((fire) => fire.id === buildingId)

export const getFire = (game: Game, buildingId: string) =>
    game.randomEventState?.burning?.find((fire) => fire.id === buildingId)

const isFireBuilding = (actor: unknown): actor is BuildingActor =>
    !!actor && typeof actor === 'object' && 'blueprint' in actor && 'getSize' in actor

/**
 * Starts a persistent fire on an existing building. The building keeps its
 * remaining HP when the fire is extinguished later.
 */
export const igniteBuilding = (game: Game, buildingId: string): boolean => {
    const burning = burningList(game)
    if (!burning) return false
    const building = game.getActorById(buildingId)
    if (!isFireBuilding(building) || building.isDead()) return false
    if (burning.some((fire) => fire.id === buildingId)) return false

    // Passive regeneration would erase the timed burn damage.
    building.hpRegen = 0
    burning.push({ id: buildingId, burnMs: 0, buckets: 0 })
    fireSyncTicks.set(game, 0)
    syncFirefighters(game)
    return true
}

/** Removes a fire quietly and releases its firefighters. */
export const removeFire = (game: Game, buildingId: string): boolean => {
    const state = game.randomEventState
    if (!state?.burning?.some((fire) => fire.id === buildingId)) return false
    state.burning = state.burning.filter((fire) => fire.id !== buildingId)
    releaseFirefightersForFire(game, buildingId)
    return true
}

export const deliverWaterBucket = (
    game: Game,
    buildingId: string,
): 'delivered' | 'extinguished' | 'missing' => {
    const fire = getFire(game, buildingId)
    if (!fire) return 'missing'
    const building = game.getActorById(buildingId)
    if (!building || building.isDead()) {
        removeFire(game, buildingId)
        return 'missing'
    }
    fire.buckets = Math.min(FIRE_BUCKETS_TO_EXTINGUISH, fire.buckets + 1)
    if (fire.buckets < FIRE_BUCKETS_TO_EXTINGUISH) return 'delivered'

    removeFire(game, buildingId)
    game.emitter.emit(
        'randomEvent',
        'Пожар в поселении потушен. Жители возвращаются к работе.',
    )
    return 'extinguished'
}

/** Called once per game tick: applies timed burn damage and keeps crews filled. */
export const tickFireSystem = (game: Game, deltaMs: number): void => {
    const state = game.randomEventState
    if (!state) return
    const delta = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0

    if (state.burning?.length) {
        const ids = state.burning.map((fire) => fire.id)
        for (const id of ids) {
            const fire = state.burning?.find((entry) => entry.id === id)
            if (!fire) continue
            const building = game.getActorById(id)
            if (!building || building.isDead()) {
                removeFire(game, id)
                continue
            }
            // Keep it disabled in case an older save restored the building with regen.
            building.hpRegen = 0
            if (!Number.isFinite(fire.burnMs)) fire.burnMs = 0
            fire.burnMs += delta
            while (fire.burnMs >= REAL_MS_PER_GAME_MINUTE) {
                fire.burnMs -= REAL_MS_PER_GAME_MINUTE
                // Fire damage bypasses the magic dome and keeps the fire going.
                building.hit(FIRE_DAMAGE_PER_GAME_MINUTE)
                if (building.isDead()) break
            }
            if (building.isDead()) removeFire(game, id)
        }
    }

    if (!state.burning?.length) {
        fireSyncTicks.set(game, 0)
        return
    }
    const ticks = (fireSyncTicks.get(game) ?? 0) + 1
    if (ticks >= FIRE_SYNC_INTERVAL_TICKS) {
        fireSyncTicks.set(game, 0)
        syncFirefighters(game)
    } else {
        fireSyncTicks.set(game, ticks)
    }
}

/** Rebuilds fire state after loading, including saves with the old fire shape. */
export const restoreFireState = (game: Game): void => {
    const state = game.randomEventState
    if (!state) return
    const raw = Array.isArray(state.burning) ? state.burning : []
    const restored: FireEntry[] = []
    const seen = new Set<string>()
    for (const entry of raw as Array<Partial<FireEntry> & { id?: unknown }>) {
        if (!entry || typeof entry.id !== 'string' || seen.has(entry.id)) continue
        const building = game.getActorById(entry.id)
        if (!building || building.isDead()) continue
        if (!isFireBuilding(building)) continue
        seen.add(entry.id)
        const burnMs = Number.isFinite(entry.burnMs)
            ? Math.max(0, entry.burnMs!)
            : 0
        const buckets = Number.isFinite(entry.buckets)
            ? Math.max(
                  0,
                  Math.min(
                      FIRE_BUCKETS_TO_EXTINGUISH - 1,
                      Math.floor(entry.buckets!),
                  ),
              )
            : 0
        building.hpRegen = 0
        restored.push({ id: entry.id, burnMs, buckets })
    }
    state.burning = restored
    if (restored.length) syncFirefighters(game)
}

export const handleActorRemovedFromFire = (
    game: Game,
    actor: { id: string; type: ActorType },
): void => {
    if (game.randomEventState?.burning?.some((fire) => fire.id === actor.id)) {
        removeFire(game, actor.id)
    }
    if (actor.type === ActorType.Human) {
        ;(actor as HumanActor).stopFirefighting?.()
    }
}

export const updateFirefighting = (actor: HumanActor): boolean => {
    const task = actor.firefighting
    if (!task) return false
    const game = actor.game

    if (actor.isDead() || actor.sick || actor.target) {
        actor.stopFirefighting()
        return false
    }

    const fire = getFire(game, task.fireId)
    const building = game.getActorById(task.fireId)
    if (!fire || !building || building.isDead()) {
        actor.stopFirefighting()
        return false
    }

    if ((task.retryIn ?? 0) > 0) {
        task.retryIn!--
        return true
    }
    task.retryIn = 0

    if (!task.carriedWater) {
        return task.phase === 'filling'
            ? updateFilling(actor, task)
            : updateToWater(actor, task)
    }
    return task.phase === 'pouring'
        ? updatePouring(actor, task)
        : updateToFire(actor, task, building as BuildingActor)
}

const pauseTask = (task: FirefightingState) => {
    task.retryIn = FIRE_RETRY_TICKS
}

const updateToWater = (actor: HumanActor, task: FirefightingState): boolean => {
    const game = actor.game
    const revision = game.world.tileRevision
    let routeValid =
        !!task.groundId &&
        !!task.shorePosition &&
        task.route !== undefined &&
        task.routeRevision === revision

    if (routeValid) {
        const ground = game.world
            .getFishingGrounds()
            .find((item) => item.id === task.groundId)
        routeValid =
            !!ground &&
            !!task.shorePosition &&
            ground.shorePositions.some((position) =>
                isSamePosition(position, task.shorePosition!),
            )
    }

    if (!routeValid) {
        const grounds = game.world
            .getFishingGrounds()
            .filter((ground) => ground.shorePositions.length > 0)
        if (!grounds.length) {
            pauseTask(task)
            return true
        }

        const route = game.pf.findRoute(
            actor.position,
            grounds.map((ground) => ({
                target: ground,
                positions: ground.shorePositions,
            })),
            false,
        )
        if (!route) {
            pauseTask(task)
            return true
        }

        const last = route.path[route.path.length - 1]
        const destination: Position = last
            ? [last.x, last.y]
            : [actor.position[0], actor.position[1]]

        task.groundId = route.target.id
        task.shorePosition = destination
        task.route = route.path
        task.routeRevision = revision
    }

    const shore = task.shorePosition!
    if (isSamePosition(actor.position, shore)) {
        task.phase = 'filling'
        task.fillingTicks = PICKUP_TICKS
        task.route = undefined
        task.routeRevision = undefined
        actor.cancelPath()
        actor.recordAction('pickup', shore)
        return true
    }

    const next = task.route?.shift()
    if (!next) {
        clearWaterRoute(task)
        pauseTask(task)
        return true
    }
    if (!actor.moveStep(next)) {
        clearWaterRoute(task)
        pauseTask(task)
    }
    return true
}

const clearWaterRoute = (task: FirefightingState) => {
    task.route = undefined
    task.routeRevision = undefined
    task.groundId = undefined
    task.shorePosition = undefined
}

const updateFilling = (actor: HumanActor, task: FirefightingState): boolean => {
    if (!task.shorePosition || !isSamePosition(actor.position, task.shorePosition)) {
        task.phase = 'toWater'
        task.fillingTicks = undefined
        clearWaterRoute(task)
        actor.cancelResourceAction()
        return true
    }
    if (task.fillingTicks === undefined) {
        task.fillingTicks = PICKUP_TICKS
        actor.recordAction('pickup', task.shorePosition)
        return true
    }
    task.fillingTicks -= 1
    if (task.fillingTicks > 0) return true

    task.fillingTicks = undefined
    task.carriedWater = true
    task.phase = 'toFire'
    clearWaterRoute(task)
    actor.cancelResourceAction()
    return true
}

const updateToFire = (
    actor: HumanActor,
    task: FirefightingState,
    building: BuildingActor,
): boolean => {
    const game = actor.game
    const revision = game.world.tileRevision

    if (!task.route || task.routeRevision !== revision) {
        const spots = game.getBuildingWorkSpots(
            building.blueprint,
            building.position,
            building.rotation,
        )
        const positions = spots.map(({ position }) => position)
        if (!positions.length) {
            const fallback = game.pf.findNearestGround(building.position)
            if (fallback) positions.push(fallback)
        }
        const route = game.pf.findRoute(
            actor.position,
            [{ target: building, positions }],
            false,
        )
        if (!route) {
            task.route = undefined
            task.routeRevision = undefined
            pauseTask(task)
            return true
        }
        task.route = route.path
        task.routeRevision = revision
    }

    const next = task.route.shift()
    if (next) {
        if (!actor.moveStep(next)) {
            task.route = undefined
            task.routeRevision = undefined
            pauseTask(task)
        }
        return true
    }

    task.route = undefined
    task.routeRevision = undefined
    task.phase = 'pouring'
    task.pouringTicks = FIRE_POUR_TICKS
    actor.cancelPath()
    actor.recordAction('throw', building.position)
    return true
}

const updatePouring = (actor: HumanActor, task: FirefightingState): boolean => {
    if (task.pouringTicks === undefined) {
        task.pouringTicks = FIRE_POUR_TICKS
        return true
    }
    task.pouringTicks -= 1
    if (task.pouringTicks > 0) return true

    task.pouringTicks = undefined
    task.carriedWater = false
    const result = deliverWaterBucket(actor.game, task.fireId)
    if (!actor.firefighting) return false
    if (result === 'missing') {
        actor.stopFirefighting()
        return false
    }
    task.phase = 'toWater'
    task.route = undefined
    task.routeRevision = undefined
    task.groundId = undefined
    task.shorePosition = undefined
    task.retryIn = 0
    return true
}

const isFirefighterCandidate = (actor: HumanActor) =>
    actor.type === ActorType.Human &&
    !actor.isAdventurer &&
    !actor.isDead() &&
    actor.canWork &&
    !actor.arriving &&
    !actor.sick &&
    !actor.target

const releaseFirefightersForFire = (game: Game, fireId: string) => {
    for (const actor of game.actors) {
        if (actor.type !== ActorType.Human) continue
        const human = actor as HumanActor
        if (human.firefighting?.fireId === fireId) human.stopFirefighting()
    }
}

/**
 * Keeps a small crew assigned to each fire. Fires with lower remaining HP get
 * priority when there are not enough residents to staff all fires fully.
 */
export const syncFirefighters = (game: Game): void => {
    const burning = game.randomEventState?.burning ?? []
    const active: { fire: FireEntry; building: BuildingActor }[] = []
    for (const fire of burning) {
        const building = game.getActorById(fire.id)
        if (!building || building.isDead() || !isFireBuilding(building)) continue
        active.push({ fire, building })
    }
    const activeIds = new Set(active.map(({ fire }) => fire.id))

    for (const actor of game.actors) {
        if (actor.type !== ActorType.Human) continue
        const human = actor as HumanActor
        const task = human.firefighting
        if (!task) continue
        if (!activeIds.has(task.fireId)) human.stopFirefighting()
    }

    if (!active.length) return

    const firesByOwner = new Map<unknown, typeof active>()
    for (const item of active) {
        const owner = item.building.player
        const list = firesByOwner.get(owner) ?? []
        list.push(item)
        firesByOwner.set(owner, list)
    }

    for (const [owner, ownerFires] of firesByOwner) {
        // Lowest remaining HP is treated first and receives spare firefighters.
        ownerFires.sort((a, b) => {
            if (a.building.hp !== b.building.hp) return a.building.hp - b.building.hp
            return a.building.id.localeCompare(b.building.id)
        })

        const eligible = game.actors.filter(
            (actor): actor is HumanActor =>
                actor.player === owner &&
                actor.type === ActorType.Human &&
                isFirefighterCandidate(actor as HumanActor),
        )
        const eligibleSet = new Set(eligible)
        const fireCount = ownerFires.length
        const budget = Math.min(eligible.length, fireCount * FIREFIGHTERS_PER_FIRE)
        const base = Math.floor(budget / fireCount)
        const remainder = budget % fireCount
        const desired = ownerFires.map((_, index) => base + (index < remainder ? 1 : 0))

        // Residents who are no longer eligible stop firefighting cleanly.
        for (const fireItem of ownerFires) {
            for (const actor of game.actors) {
                if (actor.type !== ActorType.Human) continue
                const human = actor as HumanActor
                if (human.firefighting?.fireId !== fireItem.fire.id) continue
                if (!eligibleSet.has(human)) human.stopFirefighting()
            }
        }

        const assigned = ownerFires.map(() => [] as HumanActor[])
        for (const human of eligible) {
            const task = human.firefighting
            if (!task) continue
            const index = ownerFires.findIndex(({ fire }) => fire.id === task.fireId)
            if (index >= 0) assigned[index]!.push(human)
        }

        const finalAssigned = ownerFires.map(() => [] as HumanActor[])
        const extras: HumanActor[] = []
        ownerFires.forEach(({ building }, index) => {
            const list = assigned[index]!.sort(
                (a, b) =>
                    distanceBetweenPoints(a.position, building.position) -
                    distanceBetweenPoints(b.position, building.position),
            )
            const want = desired[index]!
            list.forEach((human, positionInList) => {
                if (positionInList < want) finalAssigned[index]!.push(human)
                else extras.push(human)
            })
        })

        const free = eligible.filter((human) => !human.firefighting)
        for (let index = 0; index < ownerFires.length; index++) {
            const want = desired[index]!
            const current = finalAssigned[index]!
            const building = ownerFires[index]!.building
            while (current.length < want) {
                let best: HumanActor | undefined
                let bestIndex = -1
                let bestIsExtra = false
                let bestDistance = Infinity
                for (let i = 0; i < free.length; i++) {
                    const candidate = free[i]!
                    const distance = distanceBetweenPoints(
                        candidate.position,
                        building.position,
                    )
                    if (distance < bestDistance) {
                        bestDistance = distance
                        best = candidate
                        bestIndex = i
                        bestIsExtra = false
                    }
                }
                for (let i = 0; i < extras.length; i++) {
                    const candidate = extras[i]!
                    const distance = distanceBetweenPoints(
                        candidate.position,
                        building.position,
                    )
                    if (distance < bestDistance) {
                        bestDistance = distance
                        best = candidate
                        bestIndex = i
                        bestIsExtra = true
                    }
                }
                if (!best) break
                if (bestIsExtra) extras.splice(bestIndex, 1)
                else free.splice(bestIndex, 1)
                best.beginFirefighting(ownerFires[index]!.fire.id)
                current.push(best)
            }
        }

        for (const human of extras) human.stopFirefighting()
    }
}
