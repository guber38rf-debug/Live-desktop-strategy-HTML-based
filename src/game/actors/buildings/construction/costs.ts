import { ActorType } from '+game/types'

export const constructionCosts = {
    [ActorType.House]: 300,
    [ActorType.WoodCamp]: 300,
    [ActorType.HunterHut]: 300,
    [ActorType.HealerHut]: 300,
    [ActorType.FishingHut]: 300,
    [ActorType.StoneMine]: 300,
    [ActorType.VegetableGarden]: 300,
    [ActorType.Tavern]: 300,
    [ActorType.MageTower]: 100,
    [ActorType.ChristmasTree]: 1,
    [ActorType.Barracks]: 450,
    [ActorType.Guildhall]: 600,
    [ActorType.Stakewall]: 30,
    [ActorType.StoneWall]: 60,
    [ActorType.StoneTower]: 300,
    [ActorType.LargeStoneTower]: 600,
    [ActorType.TimberGate]: 90,
    [ActorType.StoneGate]: 120,
    [ActorType.Gallery]: 40,
    [ActorType.StoneGallery]: 60,
    [ActorType.GalleryStairs]: 30,
    [ActorType.TimberSpiralStairs]: 30,
    [ActorType.StoneGalleryStairs]: 60,
}

export type ConstructionType = keyof typeof constructionCosts

export function isConstructionType(type: ActorType): type is ConstructionType {
    return Object.hasOwn(constructionCosts, type)
}
