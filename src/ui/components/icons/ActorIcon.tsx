import { ActorType } from '+game/types'

import {
    Castle,
    DoorOpen,
    Fence,
    Flame,
    Hammer,
    House,
    Landmark,
    Mountain,
    PawPrint,
    Sprout,
    Swords,
    TreePine,
    UserRound,
    Warehouse,
} from 'lucide-react'

const icons = {
    [ActorType.Empty]: null,
    [ActorType.Human]: UserRound,
    [ActorType.Hero]: Swords,
    [ActorType.Guildhall]: Landmark,
    [ActorType.House]: House,
    [ActorType.WoodCamp]: Warehouse,
    [ActorType.HunterHut]: House,
    [ActorType.FishingHut]: Warehouse,
    [ActorType.StoneMine]: Mountain,
    [ActorType.ClockTower]: Landmark,
    [ActorType.VegetableGarden]: Sprout,
    [ActorType.Tavern]: Landmark,
    [ActorType.MageTower]: Castle,
    [ActorType.Barracks]: Castle,
    [ActorType.Stakewall]: Fence,
    [ActorType.StoneWall]: Castle,
    [ActorType.StoneTower]: Castle,
    [ActorType.LargeStoneTower]: Castle,
    [ActorType.TimberGate]: DoorOpen,
    [ActorType.StoneGate]: DoorOpen,
    [ActorType.Gallery]: Warehouse,
    [ActorType.StoneGallery]: Castle,
    [ActorType.GalleryStairs]: Hammer,
    [ActorType.TimberSpiralStairs]: Hammer,
    [ActorType.StoneGalleryStairs]: Hammer,
    [ActorType.ConstructionSite]: Hammer,
    [ActorType.Gallows]: Hammer,
    [ActorType.WitchPyre]: Flame,
    [ActorType.Torch]: Flame,
    [ActorType.Tree]: TreePine,
    [ActorType.Bush]: Sprout,
    [ActorType.SmallRock]: Mountain,
    [ActorType.MediumRock]: Mountain,
    [ActorType.LargeRock]: Mountain,
    [ActorType.Boar]: PawPrint,
    [ActorType.Deer]: PawPrint,
    [ActorType.Trader]: UserRound,
} satisfies Record<ActorType, typeof UserRound | null>

export const ActorIcon = ({ type }: { type: ActorType }) => {
    const Icon = icons[type]
    return Icon && <Icon size={16} aria-hidden="true" />
}
