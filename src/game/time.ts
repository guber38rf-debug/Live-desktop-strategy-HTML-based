/** Real milliseconds that represent one in-game minute. */
export const REAL_MS_PER_GAME_MINUTE = 2000
/** Real milliseconds that represent one in-game second. */
export const REAL_MS_PER_GAME_SECOND = REAL_MS_PER_GAME_MINUTE / 60
/** Daily vegetable harvest refresh at 07:00 game time. */
export const VEGETABLE_GARDEN_REFRESH_MINUTE = 7 * 60
/** One farmer needs five in-game hours to harvest one garden. */
export const VEGETABLE_GARDEN_HARVEST_WORK_MS = 5 * 60 * REAL_MS_PER_GAME_MINUTE
/** A resident survives one missed daily ration and dies after 26 in-game hours without food. */
export const STARVATION_DURATION_MS = 26 * 60 * REAL_MS_PER_GAME_MINUTE
export const FOOD_PORTION_SIZE = 5

/** Real milliseconds that represent one in-game day. */
export const REAL_MS_PER_GAME_DAY = 24 * 60 * REAL_MS_PER_GAME_MINUTE
/** One miner extracts a 20-stone load every 40 in-game minutes. */
export const STONE_MINING_CYCLE_MS = 40 * REAL_MS_PER_GAME_MINUTE

/** Individual morale lost by every resident at the start of a new day. */
export const MORALE_DECAY_PER_DAY = 10
/** Individual morale restored by one tavern visit step. */
export const MORALE_RESTORE_STEP = 10
/** Gold paid for one morale restore step. */
export const MORALE_RESTORE_GOLD_COST = 1
/** Tavern stock spent for one morale restore step. */
export const MORALE_RESTORE_STOCK_COST = 1
/** Residents at or below this threshold visit the tavern as a priority. */
export const MORALE_PRIORITY_THRESHOLD = 25
/** Residents above this morale do not need a tavern visit. */
export const MORALE_VISIT_MAX = 60

/** One unit of tavern morale takes one in-game second to produce. */
export const TAVERN_PRODUCTION_INTERVAL_MS = REAL_MS_PER_GAME_SECOND
/** Maximum units of each ingredient the innkeeper carries per trip. */
export const TAVERN_CARRY_LIMIT = 15
/** Minimum amount of each settlement ingredient left after a withdrawal. */
export const TAVERN_RESOURCE_RESERVE = 100
