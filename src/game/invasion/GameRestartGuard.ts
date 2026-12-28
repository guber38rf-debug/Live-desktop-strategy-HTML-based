/** Allows at most one restart request per game instance. */
export class GameRestartGuard<T = unknown> {
    private lastGame?: T

    public request(game: T, restart: () => void): boolean {
        if (this.lastGame === game) return false
        this.lastGame = game
        restart()
        return true
    }
}
