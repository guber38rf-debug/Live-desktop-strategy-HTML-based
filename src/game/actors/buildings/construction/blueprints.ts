import { barracksBlueprint } from '+game/actors/buildings/barracks/BarracksBlueprint'
import { guildhallBlueprint } from '+game/actors/buildings/guildhall/GuildhallBlueprint'
import { houseBlueprint } from '+game/actors/buildings/house/HouseBlueprint'
import { hunterHutBlueprint } from '+game/actors/buildings/hunterHut/HunterHutBlueprint'
import { healerHutBlueprint } from '+game/actors/buildings/healerHut/HealerHutBlueprint'
import { fishingHutBlueprint } from '+game/actors/buildings/fishingHut/FishingHutBlueprint'
import { stoneMineBlueprint } from '+game/actors/buildings/stoneMine/StoneMineBlueprint'
import { stakewallBlueprint } from '+game/actors/buildings/stakewall/StakewallBlueprint'
import { vegetableGardenBlueprint } from '+game/actors/buildings/vegetableGarden/VegetableGardenBlueprint'
import { tavernBlueprint } from '+game/actors/buildings/tavern/TavernBlueprint'
import { mageTowerBlueprint } from '+game/actors/buildings/mageTower/MageTowerBlueprint'
import { christmasTreeBlueprint } from '+game/actors/buildings/christmasTree/ChristmasTreeBlueprint'
import { stoneGateBlueprint } from '../stoneGate/stoneGateBlueprint'
import { stoneWallBlueprint } from '+game/actors/buildings/stoneWall/StoneWallBlueprint'
import { largeStoneTowerBlueprint, stoneTowerBlueprint } from '../stoneTower/stoneTowerBlueprint'
import { woodCampBlueprint } from '+game/actors/buildings/woodCamp/WoodCampBlueprint'
import { type ActorBlueprint, ActorType } from '+game/types'

import {
    galleryBlueprint,
    galleryStairsBlueprint,
    stoneGalleryBlueprint,
    stoneGalleryStairsBlueprint,
    timberSpiralStairsBlueprint,
} from '../gallery/galleryBlueprints'
import { timberGateBlueprint } from '../timberGate/timberGateBlueprint'
import type { ConstructionType } from './costs'

export const buildingBlueprints = {
    [ActorType.Barracks]: barracksBlueprint,
    [ActorType.Guildhall]: guildhallBlueprint,
    [ActorType.House]: houseBlueprint,
    [ActorType.HunterHut]: hunterHutBlueprint,
    [ActorType.HealerHut]: healerHutBlueprint,
    [ActorType.FishingHut]: fishingHutBlueprint,
    [ActorType.StoneMine]: stoneMineBlueprint,
    [ActorType.VegetableGarden]: vegetableGardenBlueprint,
    [ActorType.Tavern]: tavernBlueprint,
    [ActorType.MageTower]: mageTowerBlueprint,
    [ActorType.ChristmasTree]: christmasTreeBlueprint,
    [ActorType.Gallery]: galleryBlueprint,
    [ActorType.StoneGallery]: stoneGalleryBlueprint,
    [ActorType.StoneGalleryStairs]: stoneGalleryStairsBlueprint,
    [ActorType.GalleryStairs]: galleryStairsBlueprint,
    [ActorType.TimberSpiralStairs]: timberSpiralStairsBlueprint,
    [ActorType.Stakewall]: stakewallBlueprint,
    [ActorType.StoneWall]: stoneWallBlueprint,
    [ActorType.StoneTower]: stoneTowerBlueprint,
    [ActorType.LargeStoneTower]: largeStoneTowerBlueprint,
    [ActorType.StoneGate]: stoneGateBlueprint,
    [ActorType.TimberGate]: timberGateBlueprint,
    [ActorType.WoodCamp]: woodCampBlueprint,
} satisfies Record<ConstructionType, ActorBlueprint>
