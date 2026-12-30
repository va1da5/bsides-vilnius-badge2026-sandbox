import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seed } from '../src/rnd.ts'
import {
  ALL, CARROT, DIVE, EDGE, HOP, PAD_TIME, PATIENCE, POLICE_SPEED, START, TRAIN_SPEED, TRAIN_SPEED_UP, TRAIN_WARNING, WIND_EVERY, WIND_FROM, WIND_WARNING,
  b, fox_patrol, has_bale, is_croc, jump, new_game, round, row_at, rushing, score, set_row, step, wind, world,
} from '../src/games/bunny-run/sim.ts'

const wait = (seconds: number) => { for (; seconds > 0; seconds -= 0.02) step(0.02) }
const hop = (dx: number, dz: number, seconds = 0.3) => { jump(dx, dz); wait(seconds) }
/** A new game with the given row in front of the bunny. */
function facing(row: Parameters<typeof set_row>[1]) {
  new_game()
  return set_row(START + 1, row)
}
seed(1)

test('fences stop the bunny except at their holes', () => {
  facing({ fence: true, holes: 1 << (EDGE + 1) })
  hop(0, 1)
  assert.equal(b.row, START)
  hop(1, 0)
  hop(0, 1)
  assert.deepEqual([b.row, b.best, b.fate], [START + 1, START + 1, ''])
  hop(-1, 0)
  jump(0, -1)
  assert.equal(b.row, START + 1)
})

test('water: planks, drifting logs, crocodiles, sinking pads with a carrot', () => {
  facing({ kind: 'trench', open: 1 << EDGE })
  hop(0, 1)
  assert.equal(b.fate, '')
  hop(1, 0)
  assert.equal(b.fate, 'drowned')

  facing({ kind: 'river', speed: 1, x: [0], len: [3], tint: [200] })
  hop(0, 1, 1.16)
  assert.ok(!b.fate && b.x > 0.8 && b.x < 1.2, 'drifts with the log')
  hop(-1, 0)
  assert.equal(b.fate, '')
  wait(8)
  assert.equal(b.fate, 'swept')

  for (const side of [-1, 1]) { // swimming right: jaws in front, safe behind
    facing({ kind: 'river', speed: 0.01, x: [-side], len: [3], tint: [0] })
    hop(0, 1)
    assert.equal(b.fate, side > 0 ? 'bitten' : '')
  }

  facing({ kind: 'pond', open: 3 << EDGE, carrot: EDGE + 2 })
  hop(0, 1, PAD_TIME)
  assert.deepEqual([b.fate, score()], ['', 1])
  hop(1, 0, PAD_TIME) // a fresh pad, with a carrot on it
  hop(-1, 0)
  hop(1, 0)
  assert.deepEqual([b.fate, score()], ['', 1 + CARROT]) // only once
  wait(PAD_TIME)
  assert.equal(b.fate, 'drowned')
})

test('traffic: cars, trains and police are warned of, bales block', () => {
  facing({ kind: 'road', speed: 2, x: [-4], len: [1.6] })
  hop(0, 1, 0.5)
  assert.equal(b.fate, '')
  wait(2)
  assert.equal(b.fate, 'hit')

  for (const row of [
    { kind: 'rail', speed: TRAIN_SPEED + TRAIN_SPEED_UP, x: [-50], len: [14] },
    { kind: 'rail', speed: -TRAIN_SPEED - TRAIN_SPEED_UP, x: [50], len: [14] },
    { kind: 'road', traffic: 'police', speed: POLICE_SPEED, x: [-25], len: [1.6] },
  ] as const) {
    const l = facing({ ...row, x: [...row.x], len: [...row.len] })
    assert.ok(!rushing(l))
    jump(0, 1)
    let warned = 0
    for (let i = 0; i < 600 && !b.fate; i++) {
      step(0.01)
      if (rushing(l)) warned += 0.01
    }
    assert.ok(b.fate === 'hit' && warned > TRAIN_WARNING)
    wait(1.5)
    assert.ok(!rushing(l))
  }

  const l = facing({ kind: 'road', traffic: 'tractor', speed: 1, x: [-5], len: [2.4], open: 1 })
  assert.ok(!has_bale(l, 0))
  wait(7)
  assert.deepEqual([0, 1, 3, -EDGE].map((x) => has_bale(l, x)), [true, true, false, false])
  jump(0, 1)
  assert.equal(b.row, START)
})

test('ice slides to a rock, swamp is slow, geysers and drawbridges keep time, wind pushes one column', () => {
  facing({ kind: 'ice', open: ALL & ~(1 << (EDGE + 3)) })
  hop(0, 1)
  hop(1, 0, 1)
  assert.deepEqual([b.fate, b.x], ['', 2])
  hop(-1, 0, 1)
  assert.equal(b.x, -EDGE)
  set_row(START + 2, { kind: 'ice', open: ALL & ~1 })
  jump(0, 1)
  assert.equal(b.row, START + 1)

  facing({ kind: 'swamp' })
  set_row(START + 2, { kind: 'swamp' })
  b.patience = 5
  hop(0, 1)
  hop(0, 1, HOP * 1.5)
  assert.ok(b.hop < 1)
  wait(HOP)
  assert.ok(b.hop === 1 && b.patience < 5)

  for (const vent of [0, 1]) {
    facing({ kind: 'geyser', holes: vent << EDGE, x: [0] })
    hop(0, 1, 1.9)
    assert.equal(b.fate, '')
    wait(0.3)
    assert.equal(b.fate, vent ? 'blasted' : '')
  }

  facing({ kind: 'bridge', open: 3 << EDGE, x: [0] })
  hop(0, 1, 4.9)
  assert.equal(b.fate, '')
  wait(0.3)
  assert.equal(b.fate, 'drowned')
  facing({ kind: 'bridge', open: 3 << EDGE, x: [5.5] }) // raised, it cannot be entered
  hop(0, 1, 1.6)
  assert.equal(b.row, START)
  hop(0, 1)
  assert.deepEqual([b.row, b.fate], [START + 1, ''])

  new_game()
  assert.equal(wind(), 0)
  b.best = WIND_FROM
  world.now = WIND_EVERY - WIND_WARNING + 0.1
  const gust = wind()
  assert.ok(gust)
  wait(WIND_WARNING + 0.3)
  assert.deepEqual([wind(), b.x], [0, gust])
})

test('the fox gives time to leave its row, the eagle comes for those who wait', () => {
  for (const stay of [false, true]) {
    const l = facing({ fox: true, x: [0] })
    set_row(START + 2, {})
    hop(0, 1, 0.6)
    assert.deepEqual([b.fate, b.fox_row], ['', START + 1])
    if (!stay) jump(0, 1)
    wait(1.5)
    assert.equal(b.fate, stay ? 'eaten' : '')
    if (!stay) assert.ok(Math.abs(b.fox_x - fox_patrol(l)) < 0.1, 'back on patrol')
  }
  new_game()
  wait(PATIENCE + 2.9)
  assert.equal(b.fate, '')
  wait(DIVE + 2.3)
  assert.equal(b.fate, 'caught')
})

const TICK = 0.3 // slower than a hop, so a person can do it too
const MOVES = [[0, 0], [0, 1], [0, -1], [-1, 0], [1, 0]]
const seen: Record<string, number> = {}
const see = (what: string) => { seen[what] = (seen[what] ?? 0) + 1 }

/** Follows every bunny that could still be alive, one decision each TICK. Returns the row reached. */
function explore(goal: number) {
  type Bunny = typeof b
  const worth = (s: Bunny) => s.patience - s.eagle + 10 * s.hop
  let alive = new Map<number, Bunny>([[0, { ...b }]]), front = START
  while (alive.size && front < goal) {
    const begin = world.now, next = new Map<number, Bunny>()
    let reached = front
    for (const from of alive.values()) {
      if (from.row < front - 5) continue // too far behind, its rows are about to be reused
      for (const [dx, dz] of from.hop < 1 ? MOVES.slice(0, 1) : MOVES) { // no choice while still hopping
        Object.assign(b, from)
        world.now = begin
        if (dx || dz) jump(dx, dz)
        for (let k = 0; k < 15; k++) step(TICK / 15)
        if (b.bonus > from.bonus) see('carrot')
        if (b.fate) continue
        const place = b.row * 100 + round((b.x + EDGE + 1) * 4), other = next.get(place)
        if (!other || worth(other) < worth(b)) next.set(place, { ...b })
        reached = Math.max(reached, b.row)
      }
    }
    world.now = begin + TICK
    for (; front < reached; front++) {
      const l = row_at(front + 1)
      see(l.kind)
      if (l.kind === 'road') see(l.traffic)
      if (l.fox) see('fox')
      l.len.forEach((_, i) => { if (is_croc(l, i)) see('crocodile') })
    }
    alive = next
  }
  return front
}

test('40 random worlds can be crossed for 400 rows with one move per 0.3 s', () => {
  for (let world = 1; world <= 40; world++) {
    seed(world * 7919)
    new_game()
    const reached = explore(START + 400)
    assert.ok(reached >= START + 400, `world ${world}: stuck at row ${reached - START}`)
  }
  for (const what of ['grass', 'road', 'river', 'trench', 'rail', 'pond', 'ice', 'swamp', 'geyser', 'bridge', 'cars', 'tractor', 'police', 'fox', 'crocodile', 'carrot'])
    assert.ok(seen[what] > 100, `${what}: ${seen[what]}`)
})
