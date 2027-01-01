/** Data-oriented battle: squads think, soldiers only keep formation and fight. */
export const INFANTRY = 0, ARCHER = 1, CAVALRY = 2, COMMANDER = 3
export const MAX_PER_ARMY = 500
const CAPACITY = MAX_PER_ARMY * 2
const STEP_MS = 250
const CELL = 4
const HP = [100, 60, 130, 200]
const DAMAGE = [22, 10, 30, 34] // against a foe in reach, per step before the roll
const ARROW_DAMAGE = 5
const MARCH_SPEED = 6
const GAP = 1.3
/** Steps (4 per second) at which each act of the battle begins. */
const SKIRMISH = 20, ADVANCE = 140

export type Plan = 'hammer' | 'oblique' | 'breakthrough'
export type Role = 'line' | 'reserve' | 'archers' | 'cavalry'
export type BattlePhase = 'none' | 'fight' | 'withdraw'
export interface Victim { x: number; y: number; hit: (damage: number) => void }
export interface Hazards { civilians: () => Victim[]; buildings: () => Victim[] }
export interface Arrow { x: number; y: number; tx: number; ty: number; t: number }
export interface Barrier { x: number; y: number; r: number }

export interface Squad {
    army: number
    role: Role
    /** Formation anchor in battle coordinates: depth towards own edge, side across. */
    depth: number
    side: number
    homeSide: number
    members: number[]
    initial: number
    alive: number
    files: number
    /** Centre of the living soldiers, in map tiles. */
    x: number
    y: number
    routed: boolean
    /** Cavalry: which leg of its manoeuvre it is on, and for how long. */
    leg: number
    timer: number
}

export class BattleSimulation {
    public phase: BattlePhase = 'none'
    public count = 0
    public winner = -1
    public barrier?: Barrier
    public squads: Squad[] = []
    public plans: Plan[] = []
    public readonly x = new Float32Array(CAPACITY)
    public readonly y = new Float32Array(CAPACITY)
    public readonly hp = new Float32Array(CAPACITY)
    public readonly heading = new Float32Array(CAPACITY)
    public readonly army = new Uint8Array(CAPACITY)
    public readonly kind = new Uint8Array(CAPACITY)
    public readonly alive = [0, 0]
    public readonly arrows: Arrow[] = Array.from({ length: 256 }, () => ({ x: 0, y: 0, tx: 0, ty: 0, t: 1 }))

    private readonly slot = new Int16Array(CAPACITY)
    private readonly squad = new Uint8Array(CAPACITY)
    private readonly target = new Int16Array(CAPACITY)
    private readonly next = new Int16Array(CAPACITY)
    private head = new Int16Array(0)
    private columns = 0
    private size: [number, number] = [0, 0]
    private centre: [number, number] = [0, 0]
    private axis: [number, number] = [1, 0]
    private width = 0
    private steps = 0
    private rest = 0
    private arrow = 0
    private withdrawSteps = 0
    private initial = 0

    constructor(private readonly random: () => number = Math.random) {}

    public start(perArmy: number, size: [number, number], near: [number, number]) {
        const n = Math.min(MAX_PER_ARMY, perArmy)
        this.size = size
        this.axis = this.random() < 0.5 ? [1, 0] : [0, 1]
        const [ux, uy] = this.axis
        // The field lies beside the settlement.
        const aside = this.random() < 0.5 ? -46 : 46
        this.centre = [near[0] - uy * aside, near[1] + ux * aside]
        this.width = Math.max(36, Math.min(80, n / 5))
        this.columns = Math.ceil(size[0] / CELL)
        this.head = new Int16Array(this.columns * Math.ceil(size[1] / CELL))
        this.count = n * 2
        this.initial = n
        this.alive[0] = this.alive[1] = n
        this.phase = 'fight'
        this.winner = -1
        this.steps = this.rest = this.withdrawSteps = 0
        for (const arrow of this.arrows) arrow.t = 1
        const plans: Plan[] = ['hammer', 'oblique', 'breakthrough']
        this.plans = [0, 1].map(() => plans[Math.floor(this.random() * plans.length)]!)
        this.squads = []
        this.deploy(0, n, 0)
        this.deploy(1, n, n)
    }

    /** Four line blocks, a reserve, two groups of archers and two of cavalry. */
    private deploy(army: number, n: number, first: number) {
        const length = this.axis[0] ? this.size[0] : this.size[1]
        const along = this.axis[0] ? this.centre[0] : this.centre[1]
        const edge = Math.max(30, (army ? length - along : along) - 6)
        const w = this.width
        const layout: [Role, number, number, number, number][] = [
            // role, share of the army, place across, extra depth, soldier type
            ['line', 0.11, -0.36, 0, INFANTRY], ['line', 0.11, -0.12, 0, INFANTRY],
            ['line', 0.11, 0.12, 0, INFANTRY], ['line', 0.11, 0.36, 0, INFANTRY],
            ['reserve', 0.1, 0, 12, INFANTRY],
            ['archers', 0.125, -0.22, 7, ARCHER], ['archers', 0.125, 0.22, 7, ARCHER],
            ['cavalry', 0.105, -0.68, 4, CAVALRY], ['cavalry', 0.105, 0.68, 4, CAVALRY],
        ]
        let index = first
        layout.forEach(([role, share, side, back, kind], number) => {
            const size = number === layout.length - 1 ? first + n - index : Math.round(n * share)
            const squad: Squad = {
                army, role, side: side * w, homeSide: side * w, depth: edge + back,
                members: [], initial: size, alive: size,
                files: Math.max(4, Math.ceil(Math.sqrt(size * (role === 'archers' ? 5 : 3)))),
                x: 0, y: 0, routed: false, leg: 0, timer: 0,
            }
            for (let j = 0; j < size; j++, index++) {
                const type = j === 0 ? COMMANDER : kind
                this.army[index] = army
                this.kind[index] = type
                this.hp[index] = HP[type]!
                this.squad[index] = this.squads.length
                this.slot[index] = j
                this.target[index] = -1
                squad.members.push(index)
            }
            this.squads.push(squad)
            for (const i of squad.members) {
                ;[this.x[i], this.y[i]] = this.place(squad, this.slot[i]!)
            }
        })
    }

    /** Battle coordinates to map tiles; army 0 holds the negative side of the axis. */
    private map(army: number, depth: number, side: number): [number, number] {
        const sign = army ? 1 : -1
        const [ux, uy] = this.axis
        const x = this.centre[0] + ux * sign * depth - uy * side
        const y = this.centre[1] + uy * sign * depth + ux * side
        return [
            Math.max(1, Math.min(this.size[0] - 2, x)),
            Math.max(1, Math.min(this.size[1] - 2, y)),
        ]
    }

    private place(squad: Squad, slot: number) {
        const column = (slot % squad.files) - (squad.files - 1) / 2
        const rank = Math.floor(slot / squad.files)
        return this.map(squad.army, squad.depth + rank * GAP, squad.side + column * GAP)
    }

    public stop() {
        this.phase = 'none'
        this.count = 0
        this.squads = []
        this.barrier = undefined
        this.head = new Int16Array(0)
    }

    public update(deltaMs: number, hazards?: Hazards) {
        for (const arrow of this.arrows) arrow.t = Math.min(1, arrow.t + deltaMs / 900)
        this.rest += deltaMs
        while (this.phase !== 'none' && this.rest >= STEP_MS) {
            this.rest -= STEP_MS
            this.step(hazards)
        }
    }

    private cell(x: number, y: number) {
        return Math.floor(y / CELL) * this.columns + Math.floor(x / CELL)
    }

    private rebuild() {
        this.head.fill(-1)
        for (const squad of this.squads) {
            squad.alive = squad.x = squad.y = 0
            for (const i of squad.members) {
                if (this.hp[i]! <= 0) continue
                squad.alive++
                squad.x += this.x[i]!
                squad.y += this.y[i]!
                const c = this.cell(this.x[i]!, this.y[i]!)
                this.next[i] = this.head[c]!
                this.head[c] = i
            }
            if (squad.alive) {
                squad.x /= squad.alive
                squad.y /= squad.alive
            }
        }
    }

    /** Nearest soldier (of the enemy army when `army` is given) within `radius`. */
    public nearest(x: number, y: number, radius: number, army = -1) {
        let best = -1
        let bestDistance = radius * radius
        const reach = Math.ceil(radius / CELL)
        const rows = this.head.length / this.columns
        const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL)
        for (let gy = Math.max(0, cy - reach); gy <= Math.min(rows - 1, cy + reach); gy++) {
            for (let gx = Math.max(0, cx - reach); gx <= Math.min(this.columns - 1, cx + reach); gx++) {
                for (let j = this.head[gy * this.columns + gx]!; j >= 0; j = this.next[j]!) {
                    if (this.army[j] === army || this.hp[j]! <= 0) continue
                    const d = (this.x[j]! - x) ** 2 + (this.y[j]! - y) ** 2
                    if (d < bestDistance) [best, bestDistance] = [j, d]
                }
            }
        }
        return best
    }

    /** Depth and side of a map point as seen by the given army. */
    private local(army: number, x: number, y: number) {
        const sign = army ? 1 : -1
        const [ux, uy] = this.axis
        const dx = x - this.centre[0], dy = y - this.centre[1]
        return { depth: sign * (ux * dx + uy * dy), side: -uy * dx + ux * dy }
    }

    private enemyOf(squad: Squad, prefer?: Role) {
        let best: Squad | undefined
        let score = Infinity
        for (const other of this.squads) {
            if (other.army === squad.army || !other.alive || other.routed) continue
            const value = Math.hypot(other.x - squad.x, other.y - squad.y) - (other.role === prefer ? 25 : 0)
            if (value < score) [best, score] = [other, value]
        }
        return best
    }

    /** Moves the anchor of a formation towards a point in battle coordinates. */
    private march(squad: Squad, depth: number, side: number, speed: number) {
        const dd = depth - squad.depth, ds = side - squad.side
        const distance = Math.hypot(dd, ds)
        if (distance < 0.1) return true
        const step = Math.min(distance, (speed * STEP_MS) / 1000)
        squad.depth += (dd / distance) * step
        squad.side += (ds / distance) * step
        return distance < 2
    }

    /** The script of a squad: what Total War players would order. */
    private command(squad: Squad) {
        const plan = this.plans[squad.army]!
        const wing = Math.sign(squad.homeSide)
        if (squad.routed) {
            squad.depth = Math.min(400, squad.depth + 2)
            return
        }
        if (squad.alive < squad.initial * 0.2) {
            squad.routed = true
            return
        }
        // Approach to the deployment line, fast while still far away.
        const line = squad.role === 'archers' ? 24 : squad.role === 'reserve' ? 31 : squad.role === 'cavalry' ? 22 : 19
        if (this.steps < SKIRMISH || (squad.depth > line + 12 && this.steps < ADVANCE)) {
            this.march(squad, line, squad.homeSide, MARCH_SPEED)
            return
        }
        if (this.steps < ADVANCE) {
            // Skirmish: archers step in front of the line and loose volleys.
            this.march(squad, squad.role === 'archers' ? 13 : line, squad.homeSide, 2.5)
            return
        }
        const foe = this.enemyOf(squad, squad.role === 'cavalry' ? 'archers' : undefined)
        if (!foe) return
        const at = this.local(squad.army, foe.x, foe.y)
        const contact = Math.hypot(foe.x - squad.x, foe.y - squad.y) < 6

        if (squad.role === 'archers') {
            // Fall back behind the infantry; with no infantry left, close in.
            const screened = this.squads.some(
                (own) => own.army === squad.army && own.role !== 'archers' && own.alive && !own.routed,
            )
            if (screened) this.march(squad, 20, squad.homeSide * 1.4, 2.5)
            else this.march(squad, at.depth, at.side, 2)
        } else if (squad.role === 'reserve') {
            const commit = plan === 'breakthrough' ? ADVANCE + 20 : ADVANCE + 240
            if (this.steps < commit) this.march(squad, 16, squad.homeSide, 2)
            else if (!contact) this.march(squad, at.depth, at.side, 2.4)
        } else if (squad.role === 'line') {
            // Oblique order: one wing strikes first while the other hangs back.
            const late = plan === 'oblique' && squad.homeSide < 0 && this.steps < ADVANCE + 160
            const first = plan === 'breakthrough' && Math.abs(squad.homeSide) < this.width * 0.2
            if (late) this.march(squad, 15, squad.homeSide, 1.5)
            else if (!contact) this.march(squad, at.depth, at.side, first ? 2.6 : 1.8)
        } else this.ride(squad, foe, at, contact, plan === 'oblique' ? 1 : wing)
    }

    /** Cavalry: wide to the flank, behind the enemy, charge, withdraw, charge again. */
    private ride(squad: Squad, foe: Squad, at: { depth: number; side: number }, contact: boolean, wing: number) {
        squad.timer++
        const wide = wing * (this.width * 0.75 + (squad.homeSide * wing < 0 ? 12 : 4))
        const turn = (leg: number) => { squad.leg = leg; squad.timer = 0 }
        if (squad.leg === 0) {
            if (this.march(squad, 6, wide, 5)) turn(1)
        } else if (squad.leg === 1) {
            if (this.march(squad, -14, wide, 5)) turn(2)
        } else if (squad.leg === 2) {
            if (contact || this.march(squad, at.depth, at.side, 6.5)) turn(3)
        } else if (squad.leg === 3) {
            if (!contact) this.march(squad, at.depth, at.side, 4)
            if (squad.timer > 28) turn(4)
        } else if (this.march(squad, Math.max(at.depth, 0) + 16, wide * 0.8, 5.5) || squad.timer > 40) {
            turn(squad.depth < 0 ? 1 : 2)
        }
    }

    private walk(i: number, tx: number, ty: number, speed: number) {
        let dx = tx - this.x[i]!, dy = ty - this.y[i]!
        const distance = Math.hypot(dx, dy)
        if (distance < 0.15) return
        this.heading[i] = Math.atan2(dx, dy)
        const step = Math.min(distance, (speed * STEP_MS) / 1000)
        dx *= step / distance
        dy *= step / distance
        this.x[i]! += dx
        this.y[i]! += dy
        this.keepOut(i)
    }

    /** Nobody gets under the dome: push back to its rim and slide around it. */
    private keepOut(i: number) {
        const dome = this.barrier
        if (!dome) return
        const dx = this.x[i]! - dome.x, dy = this.y[i]! - dome.y
        const distance = Math.hypot(dx, dy)
        if (distance >= dome.r) return
        const nx = distance ? dx / distance : 1, ny = distance ? dy / distance : 0
        const slide = i % 2 ? 0.7 : -0.7
        this.x[i] = dome.x + nx * dome.r - ny * slide
        this.y[i] = dome.y + ny * dome.r + nx * slide
    }

    private damage(i: number, amount: number) {
        if (this.hp[i]! <= 0) return
        this.hp[i]! -= amount
        if (this.hp[i]! <= 0) this.alive[this.army[i]!]!--
    }

    private step(hazards?: Hazards) {
        this.steps++
        // Close the gaps left by the fallen every few seconds.
        if (this.steps % 24 === 0) {
            for (const squad of this.squads) {
                let slot = 0
                for (const i of squad.members) if (this.hp[i]! > 0) this.slot[i] = slot++
                squad.files = Math.max(4, Math.min(squad.files, Math.ceil(Math.sqrt(slot * (squad.role === 'archers' ? 5 : 3)))))
            }
        }
        this.rebuild()
        if (this.phase === 'withdraw') return this.withdraw()
        for (const squad of this.squads) if (squad.alive) this.command(squad)
        for (let i = 0; i < this.count; i++) {
            if (this.hp[i]! <= 0) continue
            const squad = this.squads[this.squad[i]!]!
            const kind = this.kind[i]!, army = this.army[i]!
            const x = this.x[i]!, y = this.y[i]!
            // Runaways leave the field for good at their own edge of the map.
            const across = this.axis[0] ? x : y
            if (squad.routed && (army ? across >= (this.axis[0] ? this.size[0] : this.size[1]) - 3 : across <= 2)) {
                this.damage(i, Infinity)
                continue
            }
            const shooter = kind === ARCHER
            // A quarter of the soldiers look for a foe on each step.
            if ((i + this.steps) % 4 === 0) {
                this.target[i] = squad.routed ? -1 : this.nearest(x, y, shooter ? 26 : kind === CAVALRY ? 5 : 4, army)
            }
            let enemy = this.target[i]!
            if (enemy >= 0 && this.hp[enemy]! <= 0) enemy = this.target[i] = -1
            const [sx, sy] = this.place(squad, this.slot[i]!)
            const speed = squad.routed ? 5 : kind === CAVALRY || squad.role === 'cavalry' ? 7 : this.steps < ADVANCE ? 7 : 3
            if (enemy < 0) {
                if (Math.hypot(sx - x, sy - y) > 0.3) this.walk(i, sx, sy, speed)
                else this.heading[i] = Math.atan2(this.axis[0], this.axis[1]) + (army ? Math.PI : 0)
                continue
            }
            const ex = this.x[enemy]!, ey = this.y[enemy]!
            const distance = Math.hypot(ex - x, ey - y)
            if (distance <= 1.6) {
                this.heading[i] = Math.atan2(ex - x, ey - y)
                // A charge hits hard, a long melee is a grind.
                const charge = kind === CAVALRY && squad.leg === 3 && squad.timer < 8 ? 2.5 : 1
                this.damage(enemy, DAMAGE[kind]! * charge * (0.004 + this.random() * 0.01))
            } else if (shooter) {
                // Archers keep their formation and shoot from it.
                if (Math.hypot(sx - x, sy - y) > 0.5) this.walk(i, sx, sy, speed)
                else {
                    this.heading[i] = Math.atan2(ex - x, ey - y)
                    if ((i + this.steps) % 16 === 0) this.shoot(i, enemy, hazards)
                }
            } else if (Math.hypot(sx - x, sy - y) < 7) this.walk(i, ex, ey, speed)
            else this.walk(i, sx, sy, speed)
        }
        if (hazards && this.steps % 4 === 0) this.endanger(hazards)
        // An army breaks when too few of its soldiers are still willing to fight.
        const willing = (army: number) =>
            this.squads.reduce((sum, q) => sum + (q.army === army && !q.routed ? q.alive : 0), 0)
        const broken = this.steps > ADVANCE ? [0, 1].find((army) => willing(army) <= this.initial * 0.22) : undefined
        if (broken !== undefined || this.steps > 3600) {
            this.winner = broken !== undefined ? 1 - broken : this.alive[0]! >= this.alive[1]! ? 0 : 1
            this.phase = 'withdraw'
        }
    }

    private shoot(i: number, enemy: number, hazards?: Hazards) {
        const arrow = this.arrows[this.arrow++ % this.arrows.length]!
        const tx = this.x[enemy]!, ty = this.y[enemy]!
        Object.assign(arrow, { x: this.x[i]!, y: this.y[i]!, tx, ty, t: 0 })
        if (this.random() < 0.4) this.damage(enemy, ARROW_DAMAGE)
        else if (hazards && this.random() < 0.05) {
            const close = (v: Victim) => Math.hypot(v.x - tx, v.y - ty) < 10
            hazards.civilians().find(close)?.hit(30)
        }
    }

    private endanger(hazards: Hazards) {
        for (const person of hazards.civilians()) {
            const soldier = this.nearest(person.x, person.y, 1.8)
            if (soldier >= 0) person.hit(this.kind[soldier] === CAVALRY ? 60 : 35)
        }
        if (this.steps % 12) return
        const hit = hazards.buildings().filter((b) => this.nearest(b.x, b.y, 4) >= 0)
        hit[Math.floor(this.random() * hit.length)]?.hit(3)
    }

    /** Both the victors and whatever is left of the beaten march off the map. */
    private withdraw() {
        this.withdrawSteps++
        let remaining = 0
        const [ux, uy] = this.axis
        for (let i = 0; i < this.count; i++) {
            if (this.hp[i]! <= 0) continue
            const sign = this.army[i] ? 1 : -1
            const edge = sign > 0 ? (ux ? this.size[0] : this.size[1]) - 2 : 1
            const position = ux ? this.x[i]! : this.y[i]!
            if (Math.abs(position - edge) < 1.5 || this.withdrawSteps > 360) {
                this.hp[i] = 0
                this.alive[this.army[i]!]!--
                continue
            }
            remaining++
            this.walk(i, this.x[i]! + ux * sign * 9, this.y[i]! + uy * sign * 9, this.army[i] === this.winner ? 5 : 7)
        }
        if (!remaining) this.phase = 'none'
    }
}
