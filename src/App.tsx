import type { HumanActor } from '+game/actors/units/human/HumanActor'
import { FloraSpawner } from '+game/actors/flora/FloraSpawner'
import { FishingHutActor } from '+game/actors/buildings/fishingHut/FishingHutActor'
import { hasWoodStorage, isGuildhallActor, isHunterHutActor, isHumanActor } from '+game/actors/helpers'
import { Game, type GameJSON } from '+game/Game'
import { HeroActor } from '+game/actors/units/human/HeroActor'
import { SettlementAI } from '+game/ai/SettlementAI'
import { RandomEventManager } from '+game/events/RandomEventManager'
import { QuestManager } from '+game/quests/QuestManager'
import { HumanPlayer } from '+game/player/HumanPlayer'
import type { ControlHints } from '+game/player/interaction/ControlHints'
import { InteractionsManager } from '+game/player/interaction/InteractionsManager'
import { NaturePlayer } from '+game/player/NaturePlayer'
import { PlayerType } from '+game/player/types'
import '+game/professions/machines/woodcutterMachine'
import { Renderer } from '+game/Renderer'
import { ActorType } from '+game/types'
import { generateWorld } from '+game/world/generateWorld'
import { random } from '+helpers/random'
import { Button } from '+ui/components/base/Button'
import { WoodIcon } from '+ui/components/icons/WoodIcon'
import { t } from '+ui/i18n'
import { Tab } from '+ui/components/tabs/Tab'
import { Tabs } from '+ui/components/tabs/Tabs'
import { useLocalStorage } from '+ui/hooks/useLocalStorage'
import { ConfigForm } from '+ui/modules/config/ConfigForm'
import { GameClock } from '+ui/modules/config/GameClock'
import { EventPanel } from '+ui/modules/events/EventPanel'
import { ExpeditionJournal } from '+ui/modules/quests/ExpeditionJournal'
import { SelectedList } from '+ui/modules/selected/SelectedList'
import { SpawnList } from '+ui/modules/spawn/SpawnList'
import { TerrainEditor } from '+ui/modules/terrain/TerrainEditor'
import { TerrainSeed } from '+ui/modules/terrain/TerrainSeed'

import {
    Beef,
    ChevronRight,
    Coins,
    Cog,
    FilePlus,
    Fish,
    Heart,
    FolderOpen,
    Gamepad2,
    Mountain,
    Save,
    Settings,
    Sprout,
    Users,
} from 'lucide-react'
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react'

const gameRootEl = document.getElementById('game-root') as HTMLElement

function App() {
    const [selectedBuilding, setSelectedBuilding] = useState<ActorType>()
    const [, setControlHints] = useState<ControlHints>()
    const [renderer, setRenderer] = useState<Renderer>()
    const [rendererFailed, setRendererFailed] = useState(false)
    const [started, setStarted] = useState(false)
    const [rightMenuOpen, setRightMenuOpen] = useState(false)
    const [mode, setMode] = useState<'showcase' | 'play'>('play')
    const isShowcase = mode === 'showcase'
    const [gameMenuOpen, setGameMenuOpen] = useState(false)
    const [randomEventMessage, setRandomEventMessage] = useState<string>()
    const interactionsRef = useRef<InteractionsManager | undefined>(undefined)
    const randomEventsRef = useRef<RandomEventManager | undefined>(undefined)

    const [forceReloadCount, setForceReloadCount] = useState(0)
    const forceReload = () => setForceReloadCount((v) => v + 1)

    const [savedJson, setSavedJson] = useLocalStorage<GameJSON>(
        'saved-game2',
        undefined,
        true,
    )
    const [toLoadJSON, setToLoadJSON] = useState<GameJSON | undefined>()
    const [newGameSeed, setNewGameSeed] = useState<number>()

    const newGame = () => {
        setNewGameSeed(isShowcase ? game.world.seed : undefined)
        setToLoadJSON(undefined)
        setMode('play')
        setGameMenuOpen(false)
        setRightMenuOpen(false)
        forceReload()
    }

    const loadGame = (save: GameJSON) => {
        setToLoadJSON(save)
        setMode('play')
        setGameMenuOpen(false)
        setRightMenuOpen(false)
        forceReload()
    }

    const { game, humanPlayer } = useMemo(() => {
        if (toLoadJSON) {
            const game = Game.fromJSON(toLoadJSON)

            const humanPlayer = game.players.find(
                (player) => player.type === PlayerType.Human,
            ) as HumanPlayer

            return { game, humanPlayer }
        }

        const seedParam = new URLSearchParams(window.location.search).get('seed')?.trim()
        const requestedSeed = seedParam ? Number(seedParam) : NaN
        const seed =
            newGameSeed ??
            (Number.isSafeInteger(requestedSeed)
                ? requestedSeed
                : Math.floor(random(0, 2 ** 32)))
        const world = generateWorld(seed)
        const humanPlayer = new HumanPlayer()
        const naturePlayer = new NaturePlayer()
        const game = new Game(world, [humanPlayer, naturePlayer])

        const floraSpawner = new FloraSpawner(game, naturePlayer, seed)
        floraSpawner.bulkSpawnPlants()
        game.wildlife?.seed(seed)


        return { game, humanPlayer }
    }, [toLoadJSON, forceReloadCount, isShowcase, newGameSeed])

    useEffect(() => {
        const renderer = new Renderer(game, humanPlayer, gameRootEl)
        const gameWindow = window as Window & { game?: Game }
        let cancelled = false
        let interactions: InteractionsManager | undefined
        const settlementAI = isShowcase ? undefined : new SettlementAI(game, humanPlayer)
        const questManager = isShowcase ? undefined : new QuestManager(game)
        const randomEvents = isShowcase || !settlementAI ? undefined : new RandomEventManager(game, humanPlayer, settlementAI)
        randomEventsRef.current = randomEvents
        setRenderer(undefined)
        setRendererFailed(false)
        setStarted(false)
        setSelectedBuilding(humanPlayer.selectedBuilding)

        const started = () => setStarted(true)
        const stopped = () => setStarted(false)

        game.emitter.on('started', started)
        game.emitter.on('stopped', stopped)

        const selectBuilding = ({ data }: { data: ActorType }) =>
            setSelectedBuilding(data)
        const unselectBuilding = () => setSelectedBuilding(undefined)

        humanPlayer.emitter.on('selectBuilding', selectBuilding)
        humanPlayer.emitter.on('unselectBuilding', unselectBuilding)

        void renderer
            .init(isShowcase, true)
            .then(() => {
                if (cancelled) return
                if (!isShowcase) {
                    interactions = new InteractionsManager(
                        game,
                        renderer,
                        humanPlayer,
                        setControlHints,
                    )
                    interactions.setMenuOpen(true)
                    interactions.init()
                    interactionsRef.current = interactions
                }
                game.start()
                gameWindow.game = game
                setRenderer(renderer)
            })
            .catch((error: unknown) => {
                if (cancelled) return
                renderer.destroy()
                setRendererFailed(true)
                console.error('Unable to initialize the game renderer', error)
            })

        return () => {
            cancelled = true
            interactionsRef.current = undefined
            if (randomEventsRef.current === randomEvents) randomEventsRef.current = undefined
            randomEvents?.destroy()
            questManager?.destroy()
            settlementAI?.destroy()
            if (gameWindow.game === game) delete gameWindow.game
            game.emitter.off('started', started)
            game.emitter.off('stopped', stopped)
            humanPlayer.emitter.off('selectBuilding', selectBuilding)
            humanPlayer.emitter.off('unselectBuilding', unselectBuilding)
            game.stop()
            interactions?.destroy()
            renderer.destroy()
        }
    }, [game, humanPlayer, isShowcase])

    useEffect(() => {
        let timeout: ReturnType<typeof setTimeout> | undefined
        const onRandomEvent = ({ data }: { data: string }) => {
            setRandomEventMessage(data)
            if (timeout) clearTimeout(timeout)
            timeout = setTimeout(() => setRandomEventMessage(undefined), 9000)
        }
        game.emitter.on('randomEvent', onRandomEvent)
        return () => {
            game.emitter.off('randomEvent', onRandomEvent)
            if (timeout) clearTimeout(timeout)
        }
    }, [game])

    useEffect(() => {
        interactionsRef.current?.setMenuOpen(isShowcase || gameMenuOpen)
    }, [gameMenuOpen, game, isShowcase, renderer])

    useEffect(() => {
        if (isShowcase) return
        const toggleMenu = () => setGameMenuOpen((open) => !open)
        window.addEventListener('game-menu-toggle', toggleMenu)
        return () => window.removeEventListener('game-menu-toggle', toggleMenu)
    }, [isShowcase])

    return (
        <>
            {rendererFailed && (
                <div
                    role="alert"
                    className="fixed bottom-4 left-4 z-30 rounded-lg bg-black/80 p-3 text-white"
                >
                    Не удалось запустить игровой рендерер.
                </div>
            )}
            {!isShowcase && randomEventMessage && (
                <div role="status" className="pointer-events-none fixed top-5 left-1/2 z-40 w-[min(560px,calc(100vw-32px))] -translate-x-1/2 rounded-xl border border-game-gold/60 bg-[rgba(24,23,18,0.94)] px-5 py-3 text-center text-sm text-white shadow-xl">
                    {randomEventMessage}
                </div>
            )}
            {!isShowcase && (
                <SettlementStatus
                    game={game}
                    humanPlayer={humanPlayer}
                    onOpenMenu={() => setGameMenuOpen(true)}
                />
            )}
            {!isShowcase && (
                <ExpeditionJournal game={game} />
            )}
            {!isShowcase && !gameMenuOpen && (
                <EventPanel
                    game={game}
                    onTriggerEvent={(eventId) => randomEventsRef.current?.triggerForTesting(eventId)}
                    onTriggerBirds={() => {
                        if (renderer?.game === game) renderer.triggerBirdFlockForTesting()
                    }}
                    onNewGame={newGame}
                    onFreeCamera={(free) => {
                        if (renderer?.game === game) renderer.setFreeCamera(free)
                    }}
                />
            )}
            {!isShowcase && !gameMenuOpen && (
                <div className="game-selection-hud">
                    <SelectedList
                        humanPlayer={humanPlayer}
                        renderer={renderer?.game === game ? renderer : undefined}
                    />
                </div>
            )}
            {(isShowcase || gameMenuOpen) && (
                <div
                    className={`fixed inset-0 z-20 flex items-center ${
                        isShowcase
                            ? 'justify-start bg-[linear-gradient(90deg,rgba(5,7,5,0.46),transparent_65%)] p-[clamp(16px,5vw,80px)] max-[700px]:items-end max-[700px]:justify-center'
                            : 'justify-center bg-[rgba(5,7,5,0.62)] p-6 backdrop-blur-[5px]'
                    }`}
                >
                    <div className="w-[min(440px,100%)] rounded-2xl border border-solid border-game-gold/60 bg-[rgba(24,23,18,0.94)] px-9 py-10 text-center shadow-[0_18px_60px_rgba(0,0,0,0.55)]">
                        <h1 className="m-0 mb-8 text-[32px] tracking-[0.16em] text-game-gold">
                            MEDIEVAL
                        </h1>
                        <div className="flex flex-col items-stretch gap-3 [&_button]:min-h-11 [&_button]:text-base">
                            {!isShowcase && (
                                <Button
                                    className="px-2.5"
                                    label="Продолжить"
                                    onClick={() => setGameMenuOpen(false)}
                                />
                            )}
                            <Button
                                className="px-2.5"
                                label="Новая игра"
                                icon={<FilePlus size={16} aria-hidden="true" />}
                                onClick={newGame}
                            />
                            {!isShowcase && (
                                <Button
                                    className="px-2.5"
                                    label="Сохранить"
                                    icon={<Save size={16} aria-hidden="true" />}
                                    onClick={() => {
                                        setSavedJson(game.toJSON())
                                        setGameMenuOpen(false)
                                    }}
                                />
                            )}
                            {savedJson && (
                                <Button
                                    className="px-2.5"
                                    label="Загрузить"
                                    icon={<FolderOpen size={16} aria-hidden="true" />}
                                    onClick={() => loadGame(savedJson)}
                                />
                            )}
                        </div>
                    </div>
                </div>
            )}
            {!isShowcase && (
                <div
                    className={`absolute inset-y-3 right-3 z-10 transition-[width] duration-[180ms] ease-[ease] max-[800px]:top-[84px] ${rightMenuOpen ? 'pointer-events-auto w-[min(90vw,280px)]' : 'pointer-events-none w-0'}`}
                >
                    <div className="absolute inset-0 overflow-hidden rounded-lg bg-black/50 backdrop-blur-[15px]">
                        {rightMenuOpen && (
                            <div className="flex h-full flex-col overflow-auto">
                                <Tabs>
                                    <Tab label="Игра" icon={Gamepad2}>
                                        <div className="flex flex-wrap items-center justify-center gap-2 p-4">
                                            <Button
                                                className="px-2.5"
                                                label="Save"
                                                icon={
                                                    <Save size={14} aria-hidden="true" />
                                                }
                                                onClick={() =>
                                                    setSavedJson(game.toJSON())
                                                }
                                            />
                                            {savedJson && (
                                                <Button
                                                    className="px-2.5"
                                                    label="Load"
                                                    icon={
                                                        <FolderOpen
                                                            size={14}
                                                            aria-hidden="true"
                                                        />
                                                    }
                                                    onClick={() => loadGame(savedJson)}
                                                />
                                            )}
                                            <Button
                                                className="px-2.5"
                                                label="New"
                                                icon={
                                                    <FilePlus
                                                        size={14}
                                                        aria-hidden="true"
                                                    />
                                                }
                                                onClick={newGame}
                                            />
                                        </div>
                                    </Tab>

                                    <Tab label="Создание объектов" icon={Users}>
                                        <SpawnList
                                            game={game}
                                            humanPlayer={humanPlayer}
                                        />
                                    </Tab>

                                    <Tab label="Настройки" icon={Settings}>
                                        <ConfigForm game={game} />
                                    </Tab>
                                    <Tab label="Рельеф" icon={Mountain}>
                                        <TerrainEditor
                                            interactions={
                                                renderer?.game === game
                                                    ? interactionsRef.current
                                                    : undefined
                                            }
                                        />
                                        <TerrainSeed
                                            key={game.world.seed}
                                            seed={game.world.seed}
                                        />
                                    </Tab>
                                </Tabs>
                                <div className="mt-auto flex items-center justify-center gap-2 border-0 border-t border-solid border-game-gold/60 bg-black/45 p-4 backdrop-blur-[15px]">
                                    <Button
                                        label={started ? 'Остановить' : 'Запустить'}
                                        onClick={() => {
                                            if (renderer?.game !== game) return
                                            if (started) game.stop()
                                            else game.start()
                                        }}
                                    />
                                    {!started && (
                                        <Button
                                            label="Шаг"
                                            onClick={() => game.tick()}
                                        />
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                    <Button
                        className="pointer-events-auto absolute top-1/2 -left-7 z-1 h-12 w-8 min-w-8 -translate-y-1/2 rounded-lg p-0 shadow-[0_2px_8px_rgba(0,0,0,0.3)]"
                        label=""
                        icon={
                            <ChevronRight
                                size={18}
                                style={{
                                    transform: rightMenuOpen
                                        ? 'rotate(0deg)'
                                        : 'rotate(180deg)',
                                    transition: 'transform 180ms ease',
                                }}
                            />
                        }
                        onClick={() => setRightMenuOpen((open) => !open)}
                    />
                </div>
            )}
        </>
    )
}

const SettlementStatus = ({
    game,
    humanPlayer,
    onOpenMenu,
}: {
    game: Game
    humanPlayer: HumanPlayer
    onOpenMenu: () => void
}) => {
    const subscribe = useCallback(
        (refresh: () => void) =>
            game.emitter.on(
                [
                    'actorAdded',
                    'actorRemoved',
                    'moraleChanged',
                    'started',
                    'woodStockChanged',
                    'stoneStockChanged',
                    'meatStockChanged',
                    'fishStockChanged',
                    'vegetableStockChanged',
                    'goldStockChanged',
                ],
                refresh,
            ),
        [game],
    )
    const speed = useSyncExternalStore(
        useCallback((refresh: () => void) => game.emitter.on('speedChanged', refresh), [game]),
        () => game.speedMultiplier,
    )
    const population = useSyncExternalStore(
        subscribe,
        // Residents and the witch living among them; adventurers are guests.
        () =>
            game.actors.filter(
                (actor) =>
                    !actor.isDead() &&
                    (actor.type === ActorType.Witch ||
                        (actor.type === ActorType.Human &&
                            actor.player === humanPlayer &&
                            !(actor as HumanActor).isAdventurer)),
            ).length,
    )

    const morale = useSyncExternalStore(
        subscribe,
        () => {
            const residents = game
                .findActorsByType(ActorType.Human)
                .filter(
                    (actor): actor is HumanActor =>
                        isHumanActor(actor) &&
                        actor.player === humanPlayer &&
                        !actor.isAdventurer &&
                        !actor.isDead(),
                )
            if (residents.length === 0) return 0
            return Math.round(
                residents.reduce((total, actor) => total + actor.morale, 0) /
                    residents.length,
            )
        },
    )

    const wood = useSyncExternalStore(subscribe, () =>
        game.actors.reduce((total, actor) => {
            if (hasWoodStorage(actor) && actor.player === humanPlayer) {
                return total + actor.woodStock
            }
            return total
        }, 0),
    )

    const stone = useSyncExternalStore(subscribe, () =>
        game.actors.reduce(
            (total, actor) =>
                total +
                (isGuildhallActor(actor) && actor.player === humanPlayer
                    ? actor.stoneStock
                    : 0),
            0,
        ),
    )

    const meat = useSyncExternalStore(subscribe, () =>
        game.actors.reduce(
            (total, actor) =>
                total +
                ((isHunterHutActor(actor) || isGuildhallActor(actor)) &&
                actor.player === humanPlayer
                    ? actor.meatStock
                    : 0),
            0,
        ),
    )

    const fish = useSyncExternalStore(subscribe, () =>
        game.actors.reduce(
            (total, actor) =>
                total +
                (actor instanceof FishingHutActor && actor.player === humanPlayer
                    ? actor.fishStock
                    : 0),
            0,
        ),
    )

    const vegetables = useSyncExternalStore(subscribe, () =>
        game.actors.reduce(
            (total, actor) =>
                total +
                (isGuildhallActor(actor) && actor.player === humanPlayer
                    ? actor.vegetableStock
                    : 0),
            0,
        ),
    )

    const gold = useSyncExternalStore(subscribe, () =>
        game.actors.reduce(
            (total, actor) =>
                total +
                (isGuildhallActor(actor) && actor.player === humanPlayer
                    ? actor.goldStock
                    : 0),
            0,
        ),
    )

    return (
        <div className="pointer-events-auto fixed top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-4 rounded-lg bg-black/50 px-4 py-2 whitespace-nowrap backdrop-blur-[15px] max-[540px]:gap-2 max-[540px]:px-2">
            <GameClock game={game} />
            <span className="inline-flex items-center gap-1" aria-label="Скорость игры">
                {[1, 5, 10, 50].map((value) => (
                    <Button
                        key={value}
                        className={`min-w-0 px-2 py-1 text-xs ${speed === value ? 'ring-1 ring-game-gold' : ''}`}
                        label={`×${value}`}
                        onClick={() => game.setSpeedMultiplier(value)}
                    />
                ))}
            </span>
            <span aria-hidden="true" className="h-4 w-px shrink-0 bg-game-gold/60" />
            <span className="inline-flex items-center gap-2">
                <span className="inline-flex text-game-gold">
                    <Users size={16} aria-hidden="true" />
                </span>
                <span className="max-[540px]:sr-only">Население:</span>
                <strong className="font-semibold text-game-gold">{population}</strong>
            </span>
            <span
                className="inline-flex items-center gap-2"
                title="Средняя мораль всех живых жителей поселения"
                aria-label={`Довольство населения: ${morale}%`}
            >
                <span className="inline-flex text-game-gold">
                    <Heart size={16} aria-hidden="true" />
                </span>
                <span className="max-[540px]:sr-only">Довольство:</span>
                <strong
                    className={`font-semibold ${
                        morale >= 70
                            ? 'text-green-400'
                            : morale >= 40
                              ? 'text-yellow-400'
                              : 'text-red-400'
                    }`}
                >
                    {morale}%
                </strong>
            </span>
            <span className="inline-flex items-center gap-2">
                <span className="inline-flex text-game-gold">
                    <WoodIcon />
                </span>
                <span className="max-[540px]:sr-only">Древесина:</span>
                <strong
                    className="cursor-pointer font-semibold text-game-gold"
                    title="Нажми, чтобы добавить 50 древесины"
                    onClick={() => {
                        const a = game.actors.filter(hasWoodStorage).find(
                            actor => actor.player === humanPlayer
                        )
                        if (a) {
                            a.woodStock += 50
                            game.emitter.emit('woodStockChanged', a)
                        }
                    }}
                >{wood}</strong>
            </span>
            <span className="inline-flex items-center gap-2">
                <span className="inline-flex text-game-gold">
                    <Mountain size={16} aria-hidden="true" />
                </span>
                <span className="max-[540px]:sr-only">Камень:</span>
                <strong
                    className="cursor-pointer font-semibold text-game-gold"
                    title="Нажми, чтобы добавить 50 камня"
                    onClick={() => {
                        const hall = game.actors.find(
                            (actor) => isGuildhallActor(actor) && actor.player === humanPlayer,
                        )
                        if (hall && isGuildhallActor(hall)) {
                            hall.stoneStock += 50
                            game.emitter.emit('stoneStockChanged', hall)
                        }
                    }}
                >{stone}</strong>
            </span>
            <span className="inline-flex items-center gap-2">
                <span className="inline-flex text-game-gold">
                    <Beef size={16} aria-hidden="true" />
                </span>
                <span className="max-[540px]:sr-only">Мясо:</span>
                <strong
                    className="cursor-pointer font-semibold text-game-gold"
                    title="Нажми, чтобы добавить 50 мяса"
                    onClick={() => {
                        const a =
                            game.actors.find(actor => isHunterHutActor(actor) && actor.player === humanPlayer) ??
                            game.actors.find(actor => isGuildhallActor(actor) && actor.player === humanPlayer)
                        if (a && isHunterHutActor(a)) {
                            a.meatStock += 50
                            game.emitter.emit('meatStockChanged', a)
                        } else if (a && isGuildhallActor(a)) {
                            a.meatStock += 50
                            game.emitter.emit('meatStockChanged', a)
                        }
                    }}
                >{meat}</strong>
            </span>
            <span className="inline-flex items-center gap-2">
                <span className="inline-flex text-game-gold">
                    <Fish size={16} aria-hidden="true" />
                </span>
                <span className="max-[540px]:sr-only">Рыба:</span>
                <strong
                    className="cursor-pointer font-semibold text-game-gold"
                    title="Нажми, чтобы добавить 50 рыбы"
                    onClick={() => {
                        const a = game.actors.find(
                            (actor): actor is FishingHutActor =>
                                actor instanceof FishingHutActor && actor.player === humanPlayer
                        )
                        if (a) {
                            a.fishStock += 50
                            game.emitter.emit('fishStockChanged', a)
                        }
                    }}
                >{fish}</strong>
            </span>
            <span className="inline-flex items-center gap-2">
                <span className="inline-flex text-game-gold">
                    <Sprout size={16} aria-hidden="true" />
                </span>
                <span className="max-[540px]:sr-only">Овощи:</span>
                <strong
                    className="cursor-pointer font-semibold text-game-gold"
                    title="Нажми, чтобы добавить 50 овощей"
                    onClick={() => {
                        const hall = game.actors.find(
                            (actor) => isGuildhallActor(actor) && actor.player === humanPlayer,
                        )
                        if (hall && isGuildhallActor(hall)) {
                            hall.vegetableStock += 50
                            game.emitter.emit('vegetableStockChanged', hall)
                        }
                    }}
                >{vegetables}</strong>
            </span>
            <span className="inline-flex items-center gap-2">
                <span className="inline-flex text-game-gold">
                    <Coins size={16} aria-hidden="true" />
                </span>
                <span className="max-[540px]:sr-only">Золото:</span>
                <strong
                    className="cursor-pointer font-semibold text-game-gold"
                    title="Нажми, чтобы добавить 50 золота"
                    onClick={() => {
                        const hall = game.actors.find(
                            (actor) => isGuildhallActor(actor) && actor.player === humanPlayer,
                        )
                        if (hall && isGuildhallActor(hall)) {
                            hall.goldStock += 50
                            game.emitter.emit('goldStockChanged', hall)
                        }
                    }}
                >{gold}</strong>
            </span>
            <Button
                className="pointer-events-auto ml-1 rounded-full p-1.5"
                label=""
                icon={<Cog size={16} aria-hidden="true" />}
                onClick={onOpenMenu}
            />
        </div>
    )
}

export default App
