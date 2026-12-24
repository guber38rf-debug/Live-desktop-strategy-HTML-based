/** Real milliseconds that represent one in-game minute. */
export const REAL_MS_PER_GAME_MINUTE = 2000
/** Real milliseconds that represent one in-game second. */
export const REAL_MS_PER_GAME_SECOND = REAL_MS_PER_GAME_MINUTE / 60
/** A vegetable garden produces one harvest every 40 in-game seconds. */
export const VEGETABLE_GARDEN_CYCLE_MS = 40 * REAL_MS_PER_GAME_SECOND
/** A resident without a full meal dies after two in-game hours. */
export const STARVATION_DURATION_MS = 2 * 60 * REAL_MS_PER_GAME_MINUTE
export const FOOD_PORTION_SIZE = 5
