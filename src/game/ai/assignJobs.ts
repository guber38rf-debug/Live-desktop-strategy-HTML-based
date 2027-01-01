import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import type { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import { HealerHutActor } from '+game/actors/buildings/healerHut/HealerHutActor'
import { HunterHutActor } from '+game/actors/buildings/hunterHut/HunterHutActor'
import { MageTowerActor } from '+game/actors/buildings/mageTower/MageTowerActor'
import { StoneMineActor } from '+game/actors/buildings/stoneMine/StoneMineActor'
import { VegetableGardenActor } from '+game/actors/buildings/vegetableGarden/VegetableGardenActor'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { WoodStorageBuilding } from '+game/core/WoodStorageBuilding'
import type { Game } from '+game/Game'
import type { Player } from '+game/player/types'
import { BuilderProfession } from '+game/professions/BuilderProfession'
import { GuardianProfession } from '+game/professions/GuardianProfession'
import { ProfessionType } from '+game/professions/types'
import { WoodcutterProfession } from '+game/professions/WoodcutterProfession'
import { ActorType } from '+game/types'

interface Job {
    type: ProfessionType
    /** How many the settlement can use right now. */
    cap: number
    /** A higher weight gets a larger share of the spare hands. */
    weight: number
    hire: (human: HumanActor) => void
}

/**
 * Shares residents between jobs. Every job gets one worker first, in the order
 * below, and then spare hands go to the job that is furthest behind its share.
 */
export const assignJobs = (
    game: Game,
    owner: Player,
    humans: HumanActor[],
    hall: GuildhallActor,
) => {
    const own = game.actors.filter((actor) => actor.player === owner && !actor.isDead())
    const workers = humans.filter((human) => !human.isDead() && !human.isAdventurer && human.canWork)
    const count = (type: ProfessionType) =>
        workers.filter((human) => human.profession?.type === type).length
    const storages = own.filter((actor): actor is WoodStorageBuilding => actor instanceof WoodStorageBuilding)
    const woodFree = storages.reduce((total, camp) => total + camp.getFreeWoodStorage(), 0)

    const huts = own.filter((a): a is HunterHutActor => a instanceof HunterHutActor)
    const fishing = own.filter((a): a is FishingHutActor => a instanceof FishingHutActor)
    const gardens = own.filter((a): a is VegetableGardenActor => a instanceof VegetableGardenActor)
    const mines = own.filter((a): a is StoneMineActor => a instanceof StoneMineActor)
    const healers = own.filter((a): a is HealerHutActor => a instanceof HealerHutActor)
    const towers = own.filter((a): a is MageTowerActor => a instanceof MageTowerActor)
    const barracks = own.some((actor) => actor.type === ActorType.Barracks)
    const building = own.some((actor) => actor.type === ActorType.ConstructionSite)

    /** Sends the worker to the building of this kind that has the fewest. */
    const staff = <T extends { id: string; recruitment: { equip: (h: HumanActor) => void } }>(
        places: T[],
        human: HumanActor,
    ) => {
        const load = (place: T) =>
            workers.filter((worker) => {
                const job = worker.profession as { hutId?: string; gardenId?: string; mineId?: string } | undefined
                return job && [job.hutId, job.gardenId, job.mineId].includes(place.id)
            }).length
        ;[...places].sort((a, b) => load(a) - load(b))[0]?.recruitment.equip(human)
    }

    // In a large settlement the food crews grow so that nobody stands idle.
    const food = (places: unknown[], each: number) =>
        places.length ? Math.max(places.length * each, Math.ceil(workers.length / 4)) : 0

    const jobs: Job[] = [
        {
            type: ProfessionType.Builder,
            cap: building ? Math.max(4, Math.ceil(workers.length / 5)) : 1,
            weight: 1,
            hire: (h) => h.setProfession(new BuilderProfession(game, h)),
        },
        {
            type: ProfessionType.Woodcutter,
            cap: woodFree > 0 ? Math.max(8, Math.ceil(workers.length / 4)) : 0,
            weight: 2,
            hire: (h) => {
                const job = new WoodcutterProfession(game, h)
                job.setCamp(storages[0] ?? hall)
                h.setProfession(job)
            },
        },
        { type: ProfessionType.Hunter, cap: food(huts, 4), weight: 1.5, hire: (h) => staff(huts, h) },
        { type: ProfessionType.Fishing, cap: food(fishing, 3), weight: 1, hire: (h) => staff(fishing, h) },
        { type: ProfessionType.Farmer, cap: gardens.length, weight: 1.5, hire: (h) => staff(gardens, h) },
        { type: ProfessionType.Healer, cap: healers.length, weight: 1, hire: (h) => staff(healers, h) },
        {
            type: ProfessionType.Miner,
            cap: hall.getFreeStoneStorage() > 0 ? mines.length : 0,
            weight: 1,
            hire: (h) => staff(mines, h),
        },
        {
            type: ProfessionType.Guardian,
            cap: barracks ? 2 : 0,
            weight: 0.5,
            hire: (h) => h.setProfession(new GuardianProfession(game, h)),
        },
        {
            type: ProfessionType.Mage,
            cap: towers.reduce((total, tower) => total + tower.getMageCapacity(), 0),
            weight: 0.5,
            hire: (h) => staff(towers, h),
        },
    ]

    // Nobody stands idle: hands beyond every limit go to the food crews, which
    // are never too big, or to the woods while there is no hut yet.
    const surplus = workers.length - jobs.reduce((total, job) => total + job.cap, 0)
    if (surplus > 0) {
        const food = jobs.filter(
            (job) => job.cap > 0 && [ProfessionType.Hunter, ProfessionType.Fishing].includes(job.type),
        )
        const overflow = food.length ? food : jobs.filter((job) => job.type === ProfessionType.Woodcutter)
        for (const job of overflow) job.cap += Math.ceil(surplus / overflow.length)
    }

    // Let go of those the settlement has no use for, e.g. woodcutters with full stores.
    // Keep firefighters in their old jobs until the fire is out.
    for (const job of jobs) {
        const staffed = workers.filter(
            (human) => !human.isFirefighting && human.profession?.type === job.type,
        )
        for (const human of staffed.slice(job.cap)) human.quitJob()
    }

    const behind = (job: Job) => count(job.type) / job.weight
    const free = workers.filter(
        (human) =>
            !human.isFirefighting &&
            !human.profession &&
            !human.arriving &&
            !human.hasRecruitmentOrder,
    )
    for (const human of free) {
        const open = jobs.filter((job) => count(job.type) < job.cap)
        open.sort((a, b) => behind(a) - behind(b))
        open[0]?.hire(human)
    }

    // A new workplace with nobody free: move one over from the largest crew.
    for (const job of jobs) {
        if (job.cap < 1 || count(job.type) > 0) continue
        const crowded = jobs.filter((other) => count(other.type) > 1).sort((a, b) => behind(b) - behind(a))[0]
        const human = workers.find(
            (worker) =>
                !worker.isFirefighting &&
                crowded &&
                worker.profession?.type === crowded.type,
        )
        if (!human) continue
        human.quitJob()
        job.hire(human)
    }
}
