/** Doctrines decide an army's make-up and shape; the general changes orders in battle. */
export type Formation = 'line' | 'crescent' | 'wedge' | 'echelon' | 'column'
export type Order = 'advance' | 'hold' | 'envelop' | 'mass' | 'feint'
export type Shape = 'block' | 'deep' | 'wedge' | 'square' | 'loose' | 'battery'

export interface Doctrine {
    name: string
    formation: Formation
    opening: Order
    shape: Shape
    /** Shares of the army; the rest is line infantry. */
    archers: number
    cavalry: number
}

export const DOCTRINES: Doctrine[] = [
    { name: 'Рыцари', formation: 'wedge', opening: 'mass', shape: 'block', archers: 0.15, cavalry: 0.35 },
    { name: 'Стрелки', formation: 'crescent', opening: 'hold', shape: 'block', archers: 0.4, cavalry: 0.15 },
    { name: 'Фаланга', formation: 'line', opening: 'advance', shape: 'deep', archers: 0.15, cavalry: 0.12 },
    { name: 'Орда', formation: 'column', opening: 'envelop', shape: 'loose', archers: 0.15, cavalry: 0.22 },
    { name: 'Гвардия', formation: 'echelon', opening: 'feint', shape: 'block', archers: 0.22, cavalry: 0.22 },
]

export const FORMATION_NAMES: Record<Formation, string> = {
    line: 'линия', crescent: 'полумесяц', wedge: 'клин', echelon: 'уступ', column: 'колонна',
}
export const ORDER_NAMES: Record<Order, string> = {
    advance: 'наступление', hold: 'оборона', envelop: 'охват', mass: 'удар в слабое место', feint: 'ложное отступление',
}

/** [place across as a share of the width, depth behind the front] of the four line squads. */
export const LAYOUTS: Record<Formation, [number, number][]> = {
    line: [[-0.4, 0], [-0.13, 0], [0.13, 0], [0.4, 0]],
    crescent: [[-0.48, -8], [-0.15, 3], [0.15, 3], [0.48, -8]],
    wedge: [[-0.34, 9], [-0.09, 0], [0.09, 0], [0.34, 9]],
    echelon: [[-0.4, -6], [-0.13, 0], [0.13, 6], [0.4, 12]],
    column: [[-0.12, 0], [0.12, 0], [-0.12, 10], [0.12, 10]],
}

/** Column and rank (in soldier spacings) of a place inside a squad. */
export const formationOffset = (shape: Shape, slot: number, size: number): [number, number] => {
    if (shape === 'wedge') {
        const rank = Math.floor(Math.sqrt(slot))
        return [slot - rank * rank - rank, rank]
    }
    if (shape === 'square') {
        // A hollow square facing all four ways.
        const edge = Math.max(3, Math.ceil(size / 4) + 1)
        const ring = Math.floor(slot / (4 * (edge - 1)))
        const at = slot % (4 * (edge - 1))
        const side = Math.floor(at / (edge - 1))
        const along = at % (edge - 1)
        const half = (edge - 1) / 2 - ring
        const step = (along * half * 2) / (edge - 1) - half
        const [column, rank] = [[step, -half], [half, step], [-step, half], [-half, -step]][side]!
        return [column!, rank! + (edge - 1) / 2]
    }
    // Guns stand well apart, in rows of ten.
    if (shape === 'battery') return [((slot % 10) - (Math.min(10, size) - 1) / 2) * 5, Math.floor(slot / 10) * 4]
    const wide = shape === 'deep' ? 1.2 : shape === 'loose' ? 5 : 3
    const files = Math.max(3, Math.ceil(Math.sqrt(size * wide)))
    const spacing = shape === 'loose' ? 1.5 : 1
    return [((slot % files) - (files - 1) / 2) * spacing, Math.floor(slot / files) * spacing]
}

export interface Situation {
    /** Own willing soldiers divided by the enemy's. */
    odds: number
    /** Decisions taken since the current order was given. */
    age: number
    order: Order
    roll: number
}

/** The general looks at the field every few seconds and may change the order. */
export const decide = ({ odds, age, order, roll }: Situation): Order => {
    if (age < 5) return order
    if (order === 'feint') return 'mass'
    // Nobody stays on the defensive for ever.
    if (order === 'hold') return age > 8 ? (roll < 0.5 ? 'advance' : 'envelop') : order
    if (odds > 1.25) return 'envelop'
    if (odds < 0.75) return roll < 0.5 ? 'hold' : 'feint'
    if (age > 10) return roll < 0.4 ? 'mass' : roll < 0.7 ? 'envelop' : 'advance'
    return order
}
