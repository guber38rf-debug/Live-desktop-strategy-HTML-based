import type { Game } from '+game/Game'
import type { QuestState } from '+game/quests/QuestTypes'
import type { RandomEventTestId } from '+game/events/RandomEventManager'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

type RandomEventKind = 'missing' | 'thief' | 'witch' | 'instant'
type RandomEventEntry = {
    id: number
    kind: RandomEventKind
    text: string
    status: 'active' | 'completed'
}

const getEventKind = (message: string): RandomEventKind => {
    if (message.startsWith('Пропал житель ') || message.includes('отряд из пяти героев')) return 'missing'
    if (message.startsWith('Пять героев вернулись') || message.startsWith('Герои нашли ')) return 'missing'
    if (message.startsWith('Стража поймала вора') || message.startsWith('Вор казнён')) return 'thief'
    if (message.startsWith('Жители раскрыли попытку убийства') || message.startsWith('Ведьма сожжена')) return 'witch'
    return 'instant'
}

const isEventStart = (message: string) =>
    message.startsWith('Пропал житель ') ||
    message.startsWith('Стража поймала вора') ||
    message.startsWith('Жители раскрыли попытку убийства')

const isEventFinish = (message: string) =>
    message.startsWith('Пять героев вернулись') ||
    message.startsWith('Герои нашли ') ||
    message.startsWith('Вор казнён') ||
    message.startsWith('Ведьма сожжена')

const formatGameTime = (milliseconds: number) => {
    const totalSeconds = Math.ceil(Math.max(0, milliseconds) / 1000)
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60

    return [hours, minutes, seconds]
        .map((value) => String(value).padStart(2, '0'))
        .join(':')
}

const getStatus = (quest: QuestState) => {
    if (quest.status === 'group-dead') return 'Группа погибла'
    if (quest.status === 'partial-death') return 'Отряд ждёт пополнения'
    if (quest.status === 'completed') return 'Выполнено'
    if (quest.status === 'failed') return 'Провалено'
    if (quest.status === 'retreated') return 'Отступление'

    switch (quest.expeditionStage) {
        case 'arrival':
            return 'Герои идут к ратуше'
        case 'waiting':
            return 'Ожидают отправки'
        case 'active':
            return 'В работе'
        case 'returning':
            return 'Возвращаются в поселение'
        case 'payment':
            return 'Ожидают оплаты'
        default:
            return 'Доступно'
    }
}

type ExpeditionJournalProps = {
    game: Game
    onTriggerEvent: (eventId: RandomEventTestId) => void
    onTriggerBirds: () => void
}

export const ExpeditionJournal = ({
    game,
    onTriggerEvent,
    onTriggerBirds,
}: ExpeditionJournalProps) => {
    const [events, setEvents] = useState<RandomEventEntry[]>([])
    const eventsRef = useRef<RandomEventEntry[]>([])
    const nextEventId = useRef(1)

    const subscribe = useCallback(
        (refresh: () => void) => game.emitter.on('questChanged', refresh),
        [game],
    )

    const snapshot = useSyncExternalStore(
        subscribe,
        () => JSON.stringify(game.questState ?? null),
        () => JSON.stringify(game.questState ?? null),
    )

    const quest = snapshot ? (JSON.parse(snapshot) as QuestState | null) : null

    useEffect(() => {
        const timeouts: ReturnType<typeof setTimeout>[] = []
        const publish = (next: RandomEventEntry[]) => {
            eventsRef.current = next
            setEvents(next)
        }
        const onRandomEvent = ({ data: message }: { data: string }) => {
            const kind = getEventKind(message)
            const finishing = isEventFinish(message)
            const starting = isEventStart(message)

            if (finishing) {
                const activeIndex = [...eventsRef.current]
                    .map((event, index) => ({ event, index }))
                    .reverse()
                    .find(({ event }) => event.kind === kind && event.status === 'active')?.index

                if (activeIndex !== undefined) {
                    const completed = eventsRef.current[activeIndex]!
                    publish(eventsRef.current.map((event, index) =>
                        index === activeIndex
                            ? { ...event, text: message, status: 'completed' }
                            : event,
                    ))
                    timeouts.push(setTimeout(() => {
                        publish(eventsRef.current.filter(event => event.id !== completed.id))
                    }, 25_000))
                    return
                }
            }

            const entry: RandomEventEntry = {
                id: nextEventId.current++,
                kind,
                text: message,
                status: starting ? 'active' : 'completed',
            }
            publish([...eventsRef.current, entry])

            if (!starting) {
                timeouts.push(setTimeout(() => {
                    publish(eventsRef.current.filter(event => event.id !== entry.id))
                }, 25_000))
            }
        }

        game.emitter.on('randomEvent', onRandomEvent)
        return () => {
            game.emitter.off('randomEvent', onRandomEvent)
            timeouts.forEach(clearTimeout)
            eventsRef.current = []
        }
    }, [game])

    const isActive = quest?.status === 'in-progress'
    const isWorking = isActive && quest?.expeditionStage === 'active'
    const remaining = quest ? Math.max(0, quest.durationGameMs - quest.elapsedGameMs) : 0
    const status = quest ? getStatus(quest) : ''

    return (
        <aside
            aria-label="Журнал заданий и случайных событий"
            aria-live="polite"
            className="pointer-events-none fixed right-3 top-1/2 z-10 max-h-[85vh] w-[min(300px,calc(100vw-24px))] -translate-y-1/2 overflow-y-auto rounded-lg border border-solid border-game-gold/40 bg-black/65 p-3 text-xs leading-snug text-game-text shadow-[0_4px_20px_rgba(0,0,0,0.45)]"
        >
            <section className={quest ? 'mb-3 border-0 border-b border-solid border-game-gold/40 pb-3' : ''}>
                <strong className="mb-2 block text-game-gold">Случайные события</strong>
                {events.length > 0 ? (
                    <div className="flex flex-col gap-2">
                        {events.map(event => (
                            <div key={event.id} className="border-0 border-t border-solid border-white/10 pt-2 first:border-0 first:pt-0">
                                <div className="mb-1 flex items-center justify-between gap-2">
                                    <strong className="text-white">
                                        {event.kind === 'missing' ? 'Пропажа жителя' : event.kind === 'thief' ? 'Пойман вор' : event.kind === 'witch' ? 'Ведьма' : 'Событие'}
                                    </strong>
                                    <span className={event.status === 'active' ? 'shrink-0 text-amber-300' : 'shrink-0 text-green-400'}>
                                        {event.status === 'active' ? 'Активно' : 'Завершено'}
                                    </span>
                                </div>
                                <p className="m-0 text-white/75">{event.text}</p>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="m-0 text-white/75">В поселении всё спокойно.</p>
                )}
            </section>

            {quest && (
                <>
                    <strong className="mb-3 block text-game-gold">Журнал заданий</strong>
                    <div className="flex flex-col gap-2">
                        <span className="text-[10px] uppercase tracking-wider text-white/60">Доступно задание</span>
                        <strong className="text-sm text-white">{quest.title}</strong>
                        <span className="text-white/75">{quest.objective}</span>
                        <div className="mt-1 border-0 border-t border-solid border-game-gold/25 pt-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-white/70">Статус задания:</span>
                                <strong className={isWorking ? 'text-green-400' : 'text-game-gold'}>{status}</strong>
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-2">
                                <span className="text-white/70">{isWorking ? 'До конца выполнения:' : 'Время выполнения:'}</span>
                                <strong className="font-mono text-white">{isWorking ? formatGameTime(remaining) : 'Ожидание'}</strong>
                            </div>
                            <div className="mt-2 flex items-center justify-between">
                                <span className="text-white/70">Уничтожено скелетов:</span>
                                <strong className="text-white">{5 - quest.skeletonsRemaining} / 5</strong>
                            </div>
                            <div className="mt-2 flex items-center justify-between">
                                <span className="text-white/70">Стоимость задания:</span>
                                <strong className="text-game-gold">{quest.costGold} золота</strong>
                            </div>
                            {quest.status === 'partial-death' && (
                                <div className="mt-2 flex flex-col gap-1 border-0 border-t border-solid border-game-gold/25 pt-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-white/70">В строю:</span>
                                        <strong className="text-white">
                                            {quest.heroes.length} / {quest.groupSize}
                                        </strong>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-white/70">Не хватает героев:</span>
                                        <strong className="text-amber-300">
                                            {quest.missingHeroes ?? Math.max(0, quest.groupSize - quest.heroes.length)}
                                        </strong>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-white/70">До прибытия пополнения:</span>
                                        <strong className="font-mono text-white">
                                            {Math.ceil(Math.max(0, quest.retryCooldownRealMs) / 1000)} сек.
                                        </strong>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                    {(quest.expeditionLog ?? []).length > 0 && (
                        <div className="mt-3 border-0 border-t border-solid border-game-gold/40 pt-3">
                            <strong className="mb-2 block text-game-gold">Журнал экспедиций</strong>
                            <div className="flex flex-col gap-2">
                                {(quest.expeditionLog ?? []).map((entry, index) => (
                                    <div
                                        key={`${entry.title}:${index}`}
                                        className="border-0 border-t border-solid border-white/10 pt-2 first:border-0 first:pt-0"
                                    >
                                        <strong className="block text-white">{entry.title}</strong>
                                        <span className="text-white/75">
                                            Погибло героев: {entry.deadHeroes ?? 0}, выжило: {entry.survivingHeroes ?? entry.heroes.length}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </>
            )}

            <section className="pointer-events-auto mt-3 border-0 border-t border-solid border-game-gold/40 pt-3">
                <strong className="mb-2 block text-game-gold">Тестирование событий</strong>
                <div className="grid grid-cols-2 gap-1.5">
                    {([
                        ['ancientRuins', 'Древние руины'],
                        ['refugeeArrives', 'Беженец'],
                        ['missingResident', 'Пропажа жителя'],
                        ['thievesArrive', 'Воры'],
                        ['fire', 'Пожар'],
                        ['epidemic', 'Эпидемия'],
                        ['witchArrives', 'Ведьма'],
                        ['attackWarning', 'Угроза нападения'],
                    ] as const).map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            className="rounded border border-game-gold/30 bg-black/50 px-2 py-1.5 text-left text-white hover:bg-game-gold/20"
                            onClick={() => onTriggerEvent(id)}
                        >
                            {label}
                        </button>
                    ))}
                    <button
                        type="button"
                        className="rounded border border-game-gold/30 bg-black/50 px-2 py-1.5 text-left text-white hover:bg-game-gold/20"
                        onClick={onTriggerBirds}
                    >
                        Пролёт птиц
                    </button>
                </div>
                <div className="mt-2 flex flex-col gap-1 text-white/45">
                    <span>Нашествие скелетов — не подключено</span>
                    <span>Дракон — не реализован</span>
                </div>
            </section>
        </aside>
    )
}
