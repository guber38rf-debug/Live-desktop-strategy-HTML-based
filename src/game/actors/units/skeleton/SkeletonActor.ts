import { isBuildingActor, isGuildhallActor } from '+game/actors/helpers'
import { type Actor } from '+game/core/Actor'
import { type BuildingActor } from '+game/core/BuildingActor'
import { WalkableActor, type WalkableActorJSON } from '+game/core/WalkableActor'
import { ActorType, type PathStep, type Position } from '+game/types'
import { distanceBetweenPoints } from '+helpers/math'

export const SKELETON_HP = 120
export const SKELETON_ATTACK_DAMAGE = 20
export const SKELETON_ATTACK_DISTANCE = 1.5
export const SKELETON_ATTACK_INTERVAL_TICKS = 1

const RETALIATION_LEASH = 12

export interface SkeletonActorJSON extends WalkableActorJSON {
    offMapEntry?: Position
    targetId?: string
    approachPosition?: Position
    retaliationTargetId?: string
    attackCooldown?: number
    retryTicks?: number
}

interface RouteToTarget {
    path: PathStep[]
    destination: Position
}

const samePosition = ([ax, ay]: Position, [bx, by]: Position) =>
    ax === bx && ay === by

const stepSign = (delta: number) => (delta > 0 ? 1 : delta < 0 ? -1 : 0)

const clonePosition = (position: Position | undefined) =>
    position ? ([position[0], position[1]] as Position) : undefined

export class SkeletonActor extends WalkableActor {
    public type = ActorType.Skeleton
    public maxHp = SKELETON_HP
    public hp = this.maxHp
    public hpRegen = 0
    public target?: BuildingActor
    /** The first walkable in-map tile this unit walks to from outside the map. */
    public offMapEntry?: Position

    private targetId?: string
    private approachPosition?: Position
    private retaliationTargetId?: string
    private attackCooldown = 0
    private retryTicks = 0

    public tick(): void {
        super.tick()
        if (this.game.invasionState?.outcome === 'guildhallDestroyed') {
            this.cancelPath()
            return
        }

        if (this.offMapEntry) {
            if (samePosition(this.position, this.offMapEntry)) {
                this.offMapEntry = undefined
            } else {
                this.advanceFromOutside(this.offMapEntry)
                return
            }
        }

        this.resolveRetaliationTarget()
        this.noticeNearbyResident()
        if (this.retaliationTargetInRange()) {
            this.strikeRetaliationTarget()
            return
        }

        this.ensureTarget()
        if (!this.target) return

        if (this.hasPath()) {
            this.move()
        }

        if (this.canStrikeTarget()) {
            this.strikeTarget()
        }
    }

    private advanceFromOutside(entry: Position) {
        const dx = stepSign(entry[0] - this.position[0])
        const dy = stepSign(entry[1] - this.position[1])
        if (!dx && !dy) return

        // The spawn is directly outside its edge entry, so normally only one
        // axis differs. Move along x first if a fallback entry is diagonal.
        if (dx) this.position = [this.position[0] + dx, this.position[1]]
        else if (dy) this.position = [this.position[0], this.position[1] + dy]
    }

    private resolveRetaliationTarget() {
        if (!this.retaliationTargetId) return
        const target = this.game.getActorById(this.retaliationTargetId)
        if (
            !target ||
            target === this ||
            target.isDead() ||
            target.type === ActorType.Skeleton ||
            isBuildingActor(target)
        ) {
            this.retaliationTargetId = undefined
            return
        }
        if (distanceBetweenPoints(this.position, target.position) > RETALIATION_LEASH) {
            this.retaliationTargetId = undefined
        }
    }

    /** During an invasion, attack residents and heroes that are within reach. */
    private noticeNearbyResident() {
        if (this.game.invasionState?.phase !== 'army' || this.retaliationTargetInRange()) return
        const settlementPlayerId = this.game.invasionState.settlementPlayerId
        const victim = this.game.actors.find(
            (actor) =>
                (actor.type === ActorType.Human || actor.type === ActorType.Hero) &&
                !actor.isDead() &&
                actor.player.id === settlementPlayerId &&
                distanceBetweenPoints(this.position, actor.position) <= SKELETON_ATTACK_DISTANCE,
        )
        if (victim) this.retaliationTargetId = victim.id
    }

    private retaliationTarget() {
        if (!this.retaliationTargetId) return
        return this.game.getActorById(this.retaliationTargetId)
    }

    private retaliationTargetInRange() {
        const target = this.retaliationTarget()
        if (!target || target.isDead()) return false
        return (
            distanceBetweenPoints(this.position, target.position) <=
            SKELETON_ATTACK_DISTANCE
        )
    }

    private strikeRetaliationTarget() {
        const target = this.retaliationTarget()
        if (!target || target.isDead()) return
        if (this.attackCooldown > 0) {
            this.attackCooldown--
            return
        }
        target.hit(SKELETON_ATTACK_DAMAGE, this)
        this.attackCooldown = SKELETON_ATTACK_INTERVAL_TICKS - 1
        if (target.isDead()) this.retaliationTargetId = undefined
    }

    private ensureTarget() {
        if (this.target) {
            if (!this.isValidTarget(this.target)) {
                this.clearTarget()
            } else {
                if (!this.ensureRouteToCurrentTarget()) {
                    this.clearTarget()
                    this.retryTicks = 8
                    return
                }
                return
            }
        }

        if (this.targetId) {
            const restored = this.game.getActorById(this.targetId)
            if (
                restored &&
                isBuildingActor(restored) &&
                this.isValidTarget(restored)
            ) {
                this.target = restored
                if (!this.ensureRouteToCurrentTarget()) {
                    this.clearTarget()
                    this.retryTicks = 8
                }
                return
            }
            this.targetId = undefined
            this.approachPosition = undefined
            this.cancelPath()
        }

        if (this.retryTicks > 0) {
            this.retryTicks--
            return
        }

        const candidates = this.targetCandidates()
        for (const candidate of candidates) {
            const route = this.findRouteTo(candidate)
            if (!route) continue
            this.cancelPath()
            this.target = candidate
            this.targetId = candidate.id
            this.approachPosition = route.destination
            this.path = route.path.map((step) => ({ ...step }))
            this.retryTicks = 0
            return
        }
        if (candidates.length) this.retryTicks = 8
    }

    private ensureRouteToCurrentTarget() {
        if (!this.target || this.target.isDead()) return false
        if (this.hasPath() || this.isFindingPath) return true
        if (
            this.approachPosition &&
            distanceBetweenPoints(this.position, this.approachPosition) <=
                SKELETON_ATTACK_DISTANCE
        ) {
            return true
        }

        const route = this.findRouteTo(this.target)
        if (!route) return false
        this.approachPosition = route.destination
        this.path = route.path.map((step) => ({ ...step }))
        return true
    }

    private isValidTarget(actor: Actor): actor is BuildingActor {
        if (!isBuildingActor(actor) || actor.isDead()) return false
        if (this.game.getActorById(actor.id) !== actor) return false
        const settlementPlayerId = this.game.invasionState?.settlementPlayerId
        if (settlementPlayerId && actor.player.id !== settlementPlayerId) return false
        if (isGuildhallActor(actor) && this.ordinaryTargets().length > 0) return false
        return true
    }

    private clearTarget() {
        this.target = undefined
        this.targetId = undefined
        this.approachPosition = undefined
        this.cancelPath()
    }

    private targetCandidates(): BuildingActor[] {
        const ordinary = this.ordinaryTargets().sort(
            (a, b) =>
                distanceBetweenPoints(this.position, a.position) -
                distanceBetweenPoints(this.position, b.position),
        )
        if (ordinary.length) return ordinary

        const settlementPlayerId = this.game.invasionState?.settlementPlayerId
        const stateHall = this.game.invasionState?.guildhallId
            ? this.game.getActorById(this.game.invasionState.guildhallId)
            : undefined
        const hall =
            stateHall && isGuildhallActor(stateHall) && !stateHall.isDead()
                ? stateHall
                : this.game.actors.find(
                      (actor): actor is BuildingActor =>
                          isGuildhallActor(actor) &&
                          !actor.isDead() &&
                          (!settlementPlayerId ||
                              actor.player.id === settlementPlayerId),
                  )
        return hall ? [hall] : []
    }

    private ordinaryTargets(): BuildingActor[] {
        const settlementPlayerId = this.game.invasionState?.settlementPlayerId
        return this.game.actors.filter(
            (actor): actor is BuildingActor =>
                isBuildingActor(actor) &&
                !isGuildhallActor(actor) &&
                !actor.isDead() &&
                this.game.getActorById(actor.id) === actor &&
                (!settlementPlayerId || actor.player.id === settlementPlayerId),
        )
    }

    private findRouteTo(target: BuildingActor): RouteToTarget | undefined {
        const spots = this.game
            .getBuildingWorkSpots(target.blueprint, target.position, target.rotation)
            .map(({ position }) => position)
            .filter((position) => this.game.pf.canStandOnGround(position))
        if (!spots.length) return

        const route = this.game.pf.findRoute(this.position, [
            { target: spots[0]!, positions: spots },
        ])
        if (!route) return

        const last = route.path[route.path.length - 1]
        const destination: Position = last
            ? [last.x, last.y]
            : [this.position[0], this.position[1]]
        return { path: route.path, destination }
    }

    private canStrikeTarget() {
        if (!this.target || this.target.isDead()) return false
        if (!this.approachPosition) return false
        return (
            distanceBetweenPoints(this.position, this.approachPosition) <=
                SKELETON_ATTACK_DISTANCE ||
            distanceBetweenPoints(this.position, this.target.position) <=
                SKELETON_ATTACK_DISTANCE
        )
    }

    private strikeTarget() {
        if (!this.target || this.target.isDead()) return
        if (this.attackCooldown > 0) {
            this.attackCooldown--
            return
        }
        this.target.hit(SKELETON_ATTACK_DAMAGE, this)
        this.attackCooldown = SKELETON_ATTACK_INTERVAL_TICKS - 1
        if (this.target.isDead()) this.clearTarget()
    }

    public override hitBy(actor?: Actor): void {
        if (
            actor &&
            actor !== this &&
            !actor.isDead() &&
            actor.type !== ActorType.Skeleton &&
            !isBuildingActor(actor)
        ) {
            this.retaliationTargetId = actor.id
        }
    }

    public getFacingTarget(): Position | undefined {
        if (this.hasPath() || this.offMapEntry) return undefined
        if (this.retaliationTargetInRange()) {
            return this.retaliationTarget()?.position
        }
        if (this.target && !this.target.isDead()) return this.target.position
        return undefined
    }

    public override toJSON(): SkeletonActorJSON {
        return {
            ...super.toJSON(),
            offMapEntry: clonePosition(this.offMapEntry),
            targetId: this.target?.id ?? this.targetId,
            approachPosition: clonePosition(this.approachPosition),
            retaliationTargetId: this.retaliationTargetId,
            attackCooldown: this.attackCooldown,
            retryTicks: this.retryTicks,
        }
    }

    public override fromJSON(json: SkeletonActorJSON): void {
        const {
            offMapEntry,
            targetId,
            approachPosition,
            retaliationTargetId,
            attackCooldown,
            retryTicks,
            ...walkableJson
        } = json
        super.fromJSON(walkableJson)
        this.type = ActorType.Skeleton
        this.offMapEntry = clonePosition(offMapEntry)
        this.target = undefined
        this.targetId = typeof targetId === 'string' ? targetId : undefined
        this.approachPosition = clonePosition(approachPosition)
        this.retaliationTargetId =
            typeof retaliationTargetId === 'string'
                ? retaliationTargetId
                : undefined
        this.attackCooldown =
            Number.isFinite(attackCooldown) && attackCooldown! > 0
                ? Math.floor(attackCooldown!)
                : 0
        this.retryTicks =
            Number.isFinite(retryTicks) && retryTicks! > 0
                ? Math.floor(retryTicks!)
                : 0
    }
}
