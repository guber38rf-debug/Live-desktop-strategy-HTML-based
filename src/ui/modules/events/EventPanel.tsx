import { isDragonActive, spawnDragon } from '+game/actors/units/dragon/spawnDragon'
import type { RandomEventTestId } from '+game/events/RandomEventManager'
import type { Game } from '+game/Game'

import { useEffect, useState } from 'react'

const events: [RandomEventTestId, string][] = [
    ['ancientRuins', 'Древние руины'],
    ['refugeeArrives', 'Беженец'],
    ['missingResident', 'Пропажа жителя'],
    ['thievesArrive', 'Воры'],
    ['fire', 'Пожар'],
    ['epidemic', 'Эпидемия'],
    ['witchArrives', 'Ведьма'],
    ['vampire', 'Вампир'],
    ['werewolf', 'Оборотень'],
    ['attackWarning', 'Предупреждение нападения'],
]

const buttonClass =
    'cursor-pointer rounded border border-solid border-game-gold/30 bg-black/50 px-2 py-1.5 text-left text-white hover:bg-game-gold/20 disabled:cursor-default disabled:opacity-40'

type Props = {
    game: Game
    onTriggerEvent: (eventId: RandomEventTestId) => void
    onTriggerBirds: () => void
    onNewGame: () => void
    onFreeCamera: (free: boolean) => void
}

export const EventPanel = ({ game, onTriggerEvent, onTriggerBirds, onNewGame, onFreeCamera }: Props) => {
    const [open, setOpen] = useState(false)
    const [freeCamera, setFreeCamera] = useState(false)
    const [, setVersion] = useState(0)

    // Polling keeps button states and the countdown current, also while paused.
    useEffect(() => {
        const timer = setInterval(() => setVersion((v) => v + 1), 500)
        return () => clearInterval(timer)
    }, [])

    const state = game.invasionState
    const hasHall = game.actors.some((actor) => actor.type === 'Guildhall' && !actor.isDead())
    const skeletons = state?.phase === 'army'
        ? game.actors.filter((actor) => actor.type === 'Skeleton').length
        : 0
    const sick = game.actors.filter((actor) => (actor as { sick?: boolean }).sick).length
    const running: Partial<Record<RandomEventTestId, boolean>> = {
        missingResident: !!game.randomEventState?.missingVillager,
        thievesArrive: !!game.randomEventState?.capturedThiefId,
        witchArrives: game.actors.some((actor) => actor.type === 'Witch') || !!game.randomEventState?.capturedWitchId,
        vampire: !!game.randomEventState?.monsters?.some((monster) => monster.kind === 'vampire'),
        werewolf: !!game.randomEventState?.monsters?.some((monster) => monster.kind === 'werewolf'),
    }

    return (
        <>
            {state?.outcome === 'guildhallDestroyed' && (
                <div role="alert" className="pointer-events-auto fixed top-1/2 left-1/2 z-40 -translate-x-1/2 -translate-y-1/2 rounded-xl bg-black/90 p-6 text-center text-white">
                    <p>Ратуша разрушена. Игра окончена.</p>
                    <button type="button" className={buttonClass} onClick={onNewGame}>Новая игра</button>
                </div>
            )}
            <div className="pointer-events-auto fixed bottom-3 left-3 z-20 flex w-[min(300px,calc(100vw-24px))] flex-col-reverse gap-2 text-xs">
                <button
                    type="button"
                    className={`${buttonClass} self-start`}
                    aria-pressed={freeCamera}
                    onClick={() => {
                        onFreeCamera(!freeCamera)
                        setFreeCamera(!freeCamera)
                    }}
                >
                    {freeCamera ? 'Вернуть общий обзор' : 'Свободная камера'}
                </button>
                {freeCamera && (
                    <span className="rounded bg-black/70 px-2 py-1 text-white">
                        WASD двигать, колесо приближать, Q/E поворот, Z/X наклон
                    </span>
                )}
                <button type="button" className={`${buttonClass} self-start`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
                    {open ? '▾ Скрыть события' : '▴ События'}
                </button>
                {state?.phase === 'warning' && (
                    <strong className="rounded bg-red-900/80 px-2 py-1 text-white">
                        Скелеты появятся через {Math.ceil(state.warningRemainingMs / 1000)} сек.
                    </strong>
                )}
                {sick > 0 && <strong className="rounded bg-green-900/80 px-2 py-1 text-white">Больных: {sick}</strong>}
                {!!game.randomEventState?.raid?.warningMs && (
                    <strong className="rounded bg-red-900/80 px-2 py-1 text-white">Разбойники придут через {Math.ceil(game.randomEventState.raid.warningMs / 1000)} сек.</strong>
                )}
                {game.randomEventState?.domeHp !== undefined && (
                    <strong className="rounded bg-cyan-900/80 px-2 py-1 text-white">Купол: {Math.ceil(game.randomEventState.domeHp)} / 500</strong>
                )}
                {game.battle.active && (
                    <strong className="rounded bg-red-900/80 px-2 py-1 text-white">Красные {game.battle.sim.alive[0]}: {game.battle.describe(0)}<br />Синие {game.battle.sim.alive[1]}: {game.battle.describe(1)}</strong>
                )}
                {skeletons > 0 && <strong className="rounded bg-red-900/80 px-2 py-1 text-white">Скелетов осталось: {skeletons}</strong>}
                {open && (
                    <div className="grid max-h-[50vh] grid-cols-2 gap-1.5 overflow-y-auto rounded-lg bg-black/70 p-2">
                        {events.map(([id, label]) => (
                            <button key={id} type="button" className={buttonClass} disabled={running[id]} onClick={() => onTriggerEvent(id)}>
                                {label}
                            </button>
                        ))}
                        {[100, 200, 300, 500, 1000, 2000, 5000, 10000].map((size) => (
                            <button key={size} type="button" className={buttonClass} disabled={game.battle.active} onClick={() => game.battle.start(size)}>
                                Битва {size}+{size}
                            </button>
                        ))}
                        <button type="button" className={buttonClass} onClick={onTriggerBirds}>Птицы</button>
                        <button type="button" className={buttonClass} disabled={isDragonActive(game)} onClick={() => spawnDragon(game)}>
                            Дракон
                        </button>
                        <button type="button" className={buttonClass} disabled={game.invasion.isActive || !hasHall} title={hasHall ? undefined : 'Сначала дождитесь постройки ратуши'} onClick={() => game.invasion.start()}>
                            Нашествие скелетов
                        </button>
                    </div>
                )}
            </div>
        </>
    )
}
