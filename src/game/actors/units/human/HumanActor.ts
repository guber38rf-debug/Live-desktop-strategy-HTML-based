import { takeShelter } from './shelter'
import { defendRaid } from './defendRaid'
import { routeToHall } from './arrival'
import { findTreatment, GAME_HOUR_MS, infectAround, TREATMENT_COST } from './disease'
import { config } from '+config/config'
import { PICKUP_TICKS } from '+game/const'
import { type Actor } from '+game/core/Actor'
import { BuildingActor } from '+game/core/BuildingActor'
import {
    type FirefightingState,
    updateFirefighting,
} from '+game/fire/fireSystem'
import { WalkableActor, type WalkableActorJSON } from '+game/core/WalkableActor'
import { professionByType } from '+game/professions'
import { type Profession, type ProfessionJSON } from '+game/professions/Profession'
import { ProfessionType } from '+game/professions/types'
import {
    MORALE_PRIORITY_THRESHOLD,
    MORALE_VISIT_MAX,
} from '+game/time'
import { type TavernActor } from '+game/actors/buildings/tavern/TavernActor'
import { ActorType, type PathStep, type Position } from '+game/types'
import { addPosition, distanceBetweenPoints, isSamePosition } from '+helpers/math'
import { random } from '+helpers/random'

import { type Equipment, type EquipmentSlot, type ItemId, items } from './equipment'

type HumanAction =
    'attack' | 'chop' | 'build' | 'aimSpear' | 'throw' | 'pickup' | 'dropWood'

function matchesStep(a: PathStep, b: PathStep) {
    return a.x === b.x && a.y === b.y && a.surface === b.surface
}

const maleHumanNames = [
    'Иван', 'Пётр', 'Михаил', 'Алексей', 'Никита',
    'Фёдор', 'Григорий', 'Андрей', 'Степан', 'Егор',
]

const femaleHumanNames = [
    'Мария', 'Анна', 'Дарья', 'Алиса', 'Екатерина',
    'Софья', 'Елена', 'Ольга', 'Ирина', 'Варвара',
]

function generateHumanName(gender: HumanGender) {
    const names = gender === 'female' ? femaleHumanNames : maleHumanNames
    return names[Math.floor(Math.random() * names.length)]
}

export type AdventurerClass = 'fighter' | 'rogue' | 'wizard' | 'cleric' | 'ranger'
export type HumanGender = 'male' | 'female'

export const HUMAN_LIFESPAN_DAYS = 10
export const HUMAN_CHILDHOOD_DAYS = 1

export class HumanActor extends WalkableActor {
    public isAdventurer = false
    public adventurerClass?: AdventurerClass
    public type: ActorType = ActorType.Human
    public gender: HumanGender = Math.random() < 0.5 ? 'male' : 'female'
    public name = generateHumanName(this.gender)
    /** Age measured in in-game milliseconds since birth. */
    public ageGameMs = HUMAN_CHILDHOOD_DAYS * 24 * 60 * 2000
    public arriving = false
    public sheltered = false
    public raidCooldown = 0
    public sick = false
    private sickMs = 0
    /** ID of the current spouse, if any. */
    public spouseId?: string
    pendingChildBirth = false
    public maxHp = config.human.hp

    public get ageDays(): number {
        return this.ageGameMs / (24 * 60 * 2000)
    }

    public get isChild(): boolean {
        return this.ageDays < HUMAN_CHILDHOOD_DAYS
    }

    public get canWork(): boolean {
        return !this.isChild
    }

    public advanceAge(deltaMs: number): boolean {
        if (!Number.isFinite(deltaMs) || deltaMs <= 0) return false
        this.ageGameMs += deltaMs
        return this.ageDays >= HUMAN_LIFESPAN_DAYS
    }

    public setSpouse(spouse: HumanActor | undefined): void {
        this.spouseId = spouse?.id
    }
    private equipment: Equipment = { Hands: null, Armor: null }
    public lastAction?: { kind: HumanAction; origin: Position; target: Position }
    public profession?: Profession
    public target?: Actor
    public home?: BuildingActor
    public firefighting?: FirefightingState
    /** Personal morale in percent, from 0 to 100. */
    public morale = 100
    /** True while this resident has missed a meal and is on the starvation clock. */
    public starving = false
    /** In-game milliseconds elapsed since the missed meal. */
    public starvationMs = 0
    private recruitmentOrder?: { buildingId: string; pickupTicks?: number }
    private tavernVisit?: { tavernId: string; destination: Position }

    public get isStarving() {
        return this.starving
    }

    public receiveMeal() {
        this.starving = false
        this.starvationMs = 0
    }

    public missMeal() {
        if (!this.starving) {
            this.starving = true
            this.starvationMs = 0
        }
    }

    public tick(): void {
        super.tick()
        if (this.isAdventurer) {
            this.move()
            return
        }
        if (this.arriving && this.walkIn()) return
        if (this.firefighting && updateFirefighting(this)) return
        if (takeShelter(this)) return
        if (this.sick && this.updateSickness()) return
        if (defendRaid(this)) return
        if (!this.canWork) {
            this.walkAround()
            return
        }
        if (this.updateRecruitment()) return

        if (this.tavernVisit) {
            this.updateTavernVisit()
            return
        }

        if (this.tryVisitTavern()) return

        // Residents rest at night. Combat tasks remain active.
        if (this.game.isNight && !this.target && !this.profession?.controlsCombat) {
            this.walkAround()
            return
        }

        if (this.profession?.controlsCombat) {
            void this.profession.tick()
        } else if (this.target) {
            this.cancelProfession()
            this.fight()
        } else if (this.profession) {
            this.profession.tick()
        } else {
            this.walkAround()
        }
    }

    public infect() {
        this.sick = true
        this.sickMs = 0
        this.hpRegen = 0
    }

    public cure() {
        if (!this.sick) return
        this.sick = false
        this.hpRegen = 1
        this.hp = this.maxHp
    }

    /** Loses health hourly; returns true while busy getting treatment. */
    private updateSickness() {
        this.sickMs += this.game.deltaMs
        while (this.sickMs >= GAME_HOUR_MS) {
            this.sickMs -= GAME_HOUR_MS
            this.hp -= Math.ceil(this.maxHp * 0.05)
            if (this.hp <= 0) {
                this.game.emitter.emit('randomEvent', `Житель ${this.name} умер от болезни.`)
                this.death()
                return true
            }
        }
        const treatment = !this.target && findTreatment(this.game, this)
        // No gold or no healer: keep working and slowly fade.
        if (!treatment) return false
        const door = treatment.hut.getDeliveryPosition()
        if (distanceBetweenPoints(this.position, door) <= 2) {
            treatment.hall.withdrawGold(TREATMENT_COST)
            this.cure()
            this.cancelPath()
            this.game.emitter.emit('randomEvent', `Лекарь вылечил жителя ${this.name} за ${TREATMENT_COST} золота.`)
            return true
        }
        this.move()
        if (!this.hasPath() && !this.isFindingPath) void this.setPathTo(door)
        return true
    }

    /** A newcomer takes no work or orders until the walk from the map edge ends. */
    private walkIn() {
        if (!this.hasPath()) {
            const path = routeToHall(this.game, this.position)
            if (!path) {
                this.arriving = false
                return false
            }
            this.path = path
        }
        this.move()
        return true
    }

    public override death() {
        if (this.sick) {
            this.sick = false
            const infected = infectAround(this.game, this)
            if (infected) {
                this.game.emitter.emit('randomEvent', `Болезнь перекинулась на соседей: заразились ${infected}.`)
            }
        }
        this.cancelTavernVisit()
        this.cancelRecruitment()
        this.firefighting = undefined
        
        const spouse = this.spouseId ? this.game.getActorById(this.spouseId) : undefined
        if (spouse instanceof HumanActor && spouse.spouseId === this.id) {
            spouse.setSpouse(undefined)
        }
        this.spouseId = undefined
        super.death()
    }

    public orderProfessionFrom(building: BuildingActor) {
        if (!this.canWork) return false
        if (!building.canAssignWorker(this) || !building.recruitment) return false
        if (this.recruitmentOrder?.buildingId === building.id) return true
        this.stopFirefighting()
        this.cancelTavernVisit()
        this.profession?.onMoveOrder?.()
        this.cancelResourceAction()
        this.target = undefined
        this.cancelPath()
        this.recruitmentOrder = { buildingId: building.id }
        return true
    }

    private cancelRecruitment() {
        if (!this.recruitmentOrder) return
        this.recruitmentOrder = undefined
        this.cancelResourceAction()
        this.cancelPath()
    }

    private updateRecruitment() {
        const order = this.recruitmentOrder
        if (!order) return false
        const building = this.game.getActorById(order.buildingId)
        if (!(building instanceof BuildingActor) || !building.canAssignWorker(this)) {
            this.cancelRecruitment()
            return false
        }
        const recruitment = building.recruitment
        const destination = recruitment?.destination()
        if (
            !recruitment ||
            !destination ||
            (!destination.surface &&
                !this.game.pf.canStandOnGround([destination.x, destination.y]))
        ) {
            this.cancelRecruitment()
            return false
        }

        if (matchesStep(this.standingPosition, destination)) {
            if (order.pickupTicks === undefined) {
                order.pickupTicks = PICKUP_TICKS
                // Face the doorway from the entrance step or landing.
                this.recordAction('pickup', building.position)
            } else if (--order.pickupTicks === 0) {
                this.cancelRecruitment()
                recruitment.equip(this)
            }
            return true
        }

        if (order.pickupTicks !== undefined) {
            order.pickupTicks = undefined
            this.cancelResourceAction()
        }
        const end = this.path.at(-1)
        if (end && !matchesStep(end, destination)) this.cancelPath()
        if (this.hasPath()) this.move()
        if (
            !this.hasPath() &&
            !this.isFindingPath &&
            !matchesStep(this.standingPosition, destination)
        ) {
            void super.setPathTo(destination).then((path) => {
                if (!path && this.recruitmentOrder === order) this.cancelRecruitment()
            })
        }
        return true
    }

    public recordAction(kind: HumanAction, target: Position) {
        // Keep the strike direction available even if the hit removes the target.
        this.lastAction = {
            kind,
            origin: [...this.position],
            target: [...target],
        }
    }

    public cancelResourceAction() {
        if (this.lastAction?.kind === 'pickup' || this.lastAction?.kind === 'dropWood')
            this.lastAction = undefined
    }

    public setHome(home: BuildingActor) {
        this.home = home
    }

    public get isFirefighting() {
        return !!this.firefighting
    }

    /** Drops whatever work the resident was doing and joins the bucket line. */
    public beginFirefighting(fireId: string) {
        if (this.firefighting?.fireId === fireId) return
        this.cancelTavernVisit()
        this.cancelRecruitment()
        this.profession?.onMoveOrder?.()
        this.cancelPath()
        this.cancelResourceAction()
        this.lastAction = undefined
        this.target = undefined
        this.sheltered = false
        this.firefighting = {
            fireId,
            phase: 'toWater',
            carriedWater: false,
        }
    }

    public stopFirefighting() {
        if (!this.firefighting) return
        this.firefighting = undefined
        this.cancelPath()
        this.cancelResourceAction()
        if (this.lastAction?.kind === 'throw') this.lastAction = undefined
    }

    public clearProfession() {
        this.cancelTavernVisit()
        this.cancelRecruitment()
        this.cancelPath()
        this.cancelResourceAction()
        this.target = undefined
        const hadProfession = !!this.profession
        this.profession = undefined
        this.selectImportance = 3
        this.equip('Hands', null)
        this.equip('Armor', null)
        if (hadProfession) this.game.emitter.emit('professionChanged', this)
    }

    public setProfession(profession: Profession, savedEquipment?: Equipment) {
        if (!this.canWork) return
        this.cancelTavernVisit()
        this.cancelRecruitment()
        if (
            this.profession &&
            (this.profession.type === ProfessionType.Builder ||
                profession.type === ProfessionType.Builder)
        ) {
            this.cancelPath()
        }
        if (this.profession !== profession) {
            this.cancelResourceAction()
            if (this.lastAction?.kind === 'aimSpear') this.lastAction = undefined
        }
        this.profession = profession
        this.selectImportance = profession.selectImportance
        this.equip(
            'Hands',
            savedEquipment ? savedEquipment.Hands : profession.defaultHeldItem,
        )
        this.equip('Armor', savedEquipment?.Armor ?? profession.defaultArmor)
        this.game.emitter.emit('professionChanged', this)
    }

    public get hasRecruitmentOrder() {
        return !!(this as unknown as { recruitmentOrder?: unknown }).recruitmentOrder
    }

    public quitJob() {
        if (!this.profession) return
        this.profession.reset()
        this.profession = undefined
        this.cancelPath()
        this.cancelResourceAction()
        this.equip('Hands', null)
        this.equip('Armor', null)
        this.game.emitter.emit('professionChanged', this)
    }

    public getEquippedItem(slot: EquipmentSlot) {
        return this.equipment[slot]
    }

    public equip(slot: EquipmentSlot, id: ItemId | null) {
        if (id !== null && items[id]?.slot !== slot) return

        const previous = this.equipment[slot]
        if (previous === id) return
        this.equipment[slot] = id

        if (slot === 'Armor') {
            const healthChange =
                (id ? items[id].healthBonus : 0) -
                (previous ? items[previous].healthBonus : 0)
            this.maxHp += healthChange
            if (this.hp > 0)
                this.hp = Math.max(1, Math.min(this.hp + healthChange, this.maxHp))
        }
        this.game.emitter.emit('equipmentChanged', this)
    }

    public setTarget(target: Actor) {
        this.cancelTavernVisit()
        this.cancelRecruitment()
        this.target = target
    }

    public hitBy(actor?: Actor) {
        super.hitBy(actor)
        if (actor && !this.target) {
            this.setTarget(actor)
        }
    }

    public getAttackDamage(): number {
        let damage = config.human.attackDamage
        if (this.profession) {
            const professionDamage = this.profession.getAttackDamage()
            damage += professionDamage
        }
        const heldItem = this.equipment.Hands
        return damage + (heldItem ? items[heldItem].damageBonus : 0)
    }

    public orderWorkOn(target: Actor) {
        if (this.isDead() || !this.profession?.orderWorkOn?.(target)) return false
        this.cancelRecruitment()
        this.cancelPath()
        this.cancelResourceAction()
        this.target = undefined
        return true
    }

    public orderMoveTo(position: Position | PathStep) {
        this.stopFirefighting()
        this.cancelTavernVisit()
        this.cancelRecruitment()
        this.cancelResourceAction()
        this.profession?.onMoveOrder?.()
        return super.orderMoveTo(position)
    }

    public setPathTo(position: Position | PathStep, cancelTarget = true, clip = false) {
        if (cancelTarget) {
            this.target = undefined
        }
        return super.setPathTo(position, clip)
    }

    public getSelectedImportance(): number {
        if (this.profession) {
            return this.profession.selectImportance
        }
        return super.getSelectedImportance()
    }

    public toJSON(): HumanActorJSON {
        const json = super.toJSON()

        return {
            ...json,
            name: this.name,
            gender: this.gender,
            ageGameMs: this.ageGameMs,
            spouseId: this.spouseId,
            pendingChildBirth: this.pendingChildBirth,
            arriving: this.arriving || undefined,
            sick: this.sick || undefined,
            sickMs: this.sick ? this.sickMs : undefined,
            isAdventurer: this.isAdventurer,
            adventurerClass: this.adventurerClass,
            equipment: { ...this.equipment },
            profession: this.profession?.toJSON(),
            recruitmentBuildingId: this.recruitmentOrder?.buildingId,
            morale: this.morale,
            starving: this.starving,
            starvationMs: this.starvationMs,
        }
    }

    public fromJSON({
        profession,
        name,
        gender,
        ageGameMs,
        spouseId,
        pendingChildBirth,
        arriving,
        sick,
        sickMs,
        isAdventurer,
        adventurerClass,
        equipment,
        recruitmentBuildingId,
        morale,
        tavernVisit,
        starving,
        starvationMs,
        ...json
    }: HumanActorJSON) {
        super.fromJSON(json)
        this.firefighting = undefined
        this.pendingChildBirth = pendingChildBirth ?? false
        this.arriving = !!arriving
        this.sick = !!sick
        this.sickMs = sickMs ?? 0
        this.name = name || this.name
        this.gender = gender === 'female' ? 'female' : 'male'
        this.ageGameMs = Number.isFinite(ageGameMs)
            ? Math.max(0, Number(ageGameMs))
            : HUMAN_CHILDHOOD_DAYS * 24 * 60 * 2000
        this.spouseId = typeof spouseId === 'string' ? spouseId : undefined
        this.isAdventurer = !!isAdventurer
        this.adventurerClass = (
            ['fighter', 'rogue', 'wizard', 'cleric', 'ranger'] as const
        ).includes(adventurerClass as AdventurerClass)
            ? (adventurerClass as AdventurerClass)
            : undefined
        this.morale = Number.isFinite(morale)
            ? Math.max(0, Math.min(100, Number(morale)))
            : 100
        this.starvationMs = Math.max(
            0,
            Number.isFinite(starvationMs) ? starvationMs! : 0,
        )
        this.starving = !!starving || this.starvationMs > 0
        const armor = equipment?.Armor
        // Saved current and maximum HP already include the equipped armor.
        this.equipment = {
            Hands: null,
            Armor: armor && items[armor]?.slot === 'Armor' ? armor : null,
        }

        if (profession) {
            const Profession = professionByType[profession.type]

            const instance = new Profession(this.game, this)
            instance.fromJSON(profession)

            this.setProfession(instance, equipment)
        } else if (equipment) {
            this.equip('Hands', equipment.Hands)
        }
        this.recruitmentOrder = recruitmentBuildingId
            ? { buildingId: recruitmentBuildingId }
            : undefined
        this.tavernVisit =
            !this.profession &&
            tavernVisit?.tavernId &&
            Array.isArray(tavernVisit.destination) &&
            tavernVisit.destination.length === 2
                ? {
                      tavernId: tavernVisit.tavernId,
                      destination: [
                          Number(tavernVisit.destination[0]),
                          Number(tavernVisit.destination[1]),
                      ],
                  }
                : undefined
    }

    private cancelProfession() {
        if (!this.profession || this.profession.isPristine) return
        this.profession.reset()
    }

    private cancelTavernVisit() {
        if (!this.tavernVisit) return
        this.tavernVisit = undefined
        this.cancelPath()
    }

    private hasHigherPriorityTask() {
        if (this.target || this.recruitmentOrder) return true
        if (this.profession?.controlsCombat) return true
        const professionType = this.profession?.type
        return (
            professionType === ProfessionType.Builder ||
            professionType === ProfessionType.Miner ||
            professionType === ProfessionType.Guardian
        )
    }

    private canVisitTavern() {
        if (this.morale > MORALE_VISIT_MAX) return false
        if (this.morale < MORALE_PRIORITY_THRESHOLD) {
            return !this.hasHigherPriorityTask()
        }
        // Between the priority and not-required thresholds only idle,
        // unemployed residents without another task may visit.
        return !this.profession && !this.target && !this.recruitmentOrder
    }

    private findTavernForVisit(): TavernActor | undefined {
        if (!this.canVisitTavern()) return undefined
        const gold = this.game.getSettlementGold(this.player)
        if (gold < 1) return undefined

        const taverns = this.game
            .findActorsByType(ActorType.Tavern)
            .filter(
                (actor): actor is TavernActor =>
                    actor.type === ActorType.Tavern &&
                    !actor.isDead() &&
                    actor.player === this.player,
            )
            .filter((tavern) => tavern.moraleStock >= 1)
        if (!taverns.length) return undefined

        return taverns.sort(
            (a, b) =>
                distanceBetweenPoints(this.position, a.position) -
                distanceBetweenPoints(this.position, b.position),
        )[0]
    }

    private tryVisitTavern(): boolean {
        if (!this.canVisitTavern()) return false
        const tavern = this.findTavernForVisit()
        if (!tavern) return false

        const destination = tavern.getWorkPosition()
        if (isSamePosition(this.position, destination)) {
            this.cancelPath()
            this.profession?.onMoveOrder?.()
            tavern.restoreMorale(this)
            return true
        }

        const route = this.game.pf.findRoute(
            this.position,
            [{ target: tavern, positions: [destination] }],
            false,
        )
        if (!route) return false
        if (!route.path.length) {
            if (!isSamePosition(this.position, destination)) return false
            this.profession?.onMoveOrder?.()
            tavern.restoreMorale(this)
            return true
        }

        this.cancelPath()
        this.profession?.onMoveOrder?.()
        this.path = [...route.path]
        this.tavernVisit = { tavernId: tavern.id, destination }
        return true
    }

    private updateTavernVisit() {
        const visit = this.tavernVisit
        if (!visit) return
        const actor = this.game.getActorById(visit.tavernId)
        if (
            !actor ||
            actor.type !== ActorType.Tavern ||
            actor.isDead() ||
            actor.player !== this.player
        ) {
            this.cancelTavernVisit()
            return
        }
        const tavern = actor as TavernActor

        if (!isSamePosition(this.position, visit.destination)) {
            if (!this.hasPath()) {
                const route = this.game.pf.findRoute(
                    this.position,
                    [{ target: tavern, positions: [visit.destination] }],
                    false,
                )
                if (!route || !route.path.length) {
                    this.cancelTavernVisit()
                    return
                }
                this.path = [...route.path]
            }
            this.move()
            if (!isSamePosition(this.position, visit.destination)) return
        }

        this.cancelPath()
        this.tavernVisit = undefined
        tavern.restoreMorale(this)
    }

    private walkAround() {
        this.move()
        if (this.hasPath() || this.isFindingPath || this.surface) return
        if (this.game.isNight || Math.random() > config.human.randomWalkChance) return
        if (!this.home) return

        const dis = config.human.walkAroundHomeDistance
        const vector = [random(dis, -dis, true), random(dis, -dis, true)] as Position
        const position = addPosition(this.home.position, vector)

        if (this.game.world.hasTile(position)) {
            this.setPathTo(position)
        }
    }

    private fight() {
        if (!this.target) return

        this.move()

        const distance = distanceBetweenPoints(this.position, this.target.position)
        if (distance < config.human.attackDistance) {
            this.cancelPath()
            const damage = this.getAttackDamage()
            this.recordAction('attack', this.target.position)
            this.target.hit(damage, this)
            if (this.target.isDead()) {
                this.target = undefined
            }
        } else {
            if (this.hasPath() || this.isFindingPath || this.surface) return
            this.setPathTo(this.target.position, false, true)
        }
    }
}

export interface HumanActorJSON extends WalkableActorJSON {
    arriving?: boolean
    sick?: boolean
    sickMs?: number
    name?: string
    gender?: HumanGender
    ageGameMs?: number
    spouseId?: string
    pendingChildBirth?: boolean
    isAdventurer?: boolean
    adventurerClass?: AdventurerClass
    equipment?: Equipment
    profession?: ProfessionJSON
    recruitmentBuildingId?: string
    morale?: number
    tavernVisit?: { tavernId: string; destination: Position }
    starving?: boolean
    starvationMs?: number
}
