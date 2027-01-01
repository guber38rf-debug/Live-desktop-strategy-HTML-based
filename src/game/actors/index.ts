import { BanditActor } from './units/bandit/BanditActor'
import { BanditRenderer } from './units/bandit/BanditRenderer'
import { type Actor, type ActorClass, type ActorJSON } from '+game/core/Actor'
import { type Game } from '+game/Game'
import { type Player } from '+game/player/types'
import { type ActorBlueprint, ActorType } from '+game/types'

import { BarracksActor } from './buildings/barracks/BarracksActor'
import { BarracksRenderer } from './buildings/barracks/BarracksRenderer'
import { buildingBlueprints } from './buildings/construction/blueprints'
import { ConstructionSiteActor } from './buildings/construction/ConstructionSiteActor'
import { ConstructionSiteRenderer } from './buildings/construction/ConstructionSiteRenderer'
import {
    GalleryActor,
    GalleryRenderer,
    GalleryStairsActor,
    GalleryStairsRenderer,
    StoneGalleryActor,
    StoneGalleryRenderer,
    StoneGalleryStairsActor,
    StoneGalleryStairsRenderer,
    TimberSpiralStairsActor,
    TimberSpiralStairsRenderer,
} from './buildings/gallery/GalleryActor'
import { GuildhallActor } from './buildings/guildhall/GuildhallActor'
import { GuildhallRenderer } from './buildings/guildhall/GuildhallRenderer'
import { TraderActor } from './buildings/guildhall/TraderActor'
import { TraderRenderer } from './buildings/guildhall/TraderRenderer'
import { HouseActor } from './buildings/house/HouseActor'
import { HouseRenderer } from './buildings/house/HouseRenderer'
import { HunterHutActor } from './buildings/hunterHut/HunterHutActor'
import { FishingHutActor } from './buildings/fishingHut/FishingHutActor'
import { HunterHutRenderer } from './buildings/hunterHut/HunterHutRenderer'
import { HealerHutActor } from './buildings/healerHut/HealerHutActor'
import { HealerHutRenderer } from './buildings/healerHut/HealerHutRenderer'
import { FishingHutRenderer } from './buildings/fishingHut/FishingHutRenderer'
import { StoneMineActor } from './buildings/stoneMine/StoneMineActor'
import { StoneMineRenderer } from './buildings/stoneMine/StoneMineRenderer'
import { ClockTowerActor } from './buildings/clockTower/ClockTowerActor'
import { ChristmasTreeActor } from './buildings/christmasTree/ChristmasTreeActor'
import { ChristmasTreeRenderer } from './buildings/christmasTree/ChristmasTreeRenderer'
import { ClockTowerRenderer } from './buildings/clockTower/ClockTowerRenderer'
import { VegetableGardenActor } from './buildings/vegetableGarden/VegetableGardenActor'
import { VegetableGardenRenderer } from './buildings/vegetableGarden/VegetableGardenRenderer'
import { TavernActor } from './buildings/tavern/TavernActor'
import { TavernRenderer } from './buildings/tavern/TavernRenderer'
import { MageTowerActor } from './buildings/mageTower/MageTowerActor'
import { MageTowerRenderer } from './buildings/mageTower/MageTowerRenderer'
import { StakewallActor } from './buildings/stakewall/StakewallActor'
import { StakewallRenderer } from './buildings/stakewall/StakewallRenderer'
import { StoneGateActor, StoneGateRenderer } from './buildings/stoneGate/StoneGateActor'
import {
    LargeStoneTowerActor,
    LargeStoneTowerRenderer,
    StoneTowerActor,
    StoneTowerRenderer,
} from './buildings/stoneTower/StoneTowerActor'
import { StoneWallActor, StoneWallRenderer } from './buildings/stoneWall/StoneWallActor'
import { TimberGateActor } from './buildings/timberGate/TimberGateActor'
import { TimberGateRenderer } from './buildings/timberGate/TimberGateRenderer'
import { WoodCampActor } from './buildings/woodCamp/WoodCampActor'
import { WoodCampRenderer } from './buildings/woodCamp/WoodCampRenderer'
import { BushActor } from './flora/bush/BushActor'
import { BushRenderer } from './flora/bush/BushRenderer'
import { TreeActor } from './flora/tree/TreeActor'
import { TreeRenderer } from './flora/tree/TreeRenderer'
import { LargeRockActor, MediumRockActor, SmallRockActor } from './RockActor'
import { TorchActor } from './torch/TorchActor'
import { TorchRenderer } from './torch/TorchRenderer'
import { GallowsActor } from './special/GallowsActor'
import { GallowsRenderer } from './special/GallowsRenderer'
import { WitchPyreActor } from './special/WitchPyreActor'
import { WitchPyreRenderer } from './special/WitchPyreRenderer'
import { BoarActor } from './units/boars/BoarActor'
import { BoarRenderer } from './units/boars/BoarRenderer'
import { DeerActor } from './units/deer/DeerActor'
import { DeerRenderer } from './units/deer/DeerRenderer'
import { DragonActor } from './units/dragon/DragonActor'
import { DragonRenderer } from './units/dragon/DragonRenderer'
import { WitchActor } from './units/witch/WitchActor'
import { WitchRenderer } from './units/witch/WitchRenderer'
import { HumanActor } from './units/human/HumanActor'
import { HumanRenderer } from './units/human/HumanRenderer'
import { HeroActor } from './units/human/HeroActor'
import { HeroRenderer } from './units/human/HeroRenderer'
import { SkeletonActor } from './units/skeleton/SkeletonActor'
import { SkeletonRenderer } from './units/skeleton/SkeletonRenderer'

export const actorRenderers = [
    ConstructionSiteRenderer,
    GuildhallRenderer,
    HouseRenderer,
    HumanRenderer,
    HeroRenderer,
    WoodCampRenderer,
    HunterHutRenderer,
    HealerHutRenderer,
    FishingHutRenderer,
    StoneMineRenderer,
    ClockTowerRenderer,
    ChristmasTreeRenderer,
    TraderRenderer,
    VegetableGardenRenderer,
    TavernRenderer,
    MageTowerRenderer,
    BarracksRenderer,
    StakewallRenderer,
    StoneWallRenderer,
    StoneTowerRenderer,
    LargeStoneTowerRenderer,
    TimberGateRenderer,
    StoneGateRenderer,
    GalleryRenderer,
    StoneGalleryRenderer,
    GalleryStairsRenderer,
    TimberSpiralStairsRenderer,
    StoneGalleryStairsRenderer,
    BoarRenderer,
    DeerRenderer,
    SkeletonRenderer,
    DragonRenderer,
    WitchRenderer,
    BanditRenderer,
    TorchRenderer,
    GallowsRenderer,
    WitchPyreRenderer,
]

export const basicRenderers = [TreeRenderer, BushRenderer]

const emptyActor = () => {
    throw new Error(`[actorByType] Don't use empty actor`)
}

export const actorByType: Record<
    ActorType,
    { actorClass: ActorClass; blueprint?: ActorBlueprint }
> = {
    [ActorType.Empty]: emptyActor as any,
    [ActorType.ConstructionSite]: { actorClass: ConstructionSiteActor },
    [ActorType.Guildhall]: {
        actorClass: GuildhallActor,
        blueprint: buildingBlueprints[ActorType.Guildhall],
    },
    [ActorType.House]: {
        actorClass: HouseActor,
        blueprint: buildingBlueprints[ActorType.House],
    },
    [ActorType.HunterHut]: {
        actorClass: HunterHutActor,
        blueprint: buildingBlueprints[ActorType.HunterHut],
    },
    [ActorType.HealerHut]: {
        actorClass: HealerHutActor,
        blueprint: buildingBlueprints[ActorType.HealerHut],
    },
    [ActorType.FishingHut]: {
        actorClass: FishingHutActor,
        blueprint: buildingBlueprints[ActorType.FishingHut],
    },
    [ActorType.StoneMine]: {
        actorClass: StoneMineActor,
        blueprint: buildingBlueprints[ActorType.StoneMine],
    },
    [ActorType.ClockTower]: { actorClass: ClockTowerActor },
    [ActorType.ChristmasTree]: { actorClass: ChristmasTreeActor, blueprint: buildingBlueprints[ActorType.ChristmasTree] },
    [ActorType.VegetableGarden]: {
        actorClass: VegetableGardenActor,
        blueprint: buildingBlueprints[ActorType.VegetableGarden],
    },
    [ActorType.Tavern]: {
        actorClass: TavernActor,
        blueprint: buildingBlueprints[ActorType.Tavern],
    },
    [ActorType.MageTower]: {
        actorClass: MageTowerActor,
        blueprint: buildingBlueprints[ActorType.MageTower],
    },
    [ActorType.WoodCamp]: {
        actorClass: WoodCampActor,
        blueprint: buildingBlueprints[ActorType.WoodCamp],
    },
    [ActorType.Barracks]: {
        actorClass: BarracksActor,
        blueprint: buildingBlueprints[ActorType.Barracks],
    },
    [ActorType.Stakewall]: {
        actorClass: StakewallActor,
        blueprint: buildingBlueprints[ActorType.Stakewall],
    },
    [ActorType.StoneWall]: {
        actorClass: StoneWallActor,
        blueprint: buildingBlueprints[ActorType.StoneWall],
    },
    [ActorType.StoneTower]: {
        actorClass: StoneTowerActor,
        blueprint: buildingBlueprints[ActorType.StoneTower],
    },
    [ActorType.LargeStoneTower]: {
        actorClass: LargeStoneTowerActor,
        blueprint: buildingBlueprints[ActorType.LargeStoneTower],
    },
    [ActorType.StoneGate]: {
        actorClass: StoneGateActor,
        blueprint: buildingBlueprints[ActorType.StoneGate],
    },
    [ActorType.TimberGate]: {
        actorClass: TimberGateActor,
        blueprint: buildingBlueprints[ActorType.TimberGate],
    },
    [ActorType.Gallery]: {
        actorClass: GalleryActor,
        blueprint: buildingBlueprints[ActorType.Gallery],
    },
    [ActorType.StoneGallery]: {
        actorClass: StoneGalleryActor,
        blueprint: buildingBlueprints[ActorType.StoneGallery],
    },
    [ActorType.GalleryStairs]: {
        actorClass: GalleryStairsActor,
        blueprint: buildingBlueprints[ActorType.GalleryStairs],
    },
    [ActorType.TimberSpiralStairs]: {
        actorClass: TimberSpiralStairsActor,
        blueprint: buildingBlueprints[ActorType.TimberSpiralStairs],
    },
    [ActorType.StoneGalleryStairs]: {
        actorClass: StoneGalleryStairsActor,
        blueprint: buildingBlueprints[ActorType.StoneGalleryStairs],
    },
    [ActorType.Human]: {
        actorClass: HumanActor,
    },
    [ActorType.Hero]: {
        actorClass: HeroActor,
    },
    [ActorType.Torch]: { actorClass: TorchActor },
    [ActorType.Gallows]: { actorClass: GallowsActor },
    [ActorType.WitchPyre]: { actorClass: WitchPyreActor },
    [ActorType.Tree]: {
        actorClass: TreeActor,
    },
    [ActorType.Bush]: {
        actorClass: BushActor,
    },
    [ActorType.SmallRock]: { actorClass: SmallRockActor },
    [ActorType.MediumRock]: { actorClass: MediumRockActor },
    [ActorType.LargeRock]: { actorClass: LargeRockActor },
    [ActorType.Boar]: {
        actorClass: BoarActor,
    },
    [ActorType.Trader]: { actorClass: TraderActor },
    [ActorType.Deer]: {
        actorClass: DeerActor,
    },
    [ActorType.Bandit]: {
        actorClass: BanditActor,
    },
    [ActorType.Witch]: {
        actorClass: WitchActor,
    },
    [ActorType.Dragon]: {
        actorClass: DragonActor,
    },
    [ActorType.Skeleton]: {
        actorClass: SkeletonActor,
    },
}

export const actorFromJSON = (json: ActorJSON, game: Game, player: Player): Actor => {
    const legacyHero = json.type === ActorType.Human &&
        Boolean((json as ActorJSON & { isAdventurer?: boolean }).isAdventurer)
    const ActorClass = legacyHero ? HeroActor : actorByType[json.type].actorClass
    const actor = new ActorClass(game, player)
    actor.fromJSON(json)
    return actor
}
