import { BuilderProfession } from './BuilderProfession'
import { GuardianProfession } from './GuardianProfession'
import { HealerProfession } from './HealerProfession'
import { HunterProfession } from './HunterProfession'
import { InnkeeperProfession } from './InnkeeperProfession'
import { MageProfession } from './MageProfession'
import { MinerProfession } from './MinerProfession'
import { FishingProfession } from './FishingProfession'
import { FarmerProfession } from './FarmerProfession'
import { type ProfessionClass, ProfessionJSON } from './Profession'
import { ProfessionType } from './types'
import { WoodcutterProfession } from './WoodcutterProfession'

const emptyProfession = () => {
    throw new Error(`[professionByType] Don't use empty profession`)
}

export const professionByType: Record<ProfessionType, ProfessionClass> = {
    [ProfessionType.Empty]: emptyProfession as any,
    [ProfessionType.Builder]: BuilderProfession,
    [ProfessionType.Hunter]: HunterProfession,
    [ProfessionType.Fishing]: FishingProfession,
    [ProfessionType.Guardian]: GuardianProfession,
    [ProfessionType.Woodcutter]: WoodcutterProfession,
    [ProfessionType.Miner]: MinerProfession,
    [ProfessionType.Farmer]: FarmerProfession,
    [ProfessionType.Innkeeper]: InnkeeperProfession,
    [ProfessionType.Mage]: MageProfession,
    [ProfessionType.Healer]: HealerProfession,
}
