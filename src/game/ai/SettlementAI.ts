import { assignJobs } from './assignJobs'
import { HealerHutActor } from '+game/actors/buildings/healerHut/HealerHutActor'
import { HealerProfession } from '+game/professions/HealerProfession'
import { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import { ClockTowerActor } from '+game/actors/buildings/clockTower/ClockTowerActor'
import { clockTowerBlueprint } from '+game/actors/buildings/clockTower/ClockTowerBlueprint'
import { buildingBlueprints } from '+game/actors/buildings/construction/blueprints'
import { constructionCosts, type ConstructionType } from '+game/actors/buildings/construction/costs'
import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import {
    TraderActor,
    findHallRoute,
    getTraderEdgePositions,
} from '+game/actors/buildings/guildhall/TraderActor'
import { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { guildhallBlueprint } from '+game/actors/buildings/guildhall/GuildhallBlueprint'
import { HunterHutActor } from '+game/actors/buildings/hunterHut/HunterHutActor'
import { StakewallActor } from '+game/actors/buildings/stakewall/StakewallActor'
import { StoneMineActor } from '+game/actors/buildings/stoneMine/StoneMineActor'
import { VegetableGardenActor } from '+game/actors/buildings/vegetableGarden/VegetableGardenActor'
import { TavernActor } from '+game/actors/buildings/tavern/TavernActor'
import { MageTowerActor } from '+game/actors/buildings/mageTower/MageTowerActor'
import { mageTowerBlueprint } from '+game/actors/buildings/mageTower/MageTowerBlueprint'
import { stakewallBlueprint } from '+game/actors/buildings/stakewall/StakewallBlueprint'
import { StoneGateActor } from '+game/actors/buildings/stoneGate/StoneGateActor'
import { StoneWallActor } from '+game/actors/buildings/stoneWall/StoneWallActor'
import { TimberGateActor } from '+game/actors/buildings/timberGate/TimberGateActor'
import { timberGateBlueprint } from '+game/actors/buildings/timberGate/timberGateBlueprint'
import { HumanActor } from '+game/actors/units/human/HumanActor'
import { MageProfession } from '+game/professions/MageProfession'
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
import { GallowsActor } from '+game/actors/special/GallowsActor'
import { WitchPyreActor } from '+game/actors/special/WitchPyreActor'

type SettlementGoals = {
    houses: number
    hunterHuts: number
    fishingHuts: number
    woodCamps: number
    stoneMines: number
    vegetableGardens: number
    taverns: number
    healerHuts: number
    barracks: number
}

const LEVEL_GOALS: SettlementGoals[] = [
    { houses: 5, hunterHuts: 1, fishingHuts: 1, woodCamps: 1, stoneMines: 1, vegetableGardens: 2, taverns: 1, barracks: 1, healerHuts: 1 },
    { houses: 10, hunterHuts: 2, fishingHuts: 2, woodCamps: 2, stoneMines: 2, vegetableGardens: 4, taverns: 1, barracks: 1, healerHuts: 1 },
    { houses: 20, hunterHuts: 4, fishingHuts: 3, woodCamps: 2, stoneMines: 3, vegetableGardens: 6, taverns: 1, barracks: 1, healerHuts: 1 },
    { houses: 25, hunterHuts: 5, fishingHuts: 4, woodCamps: 2, stoneMines: 4, vegetableGardens: 8, taverns: 1, barracks: 1, healerHuts: 1 },
]

const BUILD_ORDER: {
    type: ConstructionType | ActorType.ClockTower
    key?: keyof SettlementGoals
    limit?: number
}[] = [
    { type: ActorType.WoodCamp, key: 'woodCamps' },
    { type: ActorType.HunterHut, key: 'hunterHuts' },
    { type: ActorType.House, key: 'houses', limit: 1 },
    { type: ActorType.HealerHut, key: 'healerHuts' },
    { type: ActorType.FishingHut, key: 'fishingHuts' },
    { type: ActorType.VegetableGarden, key: 'vegetableGardens' },
    // Stone is required for the chapel/clock tower and mage tower.
    { type: ActorType.StoneMine, key: 'stoneMines' },
    { type: ActorType.Tavern, key: 'taverns' },
    { type: ActorType.House, key: 'houses', limit: 2 },
    { type: ActorType.ClockTower },
    { type: ActorType.MageTower },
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
    private lastRemaining = -1
    private stalledCycles = 0
    private fencePause = 0
    private stopped = false
    private currentLevel = 1
    private initialGuildhallSearchCompleted = false
    private readonly specialStructureQueue: (ActorType.Gallows | ActorType.WitchPyre)[] = []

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

    /** Queue a real 3D event structure for autonomous construction. */
    public requestSpecialStructure(type: ActorType.Gallows | ActorType.WitchPyre) {
        if (!this.specialStructureQueue.includes(type)) this.specialStructureQueue.push(type)
    }

    private onTick = () => {
        if (this.stopped || ++this.elapsedTicks < 30) return
        this.elapsedTicks = 0
        this.updateSettlement()
    }

    private updateSettlement() {
        // Everybody is hiding: no new orders until the battle is over.
        if (this.game.battle.active) return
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

        this.updateTrading(guildhall)
        if (this.buildQueuedSpecialStructure(guildhall)) return

        const humans = this.game
            .findActorsByType(ActorType.Human)
            .filter((actor): actor is HumanActor => actor instanceof HumanActor)
            .filter((actor) => actor.player === this.owner && !actor.isDead() && !actor.isAdventurer)

        for (const actor of this.game.actors) {
            if (
                actor instanceof TavernActor &&
                actor.player === this.owner &&
                !actor.isDead()
            ) {
                actor.ensureInnkeeper()
            }
        }

        assignJobs(this.game, this.owner, humans, guildhall)

        this.currentLevel = Math.max(
            this.currentLevel,
            this.game.settlementLevel,
            this.getUnlockedLevel(),
        )
        this.game.setSettlementLevel(this.currentLevel)

        // Work through one construction stage at a time. Re-issue the normal
        // assignment each AI cycle so a lost builder queue cannot leave a
        // foundation waiting forever.
        const builders = humans.filter(
            (human) => human.profession instanceof BuilderProfession && !human.isDead(),
        )


        const activeSites = this.game.actors.filter(
            (actor): actor is ConstructionSiteActor =>
                actor instanceof ConstructionSiteActor &&
                actor.player === this.owner &&
                !actor.isDead(),
        )
        if (activeSites.length) {
            for (const builder of builders) {
                for (const site of activeSites) site.assign(builder)
            }
            this.dropStalledSites(activeSites)
            return
        }

        // Inner fence right after the mage tower, before any further buildings.
        if (this.fencePause > 0) this.fencePause--
        else if (
            this.countBuildings(ActorType.MageTower) >= 1 &&
            !this.buildPerimeter(guildhall.position, 11, humans)
        )
            return

        const goals = LEVEL_GOALS[this.currentLevel - 1]!

        for (const { type, key, limit } of BUILD_ORDER) {
            if (key && this.countBuildings(type) >= Math.min(goals[key], limit ?? goals[key])) continue

            if (type === ActorType.FishingHut) {
                const grounds = this.game.world.getFishingGrounds()
                if (!grounds.some(
                    (ground) => ground.stock > 0 && ground.shorePositions.length > 0,
                )) continue
            }

            if (type === ActorType.ClockTower) {
                if (this.countBuildings(ActorType.ClockTower) > 0) continue

                const stone = guildhall.stoneStock
                if (stone < 100) continue
                if (this.buildClockTower(guildhall)) return
                continue
            }

            if (type === ActorType.MageTower) {
                if (this.countBuildings(ActorType.MageTower) > 0) continue

                const cost = constructionCosts[ActorType.MageTower]
                const stone = guildhall.stoneStock
                if (stone < cost) continue
                if (this.buildMageTower(guildhall)) return
                continue
            }

            if (!this.hasWoodFor(type)) return

            const builders = humans.filter(
                (human) => human.profession instanceof BuilderProfession,
            )
            if (!builders.length) return

            const placement = this.findPlacement(guildhall.position, type)
            if (placement) return
        }

        // Nothing else is wanted: now the defenses.
        this.buildDefenses(guildhall, humans)
    }

    private buildDefenses(guildhall: GuildhallActor, humans: HumanActor[]) {
        if (this.fencePause > 0) {
            this.fencePause--
            return
        }
        const hasFishingGround = this.game.world.getFishingGrounds().some(
            (ground) => ground.stock > 0 && ground.shorePositions.length > 0,
        )
        if (
            this.countBuildings(ActorType.WoodCamp) >= 1 &&
            this.countBuildings(ActorType.HunterHut) >= 1 &&
            (!hasFishingGround || this.countBuildings(ActorType.FishingHut) >= 1)
        ) {
            if (!this.buildPerimeter(guildhall.position, 11, humans)) return
            if (
                this.currentLevel >= 2 &&
                !this.buildPerimeter(guildhall.position, 18, humans)
            )
                return

            if (
                this.currentLevel >= 4 &&
                !this.buildPerimeter(guildhall.position, 30, humans)
            ) return

            if (this.currentLevel >= 4 && !this.upgradePalisades()) return
        }
    }

    /** A site that takes no wood for five minutes, with wood in store, is cut off. */
    private dropStalledSites(sites: ConstructionSiteActor[]) {
        const remaining = sites.reduce((total, site) => total + site.remainingWood, 0)
        const stalled = remaining === this.lastRemaining && !!this.findWoodStorage()?.woodStock
        this.lastRemaining = remaining
        this.stalledCycles = stalled ? this.stalledCycles + 1 : 0
        if (this.stalledCycles < 40) return
        for (const site of sites) this.game.removeActor(site)
        this.stalledCycles = 0
        this.fencePause = 40
    }

    private updateTrading(guildhall: GuildhallActor): void {
        const fishStock = this.game.actors.reduce(
            (total, actor) =>
                actor instanceof FishingHutActor &&
                actor.player === this.owner &&
                !actor.isDead()
                    ? total + actor.fishStock
                    : total,
            0,
        )

        const maxStock = Math.max(
            guildhall.meatStock,
            guildhall.vegetableStock,
            fishStock,
            Math.max(0, guildhall.stoneStock - 100),
        )
        if (maxStock < 1) return

        // One trader per 125 available units, up to four traders.
        // Any single resource reaching 500 units therefore brings four traders.
        const targetTraderCount = Math.max(1, Math.min(4, Math.ceil(maxStock / 125)))
        const activeTraders = this.game.actors.filter(
            (actor): actor is TraderActor =>
                actor instanceof TraderActor &&
                actor.player === this.owner &&
                actor.state !== 'done',
        )
        if (activeTraders.length >= targetTraderCount) return

        this.game.pf.update()
        const [width, height] = this.game.world.getSize()
        const occupiedEdges = new Set(
            activeTraders.map((trader) => trader.spawnPosition.join(',')),
        )
        let traderCount = activeTraders.length

        // Probe the eight map-edge points. Spawn only where both legs of the
        // round trip are possible, and never place two traders on one edge.
        for (const position of getTraderEdgePositions(width, height)) {
            if (traderCount >= targetTraderCount) break
            if (occupiedEdges.has(position.join(','))) continue
            if (!this.game.pf.canStandOnGround(position)) continue

            const outbound = findHallRoute(this.game, guildhall, position)
            if (!outbound) continue

            const inbound = this.game.pf.findRoute(
                outbound.target,
                [{ target: position, positions: [position] }],
            )
            if (!inbound) continue

            const trader = this.game.spawnActor(
                TraderActor,
                this.owner,
                position,
            )
            if (!trader) continue

            trader.targetHall = guildhall
            trader.hallApproach = [...outbound.target] as Position
            trader.exitPosition = [...position] as Position
            occupiedEdges.add(position.join(','))
            traderCount++
        }
    }


    private buildQueuedSpecialStructure(guildhall: GuildhallActor): boolean {
        const type = this.specialStructureQueue[0]
        if (!type) return false
        const cost = type === ActorType.Gallows ? 20 : 15
        const storage = this.game.actors.find(
            (actor): actor is WoodStorageBuilding =>
                actor instanceof WoodStorageBuilding &&
                actor.player === this.owner &&
                !actor.isDead() &&
                actor.woodStock >= cost,
        )
        if (!storage) return false

        const [width, height] = this.game.world.getSize()
        const ActorClass = type === ActorType.Gallows ? GallowsActor : WitchPyreActor
        for (let radius = 3; radius < Math.max(width, height); radius++) {
            for (let y = Math.max(1, guildhall.position[1] - radius); y < Math.min(height - 1, guildhall.position[1] + radius); y++) {
                for (let x = Math.max(1, guildhall.position[0] - radius); x < Math.min(width - 1, guildhall.position[0] + radius); x++) {
                    if (Math.max(Math.abs(x - guildhall.position[0]), Math.abs(y - guildhall.position[1])) !== radius) continue
                    const position: Position = [x, y]
                    const tile = this.game.world.hasTile(position)
                    if (!tile?.canBuild || !tile.canWalk) continue
                    if (this.game.actors.some(actor => actor.position[0] === x && actor.position[1] === y)) continue
                    const structure = this.game.spawnActor(ActorClass, this.owner, position)
                    if (!structure) continue
                    storage.withdrawWood(cost)
                    this.specialStructureQueue.shift()
                    console.info(`[SettlementAI] ${type} placed at ${x}, ${y}; ${cost} wood consumed.`)
                    return true
                }
            }
        }
        return false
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

    private buildMageTower(guildhall: GuildhallActor): boolean {
        // One mage tower per settlement, built right after the stone mine and
        // paid for with stone (100 stone, the same cost as the clock tower).
        if (this.countBuildings(ActorType.MageTower) > 0) return false

        const cost = constructionCosts[ActorType.MageTower]
        const availableStone = guildhall.stoneStock
        if (availableStone < cost) return false

        const [width, height] = this.game.world.getSize()
        const maxRadius = Math.max(width, height)

        for (let radius = 8; radius < maxRadius; radius++) {
            for (
                let y = Math.max(1, guildhall.position[1] - radius);
                y < Math.min(height - 1, guildhall.position[1] + radius);
                y++
            ) {
                for (
                    let x = Math.max(1, guildhall.position[0] - radius);
                    x < Math.min(width - 1, guildhall.position[0] + radius);
                    x++
                ) {
                    if (
                        Math.max(
                            Math.abs(x - guildhall.position[0]),
                            Math.abs(y - guildhall.position[1]),
                        ) !== radius
                    )
                        continue

                    const position: Position = [x, y]

                    for (let rotation = 0; rotation < 4; rotation++) {
                        if (
                            !this.game.canPlaceBuildings(
                                mageTowerBlueprint,
                                [position],
                                rotation,
                                4,
                            )
                        )
                            continue

                        const tower = this.game.spawnActor(
                            MageTowerActor,
                            this.owner,
                            position,
                            rotation,
                        )

                        if (!tower) continue

                        guildhall.withdrawStone(cost)

                        console.info(
                            `[SettlementAI] Mage Tower built at ${x}, ${y}. ${cost} stone consumed.`,
                        )
                        return true
                    }
                }
            }
        }

        return false
    }

    private buildClockTower(guildhall: GuildhallActor): boolean {
        const origin = guildhall.position
        // Башня строится один раз, когда шахты накопили 100 камня.
        if (this.countBuildings(ActorType.ClockTower) > 0) return false

        const availableStone = guildhall.stoneStock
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
                        guildhall.withdrawStone(100)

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

        const fishingAvailable = this.game.world.getFishingGrounds().some(
            (ground) => ground.stock > 0 && ground.shorePositions.length > 0,
        )

        for (let index = 0; index < LEVEL_GOALS.length - 1; index++) {
            const goals = LEVEL_GOALS[index]!

            const requirementsMet =
                this.countBuildings(ActorType.House) >= goals.houses &&
                this.countBuildings(ActorType.HunterHut) >= goals.hunterHuts &&
                this.countBuildings(ActorType.WoodCamp) >= goals.woodCamps &&
                this.countBuildings(ActorType.StoneMine) >= goals.stoneMines &&
                this.countBuildings(ActorType.VegetableGarden) >= goals.vegetableGardens &&
                this.countBuildings(ActorType.Tavern) >= goals.taverns &&
                this.countBuildings(ActorType.Barracks) >= goals.barracks &&
                (!fishingAvailable ||
                    this.countBuildings(ActorType.FishingHut) >= goals.fishingHuts)

            if (!requirementsMet) break
            if (index === 0 && this.getMeatStock() < 600) break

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
            type === ActorType.StoneMine
                ? 25
                : type === ActorType.House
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
                    !actor.isDead() &&
                    !actor.isAdventurer,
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
