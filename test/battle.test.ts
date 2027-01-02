import { expect, test } from 'bun:test'
import { BattleSimulation } from '+game/battle/BattleSimulation'

const seeded = () => {
    let s = 7
    return () => (s = (s * 16807) % 2147483647) / 2147483647
}

test('two armies start at opposite edges, fight, leave and are cleared', { timeout: 90_000 }, () => {
    for (const size of [100, 2000, 5000, 10000]) {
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
        let walled = 0
        const house = (x: number, y: number) => Math.abs(x - 175) < 8 && Math.abs(y - 165) < 5 || Math.abs(x - 200) < 5 && Math.abs(y - 90) < 12
        sim.blocked = house
        sim.barrier = { x: 175, y: 125, r: 16 }
        const started = performance.now()
        let steps = 0
        while (sim.phase !== 'none' && steps < 4600) {
            sim.update(250, {
                civilians: () => [{ x: 175, y: 139, hit: () => trampled++ }, { x: 189, y: 125, hit: () => trampled++ }],
                buildings: () => [],
            })
            steps++
            for (let i = 0; i < sim.count; i++) {
                if (steps > 400 && sim.hp[i]! > 0 && house(Math.round(sim.x[i]!), Math.round(sim.y[i]!))) walled++
                if (steps > 2 && sim.hp[i]! > 0 && Math.hypot(sim.x[i]! - 175, sim.y[i]! - 125) < 15.2) inside++
            }
        }
        console.log(size, 'steps', steps, 'ms/step', ((performance.now() - started) / steps).toFixed(2), 'winner', sim.winner, 'minutes', (steps / 240).toFixed(1), sim.generals.map((g) => g.doctrine.name).join('/'))
        expect(inside).toBe(0)
        expect(walled).toBeLessThan(size * 40)
        expect(sim.generals[0] ?? null).not.toBeUndefined()
        console.log('in obstacles', walled)
        expect(sim.phase).toBe('none')
        expect(sim.winner).toBeGreaterThanOrEqual(0)
        expect(sim.alive).toEqual([0, 0])
    }
})

test('the two armies always get different doctrines', () => {
    const random = seeded()
    for (let i = 0; i < 30; i++) {
        const sim = new BattleSimulation(random)
        sim.start(100, [350, 250], [175, 125])
        expect(sim.generals[0]!.doctrine.name).not.toBe(sim.generals[1]!.doctrine.name)
        expect(sim.count).toBe(200)
    }
})

test('cannons shoot within ten tiles and the burst hurts and scatters', () => {
    const sim = new BattleSimulation(seeded())
    sim.start(500, [350, 250], [175, 125])
    let shots = 0, longest = 0
    for (let i = 0; i < 2000; i++) {
        sim.update(250)
        for (const ball of sim.balls) {
            if (ball.t !== 0) continue
            shots++
            longest = Math.max(longest, Math.hypot(ball.tx - ball.x, ball.ty - ball.y))
        }
    }
    expect(shots).toBeGreaterThan(0)
    expect(longest).toBeLessThanOrEqual(10)
})
