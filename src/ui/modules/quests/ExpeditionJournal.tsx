import type { Game } from '+game/Game'
import type { QuestState } from '+game/quests/QuestTypes'

import { useCallback, useSyncExternalStore } from 'react'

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

export const ExpeditionJournal = ({ game }: { game: Game }) => {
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

    if (!quest) return null

    const isActive = quest.status === 'in-progress'
    const isWorking = isActive && quest.expeditionStage === 'active'
    const remaining = Math.max(0, quest.durationGameMs - quest.elapsedGameMs)
    const status = getStatus(quest)

    return (
        <aside
            aria-label="Журнал заданий"
            aria-live="polite"
            className="pointer-events-none fixed right-3 top-1/2 z-10 w-[min(300px,calc(100vw-24px))] -translate-y-1/2 rounded-lg border border-solid border-game-gold/40 bg-black/65 p-3 text-xs leading-snug text-game-text shadow-[0_4px_20px_rgba(0,0,0,0.45)]"
        >
            <strong className="mb-3 block text-game-gold">
                Журнал заданий
            </strong>

            <div className="flex flex-col gap-2">
                <span className="text-[10px] uppercase tracking-wider text-white/60">
                    Доступно задание
                </span>

                <strong className="text-sm text-white">
                    {quest.title}
                </strong>

                <span className="text-white/75">
                    {quest.objective}
                </span>

                <div className="mt-1 border-0 border-t border-solid border-game-gold/25 pt-2">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-white/70">Статус задания:</span>
                        <strong className={isWorking ? 'text-green-400' : 'text-game-gold'}>
                            {status}
                        </strong>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-white/70">
                            {isWorking
                                ? 'До конца выполнения:'
                                : 'Время выполнения:'}
                        </span>
                        <strong className="font-mono text-white">
                            {isWorking
                                ? formatGameTime(remaining)
                                : 'Ожидание'}
                        </strong>
                    </div>

                    <div className="mt-2 flex items-center justify-between">
                        <span className="text-white/70">Уничтожено скелетов:</span>
                        <strong className="text-white">
                            {5 - quest.skeletonsRemaining} / 5
                        </strong>
                    </div>

                    <div className="mt-2 flex items-center justify-between">
                        <span className="text-white/70">Стоимость задания:</span>
                        <strong className="text-game-gold">
                            {quest.costGold} золота
                        </strong>
                    </div>
                </div>
            </div>
        </aside>
    )
}
