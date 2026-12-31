import { HUMAN_LIFESPAN_DAYS } from '+game/actors/units/human/HumanActor'
import { ConstructionSiteActor } from '+game/actors/buildings/construction/ConstructionSiteActor'
import {
    constructionCosts,
    type ConstructionType,
    isConstructionType,
} from '+game/actors/buildings/construction/costs'
import { GateActor } from '+game/actors/buildings/gate/GateActor'
import type { GuildhallActor } from '+game/actors/buildings/guildhall/GuildhallActor'
import type { HunterHutActor } from '+game/actors/buildings/hunterHut/HunterHutActor'
import {
    type StoneMineActor,
    StoneMineActor as StoneMineActorClass,
} from '+game/actors/buildings/stoneMine/StoneMineActor'
import {
    type VegetableGardenActor,
    VegetableGardenActor as VegetableGardenActorClass,
} from '+game/actors/buildings/vegetableGarden/VegetableGardenActor'
import {
    hasWoodStorage,
    isGuildhallActor,
    isHumanActor,
    isHunterHutActor,
} from '+game/actors/helpers'
import { type EquipmentSlot, items } from '+game/actors/units/human/equipment'
import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { HeroActor } from '+game/actors/units/human/HeroActor'
import { type Actor } from '+game/core/Actor'
import type { WoodStorageBuilding } from '+game/core/WoodStorageBuilding'
import { type HumanPlayer } from '+game/player/HumanPlayer'
import { ProfessionType } from '+game/professions/types'
import { MAX_QUESTS } from '+game/quests/QuestTypes'
import type { Renderer } from '+game/Renderer'
import { ActorType, actorTypesByCategory } from '+game/types'
import { Button } from '+ui/components/base/Button'
import { ActorIcon } from '+ui/components/icons/ActorIcon'
import { ActorThumbnail } from '+ui/components/icons/ActorThumbnail'

import { groupBy } from 'lodash'
import { Axe, DoorClosed, DoorOpen, Hammer, X } from 'lucide-react'
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'

import { SelectionPortrait } from './SelectionPortrait'

interface SelectedListProps {
    renderer?: Renderer
    humanPlayer: HumanPlayer
}

const noProfession = 'No profession'

export const SelectedList = ({ humanPlayer, renderer }: SelectedListProps) => {
    const subscribe = useCallback(
        (refresh: () => void) =>
            humanPlayer.emitter.on(['selectActors', 'unselectActors'], refresh),
        [humanPlayer],
    )
    const selectedActors = useSyncExternalStore(
        subscribe,
        () => humanPlayer.selectedActors,
    )

    const subscribeProfessions = useCallback(
        (refresh: () => void) =>
            selectedActors[0]?.game?.emitter.on('professionChanged', refresh) ??
            (() => {}),
        [selectedActors],
    )
    useSyncExternalStore(subscribeProfessions, () =>
        selectedActors
            .filter(isHumanActor)
            .map((actor) => actor.profession?.type ?? '')
            .join(','),
    )
    const selectedHumans = selectedActors
        .filter(isHumanActor)
        .filter((actor) => actor.player === humanPlayer && !actor.isDead())

    const selectedTypes = useMemo(() => {
        return Object.entries(groupBy(selectedActors, (actor) => actor.type)) as [
            ActorType,
            Actor[],
        ][]
    }, [selectedActors])

    const selectedCategories = useMemo(
        () =>
            Object.entries(actorTypesByCategory)
                .map(([category, types]) => ({
                    category,
                    actors: selectedTypes.filter(([type]) =>
                        (types as ActorType[]).includes(type),
                    ),
                }))
                .filter(({ actors }) => actors.length),
        [selectedTypes],
    )

    const singleActor = selectedActors.length === 1 ? selectedActors[0] : undefined
    const subscribeSettlementLevel = useCallback(
        (refresh: () => void) =>
            singleActor?.game?.emitter?.on('settlementLevelChanged', refresh) ??
            (() => {}),
        [singleActor],
    )
    const settlementLevel = useSyncExternalStore(
        subscribeSettlementLevel,
        () => singleActor?.game?.settlementLevel ?? 1,
    )
    const [showBuildPicker, setShowBuildPicker] = useState(false)
    const [showGroupBuildPicker, setShowGroupBuildPicker] = useState(false)
    const subscribePlacement = useCallback(
        (refresh: () => void) =>
            humanPlayer.emitter.on(['selectBuilding', 'unselectBuilding'], refresh),
        [humanPlayer],
    )
    const placing = useSyncExternalStore(subscribePlacement, () =>
        humanPlayer.constructionBuilders.some((builder) =>
            selectedActors.includes(builder),
        )
            ? humanPlayer.selectedBuilding
            : undefined,
    )

    if (!selectedActors.length) return null

    const showingPicker = singleActor ? showBuildPicker : showGroupBuildPicker
    if (!showingPicker && placing && isConstructionType(placing)) {
        return (
            <div
                className="game-actor-details"
                key="construction-placement"
                style={{
                    minHeight: 108,
                    paddingLeft: renderer ? 152 : 16,
                    overflow: 'visible',
                }}
            >
                {renderer && <SelectionPortrait renderer={renderer} />}
                <strong className="min-w-0">{buildingName(placing)}</strong>
                <BuildControls
                    humans={selectedHumans}
                    player={humanPlayer}
                    showPicker={false}
                    setShowPicker={
                        singleActor ? setShowBuildPicker : setShowGroupBuildPicker
                    }
                />
            </div>
        )
    }

    if (singleActor) {
        const canBuild =
            isHumanActor(singleActor) &&
            singleActor.player === humanPlayer &&
            !singleActor.isDead()
        return (
            <div
                className={`game-actor-details ${showBuildPicker ? 'game-build-picker' : ''}`}
                key="single-selection"
                style={{
                    overflow: showBuildPicker ? undefined : 'visible',
                    minHeight: showBuildPicker ? 64 : 76,
                    flexDirection: showBuildPicker ? 'column' : 'row',
                    paddingLeft: !showBuildPicker && renderer ? 152 : 16,
                }}
            >
                {!showBuildPicker && renderer && (
                    <SelectionPortrait actor={singleActor} renderer={renderer} />
                )}
                {!showBuildPicker && (
                    <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                        <strong className="inline-flex items-center gap-2">
                            <span className="inline-flex text-game-gold">
                                <ActorIcon
                                    type={
                                        singleActor instanceof ConstructionSiteActor
                                            ? singleActor.buildingType
                                            : singleActor.type
                                    }
                                />
                            </span>
                            {isGuildhallActor(singleActor)
                                ? 'Ратуша ' + settlementLevel + ' уровня'
                                : singleActor instanceof ConstructionSiteActor
                                  ? `${buildingName(singleActor.buildingType)} Construction Site`
                                  : singleActor instanceof HeroActor
                                      ? `${singleActor.name} — ${heroClassLabel(singleActor.adventurerClass)}`
                                      : singleActor.type}
                        </strong>
                        <span className="text-game-gold tabular-nums">
                            <strong className="font-bold text-game-gold tabular-nums">
                                {singleActor.hp}/{singleActor.maxHp}
                            </strong>{' '}
                            HP
                        </span>
                        {singleActor instanceof HeroActor && (
                            <HeroDetails hero={singleActor} />
                        )}
                        {isHumanActor(singleActor) && (
                            <span className="text-white tabular-nums">
                                Возраст: {singleActor.ageDays.toFixed(1)} из {HUMAN_LIFESPAN_DAYS} дн.
                                {singleActor.isChild ? ' (ребёнок)' : ''}
                            </span>
                        )}
                        {isHumanActor(singleActor) && (
                            <HumanDetails
                                key={singleActor.id}
                                human={singleActor}
                                player={humanPlayer}
                            />
                        )}
                        {singleActor instanceof ConstructionSiteActor && (
                            <SiteProgress site={singleActor} />
                        )}
                        {isHumanActor(singleActor) && (
                            <EquippedSlots actor={singleActor} />
                        )}
                        {hasWoodStorage(singleActor) && <CampStock camp={singleActor} />}
                        {(isHunterHutActor(singleActor) ||
                            isGuildhallActor(singleActor)) && (
                            <HutStock hut={singleActor} />
                        )}
                        {singleActor instanceof StoneMineActorClass && (
                            <StoneMineDetails mine={singleActor} />
                        )}
                        {singleActor instanceof VegetableGardenActorClass && (
                            <VegetableGardenDetails garden={singleActor} />
                        )}
                        {isGuildhallActor(singleActor) && (
                            <>
                                <GuildhallFoodStock hall={singleActor} />
                                
                            </>
                        )}
                    </div>
                )}
                {singleActor instanceof GateActor &&
                    singleActor.player === humanPlayer && (
                        <GateControls key={singleActor.id} gate={singleActor} />
                    )}
                {canBuild && (
                    <BuildControls
                        humans={[singleActor]}
                        player={humanPlayer}
                        showPicker={showBuildPicker}
                        setShowPicker={setShowBuildPicker}
                    />
                )}
            </div>
        )
    }

    if (showGroupBuildPicker) {
        return (
            <div
                className="game-actor-details game-build-picker"
                key="group-build-picker"
            >
                <BuildControls
                    humans={selectedHumans}
                    player={humanPlayer}
                    showPicker
                    setShowPicker={setShowGroupBuildPicker}
                />
            </div>
        )
    }

    return (
        <div
            className="game-actor-details"
            key="group-selection"
            style={{ pointerEvents: 'auto' }}
        >
            <div className="flex w-max flex-nowrap items-start gap-4">
                {selectedCategories.map(({ category, actors }, categoryIndex) => (
                    <div
                        key={category}
                        className={`flex flex-nowrap items-start gap-4 ${categoryIndex > 0 ? 'border-0 border-l border-solid border-game-ink pl-4' : ''}`}
                    >
                        {actors.map(([type, typedActors]) => (
                            <div key={type}>
                                <Button
                                    icon={
                                        <span className="inline-flex text-game-gold">
                                            <ActorIcon type={type} />
                                        </span>
                                    }
                                    label={`${type} (${typedActors.length})`}
                                    onClick={() => selectActorsByType(type)}
                                />
                                <div className="flex flex-nowrap gap-2 pt-2">
                                    {countProfessions(typedActors).map(
                                        ([professionType, count]) => (
                                            <Button
                                                key={professionType}
                                                icon={
                                                    professionType ===
                                                        ProfessionType.Woodcutter && (
                                                        <span className="inline-flex text-game-gold">
                                                            <Axe
                                                                size={16}
                                                                aria-hidden="true"
                                                            />
                                                        </span>
                                                    )
                                                }
                                                label={`${professionType} (${count})`}
                                                onClick={() =>
                                                    selectActorsByProfession(
                                                        typedActors,
                                                        professionType,
                                                    )
                                                }
                                            />
                                        ),
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                ))}
            </div>
            <BuildControls
                key={selectedHumans.map((actor) => actor.id).join(',')}
                humans={selectedHumans}
                player={humanPlayer}
                showPicker={false}
                setShowPicker={setShowGroupBuildPicker}
            />
        </div>
    )

    function selectActorsByProfession(actors: Actor[], professionType: string): void {
        return humanPlayer.selectActors(
            actors
                .filter(isHumanActor)
                .filter((actor) =>
                    professionType === noProfession
                        ? !actor.profession
                        : actor.profession?.type === professionType,
                ),
        )
    }

    function countProfessions(humanActors: Actor[]) {
        const count = humanActors.filter(isHumanActor).reduce(
            (acc, humanActor) => {
                const prof = humanActor.profession?.type || noProfession
                acc[prof] = (acc[prof] || 0) + 1
                return acc
            },
            {} as { [profession: string]: number },
        )

        return Object.entries(count)
    }

    function selectActorsByType(type: ActorType) {
        humanPlayer.selectActors(selectedActors.filter((actor) => actor.type === type))
    }
}

const buildSections = Object.entries(actorTypesByCategory)
    .map(([label, types]) => ({ label, options: types.filter(isConstructionType) }))
    .filter(({ options }) => options.length > 0)

function buildingName(type: ConstructionType) {
    if (type === ActorType.StoneWall) return 'Stone Wall'
    if (type === ActorType.StoneTower) return 'Stone Tower'
    if (type === ActorType.LargeStoneTower) return 'Large Stone Tower'
    if (type === ActorType.StoneGate) return 'Stone Gate'
    if (type === ActorType.TimberGate) return 'Timber Gate'
    if (type === ActorType.Gallery) return 'Timber Gallery'
    if (type === ActorType.StoneGallery) return 'Stone Gallery'
    if (type === ActorType.GalleryStairs) return 'Timber Stairs'
    if (type === ActorType.TimberSpiralStairs) return 'Timber Spiral Stairs'
    if (type === ActorType.StoneGalleryStairs) return 'Stone Stairs'
    if (type === ActorType.WoodCamp) return 'Wood Camp'
    if (type === ActorType.StoneMine) return 'Stone Mine'
    if (type === ActorType.VegetableGarden) return 'Vegetable Garden'
    return type
}

function heroClassLabel(heroClass?: string) {
    const labels: Record<string, string> = {
        fighter: 'Воин',
        rogue: 'Разбойник',
        wizard: 'Маг',
        cleric: 'Жрец',
        ranger: 'Следопыт',
    }
    return heroClass ? labels[heroClass] ?? heroClass : 'Герой'
}

const HeroDetails = ({ hero }: { hero: HeroActor }) => {
    const equipment = useSyncExternalStore(
        useCallback(
            (refresh: () => void) =>
                hero.game.emitter.on('equipmentChanged', ({ data }) => {
                    if (data === hero) refresh()
                }),
            [hero],
        ),
        () =>
            (['Hands', 'Armor'] as const)
                .flatMap((slot) => {
                    const id = hero.getEquippedItem(slot)
                    return id ? [items[id].name] : []
                })
                .join(' · ') || 'Нет экипировки',
    )
    const stats = hero.attributes

    return (
        <div className="flex flex-col gap-1">
            <span className="text-game-gold">Класс: {heroClassLabel(hero.adventurerClass)}</span>
            <span>Сила: {stats.strength} · Ловкость: {stats.agility}</span>
            <span>Интеллект: {stats.intelligence} · Выносливость: {stats.vitality}</span>
            <span>Экипировка: {equipment}</span>
        </div>
    )
}

const HumanDetails = ({ human, player }: { human: HumanActor; player: HumanPlayer }) => {
    const subscribeProfession = useCallback(
        (refresh: () => void) => human.game.emitter.on('professionChanged', refresh),
        [human],
    )
    const profession = useSyncExternalStore(subscribeProfession, () => human.profession)
    return (
        <>
            <span className="inline-flex items-center gap-2">
                {profession?.type === ProfessionType.Woodcutter && (
                    <span className="inline-flex text-game-gold">
                        <Axe size={16} aria-hidden="true" />
                    </span>
                )}
                {profession?.type || noProfession}
            </span>
        </>
    )
}

const GateControls = ({ gate }: { gate: GateActor }) => {
    const [open, setOpen] = useState(gate.open)
    const [occupied, setOccupied] = useState(false)
    const action = open ? 'Close gate' : 'Open gate'
    const Icon = open ? DoorClosed : DoorOpen
    return (
        <div className="pointer-events-auto ml-auto flex flex-col items-end gap-1">
            <Button
                className="size-16 min-w-16 shrink-0 rounded-full p-0 text-[0px]"
                aria-label={action}
                label=""
                icon={<Icon size={30} aria-hidden="true" />}
                onClick={() => {
                    const changed = gate.setOpen(!gate.open)
                    setOpen(gate.open)
                    setOccupied(!changed)
                }}
            />
            {occupied && <span role="status">Clear the gateway to close it.</span>}
        </div>
    )
}

const BuildControls = ({
    humans,
    player,
    showPicker,
    setShowPicker,
}: {
    humans: HumanActor[]
    player: HumanPlayer
    showPicker: boolean
    setShowPicker: (show: boolean) => void
}) => {
    if (!humans.length) return null
    return (
        <div
            className={`pointer-events-auto ml-auto flex flex-wrap gap-2 ${showPicker ? 'w-full items-end justify-end' : 'items-center'}`}
        >
            {showPicker ? (
                <div className="flex w-full flex-col items-end gap-2">
                    <Button
                        className="size-11 min-w-11 rounded-full p-0"
                        aria-label="Close build picker"
                        label=""
                        icon={<X size={24} aria-hidden="true" />}
                        onClick={() => setShowPicker(false)}
                    />
                    {buildSections.map(({ label, options }) => (
                        <div key={label} className="flex w-full flex-col gap-2">
                            <h3 className="m-0 text-sm font-semibold text-game-gold">
                                {label}
                            </h3>
                            <div className="game-build-grid">
                                {options.map((type) => (
                                    <Button
                                        key={type}
                                        className="grid aspect-square min-h-0 min-w-0 box-border grid-cols-1 grid-rows-[minmax(0,1fr)_2.5em] justify-items-center gap-1 p-1 text-center text-xs leading-tight [&>span]:max-h-full"
                                        icon={<ActorThumbnail type={type} />}
                                        label={buildingName(type)}
                                        onClick={() => {
                                            player.selectBuilding(type, humans)
                                            setShowPicker(false)
                                        }}
                                    />
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <Button
                    className="size-16 min-w-16 shrink-0 rounded-full p-0 text-[0px]"
                    aria-label="Build"
                    icon={<Hammer size={30} aria-hidden="true" />}
                    label=""
                    onClick={() => setShowPicker(true)}
                />
            )}
        </div>
    )
}

const SiteProgress = ({ site }: { site: ConstructionSiteActor }) => {
    const subscribe = useCallback(
        (refresh: () => void) => site.game.emitter.on('constructionProgress', refresh),
        [site],
    )
    const wood = useSyncExternalStore(subscribe, () => site.deliveredWood)
    return (
        <span>
            Wood{' '}
            <strong className="font-bold text-game-gold tabular-nums">
                {wood} / {constructionCosts[site.buildingType]}
            </strong>
        </span>
    )
}

const equipmentSlots: EquipmentSlot[] = ['Hands', 'Armor']

const EquippedSlots = ({ actor }: { actor: HumanActor }) => {
    const subscribe = useCallback(
        (refresh: () => void) =>
            actor.game.emitter.on('equipmentChanged', ({ data }) => {
                if (data === actor) refresh()
            }),
        [actor],
    )
    const description = useSyncExternalStore(subscribe, () =>
        equipmentSlots
            .flatMap((slot) => {
                const id = actor.getEquippedItem(slot)
                return id ? [`${slot}: ${items[id].name}`] : []
            })
            .join(' · '),
    )
    return description ? <span>{description}</span> : null
}

const CampStock = ({ camp }: { camp: WoodStorageBuilding }) => {
    const subscribe = useCallback(
        (refresh: () => void) => camp.game.emitter.on('woodStockChanged', refresh),
        [camp],
    )
    const woodStock = useSyncExternalStore(subscribe, () => camp.woodStock)
    return (
        <span>
            Wood stock:{' '}
            <strong className="font-bold text-game-gold tabular-nums">
                {woodStock} / {camp.woodCapacity}
            </strong>
        </span>
    )
}

const HutStock = ({ hut }: { hut: HunterHutActor | GuildhallActor }) => {
    const subscribe = useCallback(
        (refresh: () => void) => hut.game.emitter.on('meatStockChanged', refresh),
        [hut],
    )
    const stock = useSyncExternalStore(subscribe, () => hut.meatStock)
    return (
        <span>
            Meat stock:{' '}
            <strong className="font-bold text-game-gold tabular-nums">
                {stock} / {hut.meatCapacity}
            </strong>
        </span>
    )
}

const mineStatusLabels: Record<ReturnType<StoneMineActor['getStatus']>, string> = {
    working: 'Работает',
    waiting: 'Ожидает шахтёра',
    depleted: 'Месторождение истощено',
}

const StoneMineDetails = ({ mine }: { mine: StoneMineActor }) => {
    const subscribe = useCallback(
        (refresh: () => void) =>
            mine.game.emitter.on(
                ['stoneStockChanged', 'professionChanged', 'actorAdded', 'actorRemoved'],
                refresh,
            ),
        [mine],
    )
    const stoneStock = useSyncExternalStore(subscribe, () => mine.stoneStock)
    const status = useSyncExternalStore(subscribe, () => mine.getStatus())
    return (
        <>
            <span>
                Stone stock:{' '}
                <strong className="font-bold text-game-gold tabular-nums">
                    {stoneStock} / {mine.stoneCapacity}
                </strong>
            </span>
            <span>
                <strong className="font-semibold text-game-gold">
                    {mineStatusLabels[status]}
                </strong>
            </span>
        </>
    )
}

const GuildhallFoodStock = ({ hall }: { hall: GuildhallActor }) => {
    const subscribe = useCallback(
        (refresh: () => void) =>
            hall.game.emitter.on(['vegetableStockChanged', 'goldStockChanged'], refresh),
        [hall],
    )
    const vegetables = useSyncExternalStore(subscribe, () => hall.vegetableStock)
    const gold = useSyncExternalStore(subscribe, () => hall.goldStock)
    return (
        <>
            <span>
                Vegetable stock:{' '}
                <strong className="font-bold text-game-gold tabular-nums">
                    {vegetables} / {hall.vegetableCapacity}
                </strong>
            </span>
            <span>
                Gold:{' '}
                <strong className="font-bold text-game-gold tabular-nums">{gold}</strong>
            </span>
        </>
    )
}

const gardenStatusLabels: Record<
    ReturnType<VegetableGardenActor['getStatus']>,
    string
> = {
    growing: 'Растёт',
    ready: 'Урожай готов',
    waiting: 'Ожидает фермера',
}

const VegetableGardenDetails = ({ garden }: { garden: VegetableGardenActor }) => {
    const subscribe = useCallback(
        (refresh: () => void) =>
            garden.game.emitter.on(
                ['gardenChanged', 'professionChanged', 'actorAdded', 'actorRemoved'],
                refresh,
            ),
        [garden],
    )
    const ready = useSyncExternalStore(subscribe, () => garden.readyVegetables)
    const status = useSyncExternalStore(subscribe, () => garden.getStatus())
    const progress = useSyncExternalStore(subscribe, () =>
        Math.round(garden.getCycleProgress() * 100),
    )
    return (
        <>
            <span>
                Vegetables:{' '}
                <strong className="font-bold text-game-gold tabular-nums">{ready}</strong>{' '}
                · {progress}%
            </span>
            <span>
                <strong className="font-semibold text-game-gold">
                    {gardenStatusLabels[status]}
                </strong>
            </span>
        </>
    )
}

interface QuestTaskView {
    id: string
    status: string
    title: string
    objective: string
    forestSector: string
    groupSize: number
    skeletonsRemaining: number
    durationGameMs: number
    elapsedGameMs: number
    retryCooldownRealMs: number
    result: string
    heroes: { name: string; level: number }[]
    successfulQuests: number
    missingHeroes?: number
}

const QuestBoard = ({ hall }: { hall: GuildhallActor }) => {
    const subscribe = useCallback(
        (refresh: () => void) => hall.game.emitter.on('questChanged', refresh),
        [hall],
    )

    const snapshot = useSyncExternalStore(subscribe, () => {
        const quest = hall.game.questState
        if (!quest) return ''
        return JSON.stringify({
            id: quest.id,
            status: quest.status,
            title: quest.title,
            objective: quest.objective,
            forestSector: quest.forestSector,
            groupSize: quest.groupSize,
            skeletonsRemaining: quest.skeletonsRemaining,
            durationGameMs: quest.durationGameMs,
            elapsedGameMs: quest.elapsedGameMs,
            retryCooldownRealMs: quest.retryCooldownRealMs,
            result: quest.result,
            heroes: quest.heroes ?? [],
            successfulQuests: quest.successfulQuests ?? 0,
            missingHeroes: quest.missingHeroes ?? 0,
            availableQuests: quest.availableQuests ?? [],
        })
    })

    if (!snapshot) return null

    const activeQuest = JSON.parse(snapshot) as QuestTaskView & {
        availableQuests: QuestTaskView[]
    }
    const tasks = [
        { ...activeQuest, isActive: true },
        ...activeQuest.availableQuests.map((task) => ({
            ...task,
            isActive: false,
        })),
    ].slice(0, MAX_QUESTS)

    const remainingGameMinutes = Math.ceil(
        Math.max(
            0,
            Number(activeQuest.durationGameMs) - Number(activeQuest.elapsedGameMs),
        ) / 2000,
    )
    const remainingHours = Math.floor(remainingGameMinutes / 60)
    const remainingMinutes = remainingGameMinutes % 60

    const statusLabels: Record<string, string> = {
        available: 'Ожидает героев',
        'in-progress': 'Группа выполняет задание',
        completed: 'Задание выполнено',
        failed: 'Задание провалено',
        'group-dead': 'Группа погибла',
        'partial-death': 'Частичная гибель отряда',
        retreated: 'Группа отступила',
    }

    return (
        <div className="mt-2 flex w-full flex-col gap-1 border-t border-game-gold/30 pt-2">
            <strong className="text-game-gold">Доска заданий</strong>
            {tasks.map((task, taskIndex) => (
                <div
                    key={`${task.id}:${taskIndex}`}
                    className="flex w-full flex-col gap-1 border-b border-game-gold/20 pb-1 last:border-b-0"
                >
                    <span className="font-semibold">{task.title}</span>
                    <span>{task.objective}</span>
                    <span>Место: {task.forestSector}</span>
                    {task.isActive ? (
                        <>
                            <span>Группа: {task.groupSize} героев</span>
                            {(task.status === 'partial-death' ||
                                (task.missingHeroes ?? 0) > 0) && (
                                <>
                                    <span>
                                        В строю: {(task.heroes ?? []).length} /{' '}
                                        {task.groupSize}
                                    </span>
                                    <span>
                                        Не хватает героев:{' '}
                                        {task.missingHeroes ??
                                            Math.max(
                                                0,
                                                task.groupSize -
                                                    (task.heroes ?? []).length,
                                            )}
                                    </span>
                                </>
                            )}
                            <span>
                                Успешных походов: {task.successfulQuests}
                            </span>
                            <div className="flex flex-wrap gap-x-3">
                                <span className="text-game-gold">
                                    Уровни героев:
                                </span>
                                {(task.heroes ?? []).map((hero, index) => (
                                    <span key={`${hero.name}:${index}`}>
                                        {hero.name} — уровень {hero.level}
                                    </span>
                                ))}
                            </div>
                            {task.status === 'in-progress' && (
                                <>
                                    <span>
                                        Осталось скелетов:{' '}
                                        {task.skeletonsRemaining}
                                    </span>
                                    <span>
                                        Осталось игрового времени:{' '}
                                        {remainingHours} ч. {remainingMinutes} мин.
                                    </span>
                                </>
                            )}
                            {task.status === 'group-dead' && (
                                <span>
                                    До прибытия новой группы:{' '}
                                    {Math.ceil(
                                        Number(task.retryCooldownRealMs) / 1000,
                                    )}{' '}
                                    сек.
                                </span>
                            )}
                            {task.status === 'partial-death' && (
                                <span>
                                    До прибытия пополнения:{' '}
                                    {Math.ceil(
                                        Math.max(
                                            0,
                                            Number(task.retryCooldownRealMs),
                                        ) / 1000,
                                    )}{' '}
                                    сек.
                                </span>
                            )}
                            <strong>
                                {statusLabels[task.status] ??
                                    task.status ??
                                    'Неизвестный статус'}
                            </strong>
                            {task.result && <span>{task.result}</span>}
                        </>
                    ) : (
                        <strong>
                            {statusLabels[task.status] ?? 'Ожидает героев'}
                        </strong>
                    )}
                </div>
            ))}
        </div>
    )
}
