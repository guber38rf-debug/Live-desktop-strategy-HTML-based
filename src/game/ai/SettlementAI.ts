import { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import { ClockTowerActor } from '+game/actors/buildings/clockTower/ClockTowerActor'
import { clockTowerBlueprint } from '+game/actors/buildings/clockTower/ClockTowerBlueprint'
import { buildingBlueprints } from '+game/actors/buildings/construction/blueprints'
import { constructionCosts, type ConstructionType } from '+game/actors/buildings/construction/costs'
import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { guildhallBlueprint } from '+game/actors/buildings/guildhall/GuildhallBlueprint'
import { HunterHutActor } from '+game/actors/buildings/hunterHut/HunterHutActor'
import { StakewallActor } from '+game/actors/buildings/stakewall/StakewallActor'
import { StoneMineActor } from '+game/actors/buildings/stoneMine/StoneMineActor'
import { VegetableGardenActor } from '+game/actors/buildings/vegetableGarden/VegetableGardenActor'
import { stakewallBlueprint } from '+game/actors/buildings/stakewall/StakewallBlueprint'
import { StoneGateActor } from '+game/actors/buildings/stoneGate/StoneGateActor'
import { StoneWallActor } from '+game/actors/buildings/stoneWall/StoneWallActor'
import { TimberGateActor } from '+game/actors/buildings/timberGate/TimberGateActor'
import { timberGateBlueprint } from '+game/actors/buildings/timberGate/timberGateBlueprint'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { WoodStorageBuilding } from '+game/core/WoodStorageBuilding'
import { type Game } from '+game/Game'
import { type Player } from '+game/player/types'
import { BuilderProfession } from '+game/professions/BuilderProfession'
import { FarmerProfession } from '+game/professions/FarmerProfession'
import { FishingProfession } from '+game/professions/FishingProfession'
import { GuardianProfession } from '+game/professions/GuardianProfession'
import { HunterProfession } from '+game/professions/HunterProfession'
import { MinerProfession } from '+game/professions/MinerProfession'
import { WoodcutterProfession } from '+game/professions/WoodcutterProfession'
import { ActorType, type Position } from '+game/types'
import { RockTile } from '+game/world/Tile'

type SettlementGoals = {
    houses: number
    hunterHuts: number
    fishingHuts: number
    woodCamps: number
    stoneMines: number
    vegetableGardens: number
    barracks: number
}

const LEVEL_GOALS: SettlementGoals[] = [
    { houses: 5, hunterHuts: 1, fishingHuts: 1, woodCamps: 1, stoneMines: 1, vegetableGardens: 2, barracks: 1 },
    { houses: 10, hunterHuts: 2, fishingHuts: 2, woodCamps: 2, stoneMines: 2, vegetableGardens: 4, barracks: 1 },
    { houses: 20, hunterHuts: 4, fishingHuts: 3, woodCamps: 2, stoneMines: 3, vegetableGardens: 6, barracks: 1 },
    { houses: 25, hunterHuts: 5, fishingHuts: 4, woodCamps: 2, stoneMines: 4, vegetableGardens: 8, barracks: 1 },
]

const BUILD_ORDER: { type: ConstructionType; key: keyof SettlementGoals }[] = [
    { type: ActorType.WoodCamp, key: 'woodCamps' },
    { type: ActorType.HunterHut, key: 'hunterHuts' },
    { type: ActorType.Barracks, key: 'barracks' },
    { type: ActorType.FishingHut, key: 'fishingHuts' },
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
    private initialGuildhallSearchCompleted = false

    constructor(
        private readonly game: Game,
        private readonly owner: Player,
    ) {
        this.currentLevel = this.game.settlementLevel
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
        // The settlement starts autonomously: the AI finds a valid central site
        // and creates its Guildhall without asking the player to place it.
        if (!guildhall) {
            this.spawnInitialGuildhall()
            return
        }

        const humans = this.game
            .findActorsByType(ActorType.Human)
            .filter((actor): actor is HumanActor => actor instanceof HumanActor)
            .filter((actor) => actor.player === this.owner && !actor.isDead())

        this.assignWorkers(humans, guildhall)

        const activeSites = this.game.actors.filter(
            (actor) =>
                actor instanceof ConstructionSiteActor && actor.player === this.owner,
        )
        if (activeSites.length) return

        this.currentLevel = Math.max(
            this.currentLevel,
            this.game.settlementLevel,
            this.getUnlockedLevel(),
        )
        this.game.setSettlementLevel(this.currentLevel)

        if (this.buildMissingStoneMine(guildhall, humans)) return
        if (this.buildClockTower(guildhall.position)) return
        if (this.buildMissingVegetableGarden(guildhall, humans)) return

        // Each economic tier is followed by its defensive perimeter before
        // the next tier is allowed to expand the settlement.
        if (
            this.currentLevel >= 2 &&
            !this.buildPerimeter(guildhall.position, 18, humans)
        )
            return
        if (
            this.currentLevel >= 4 &&
            !this.buildPerimeter(guildhall.position, 30, humans)
        )
            return
        if (this.currentLevel >= 4 && !this.upgradePalisades()) return

        const goals = LEVEL_GOALS[this.currentLevel - 1]!

        for (const { type, key } of BUILD_ORDER) {
            if (this.countBuildings(type) >= goals[key]) continue
            if (type === ActorType.FishingHut) {
                const grounds = this.game.world.getFishingGrounds()
                if (
                    !grounds.some(
                        (ground) => ground.stock > 0 && ground.shorePositions.length > 0,
                    )
                )
                    continue
            }
            if (
                type === ActorType.VegetableGarden &&
                !this.hasWoodFor(type)
            )
                continue

            const builders = humans.filter(
                (human) => human.profession instanceof BuilderProfession,
            )
            if (!builders.length) return

            const placement = this.findPlacement(guildhall.position, type)
            if (placement) return
        }
    }

    private spawnInitialGuildhall() {
        if (this.initialGuildhallSearchCompleted) return
        this.initialGuildhallSearchCompleted = true

        const [width, height] = this.game.world.getSize()
        const centerX = Math.floor(width / 2)
        const centerY = Math.floor(height / 2)
        const maxRadius = Math.max(width, height)

        // Search from the map centre outwards and test every building rotation.
        for (let radius = 0; radius < maxRadius; radius++) {
            for (
                let y = Math.max(0, centerY - radius);
                y <= Math.min(height - 1, centerY + radius);
                y++
            ) {
                for (
                    let x = Math.max(0, centerX - radius);
                    x <= Math.min(width - 1, centerX + radius);
                    x++
                ) {
                    if (Math.max(Math.abs(x - centerX), Math.abs(y - centerY)) !== radius)
                        continue

                    const position: Position = [x, y]

                    for (let rotation = 0; rotation < 4; rotation++) {
                        if (
                            !this.game.canPlaceBuildings(
                                guildhallBlueprint,
                                [position],
                                rotation,
                            )
                        )
                            continue

                        const guildhall = this.game.spawnActor(
                            GuildhallActor,
                            this.owner,
                            position,
                            rotation,
                        )

                        if (guildhall) {
                            console.info(
                                `[SettlementAI] Initial Guildhall placed at ${x}, ${y}, rotation ${rotation}.`,
                            )
                            return
                        }
                    }
                }
            }
        }

        console.error(
            '[SettlementAI] Could not find a valid position for the initial Guildhall in any rotation.',
        )
    }

    private buildPerimeter(
        origin: Position,
        requestedRadius: number,
        humans: HumanActor[],
    ) {
        const builders = humans.filter(
            (human) => human.profession instanceof BuilderProfession && !human.isDead(),
        )
        if (!builders.length) return false

        const [width, height] = this.game.world.getSize()
        const maxRadius = Math.min(
            origin[0] - 2,
            origin[1] - 2,
            width - origin[0] - 3,
            height - origin[1] - 3,
        )
        const existsAt = (type: ActorType, position: Position) =>
            this.game.actors.some((actor) => {
                if (
                    actor.player !== this.owner ||
                    actor.position[0] !== position[0] ||
                    actor.position[1] !== position[1]
                )
                    return false
                return (
                    actor.type === type ||
                    (type === ActorType.Stakewall && actor instanceof StoneWallActor) ||
                    (type === ActorType.TimberGate && actor instanceof StoneGateActor) ||
                    (actor instanceof ConstructionSiteActor &&
                        actor.buildingType === type)
                )
            })

        // Move the perimeter outward when terrain, trees, or existing buildings
        // make the requested radius impossible. Keep the chosen ring deterministic.
        for (let radius = requestedRadius; radius <= maxRadius; radius += 2) {
            const sides = [
                {
                    points: Array.from(
                        { length: radius * 2 + 1 },
                        (_, i) =>
                            [origin[0] - radius + i, origin[1] - radius] as Position,
                    ),
                    gate: [origin[0], origin[1] - radius] as Position,
                    rotation: 0,
                },
                {
                    points: Array.from(
                        { length: radius * 2 + 1 },
                        (_, i) =>
                            [origin[0] + radius, origin[1] - radius + i] as Position,
                    ),
                    gate: [origin[0] + radius, origin[1]] as Position,
                    rotation: 1,
                },
                {
                    points: Array.from(
                        { length: radius * 2 + 1 },
                        (_, i) =>
                            [origin[0] + radius - i, origin[1] + radius] as Position,
                    ),
                    gate: [origin[0], origin[1] + radius] as Position,
                    rotation: 2,
                },
                {
                    points: Array.from(
                        { length: radius * 2 + 1 },
                        (_, i) =>
                            [origin[0] - radius, origin[1] + radius - i] as Position,
                    ),
                    gate: [origin[0] - radius, origin[1]] as Position,
                    rotation: 3,
                },
            ]

            const fits = sides.every(
                (side) =>
                    (existsAt(ActorType.TimberGate, side.gate) ||
                        this.game.canPlaceBuildings(
                            timberGateBlueprint,
                            [side.gate],
                            side.rotation,
                        )) &&
                    side.points.every(
                        (position) =>
                            Math.abs(position[0] - side.gate[0]) +
                                Math.abs(position[1] - side.gate[1]) <=
                                1 ||
                            existsAt(ActorType.Stakewall, position) ||
                            this.game.canPlaceBuildings(
                                stakewallBlueprint,
                                [position],
                                0,
                            ),
                    ),
            )
            if (!fits) continue

            // Four centered openings leave the settlement accessible from every side.
            for (const side of sides) {
                if (existsAt(ActorType.TimberGate, side.gate)) continue
                this.game.placeConstructionSites(
                    builders,
                    ActorType.TimberGate,
                    [{ position: side.gate }],
                    side.rotation,
                )
                return false
            }

            for (const side of sides) {
                for (const position of side.points) {
                    if (
                        Math.abs(position[0] - side.gate[0]) +
                            Math.abs(position[1] - side.gate[1]) <=
                        1
                    )
                        continue
                    if (existsAt(ActorType.Stakewall, position)) continue
                    this.game.placeConstructionSites(
                        builders,
                        ActorType.Stakewall,
                        [{ position }],
                        0,
                    )
                    return false
                }
            }
            return true
        }
        return false
    }

    private upgradePalisades() {
        const woodenWall = this.game.actors.find(
            (actor): actor is StakewallActor =>
                actor instanceof StakewallActor &&
                actor.player === this.owner &&
                !actor.isDead(),
        )
        if (woodenWall) {
            this.game.replaceBuilding(woodenWall, ActorType.StoneWall)
            return false
        }

        const woodenGate = this.game.actors.find(
            (actor): actor is TimberGateActor =>
                actor instanceof TimberGateActor &&
                actor.player === this.owner &&
                !actor.isDead(),
        )
        if (woodenGate) {
            this.game.replaceBuilding(woodenGate, ActorType.StoneGate)
            return false
        }
        return true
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

        const fishingHuts = this.game.actors.filter(
            (actor): actor is FishingHutActor =>
                actor instanceof FishingHutActor &&
                actor.player === this.owner &&
                !actor.isDead(),
        )
        const fishers = humans.filter(
            (human) => human.profession instanceof FishingProfession,
        )
        const stoneMines = this.game.actors.filter(
            (actor): actor is StoneMineActor =>
                actor instanceof StoneMineActor &&
                actor.player === this.owner &&
                !actor.isDead(),
        )
        const miners = humans.filter(
            (human) => human.profession instanceof MinerProfession,
        )
        const assignedMiners = new Set<HumanActor>()
        const assignedMineIds = new Set<string>()

        for (const mine of stoneMines) {
            const existing = miners.find(
                (human) =>
                    !assignedMiners.has(human) &&
                    human.profession instanceof MinerProfession &&
                    human.profession.mineId === mine.id,
            )
            if (existing) {
                assignedMiners.add(existing)
                assignedMineIds.add(mine.id)
            }
        }

        for (const mine of stoneMines) {
            if (assignedMineIds.has(mine.id)) continue

            const replacement =
                miners.find((human) => !assignedMiners.has(human)) ?? idle.shift()

            if (replacement) {
                mine.recruitment.equip(replacement)
                assignedMiners.add(replacement)
                assignedMineIds.add(mine.id)
            }
        }

        const gardens = this.game.actors.filter(
            (actor): actor is VegetableGardenActor =>
                actor instanceof VegetableGardenActor &&
                actor.player === this.owner &&
                !actor.isDead(),
        )
        const farmers = humans.filter(
            (human) => human.profession instanceof FarmerProfession,
        )
        const assignedFarmers = new Set<HumanActor>()
        const assignedGardenIds = new Set<string>()

        for (const garden of gardens) {
            const existing = farmers.find(
                (human) =>
                    !assignedFarmers.has(human) &&
                    human.profession instanceof FarmerProfession &&
                    human.profession.gardenId === garden.id,
            )
            if (existing) {
                assignedFarmers.add(existing)
                assignedGardenIds.add(garden.id)
            }
        }

        for (const garden of gardens) {
            if (assignedGardenIds.has(garden.id)) continue

            const replacement =
                farmers.find((human) => !assignedFarmers.has(human)) ?? idle.shift()

            if (replacement) {
                garden.recruitment.equip(replacement)
                assignedFarmers.add(replacement)
                assignedGardenIds.add(garden.id)
            }
        }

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

        const assignedFishers = new Set<HumanActor>()
        const assignedHutIds = new Set<string>()

        // Preserve fishers already assigned to their own living huts.
        for (const hut of fishingHuts) {
            const existing = fishers.find(
                (human) =>
                    !assignedFishers.has(human) &&
                    human.profession instanceof FishingProfession &&
                    human.profession.hutId === hut.id,
            )

            if (existing) {
                assignedFishers.add(existing)
                assignedHutIds.add(hut.id)
            }
        }

        // Fill vacant huts with unassigned fishers before recruiting idle villagers.
        for (const hut of fishingHuts) {
            if (assignedHutIds.has(hut.id)) continue

            const replacement =
                fishers.find((human) => !assignedFishers.has(human)) ?? idle.shift()

            if (replacement) {
                hut.recruitment.equip(replacement)
                assignedFishers.add(replacement)
                assignedHutIds.add(hut.id)
            }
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
            if (profession instanceof WoodcutterProfession)
                profession.setCamp(woodStorage)
        }
    }

    private buildMissingVegetableGarden(
        guildhall: GuildhallActor,
        humans: HumanActor[],
    ) {
        const goals = LEVEL_GOALS[this.currentLevel - 1]!
        if (
            this.countBuildings(ActorType.VegetableGarden) >=
            goals.vegetableGardens
        )
            return false
        if (!this.hasWoodFor(ActorType.VegetableGarden)) return false

        const builders = humans.filter(
            (human) => human.profession instanceof BuilderProfession,
        )
        if (!builders.length) return false

        return (
            this.findPlacement(guildhall.position, ActorType.VegetableGarden) !==
            undefined
        )
    }

    private buildMissingStoneMine(
        guildhall: GuildhallActor,
        humans: HumanActor[],
    ) {
        const goals = LEVEL_GOALS[this.currentLevel - 1]!
        if (this.countBuildings(ActorType.StoneMine) >= goals.stoneMines)
            return false
        if (!this.hasMineableRock()) return false
        if (!this.hasWoodFor(ActorType.StoneMine)) return false

        const builders = humans.filter(
            (human) => human.profession instanceof BuilderProfession,
        )
        if (!builders.length) return false

        return (
            this.findPlacement(guildhall.position, ActorType.StoneMine) !==
            undefined
        )
    }

    private buildClockTower(origin: Position): boolean {
        // Башня строится один раз, когда шахты накопили 100 камня.
        if (this.countBuildings(ActorType.ClockTower) > 0) return false

        const mines = this.game.actors.filter(
            (actor): actor is StoneMineActor =>
                actor instanceof StoneMineActor &&
                actor.player === this.owner &&
                !actor.isDead(),
        )

        const availableStone = mines.reduce(
            (total, mine) => total + mine.stoneStock,
            0,
        )
        if (availableStone < 100) return false

        const [width, height] = this.game.world.getSize()
        const maxRadius = Math.max(width, height)

        // Ищем свободную площадку вокруг поселения, проверяя все повороты.
        for (let radius = 8; radius < maxRadius; radius++) {
            for (
                let y = Math.max(1, origin[1] - radius);
                y < Math.min(height - 1, origin[1] + radius);
                y++
            ) {
                for (
                    let x = Math.max(1, origin[0] - radius);
                    x < Math.min(width - 1, origin[0] + radius);
                    x++
                ) {
                    if (
                        Math.max(
                            Math.abs(x - origin[0]),
                            Math.abs(y - origin[1]),
                        ) !== radius
                    ) continue

                    const position: Position = [x, y]

                    for (let rotation = 0; rotation < 4; rotation++) {
                        if (
                            !this.game.canPlaceBuildings(
                                clockTowerBlueprint,
                                [position],
                                rotation,
                                4,
                            )
                        ) continue

                        const tower = this.game.spawnActor(
                            ClockTowerActor,
                            this.owner,
                            position,
                            rotation,
                        )

                        if (!tower) continue

                        // Списываем камень только после успешного размещения.
                        let remaining = 100
                        for (const mine of mines) {
                            if (remaining <= 0) break
                            remaining -= mine.withdrawStone(remaining)
                        }

                        console.info(
                            `[SettlementAI] Clock Tower built at ${x}, ${y}. 100 stone consumed.`,
                        )
                        return true
                    }
                }
            }
        }

        return false
    }

    private hasMineableRock() {
        let found = false
        this.game.world.forEachTile((tile) => {
            if (found) return
            if (tile instanceof RockTile && tile.stoneStock > 0) found = true
        })
        return found
    }

    private hasWoodFor(type: ConstructionType) {
        const cost = constructionCosts[type]
        const wood = this.game.actors.reduce((total, actor) => {
            if (
                actor.player === this.owner &&
                actor instanceof WoodStorageBuilding &&
                !actor.isDead()
            ) {
                return total + actor.woodStock
            }
            return total
        }, 0)
        return wood >= cost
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
            return actor instanceof ConstructionSiteActor && actor.buildingType === type
        }).length
    }

    private getUnlockedLevel() {
        let level = 1
        for (let index = 0; index < LEVEL_GOALS.length - 1; index++) {
            const goals = LEVEL_GOALS[index]!
            if (
                (index === 0 && this.getMeatStock() < 600) ||
                this.countBuildings(ActorType.House) < goals.houses ||
                this.countBuildings(ActorType.HunterHut) < goals.hunterHuts ||
                this.countBuildings(ActorType.WoodCamp) < goals.woodCamps ||
                this.countBuildings(ActorType.Barracks) < goals.barracks
            )
                break
            level = index + 2
        }
        return level
    }

    private getMeatStock() {
        return this.game.actors.reduce((total, actor) => {
            if (
                actor.player === this.owner &&
                (actor instanceof HunterHutActor || actor instanceof GuildhallActor)
            ) {
                return total + actor.meatStock
            }
            return total
        }, 0)
    }

    private findPlacement(
        origin: Position,
        type: ConstructionType,
    ): Position | undefined {
        const [width, height] = this.game.world.getSize()
        const candidates: { position: Position; distance: number }[] = []
        const minRadius =
            type === ActorType.House
                ? this.currentLevel >= 4
                    ? 34
                    : this.currentLevel >= 2
                      ? 22
                      : 8
                : 8
        const maxRadius = Math.max(width, height)
        const fishingGrounds =
            type === ActorType.FishingHut
                ? this.game.world
                      .getFishingGrounds()
                      .filter(
                          (ground) =>
                              ground.stock > 0 && ground.shorePositions.length > 0,
                      )
                : []
        const fishingShorePositions = fishingGrounds.flatMap(
            (ground) => ground.shorePositions,
        )

        // The builder list stays unchanged during a placement search.
        // Collect it once instead of rebuilding it for every candidate tile.
        const builders = this.game
            .findActorsByType(ActorType.Human)
            .filter(
                (actor): actor is HumanActor =>
                    actor instanceof HumanActor &&
                    actor.player === this.owner &&
                    actor.profession instanceof BuilderProfession &&
                    !actor.isDead(),
            )

        if (!builders.length) return undefined

        const step = type === ActorType.StoneMine ? 1 : 2
        for (let radius = minRadius; radius < maxRadius; radius += 2) {
            for (
                let y = Math.max(1, Math.floor(origin[1] - radius));
                y < Math.min(height - 1, origin[1] + radius);
                y += step
            ) {
                for (
                    let x = Math.max(1, Math.floor(origin[0] - radius));
                    x < Math.min(width - 1, origin[0] + radius);
                    x += step
                ) {
                    const distance = Math.hypot(x - origin[0], y - origin[1])
                    if (distance < radius - 2 || distance > radius + 2) continue
                    if (
                        type === ActorType.FishingHut &&
                        !fishingShorePositions.some(
                            ([shoreX, shoreY]) =>
                                Math.hypot(x - shoreX, y - shoreY) <= 10,
                        )
                    )
                        continue
                    candidates.push({ position: [x, y], distance })
                }
            }
            candidates.sort((a, b) => a.distance - b.distance)
            for (const candidate of candidates) {
                for (let rotation = 0; rotation < 4; rotation++) {
                    if (type === ActorType.FishingHut) {
                        const offsets: Position[] = [
                            [0, 3],
                            [-2, 0],
                            [1, -2],
                            [3, 1],
                        ]
                        const [dx, dy] = offsets[rotation]!
                        const deliveryPosition: Position = [
                            candidate.position[0] + dx,
                            candidate.position[1] + dy,
                        ]

                        const route = this.game.pf.findRoute(
                            deliveryPosition,
                            fishingGrounds.map((ground) => ({
                                target: ground,
                                positions: ground.shorePositions,
                            })),
                            false,
                        )
                        if (!route) continue
                    }

                    const blueprint = buildingBlueprints[type]
                    if (
                        !this.game.canPlaceBuildings(
                            blueprint,
                            [candidate.position],
                            rotation,
                            4,
                        )
                    )
                        continue

                    const workSpots = this.game.getBuildingWorkSpots(
                        blueprint,
                        candidate.position,
                        rotation,
                    )
                    const reachable = builders.some((builder) =>
                        this.game.pf.findRoute(
                            builder.position,
                            [
                                {
                                    target: candidate.position,
                                    positions: workSpots.map(({ position }) => position),
                                },
                            ],
                            false,
                        ),
                    )
                    if (!reachable) continue

                    if (
                        this.game.placeConstructionSites(
                            builders,
                            type,
                            [{ position: candidate.position }],
                            rotation,
                            4,
                        )
                    )
                        return candidate.position
                }
            }
            candidates.length = 0
        }
        return undefined
    }
}
