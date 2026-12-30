import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { EYE_R, GRAVITY, SHIP_R, STEP, g, laser_state, new_game, solid, step } from '../src/games/moon-cave/sim.ts'

// An automatic pilot flies the real physics: it searches a way down and tips the thrusters to follow it.
const CELL = 8, COLS = 40, AHEAD = 45, BEHIND = 12

const RIM = Array.from({ length: 12 }, (_, i) => [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)])
function clear(x: number, y: number, r: number) {
  for (const [dx, dy] of RIM) if (solid(x + r * dx, y + r * dy)) return false
  return true
}

/** The point a few cells along the shortest way to the deepest reachable place. */
function way_down(): [number, number] {
  const top = Math.trunc(g.y / CELL) - BEHIND
  const from: number[] = Array((AHEAD + BEHIND) * COLS).fill(-1)
  const start = BEHIND * COLS + Math.trunc(g.x / CELL)
  const queue = [start]
  from[start] = start
  let deepest = start
  for (const c of queue) {
    if (Math.trunc(c / COLS) > Math.trunc(deepest / COLS)) deepest = c
    const col = c % COLS
    const near = Math.abs(col - (start % COLS)) < 3 && Math.abs(Math.trunc(c / COLS) - BEHIND) < 3 // it may touch rock now
    for (const n of [c + COLS, col < COLS - 1 ? c + 1 : -1, col > 0 ? c - 1 : -1, c - COLS])
      if (n >= 0 && n < from.length && from[n] < 0 && clear((n % COLS) * CELL + 4, (top + Math.trunc(n / COLS)) * CELL + 4, near ? 4 : SHIP_R + 5)) {
        from[n] = c
        queue.push(n)
      }
  }
  const path = [deepest]
  while (path[0] !== start) path.unshift(from[path[0]])
  const at = (i: number): [number, number] => [(path[i] % COLS) * CELL + 4, (top + Math.trunc(path[i] / COLS)) * CELL + 4]
  const straight = ([x, y]: [number, number]) => [0.25, 0.5, 0.75].every((t) => clear(g.x + (x - g.x) * t, g.y + (y - g.y) * t, SHIP_R + 1))
  let i = Math.min(5, path.length - 1)
  while (i > 2 && !straight(at(i))) i-- // never cut a corner
  return at(Math.min(i, path.length - 1))
}

let owed = [0, 0], goal: [number, number] = [0, 0], ticks = 0

function autopilot(speed: number) {
  if (ticks++ % 20 === 0) {
    const e = g.eye
    if (e?.state === 'fight') { // keep the eye between the ship and the missile
      const m = g.things.find((t) => t.kind === 'missile') ?? { x: e.x, y: e.ey - 1 }
      const a = Math.atan2(e.ey - m.y, e.x - m.x)
      goal = [Math.max(35, Math.min(285, e.x + 62 * Math.cos(a))), Math.max(e.y + 30, Math.min(e.y + 170, e.ey + 62 * Math.sin(a)))]
      const x = goal[0] - g.x, y = goal[1] - g.y // fly around it, not through
      if (Math.hypot(e.x - g.x, e.ey - g.y) < EYE_R + 35 && x * (e.x - g.x) + y * (e.ey - g.y) > 0) {
        const s = Math.sign((e.x - g.x) * y - (e.ey - g.y) * x) || 1
        goal = [g.x - s * (e.ey - g.y), g.y + s * (e.x - g.x)]
      }
    } else goal = way_down()
    if (g.landed) goal[1] = g.y - 25 // take off first
  }
  const dx = goal[0] - g.x, dy = goal[1] - g.y, d = Math.max(20, Math.hypot(dx, dy))
  const side = ((dx / d) * speed - g.vx) * 2, up = GRAVITY - ((dy / d) * speed - g.vy) * 3
  const unit = 72 / (1 + 0.04 * g.cargo) // lift of one thruster
  return [up / 2 + side / 2, up / 2 - side / 2].map((want, i) => {
    owed[i] = Math.max(-0.1, Math.min(0.1, owed[i])) + Math.max(0, Math.min(1, want / unit)) * STEP
    if (owed[i] <= 0) return false
    owed[i] -= STEP
    return true
  }) as [boolean, boolean]
}

if (isMainThread) test('thrusters: one pushes up and away and leans the ship, both lift it straight', () => {
  const after = (left: boolean, right: boolean) => {
    new_game(5)
    const x = g.x, y = g.y
    for (let i = 0; i < 40; i++) step(left, right)
    return { x: g.x - x, y: g.y - y, angle: g.angle }
  }
  const l = after(true, false), r = after(false, true), both = after(true, true)
  assert.ok(l.x > 2 && l.y < 0 && l.angle > 0.1, JSON.stringify(l))
  assert.ok(Math.abs(l.x + r.x) < 0.01 && Math.abs(l.angle + r.angle) < 0.01)
  assert.ok(Math.abs(both.x) < 0.01 && Math.abs(both.angle) < 0.01 && both.y < l.y)
  assert.ok(Math.abs(after(false, false).y) <= 1.5, 'stands still without thrust')
})

const DEPTH = 750, CAVES = 30, WORKERS = 5

/** Flies one cave down to DEPTH, past both kinds of boss. Returns what went wrong, or ''. */
function fly_cave(seed: number) {
  new_game(seed * 7919)
  owed = [0, 0]
  let crowd = 0
  for (let t = 0; t < 40000 && g.deepest < DEPTH; t++) {
    g.hull = 50 // it does not dodge creatures
    g.fuel = Math.max(g.fuel, 20)
    step(...autopilot(g.worm ? 75 : 50))
    crowd = Math.max(crowd, g.things.length)
  }
  if (g.deepest < DEPTH) return `cave ${seed}: stuck at ${g.deepest} m, x ${g.x | 0} y ${g.y | 0}, cargo ${g.cargo}, boss ${JSON.stringify(g.eye)}`
  return g.bosses === 2 && crowd < 80 ? '' : `cave ${seed}: ${g.bosses} bosses, ${crowd} things`
}

if (!isMainThread) parentPort!.postMessage(workerData.map(fly_cave).filter(Boolean))
else test('the autopilot gets through 30 random caves, past both kinds of boss', async () => {
  const failed = await Promise.all(Array.from({ length: WORKERS }, (_, w) => new Promise<string[]>((done, fail) => {
    const workerData = Array.from({ length: CAVES / WORKERS }, (_, i) => 1 + w + i * WORKERS)
    new Worker(new URL(import.meta.url), { workerData }).on('message', done).on('error', fail)
  })))
  assert.deepEqual(failed.flat(), [])
})

if (isMainThread) test('landing on a pad refuels, repairs and pays n * n for the cargo', () => {
  new_game(3)
  const pad = g.pads[0]
  Object.assign(pad, { used: false })
  Object.assign(g, { y: g.y - 10, fuel: 10, hull: 1, cargo: 6 })
  for (let i = 0; i < 400; i++) step(false, false)
  assert.deepEqual([g.pad, g.fuel, g.hull, g.cargo, g.score], [pad, 100, 2, 0, 180])
})

if (isMainThread) test('fast impacts cost hull, and an empty tank ends the game', () => {
  new_game(3)
  g.vy = 120
  g.y -= 10
  for (let i = 0; i < 30; i++) step(false, false)
  assert.equal(g.hull, 2)
  new_game(3)
  g.pads = []
  g.fuel = 0
  for (let i = 0; i < 300; i++) step(true, true)
  assert.equal(g.cause, 'OUT OF FUEL')
})

if (isMainThread) test('a spitter shoots, and a beaten sentinel leaves relics', () => {
  new_game(3)
  const thing = { vx: 0, vy: 0, t: 2.39, on: true }
  g.things = [{ ...thing, kind: 'spitter', x: g.x + 60, y: g.y - 40 }]
  for (let i = 0; i < 5; i++) step(false, false)
  assert.deepEqual(g.things.map((t) => t.kind), ['spitter', 'shot'])

  g.eye = { y: -60, x: 160, ey: 40, t: 0, hp: 1, state: 'fight', hit: 0 }
  g.things = [{ ...thing, t: 0, kind: 'missile', x: 160, y: 65, vy: -78 }]
  for (let i = 0; i < 40; i++) step(false, false)
  assert.equal(g.eye.state, 'dead')
  assert.equal(g.things.filter((t) => t.kind === 'relic').length, 3)
})

if (isMainThread) test('a laser gate hurts only while it burns, and stays open long enough to pass', () => {
  const seen = { open: 0, warn: 0, on: 0 }
  for (let i = 0; i < 310; i++) {
    new_game(3)
    g.things = [{ kind: 'laser', x: 160, y: g.y, vx: 0, vy: 0, t: i * STEP, on: false }]
    step(false, false)
    const state = laser_state(g.things[0])
    seen[state]++
    assert.equal(g.hull, state === 'on' ? 2 : 3, state)
  }
  assert.ok((seen.open + seen.warn) * STEP > (3 * 2 * SHIP_R) / 50, 'three times what a ship at 50 px/s needs')
})
