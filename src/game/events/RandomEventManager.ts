import { startRaid, tickRaid } from '+game/magic/raid'
import { domedHall, isThreatened } from '+game/magic/magicDome'
import { isBuildingActor } from '+game/actors/helpers'
import { igniteBuilding, isBurning } from '+game/fire/fireSystem'
import { routeToHall } from '+game/actors/units/human/arrival'
import { canCatchDisease } from '+game/actors/units/human/disease'
import { WitchActor } from '+game/actors/units/witch/WitchActor'
import { spawnDragon } from '+game/actors/units/dragon/spawnDragon'
import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { HunterHutActor } from '+game/actors/buildings/hunterHut/HunterHutActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { HeroActor } from '+game/actors/units/human/HeroActor'
import { WoodStorageBuilding } from '+game/core/WoodStorageBuilding'
import type { Game } from '+game/Game'
import type { HumanPlayer } from '+game/player/HumanPlayer'
import { PlayerType } from '+game/player/types'
import { ActorType, type Position } from '+game/types'
import { GallowsActor } from '+game/actors/special/GallowsActor'
import { WitchPyreActor } from '+game/actors/special/WitchPyreActor'
import type { SettlementAI } from '+game/ai/SettlementAI'

const GAME_DAY_MS = 2_880_000
const WITCH_EXPOSE_CHANCE = 0.3
const MONSTER_UNNOTICED_CHANCE = 0.25
const MONSTER_DAILY_CHANCE = 0.02
/** Ticks of night before a kill, so the change of shape can be seen. */
const NIGHT_ATTACK_TICKS = 40

type MonsterKind = 'vampire' | 'werewolf'
const monsterNames: Record<MonsterKind, string> = { vampire: 'Вампир', werewolf: 'Оборотень' }
export const DRAGON_DAILY_CHANCE = 0.01

type ResourceStock = {
    name: string
    value: number
    amount: number
    withdraw: (amount: number) => number
}

export type RandomEventTestId =
    | 'ancientRuins'
    | 'refugeeArrives'
    | 'missingResident'
    | 'thievesArrive'
    | 'fire'
    | 'epidemic'
    | 'witchArrives'
    | 'vampire'
    | 'werewolf'
    | 'attackWarning'

export class RandomEventManager {
    private destroyed = false

    constructor(
        private readonly game: Game,
        private readonly player: HumanPlayer,
        private readonly settlementAI: SettlementAI,
    ) {
        game.randomEventState ??= {
            elapsedGameMs: 0,
            nextEventGameMs: GAME_DAY_MS,
        }
        const state = game.randomEventState
        state.nextEventGameMs = (Math.floor(state.elapsedGameMs / GAME_DAY_MS) + 1) * GAME_DAY_MS
        game.emitter.on('tick', this.onTick)
    }

    public destroy() {
        this.destroyed = true
        this.game.emitter.off('tick', this.onTick)
    }

    private onTick = () => {
        if (this.destroyed) return
        const state = this.game.randomEventState!
        const delta = Math.max(0, this.game.deltaMs)
        this.resolvePendingExecutions()
        state.elapsedGameMs += delta
        tickRaid(this.game, delta)
        this.updateDome(delta)
        this.updateNight()

        if (state.missingVillager) {
            state.missingVillager.remainingGameMs -= delta
            if (state.missingVillager.remainingGameMs <= 0) {
                const missing = state.missingVillager
                for (const id of missing.searchPartyIds) {
                    const hero = this.game.getActorById(id)
                    if (hero) this.game.removeActor(hero)
                }
                state.missingVillager = undefined
                const position = this.findNearHallPosition()
                if (position) {
                    const returned = this.game.spawnActor(HumanActor, this.player, position)
                    if (returned) returned.name = missing.name
                }
                this.notify(position
                    ? `Пять героев вернулись из поисков. Житель ${missing.name} найден и возвращён в поселение.`
                    : `Герои нашли ${missing.name}, но в поселении пока нет свободного места.`)
            }
        }

        if (state.elapsedGameMs < state.nextEventGameMs) return
        state.nextEventGameMs += GAME_DAY_MS
        this.triggerRandomEvent()
        // Separate roll: the weights of the other events stay unchanged.
        if (Math.random() < DRAGON_DAILY_CHANCE) spawnDragon(this.game)
        if (Math.random() < MONSTER_DAILY_CHANCE) this.addMonster('vampire')
        if (Math.random() < MONSTER_DAILY_CHANCE) this.addMonster('werewolf')
        if (Math.random() < 0.02) this.game.battle.start(100)
    }

    public triggerForTesting(eventId: RandomEventTestId): void {
        const state = this.game.randomEventState!
        if (eventId === 'vampire' || eventId === 'werewolf') return this.addMonster(eventId)
        if (
            (eventId === 'missingResident' && state.missingVillager) ||
            (eventId === 'thievesArrive' && state.capturedThiefId) ||
            (eventId === 'witchArrives' && (state.capturedWitchId || this.witch()))
        ) {
            this.notify('Это событие уже идёт.')
            return
        }
        switch (eventId) {
            case 'ancientRuins':
                this.ancientRuins()
                break
            case 'refugeeArrives':
                this.refugeeArrives()
                break
            case 'missingResident':
                this.missingResident()
                break
            case 'thievesArrive':
                this.thievesArrive()
                break
            case 'fire':
                this.fire()
                break
            case 'epidemic':
                this.epidemic()
                break
            case 'witchArrives':
                this.witchArrives()
                break
            case 'attackWarning':
                this.attackWarning()
                break
        }
    }

    private triggerRandomEvent() {
        const events: Array<{ weight: number; run: () => void }> = [
            { weight: 20, run: () => this.ancientRuins() },
            { weight: 15, run: () => this.refugeeArrives() },
            { weight: 15, run: () => this.missingResident() },
            { weight: 15, run: () => this.thievesArrive() },
            { weight: 12, run: () => this.fire() },
            { weight: 10, run: () => this.epidemic() },
            { weight: 8, run: () => this.witchArrives() },
            { weight: 5, run: () => this.attackWarning() },
        ]
        const roll = Math.random() * 100
        let threshold = 0
        for (const event of events) {
            threshold += event.weight
            if (roll < threshold) {
                event.run()
                return
            }
        }
    }

    private notify(message: string) {
        this.game.emitter.emit('randomEvent', message)
    }

    private residents() {
        return this.game.actors.filter(
            (actor): actor is HumanActor =>
                actor instanceof HumanActor &&
                actor.player === this.player &&
                !actor.isAdventurer &&
                !actor.isDead(),
        )
    }

    private findSpawnPosition(): Position | undefined {
        const [width, height] = this.game.world.getSize()
        const edge: Position[] = []
        for (let x = 1; x < width - 1; x++) {
            edge.push([x, 1], [x, height - 2])
        }
        for (let y = 2; y < height - 2; y++) {
            edge.push([1, y], [width - 2, y])
        }
        for (let i = edge.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
            ;[edge[i], edge[j]] = [edge[j]!, edge[i]!]
        }
        return edge.find(position =>
            this.game.pf.canStandOnGround(position) &&
            !this.game.actors.some(actor =>
                actor.position[0] === position[0] && actor.position[1] === position[1],
            ),
        )
    }

    private ancientRuins() {
        const hall = this.game.actors.find(
            (actor): actor is GuildhallActor =>
                actor instanceof GuildhallActor &&
                actor.player === this.player &&
                !actor.isDead(),
        )
        if (hall) hall.depositGold(25)
        this.notify('В лесу обнаружены древние руины. Разведчики нашли в них 25 золотых монет.')
    }

    private missingResident() {
        if (this.game.randomEventState?.missingVillager || this.residents().length < 2) {
            this.notify('В лесу замечены странные следы. Разведка не обнаружила пропавших жителей.')
            return
        }
        const residents = this.residents()
        const missing = residents[Math.floor(Math.random() * residents.length)]
        if (!missing) return
        const name = missing.name || 'Житель'
        const party = this.spawnSearchParty()
        if (party.length !== 5) {
            for (const hero of party) this.game.removeActor(hero)
            this.notify(`Житель ${name} пропал, но отряд из пяти героев пока не смог собраться.`)
            return
        }
        this.game.removeActor(missing)
        this.game.randomEventState!.missingVillager = {
            name,
            remainingGameMs: GAME_DAY_MS / 2,
            searchPartyIds: party.map(hero => hero.id),
        }
        this.notify(`Пропал житель ${name}. Пять героев вышли из поселения и начали поиски.`)
    }

    private refugeeArrives() {
        const position = this.findSpawnPosition()
        const refugee = position
            ? this.game.spawnActor(HumanActor, this.player, position)
            : undefined
        this.notify(refugee
            ? `К поселению прибыл беженец ${refugee.name}. Он присоединился к жителям.`
            : 'Беженец пытался добраться до поселения, но не нашёл безопасного пути.')
    }

    private resourceStocks(): ResourceStock[] {
        const stocks: ResourceStock[] = []
        for (const actor of this.game.actors) {
            if (actor.player !== this.player || actor.isDead()) continue
            if (actor instanceof WoodStorageBuilding && actor.woodStock > 0) {
                stocks.push({ name: 'дерево', value: 1, amount: actor.woodStock, withdraw: n => actor.withdrawWood(n) })
            }
            if (actor instanceof GuildhallActor) {
                if (actor.meatStock > 0) stocks.push({ name: 'мясо', value: 2, amount: actor.meatStock, withdraw: n => actor.withdrawMeat(n) })
                if (actor.vegetableStock > 0) stocks.push({ name: 'овощи', value: 1, amount: actor.vegetableStock, withdraw: n => actor.withdrawVegetables(n) })
                if (actor.stoneStock > 0) stocks.push({ name: 'камень', value: 3, amount: actor.stoneStock, withdraw: n => actor.withdrawStone(n) })
                if (actor.goldStock > 0) stocks.push({ name: 'золото', value: 1, amount: actor.goldStock, withdraw: n => actor.withdrawGold(n) })
            }
            if (actor instanceof HunterHutActor && actor.meatStock > 0) {
                stocks.push({ name: 'мясо', value: 2, amount: actor.meatStock, withdraw: n => actor.withdrawMeat(n) })
            }
            if (actor instanceof FishingHutActor && actor.fishStock > 0) {
                stocks.push({ name: 'рыбу', value: 2, amount: actor.fishStock, withdraw: n => actor.withdrawFish(n) })
            }
        }
        return stocks
    }

    private thievesArrive() {
        const stocks = this.resourceStocks()
        if (!stocks.length) {
            this.notify('Воры проникли в поселение, но не нашли запасов для кражи. Стража прогнала их.')
            return
        }
        if (Math.random() < 0.25) {
            const stock = stocks[Math.floor(Math.random() * stocks.length)]!
            const stolen = Math.min(stock.amount, Math.max(1, Math.floor(100 / stock.value)))
            const actual = stock.withdraw(stolen)
            this.notify(`Воры сумели скрыться. Они украли ${actual} ед. ресурса: ${stock.name} (стоимость не более 100 золота).`)
            return
        }
        const thief = this.spawnEventPerson('Пойманный вор', 'rogue')
        if (thief) this.game.randomEventState!.capturedThiefId = thief.id
        this.settlementAI.requestSpecialStructure(ActorType.Gallows)
        this.notify('Стража поймала вора. ИИ строит виселицу за 20 дерева для казни.')
    }

    private witch() {
        return this.game.actors.find(
            (actor): actor is WitchActor => actor instanceof WitchActor && !actor.isDead(),
        )
    }

    /** A spot on the edge of the map that has a way to the guildhall. */
    private arrivalFromOutside() {
        for (let attempt = 0; attempt < 8; attempt++) {
            const start = this.findSpawnPosition()
            const path = start && routeToHall(this.game, start)
            if (start && path) return { start, path }
        }
    }

    private witchArrives() {
        if (this.game.randomEventState!.capturedWitchId || this.witch()) return
        const arrival = this.arrivalFromOutside()
        const owner = this.game.players.find((player) => player.type === PlayerType.Nature)
        if (!arrival || !owner) return
        const state = this.game.randomEventState!
        state.witchExposed = false
        state.witchNight = 0
        const witch = new WitchActor(this.game, owner, arrival.start)
        witch.path = arrival.path
        this.game.addActor(witch)
        this.notify('Ведьма поселилась: идёт в поселение из дальних земель. По ночам она убивает жителей.')
    }

    /** Every secret killer acts once a night; by day they live as usual. */
    private updateNight() {
        const state = this.game.randomEventState!
        const night = this.game.isNight
        state.monsters = state.monsters?.filter((monster) => this.game.getActorById(monster.id))
        const ready = (ticks: number) => ticks === NIGHT_ATTACK_TICKS
        for (const monster of state.monsters ?? []) {
            monster.night = night ? monster.night + 1 : 0
            if (ready(monster.night)) this.monsterAttack(monster.id, monster.kind)
        }
        state.witchNight = night ? (state.witchNight ?? 0) + 1 : 0
        if (ready(state.witchNight)) this.witchAttack()
    }

    private randomVictim() {
        const monsters = new Set(this.game.randomEventState!.monsters?.map((monster) => monster.id))
        const residents = this.residents().filter((resident) => !monsters.has(resident.id))
        return residents[Math.floor(Math.random() * residents.length)]
    }

    private addMonster(kind: MonsterKind) {
        const state = this.game.randomEventState!
        if (state.monsters?.some((monster) => monster.kind === kind)) return
        // A stranger walks in from the edge of the map, like any refugee.
        const arrival = this.arrivalFromOutside()
        const host = arrival && this.game.spawnActor(HumanActor, this.player, arrival.start)
        if (!arrival || !host) return
        host.path = arrival.path
        host.arriving = true
        state.monsters = [...(state.monsters ?? []), { id: host.id, kind, night: 0 }]
        this.notify(`${monsterNames[kind]} появился: пришёл под видом беженца ${host.name}. Днём он обычный житель.`)
    }

    private monsterAttack(id: string, kind: MonsterKind) {
        const host = this.residents().find((resident) => resident.id === id)
        const victim = this.randomVictim()
        if (!host || !victim) return
        if (Math.random() < MONSTER_UNNOTICED_CHANCE) {
            victim.death()
            this.notify(`${monsterNames[kind]} убил жителя ${victim.name}. Его никто не заметил.`)
            return
        }
        const state = this.game.randomEventState!
        state.monsters = state.monsters?.filter((monster) => monster.id !== id)
        host.death()
        this.notify(`${monsterNames[kind]} пойман и убит: это был ${host.name}.`)
    }

    /** The witch kills; if seen, heroes hunt her, or without heroes she is burned. */
    private witchAttack() {
        const state = this.game.randomEventState!
        const witch = this.witch()
        if (!witch || state.capturedWitchId === witch.id) return
        const victim = this.randomVictim()
        if (!victim) return
        victim.death()
        this.notify(`Ведьма убила жителя ${victim.name}.`)
        if (state.witchExposed || Math.random() >= WITCH_EXPOSE_CHANCE) return
        const hasHeroes = this.game.actors.some(
            (actor) => actor instanceof HeroActor && !actor.isDead() && actor.id !== state.capturedThiefId,
        )
        if (hasHeroes) {
            state.witchExposed = true
            this.notify('Ведьму заметили! Герои идут за ней.')
            return
        }
        state.capturedWitchId = witch.id
        this.settlementAI.requestSpecialStructure(ActorType.WitchPyre)
        this.notify('Жители раскрыли попытку убийства. Ведьма схвачена. ИИ готовит костёр за 15 дерева.')
    }

    private fire() {
        const buildings = this.game.actors.filter(
            actor => actor.player === this.player &&
                actor.type !== ActorType.Gallows &&
                actor.type !== ActorType.WitchPyre &&
                actor.type !== ActorType.Human &&
                actor.type !== ActorType.Hero &&
                isBuildingActor(actor) &&
                !actor.isDead(),
        )
        const fresh = buildings.filter((building) => !isBurning(this.game, building.id))
        const pool = fresh.length ? fresh : buildings
        const building = pool[Math.floor(Math.random() * pool.length)]
        if (!building) {
            this.notify('В окрестностях замечен пожар, но поселение не пострадало.')
        } else if (isBurning(this.game, building.id)) {
            this.notify('Пожар уже бушует, жители продолжают тушить здание.')
        } else if (igniteBuilding(this.game, building.id)) {
            this.notify(`В поселении произошёл пожар: ${building.type}. Жители несут воду.`)
        } else {
            this.notify('В окрестностях замечен пожар, но поселение не пострадало.')
        }
    }

    private epidemic() {
        if (this.residents().some((resident) => resident.sick)) {
            this.notify('Болезнь уже гуляет по поселению.')
            return
        }
        const healthy = this.residents().filter(canCatchDisease)
        const victim = healthy[Math.floor(Math.random() * healthy.length)]
        if (!victim) {
            this.notify('В поселении обнаружены признаки эпидемии, но жителей удалось уберечь.')
            return
        }
        victim.infect()
        this.notify(`Житель ${victim.name} заболел. Ему нужен лекарь (10 золота), иначе он умрёт и заразит соседей.`)
    }

    private findNearHallPosition(): Position | undefined {
        const hall = this.game.actors.find(
            actor => actor instanceof GuildhallActor && actor.player === this.player && !actor.isDead(),
        )
        if (!hall) return this.findSpawnPosition()
        const [width, height] = this.game.world.getSize()
        for (let radius = 2; radius < 12; radius++) {
            for (let y = Math.max(1, hall.position[1] - radius); y < Math.min(height - 1, hall.position[1] + radius); y++) {
                for (let x = Math.max(1, hall.position[0] - radius); x < Math.min(width - 1, hall.position[0] + radius); x++) {
                    if (Math.max(Math.abs(x - hall.position[0]), Math.abs(y - hall.position[1])) !== radius) continue
                    const position: Position = [x, y]
                    if (!this.game.pf.canStandOnGround(position)) continue
                    if (this.game.actors.some(actor => actor.position[0] === x && actor.position[1] === y)) continue
                    return position
                }
            }
        }
        return undefined
    }

    private spawnSearchParty(): HeroActor[] {
        const names = ['Воин', 'Плут', 'Волшебник', 'Жрец', 'Следопыт']
        const classes = ['fighter', 'rogue', 'wizard', 'cleric', 'ranger'] as const
        const heroes: HeroActor[] = []
        for (let i = 0; i < names.length; i++) {
            const position = this.findNearHallPosition()
            if (!position) break
            const hero = this.game.spawnActor(HeroActor, this.player, position)
            if (!hero) break
            hero.name = names[i]!
            hero.isAdventurer = true
            hero.adventurerClass = classes[i]
            hero.initializeHero()
            const [width, height] = this.game.world.getSize()
            let target: Position | undefined
            for (let attempt = 0; attempt < 30; attempt++) {
                const candidate: Position = [
                    2 + Math.floor(Math.random() * Math.max(1, width - 4)),
                    2 + Math.floor(Math.random() * Math.max(1, height - 4)),
                ]
                if (this.game.pf.canStandOnGround(candidate)) {
                    target = candidate
                    break
                }
            }
            if (target) hero.orderMoveTo(target)
            heroes.push(hero)
        }
        return heroes
    }

    private spawnEventPerson(name: string, adventurerClass: 'rogue') {
        const position = this.findNearHallPosition()
        if (!position) return undefined
        const actor = this.game.spawnActor(HeroActor, this.player, position)
        if (!actor) return undefined
        actor.name = name
        actor.isAdventurer = true
        actor.adventurerClass = adventurerClass
        actor.initializeHero()
        return actor
    }

    private resolvePendingExecutions() {
        const state = this.game.randomEventState!
        if (state.capturedThiefId) {
            const thief = this.game.getActorById(state.capturedThiefId)
            const gallows = this.game.actors.find(
                actor => actor instanceof GallowsActor && actor.player === this.player,
            )
            if (!gallows) this.settlementAI.requestSpecialStructure(ActorType.Gallows)
            if (!thief || thief.isDead()) {
                state.capturedThiefId = undefined
            } else if (gallows) {
                thief.death()
                this.game.removeActor(gallows)
                state.capturedThiefId = undefined
                this.notify('Вор казнён. Виселица использована и убрана.')
            }
        }
        if (state.capturedWitchId) {
            const witch = this.game.getActorById(state.capturedWitchId)
            const pyre = this.game.actors.find(
                actor => actor instanceof WitchPyreActor && actor.player === this.player,
            )
            if (!pyre) this.settlementAI.requestSpecialStructure(ActorType.WitchPyre)
            if (!witch || witch.isDead()) {
                state.capturedWitchId = undefined
            } else if (pyre) {
                witch.death()
                state.capturedWitchId = undefined
                this.notify('Ведьма сожжена. Костёр остаётся в поселении и может использоваться снова.')
            }
        }
    }

    /** Times the attack warning and reports the wizard's dome. */
    private updateDome(delta: number) {
        const state = this.game.randomEventState!
        // A broken dome is restored only once the threat is over.
        if (!isThreatened(this.game)) state.domeHp = undefined
        const up = !!domedHall(this.game)
        if (up === !!state.domeUp) return
        state.domeUp = up
        this.notify(up ? 'Волшебник возвёл защитный купол над ратушей.' : 'Защитный купол рассеялся.')
    }

    private attackWarning() {
        startRaid(this.game)
    }
}
