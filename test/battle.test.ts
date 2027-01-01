import { expect, test } from 'bun:test'
import { BattleSimulation } from '+game/battle/BattleSimulation'

const seeded = () => {
    let s = 7
    return () => (s = (s * 16807) % 2147483647) / 2147483647
}

test('two armies start at opposite edges, fight, leave and are cleared', () => {
    for (const size of [100, 200, 300, 500]) {
        const sim = new BattleSimulation(seeded())
        sim.start(size, [350, 250], [175, 125])
        const mean = (army: number, axis: Float32Array) => {
            let sum = 0
            for (let i = army * size; i < (army + 1) * size; i++) sum += axis[i]!
            return sum / size
        }
        expect(Math.hypot(mean(0, sim.x) - mean(1, sim.x), mean(0, sim.y) - mean(1, sim.y))).toBeGreaterThan(150)
        let trampled = 0
        let inside = 0
        sim.barrier = { x: 175, y: 125, r: 16 }
        const started = performance.now()
        let steps = 0
        while (sim.phase !== 'none' && steps < 4000) {
            sim.update(250, {
                civilians: () => [{ x: 175, y: 139, hit: () => trampled++ }, { x: 189, y: 125, hit: () => trampled++ }],
                buildings: () => [],
            })
            steps++
            for (let i = 0; i < sim.count; i++) {
                if (steps > 2 && sim.hp[i]! > 0 && Math.hypot(sim.x[i]! - 175, sim.y[i]! - 125) < 15.2) inside++
            }
        }
        console.log(size, 'steps', steps, 'ms/step', ((performance.now() - started) / steps).toFixed(2), 'winner', sim.winner, 'minutes', (steps / 240).toFixed(1), sim.plans.join('/'))
        expect(inside).toBe(0)
        expect(sim.phase).toBe('none')
        expect(sim.winner).toBeGreaterThanOrEqual(0)
        expect(sim.alive).toEqual([0, 0])
    }
})
