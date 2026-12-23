import { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { HunterHutActor } from '+game/actors/buildings/hunterHut/HunterHutActor'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { type Game } from '+game/Game'
import { WoodStorageBuilding } from '+game/core/WoodStorageBuilding'
import { BuilderProfession } from '+game/professions/BuilderProfession'
import { GuardianProfession } from '+game/professions/GuardianProfession'
import { HunterProfession } from '+game/professions/HunterProfession'
import { WoodcutterProfession } from '+game/professions/WoodcutterProfession'
import { ActorType, type Position } from '+game/types'
import { type ConstructionType } from '+game/actors/buildings/construction/costs'
import { type Player } from '+game/player/types'

type SettlementGoals = {
    houses: number
    hunterHuts: number
    woodCamps: number
    barracks: number
}

const LEVEL_GOALS: SettlementGoals[] = [
    { houses: 5, hunterHuts: 1, woodCamps: 1, barracks: 1 },
    { houses: 10, hunterHuts: 2, woodCamps: 2, barracks: 1 },
    { houses: 20, hunterHuts: 4, woodCamps: 2, barracks: 1 },
    { houses: 25, hunterHuts: 5, woodCamps: 2, barracks: 1 },
]

const BUILD_ORDER: { type: ConstructionType; key: keyof SettlementGoals }[] = [
    { type: ActorType.WoodCamp, key: 'woodCamps' },
    { type: ActorType.HunterHut, key: 'hunterHuts' },
    { type: ActorType.Barracks, key: 'barracks' },
    { type: ActorType.House, key: 'houses' },
]

/**
 * Autonomous economic/building controller for the player's settlement.
 * It deliberately uses the normal construction-site and profession systems:
 * workers still gather wood, deliver it, and build through their regular ticks.
 */
export class SettlementAI {
    private elapsedTicks = 0
    private stopped = false
    private currentLevel = 1

    constructor(
        private readonly game: Game,
        private readonly owner: Player,
    ) {
        this.game.emitter.on('tick', this.onTick)
    }

    public destroy() {
        this.stopped = true
        this.game.emitter.off('tick', this.onTick)
    }

    public get level() {
        return this.currentLevel
    }

    private onTick = () => {
        if (this.stopped || ++this.elapsedTicks < 30) return
        this.elapsedTicks = 0
        this.updateSettlement()
    }

    private updateSettlement() {
        const guildhall = this.game.actors.find(
            (actor): actor is GuildhallActor =>
                actor instanceof GuildhallActor &&
                actor.player === this.owner &&
                !actor.isDead(),
        )
        // The player places the initial Guildhall; AI takes over immediately after.
        if (!guildhall) return

        const humans = this.game.findActorsByType(ActorType.Human)
            .filter((actor): actor is HumanActor => actor instanceof HumanActor)
            .filter((actor) => actor.player === this.owner && !actor.isDead())

        this.assignWorkers(humans, guildhall)

        const activeSites = this.game.actors.filter(
            (actor) =>
                actor instanceof ConstructionSiteActor &&
                actor.player === this.owner,
        )
        if (activeSites.length) return

        this.currentLevel = this.getUnlockedLevel()
        const goals = LEVEL_GOALS[this.currentLevel - 1]!

        for (const { type, key } of BUILD_ORDER) {
            if (this.countBuildings(type) >= goals[key]) continue
            const builders = humans.filter(
                (human) => human.profession instanceof BuilderProfession,
            )
            if (!builders.length) return

            this.findPlacement(guildhall.position, type)
            return
        }
    }

    private assignWorkers(humans: HumanActor[], guildhall: GuildhallActor) {
        const builders = humans.filter(
            (human) => human.profession instanceof BuilderProfession,
        )
        const woodcutters = humans.filter(
            (human) => human.profession instanceof WoodcutterProfession,
        )
        const hunters = humans.filter(
            (human) => human.profession instanceof HunterProfession,
        )
        const guardians = humans.filter(
            (human) => human.profession instanceof GuardianProfession,
        )
        const idle = humans.filter((human) => !human.profession)

        while (builders.length < 2 && idle.length) {
            const human = idle.shift()!
            human.setProfession(new BuilderProfession(this.game, human))
            builders.push(human)
        }

        if (!woodcutters.length && idle.length) {
            const human = idle.shift()!
            const profession = new WoodcutterProfession(this.game, human)
            profession.setCamp(this.findWoodStorage() ?? guildhall)
            human.setProfession(profession)
            woodcutters.push(human)
        }

        const huts = this.game.actors.filter(
            (actor): actor is HunterHutActor =>
                actor instanceof HunterHutActor &&
                actor.player === this.owner &&
                !actor.isDead(),
        )
        while (hunters.length < huts.length && idle.length) {
            const human = idle.shift()!
            const hut = huts[hunters.length]
            if (!hut) break
            hut.recruitment.equip(human)
            hunters.push(human)
        }

        const barracks = this.game.actors.find(
            (actor) =>
                actor.type === ActorType.Barracks &&
                actor.player === this.owner &&
                !actor.isDead(),
        )
        if (barracks && !guardians.length && idle.length) {
            const human = idle.shift()!
            human.setProfession(new GuardianProfession(this.game, human))
        }

        const woodStorage = this.findWoodStorage() ?? guildhall
        for (const human of woodcutters) {
            const profession = human.profession
            if (profession instanceof WoodcutterProfession) profession.setCamp(woodStorage)
        }
    }

    private findWoodStorage(): WoodStorageBuilding | undefined {
        return this.game.actors.find(
            (actor): actor is WoodStorageBuilding =>
                actor instanceof WoodStorageBuilding &&
                actor.player === this.owner &&
                !actor.isDead(),
        )
    }

    private countBuildings(type: ActorType) {
        return this.game.actors.filter((actor) => {
            if (actor.player !== this.owner) return false
            if (actor.type === type) return true
            return (
                actor instanceof ConstructionSiteActor &&
                actor.buildingType === type
            )
        }).length
    }

    private getUnlockedLevel() {
        let level = 1
        for (let index = 0; index < LEVEL_GOALS.length - 1; index++) {
            const goals = LEVEL_GOALS[index]!
            if (
                this.countBuildings(ActorType.House) < goals.houses ||
                this.countBuildings(ActorType.HunterHut) < goals.hunterHuts ||
                this.countBuildings(ActorType.WoodCamp) < goals.woodCamps ||
                this.countBuildings(ActorType.Barracks) < goals.barracks
            ) break
            level = index + 2
        }
        return level
    }

    private findPlacement(origin: Position, type: ConstructionType): Position | undefined {
        const [width, height] = this.game.world.getSize()
        const candidates: { position: Position; distance: number }[] = []
        const maxRadius = Math.max(width, height)
        for (let radius = 8; radius < maxRadius; radius += 2) {
            for (let y = Math.max(1, Math.floor(origin[1] - radius)); y < Math.min(height - 1, origin[1] + radius); y += 2) {
                for (let x = Math.max(1, Math.floor(origin[0] - radius)); x < Math.min(width - 1, origin[0] + radius); x += 2) {
                    const distance = Math.hypot(x - origin[0], y - origin[1])
                    if (distance < radius - 2 || distance > radius + 2) continue
                    candidates.push({ position: [x, y], distance })
                }
            }
            candidates.sort((a, b) => a.distance - b.distance)
            for (const candidate of candidates) {
                const builders = this.game
                    .findActorsByType(ActorType.Human)
                    .filter(
                        (actor): actor is HumanActor =>
                            actor instanceof HumanActor &&
                            actor.player === this.owner &&
                            actor.profession instanceof BuilderProfession &&
                            !actor.isDead(),
                    )
                for (let rotation = 0; rotation < 4; rotation++) {
                    if (
                        this.game.placeConstructionSites(
                            builders,
                            type,
                            [{ position: candidate.position }],
                            rotation,
                        )
                    ) return candidate.position
                }
            }
            candidates.length = 0
        }
        return undefined
    }
}
