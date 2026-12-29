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
const WITCH_EXPOSE_CHANCE = 0.1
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
        // Before the new event, so a witch who has just arrived waits a day.
        this.witchDay()
        this.triggerRandomEvent()
        // Separate roll: the weights of the other events stay unchanged.
        if (Math.random() < DRAGON_DAILY_CHANCE) spawnDragon(this.game)
    }

    public triggerForTesting(eventId: RandomEventTestId): void {
        const state = this.game.randomEventState!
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

    private witchArrives() {
        if (this.game.randomEventState!.capturedWitchId || this.witch()) return
        const position = this.findNearHallPosition()
        const owner = this.game.players.find((player) => player.type === PlayerType.Nature)
        if (!position || !owner) return
        this.game.addActor(new WitchActor(this.game, owner, position))
        this.notify('Ведьма поселилась в поселении. Каждый день она будет убивать жителя.')
    }

    /** One victim a day, then a chance that the residents catch her. */
    private witchDay() {
        const state = this.game.randomEventState!
        const witch = this.witch()
        if (!witch || state.capturedWitchId === witch.id) return
        const residents = this.residents()
        const victim = residents[Math.floor(Math.random() * residents.length)]
        if (victim) {
            victim.death()
            this.notify(`Ведьма убила жителя ${victim.name}.`)
        }
        if (Math.random() >= WITCH_EXPOSE_CHANCE) return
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
                !actor.isDead(),
        )
        const building = buildings[Math.floor(Math.random() * buildings.length)]
        if (building) {
            building.hit(25)
            this.notify(`В поселении произошёл пожар. Здание повреждено: ${building.type}.`)
        } else {
            this.notify('В окрестностях замечен пожар, но поселение не пострадало.')
        }
    }

    private epidemic() {
        const residents = this.residents()
        if (!residents.length) {
            this.notify('В поселении обнаружены признаки эпидемии, но жителей удалось уберечь.')
            return
        }
        const victim = residents[Math.floor(Math.random() * residents.length)]!
        victim.death()
        this.notify(`В поселении началась эпидемия. Житель ${victim.name} умер.`)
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

    private attackWarning() {
        this.notify('Разведчики заметили угрозу нападения. Поселение приведено в боевую готовность.')
    }
}
