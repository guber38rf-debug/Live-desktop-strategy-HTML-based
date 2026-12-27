import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { HunterHutActor } from '+game/actors/buildings/hunterHut/HunterHutActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { WoodStorageBuilding } from '+game/core/WoodStorageBuilding'
import type { Game } from '+game/Game'
import type { HumanPlayer } from '+game/player/HumanPlayer'
import { ActorType, type Position } from '+game/types'
import type { SettlementAI } from '+game/ai/SettlementAI'

const GAME_DAY_MS = 2_880_000
const MIN_EVENT_GAP = GAME_DAY_MS * 2
const EVENT_GAP_RANGE = GAME_DAY_MS * 3

type ResourceStock = {
    name: string
    value: number
    amount: number
    withdraw: (amount: number) => number
}

export class RandomEventManager {
    private destroyed = false

    constructor(
        private readonly game: Game,
        private readonly player: HumanPlayer,
        private readonly settlementAI: SettlementAI,
    ) {
        game.randomEventState ??= {
            elapsedGameMs: 0,
            nextEventGameMs: GAME_DAY_MS * 2,
        }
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
        state.elapsedGameMs += delta

        if (state.missingVillager) {
            state.missingVillager.remainingGameMs -= delta
            if (state.missingVillager.remainingGameMs <= 0) {
                const missing = state.missingVillager
                state.missingVillager = undefined
                const position = this.findSpawnPosition()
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
        state.nextEventGameMs = state.elapsedGameMs + MIN_EVENT_GAP + Math.random() * EVENT_GAP_RANGE
        this.triggerRandomEvent()
    }

    private triggerRandomEvent() {
        const events = [
            () => this.ancientRuins(),
            () => this.missingResident(),
            () => this.refugeeArrives(),
            () => this.thievesArrive(),
            () => this.witchArrives(),
            () => this.disaster(),
            () => this.attackWarning(),
        ]
        events[Math.floor(Math.random() * events.length)]?.()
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
        const name = missing.name
        this.game.removeActor(missing)
        this.game.randomEventState!.missingVillager = {
            name,
            remainingGameMs: GAME_DAY_MS / 2,
        }
        this.notify(`Пропал житель ${name}. Пять героев отправились на поиски.`)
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
        this.settlementAI.requestSpecialStructure(ActorType.Gallows)
        this.notify('Стража поймала вора. ИИ строит виселицу за 20 дерева для казни.')
    }

    private witchArrives() {
        const residents = this.residents()
        if (residents.length && Math.random() < 0.9) {
            const victim = residents[Math.floor(Math.random() * residents.length)]!
            victim.death()
            this.notify(`Ведьма убила жителя ${victim.name}. Её преступление осталось незамеченным.`)
            return
        }
        this.settlementAI.requestSpecialStructure(ActorType.WitchPyre)
        this.notify('Жители раскрыли попытку убийства. Ведьма схвачена. ИИ готовит костёр за 15 дерева.')
    }

    private disaster() {
        const residents = this.residents()
        const buildings = this.game.actors.filter(
            actor => actor.player === this.player &&
                actor.type !== ActorType.Gallows &&
                actor.type !== ActorType.WitchPyre &&
                actor.type !== ActorType.Human &&
                !actor.isDead(),
        )
        if (Math.random() < 0.5 && residents.length) {
            const victim = residents[Math.floor(Math.random() * residents.length)]!
            victim.death()
            this.notify(`В поселении началась эпидемия. Житель ${victim.name} умер.`)
            return
        }
        const building = buildings[Math.floor(Math.random() * buildings.length)]
        if (building) {
            building.hit(25)
            this.notify(`В поселении произошёл пожар. Здание повреждено: ${building.type}.`)
        } else {
            this.notify('В окрестностях замечен пожар, но поселение не пострадало.')
        }
    }

    private attackWarning() {
        this.notify('Разведчики заметили угрозу нападения. Поселение приведено в боевую готовность.')
    }
}
