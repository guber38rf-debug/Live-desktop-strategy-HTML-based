import type { Game } from '+game/Game'
import {
    MAX_EXPEDITION_LOG_ENTRIES,
    type QuestExpeditionLogEntry,
    type QuestExpeditionResult,
} from '+game/quests/QuestTypes'

import { useCallback, useSyncExternalStore } from 'react'

const EMPTY_LOG: QuestExpeditionLogEntry[] = []

const resultLabels: Record<QuestExpeditionResult, string> = {
    completed: 'Успех',
    failed: 'Провал',
    retreated: 'Отступление',
    'group-dead': 'Гибель группы',
}

export const ExpeditionJournal = ({ game }: { game: Game }) => {
    const subscribe = useCallback(
        (refresh: () => void) => game.emitter.on('questChanged', refresh),
        [game],
    )
    const expeditionLog = useSyncExternalStore(
        subscribe,
        () => game.questState?.expeditionLog ?? EMPTY_LOG,
    )
    const entries = expeditionLog.slice(0, MAX_EXPEDITION_LOG_ENTRIES)

    return (
        <aside
            aria-label="Журнал походов"
            className="pointer-events-none fixed right-3 bottom-3 z-10 w-[min(300px,calc(100vw-24px))] rounded-lg border border-solid border-game-gold/40 bg-black/35 p-2.5 text-xs leading-snug text-game-text shadow-[0_4px_16px_rgba(0,0,0,0.2)]"
        >
            <strong className="mb-1 block text-game-gold">Журнал походов</strong>
            {entries.length === 0 ? (
                <span className="text-white/80">Походов пока не было</span>
            ) : (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {entries.map((entry, index) => (
                        <li
                            key={`${entry.title}:${index}`}
                            className="flex flex-col gap-0.5 border-0 border-b border-solid border-game-gold/20 pb-1.5 last:border-b-0 last:pb-0"
                        >
                            <span className="font-semibold">{entry.title}</span>
                            <span>
                                Результат:{' '}
                                {resultLabels[entry.result] ?? entry.result}
                            </span>
                            <span>Награда: {entry.rewardGold} золотых</span>
                            <div className="flex flex-wrap gap-x-2 text-game-gold/90">
                                {(entry.heroes ?? []).map((hero, heroIndex) => (
                                    <span key={`${hero.name}:${heroIndex}`}>
                                        {hero.name}: {hero.level}
                                    </span>
                                ))}
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </aside>
    )
}
