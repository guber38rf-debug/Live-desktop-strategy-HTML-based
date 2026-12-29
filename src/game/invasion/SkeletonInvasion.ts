import {
    isBuildingActor,
    isGuildhallActor,
    isHumanActor,
} from '+game/actors/helpers'
import { SkeletonActor } from '+game/actors/units/skeleton/SkeletonActor'
import { type GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { type BuildingActor } from '+game/core/BuildingActor'
import { type Game } from '+game/Game'
import { PlayerType } from '+game/player/types'
import { ActorType, type Position } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

export const SKELETON_INVASION_WARNING_MS = 10_000
export const SKELETON_INVASION_ARMY_SIZE = 50
export const SKELETON_INVASION_EDGE_SLOTS = 10
const MAX_ENTRY_CANDIDATES = 24

export type InvasionPhase = 'warning' | 'army' | 'done'

export interface InvasionState {
    phase: InvasionPhase
    triggered: boolean
    warningRemainingMs: number
    settlementPlayerId: string
    guildhallId?: string
    armySpawned: boolean
    outcome?: 'guildhallDestroyed' | 'repelled'
    /** Started by the event button rather than by an empty settlement. */
    manual?: boolean
}

export interface GameOverEvent {
    reason: 'guildhallDestroyed'
}

export const restoreInvasionState = (raw: unknown): InvasionState | undefined => {
    if (!raw || typeof raw !== 'object') return
    const candidate = raw as Partial<InvasionState>
    if (
        candidate.phase !== 'warning' &&
        candidate.phase !== 'army' &&
        candidate.phase !== 'done'
    ) {
        return
    }
    if (typeof candidate.settlementPlayerId !== 'string') return

    const warningRemainingMs =
        typeof candidate.warningRemainingMs === 'number' &&
        Number.isFinite(candidate.warningRemainingMs)
            ? Math.max(
                  0,
                  Math.min(
                      SKELETON_INVASION_WARNING_MS,
                      candidate.warningRemainingMs,
                  ),
              )
            : candidate.phase === 'warning'
              ? SKELETON_INVASION_WARNING_MS
              : 0
    return {
        phase: candidate.phase,
        triggered: true,
        warningRemainingMs,
        settlementPlayerId: candidate.settlementPlayerId,
        guildhallId:
            typeof candidate.guildhallId === 'string'
                ? candidate.guildhallId
                : undefined,
        armySpawned:
            candidate.armySpawned === true ||
            candidate.phase === 'army' ||
            candidate.phase === 'done',
        outcome:
            candidate.outcome === 'guildhallDestroyed' || candidate.outcome === 'repelled'
                ? candidate.outcome
                : undefined,
        manual: candidate.manual === true || undefined,
    }
}

export const isInvasionAtmosphereActive = (game: Game) =>
    game.invasionState?.phase === 'warning' ||
    game.invasionState?.phase === 'army'

type Edge = 'top' | 'bottom' | 'left' | 'right'

interface EdgeCandidate {
    edge: Edge
    position: Position
}

export class SkeletonInvasion {
    constructor(private readonly game: Game) {}

    public tick(): void {
        const state = this.game.invasionState
        if (!state) {
            this.checkTrigger()
            return
        }
        if (state.phase === 'done') return

        if (this.hasGuildhallBeenLost(state)) {
            this.finish(state)
            return
        }

        if (state.phase === 'warning') {
            state.warningRemainingMs = Math.max(
                0,
                state.warningRemainingMs - Math.max(0, this.game.deltaMs),
            )
            if (state.warningRemainingMs <= 0) this.spawnArmy(state)
        } else if (!this.game.actors.some((actor) => actor.type === ActorType.Skeleton)) {
            this.repel(state)
        }
    }

    public get isActive() {
        const phase = this.game.invasionState?.phase
        return phase === 'warning' || phase === 'army'
    }

    /** Manual launch. Returns false while an invasion is running or without a guildhall. */
    public start(): boolean {
        if (this.isActive) return false
        const hall = this.game.actors.find(
            (actor) => isGuildhallActor(actor) && !actor.isDead(),
        )
        if (!hall) return false
        this.begin(hall.player.id, hall.id, true)
        return true
    }

    private begin(settlementPlayerId: string, guildhallId: string, manual?: boolean) {
        this.game.invasionState = {
            phase: 'warning',
            triggered: true,
            warningRemainingMs: SKELETON_INVASION_WARNING_MS,
            settlementPlayerId,
            guildhallId,
            armySpawned: false,
            manual,
        }
        this.game.emitter.emit('invasionStarted')
        this.game.emitter.emit('randomEvent', 'Нашествие скелетов! Армия появится через 10 секунд.')
    }

    private repel(state: InvasionState) {
        state.phase = 'done'
        state.outcome = 'repelled'
        // A manual launch must not use up the automatic invasion.
        if (state.manual) this.game.invasionState = undefined
        this.game.emitter.emit('randomEvent', 'Нашествие отражено: все скелеты уничтожены.')
    }

    private checkTrigger(): void {
        if (!this.game.getInitialPopulationChecked()) return

        for (const hall of this.game.actors) {
            if (!isGuildhallActor(hall) || hall.isDead()) continue
            const owner = hall.player
            const residents = this.game.actors.filter(
                (actor) =>
                    isHumanActor(actor) &&
                    actor.type !== ActorType.Hero &&
                    !actor.isAdventurer &&
                    !actor.isDead() &&
                    this.game.getActorById(actor.id) === actor &&
                    actor.player.id === owner.id,
            )
            if (residents.length > 0) continue

            this.begin(owner.id, hall.id)
            return
        }
    }

    private findGuildhall(state: InvasionState): GuildhallActor | undefined {
        if (state.guildhallId) {
            const hall = this.game.getActorById(state.guildhallId)
            if (hall && isGuildhallActor(hall)) return hall
        }
        return this.game.actors.find(
            (actor): actor is GuildhallActor =>
                isGuildhallActor(actor) &&
                actor.player.id === state.settlementPlayerId,
        )
    }

    private hasGuildhallBeenLost(state: InvasionState): boolean {
        const hall = this.findGuildhall(state)
        return !hall || hall.isDead()
    }

    private spawnArmy(state: InvasionState): void {
        if (state.armySpawned) {
            state.phase = 'army'
            state.warningRemainingMs = 0
            return
        }

        const hall = this.findGuildhall(state)
        if (!hall || hall.isDead()) {
            this.finish(state)
            return
        }

        state.phase = 'army'
        state.warningRemainingMs = 0
        state.armySpawned = true

        const owner =
            this.game.players.find(
                (player) => player.id === state.settlementPlayerId,
            ) ?? hall.player
        const enemyPlayer =
            this.game.players.find((player) => player.type === PlayerType.Nature) ??
            owner

        const { edge, entries } = this.findEntryAndFormation(hall)
        const slots = Math.min(
            SKELETON_INVASION_EDGE_SLOTS,
            Math.max(1, entries.length),
        )
        const outward = this.outwardForEdge(edge)

        for (let index = 0; index < SKELETON_INVASION_ARMY_SIZE; index++) {
            const entry = entries[index % slots]!
            const layer = Math.floor(index / slots) + 1
            const position: Position = [
                entry[0] + outward[0] * layer,
                entry[1] + outward[1] * layer,
            ]
            const skeleton = new SkeletonActor(
                this.game,
                enemyPlayer,
                position,
            )
            skeleton.offMapEntry = [entry[0], entry[1]]
            this.game.addActor(skeleton)
        }

        this.game.emitter.emit('invasionArmySpawned')
        this.game.emitter.emit('randomEvent', 'Армия из 50 скелетов идёт на поселение!')
    }

    private findEntryAndFormation(hall: BuildingActor) {
        const [width, height] = this.game.world.getSize()
        const hallSpots = this.hallApproachPositions(hall)

        const borderCandidates: EdgeCandidate[] = []
        for (let x = 0; x < width; x++) {
            const top: Position = [x, 0]
            if (this.game.pf.canStandOnGround(top)) {
                borderCandidates.push({ edge: 'top', position: top })
            }
            if (height > 1) {
                const bottom: Position = [x, height - 1]
                if (this.game.pf.canStandOnGround(bottom)) {
                    borderCandidates.push({ edge: 'bottom', position: bottom })
                }
            }
        }
        for (let y = 1; y < height - 1; y++) {
            const left: Position = [0, y]
            if (this.game.pf.canStandOnGround(left)) {
                borderCandidates.push({ edge: 'left', position: left })
            }
            if (width > 1) {
                const right: Position = [width - 1, y]
                if (this.game.pf.canStandOnGround(right)) {
                    borderCandidates.push({ edge: 'right', position: right })
                }
            }
        }

        if (!borderCandidates.length) {
            const fallback =
                this.game.pf.findNearestGround(hall.position) ??
                ([Math.floor(width / 2), Math.floor(height / 2)] as Position)
            return {
                edge: 'top' as Edge,
                entries: [fallback],
            }
        }

        borderCandidates.sort(
            (a, b) =>
                distanceBetweenPoints(a.position, hall.position) -
                distanceBetweenPoints(b.position, hall.position),
        )

        let chosen = borderCandidates[0]!
        if (hallSpots.length) {
            const limit = Math.min(borderCandidates.length, MAX_ENTRY_CANDIDATES)
            for (let index = 0; index < limit; index++) {
                const candidate = borderCandidates[index]!
                if (this.canReachHall(candidate.position, hall, hallSpots)) {
                    chosen = candidate
                    break
                }
            }
        }

        const nearestOnEdge = borderCandidates
            .filter((candidate) => candidate.edge === chosen.edge)
            .sort(
                (a, b) =>
                    distanceBetweenPoints(a.position, chosen.position) -
                    distanceBetweenPoints(b.position, chosen.position),
            )
            .slice(0, MAX_ENTRY_CANDIDATES)
            .map((candidate) => candidate.position)

        let entries = nearestOnEdge
        if (hallSpots.length) {
            const reachable = nearestOnEdge.filter((position) =>
                this.canReachHall(position, hall, hallSpots),
            )
            if (reachable.length) entries = reachable
        }

        const uniqueEntries = Array.from(
            new Map(entries.map((position) => [position.join(','), position])).values(),
        )
        if (!uniqueEntries.length) uniqueEntries.push(chosen.position)

        return {
            edge: chosen.edge,
            entries: uniqueEntries,
        }
    }

    private hallApproachPositions(hall: BuildingActor): Position[] {
        return this.game
            .getBuildingWorkSpots(hall.blueprint, hall.position, hall.rotation)
            .map(({ position }) => position)
            .filter((position) => this.game.pf.canStandOnGround(position))
    }

    private canReachHall(
        start: Position,
        hall: BuildingActor,
        hallSpots: Position[],
    ) {
        return Boolean(
            this.game.pf.findRoute(start, [{ target: hall, positions: hallSpots }]),
        )
    }

    private outwardForEdge(edge: Edge): Position {
        if (edge === 'top') return [0, -1]
        if (edge === 'bottom') return [0, 1]
        if (edge === 'left') return [-1, 0]
        return [1, 0]
    }

    private finish(state: InvasionState): void {
        if (state.phase === 'done') return
        state.phase = 'done'
        state.outcome = 'guildhallDestroyed'

        for (const actor of [...this.game.actors]) {
            if (actor.type === ActorType.Skeleton) this.game.removeActor(actor)
        }

        if (this.game.loop !== undefined) this.game.stop()
        this.game.emitter.emit('gameOver', { reason: 'guildhallDestroyed' })
    }
}
