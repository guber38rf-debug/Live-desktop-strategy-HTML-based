import { type Group, type LOD } from 'three'

import { type BuildingSurface } from './core/buildingSurfaces'
import { type TileCodeGrid } from './world/tileCodes'
import { type Game } from './Game'

export type Position = [number, number]

export type PathStep = { x: number; y: number; surface?: string }
export type Path = PathStep[]

export enum ActorType {
    Empty = 'Empty',
    Human = 'Human',
    Hero = 'Hero',

    Guildhall = 'Guildhall',
    House = 'House',
    WoodCamp = 'WoodCamp',
    HunterHut = 'HunterHut',
    HealerHut = 'HealerHut',
    FishingHut = 'FishingHut',
    StoneMine = 'StoneMine',
    ClockTower = 'ClockTower',
    ChristmasTree = 'ChristmasTree',
    VegetableGarden = 'VegetableGarden',
    Tavern = 'Tavern',
    MageTower = 'MageTower',
    Barracks = 'Barracks',
    Stakewall = 'Stakewall',
    StoneWall = 'StoneWall',
    StoneTower = 'StoneTower',
    LargeStoneTower = 'LargeStoneTower',
    TimberGate = 'TimberGate',
    StoneGate = 'StoneGate',
    Gallery = 'Gallery',
    StoneGallery = 'StoneGallery',
    GalleryStairs = 'GalleryStairs',
    TimberSpiralStairs = 'TimberSpiralStairs',
    StoneGalleryStairs = 'StoneGalleryStairs',
    ConstructionSite = 'ConstructionSite',

    Torch = 'Torch',
    Gallows = 'Gallows',
    WitchPyre = 'WitchPyre',
    Tree = 'Tree',
    Bush = 'Bush',
    SmallRock = 'SmallRock',
    MediumRock = 'MediumRock',
    LargeRock = 'LargeRock',
    Boar = 'Boar',
    Deer = 'Deer',
    Skeleton = 'Skeleton',
    Trader = 'Trader',
    Dragon = 'Dragon',
    Witch = 'Witch',
    Bandit = 'Bandit',
}

export const actorTypesByCategory = {
    Unit: [
        ActorType.Human,
        ActorType.Hero,
        ActorType.Boar,
        ActorType.Deer,
        ActorType.Skeleton,
    ],
    Building: [
        ActorType.Guildhall,
        ActorType.House,
        ActorType.WoodCamp,
        ActorType.HunterHut,
        ActorType.HealerHut,
        ActorType.FishingHut,
        ActorType.StoneMine,
        ActorType.ClockTower,
        ActorType.ChristmasTree,
        ActorType.VegetableGarden,
        ActorType.Tavern,
        ActorType.MageTower,
        ActorType.Barracks,
    ],
    'Timber fortifications': [
        ActorType.Stakewall,
        ActorType.TimberGate,
        ActorType.Gallery,
        ActorType.GalleryStairs,
        ActorType.TimberSpiralStairs,
    ],
    'Stone fortifications': [
        ActorType.StoneWall,
        ActorType.StoneTower,
        ActorType.LargeStoneTower,
        ActorType.StoneGate,
        ActorType.StoneGallery,
        ActorType.StoneGalleryStairs,
    ],
    Other: [
        ActorType.Torch,
        ActorType.Gallows,
        ActorType.WitchPyre,
        ActorType.Tree,
        ActorType.Bush,
        ActorType.SmallRock,
        ActorType.MediumRock,
        ActorType.LargeRock,
    ],
}

export const allActorTypes = Object.values(ActorType).filter(
    (type) => type !== ActorType.Empty,
)

export interface ClockInfo {
    elapsedTime: number
    deltaTime: number
}

export interface ActorBlueprint {
    standingSurfaces?: readonly BuildingSurface[]
    getPlaceholder(seed?: number): { model: Group | LOD; promise: Promise<void> }
    getGrid(): TileCodeGrid
    height: number
    config?: { [key: string]: unknown }
    validatePlacement?(context: {
        game: Game
        position: Position
        footprint: Position[]
        rotation: number
    }): boolean
}

export interface Renderable {
    render(clock: ClockInfo): void
}
