// Bunny Run without the drawing: world generator, dangers and the bunny's rules, ported from the firmware's bunny.c.
// World units are cells: x to the right (0 = middle), z forward (row r spans r - 0.5 to r + 0.5).
import { rnd } from '../../rnd.ts'

// Feel of the game, tuned on the badge.
export const HOP = 0.16 // seconds per hop
const CAR_SPEED = 1.3 // cells/s at the start...
const CAR_SPEED_UP = 2.2 // ...plus at most this much later on
const LOG_SPEED = 0.6
const LOG_SPEED_UP = 0.8
export const TRAIN_SPEED = 20
export const TRAIN_SPEED_UP = 6
export const TRAIN_WARNING = 1 // seconds of warning before a train or police car comes into view
export const POLICE_SPEED = 6 // at least; otherwise twice the usual
export const PAD_TIME = 1 // seconds until a lily pad sinks under the bunny
const FOX_WALK = 1.2 // cells/s on patrol
const FOX_RUN = 4
const FOX_RUN_UP = 2
export const FOX_NOTICE = 0.5 // seconds before it starts running
const SWAMP_SLOW = 2 // times longer hops
export const WIND_EVERY = 14 // seconds between gusts, from row WIND_FROM on
export const WIND_WARNING = 1.5
export const CARROT = 5 // points
export const PATIENCE = 5 // the eagle comes after this many seconds in the open, plus up to 2 at random...
const PATIENCE_CUT = 2.5 // ...minus up to this much later on
export const DIVE = 1.5 // seconds from the eagle appearing to the catch

export const EDGE = 4 // columns -EDGE to EDGE can be hopped on
export const LOOP = 30 // lane length; wider than the farthest visible row, so nothing pops up
const TRACK = 110 // the same for railways: one train every 4 to 6 seconds
const BEAT = 60 // and for police cars
export const ALL = (1 << (2 * EDGE + 1)) - 1
const ROWS_KEPT = 32
export const START = 8
export const WIND_FROM = START + 30
const BACK = 6 // how far the bunny may retreat
const MAX_THINGS = 10

export type Ground = 'grass' | 'road' | 'river' | 'trench' | 'rail' | 'pond' | 'ice' | 'swamp' | 'geyser' | 'bridge'
export type Fate = '' | 'hit' | 'drowned' | 'swept' | 'caught' | 'eaten' | 'bitten' | 'blasted'

export type Row = {
  kind: Ground
  traffic: 'cars' | 'tractor' | 'police' // on a road
  fence: boolean // along the edge nearest to the player
  fox: boolean // patrols this row, x[0] = where on its round it starts
  carrot: number // column + EDGE + 1, 0 = none
  holes: number // bit mask: columns with a hole in the fence, or with a geyser
  open: number // bit mask: columns to stand on: planks, lily pads, the bridge, no rock, no hay bale
  speed: number // of the cars, logs or train, cells/s
  x: number[] // cars, logs, train; geysers and bridges: x[0] shifts their rhythm
  len: number[]
  tint: number[]
}

const rows: Row[] = []
export const row_at = (r: number) => rows[r & (ROWS_KEPT - 1)]
export function set_row(r: number, row: Partial<Row>) {
  return (rows[r & (ROWS_KEPT - 1)] = {
    kind: 'grass', traffic: 'cars', fence: false, fox: false, carrot: 0, holes: 0, open: ALL, speed: 0, x: [], len: [], tint: [], ...row,
  })
}

/** made: rows generated so far. now: seconds; everything on a timer is computed from it. */
export const world = { made: 0, now: 0 }

/** The bunny and all that reacts to it. Flat on purpose: the test copies it to explore many bunnies in one world. */
const fresh = () => ({
  x: 0, z: START, from_x: 0, to_x: 0, hop: 1, hop_time: HOP, // hop runs from 0 to 1, 1 = sitting
  slide: false,
  row: START, from_row: START, best: START, face_x: 0, face_z: 1,
  patience: 0, eagle: 0, // eagle: 0 = away, 1 = has the bunny
  sink: 0, // 0 to 1, how far the lily pad under the bunny has sunk
  fox_row: 0, // the last fox met; all others just patrol
  fox_x: 0, alert: 0, // alert: seconds since that fox saw the bunny
  bonus: 0,
  treat: 0, // seconds left to show the bonus
  fate: '' as Fate,
})
export const b = fresh()

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
/** Like C's lroundf(): halves go away from zero. */
export const round = (v: number) => (v < 0 ? -Math.round(-v) : Math.round(v))
const hardness = (r: number) => (r <= START ? 0 : (r - START) / (r - START + 80)) // 0 to 1

// ---- World ----

const add_row = (kind: Ground) => set_row(world.made++, { kind })

function random_columns(n: number) {
  let mask = 0
  while (n--) mask |= 1 << rnd(2 * EDGE + 1)
  return mask
}

function add_fence(l: Row) {
  l.fence = true
  l.holes = random_columns(hardness(world.made) < 0.4 ? 4 : 3)
}

function fill_lane(l: Row, speed: number, left: boolean) {
  const hard = hardness(world.made)
  l.speed = ((speed * (60 + rnd(91))) / 100) * (left ? -1 : 1) // every lane has its own multiplier
  for (let at = 0; l.x.length < MAX_THINGS;) {
    let len: number, gap: number
    if (l.kind === 'road') {
      len = rnd(4) ? 1.6 : 2.8 // car or truck
      gap = 4.5 - 1.5 * hard + rnd(40) / 10
    } else {
      len = 2.4 - 0.6 * hard + rnd(18) / 10
      gap = 1.4 + 0.6 * hard + rnd(15) / 10
    }
    if (at + len + gap > LOOP) break
    l.x.push(at + len / 2)
    l.len.push(len)
    l.tint.push(world.made > START + 25 ? rnd(256) : 128 + rnd(128)) // see is_croc()
    at += len + gap
  }
}

/** A lane with a single vehicle: a slow tractor dropping hay bales, or a police car. */
function special_lane(l: Row, traffic: 'tractor' | 'police') {
  const dir = rnd(2) ? 1 : -1
  l.traffic = traffic
  if (traffic === 'tractor') {
    l.len = [2.4]
    l.speed = dir * (0.9 + rnd(5) / 10)
    l.x = [dir * (rnd(6) - 14) - l.speed * world.now] // starts off screen
    l.open = random_columns(6)
  } else {
    l.len = [1.6]
    l.speed = dir * Math.max(POLICE_SPEED, 2 * (CAR_SPEED + CAR_SPEED_UP * hardness(world.made)))
    l.x = [rnd(BEAT)]
  }
}

/** One obstacle and the grass behind it. */
function add_section() {
  const first = world.made, hard = hardness(first)
  const pick = first < START + 4 ? 0 : rnd(first < START + 20 ? 15 : 19)
  const left = rnd(2)
  if (pick < 6) {
    for (let i = 0, lanes = 2 + rnd(2 + Math.trunc(3 * hard)); i < lanes; i++) {
      const l = add_row('road')
      const special = world.made > START + 15 ? rnd(12) : 2
      if (special < 2) special_lane(l, special ? 'tractor' : 'police')
      else fill_lane(l, CAR_SPEED + CAR_SPEED_UP * hard, rnd(2) === 1)
      if (i === 0 && !row_at(world.made - 2).fox && !rnd(4)) add_fence(l)
    }
  } else if (pick < 9) { // neighbours drift in opposite directions, so their logs always meet
    for (let i = 0, lanes = 1 + rnd(2 + Math.trunc(2 * hard)); i < lanes; i++)
      fill_lane(add_row('river'), LOG_SPEED + LOG_SPEED_UP * hard, (left ^ (i & 1)) === 1)
  } else if (pick < 11) add_row('trench').open = random_columns(hard < 0.4 ? 4 : 3)
  else if (pick < 13) {
    let path = rnd(2 * EDGE + 1)
    for (let n = 1 + rnd(3); n; n--) { // each row shares a pad column with the next, so there is a way
      const l = add_row('pond')
      l.open = random_columns(2) | (1 << path)
      path = clamp(path + rnd(3) - 1, 0, 2 * EDGE)
      l.open |= 1 << path
    }
  } else if (pick === 15) {
    const path = rnd(2 * EDGE + 1) // free of rocks all the way
    for (let n = 2 + rnd(2); n; n--) add_row('ice').open = random_columns(6) | (1 << path)
  } else if (pick === 16) {
    for (let n = 2 + rnd(3); n; n--) add_row('swamp')
  } else if (pick === 17) {
    for (let n = 1 + rnd(2); n; n--) {
      const l = add_row('geyser')
      l.holes = random_columns(12)
      l.x = [rnd(30) / 10]
    }
  } else if (pick === 18) {
    const left_side = rnd(2 * EDGE), phase = rnd(70)
    for (let n = 2 + rnd(2); n; n--) {
      const l = add_row('bridge')
      l.open = 3 << left_side
      l.x = [phase / 10]
    }
  } else
    for (let tracks = 1 + rnd(1 + Math.trunc(3 * hard)); tracks; tracks--) {
      const l = add_row('rail')
      l.speed = (TRAIN_SPEED + TRAIN_SPEED_UP * hard) * (rnd(2) ? 1 : -1)
      l.x = [rnd(TRACK)]
      l.len = [14 + rnd(8)]
      l.tint = [rnd(256)]
    }
  // Carrots lie among the dangers. Only the first row of ponds and ice can surely be reached everywhere.
  const kind = row_at(first).kind
  const risky = row_at(kind === 'pond' || kind === 'ice' ? first : first + rnd(world.made - first))
  if (risky.kind !== 'river' && rnd(2)) {
    let column: number
    do column = rnd(2 * EDGE + 1)
    while (!((risky.open >> column) & 1))
    risky.carrot = column + 1
  }
  let fox = world.made < START + 15 || rnd(2) === 1 // no fox in this section
  for (let i = 0, n = 1 + rnd(3); i < n; i++) {
    const before = row_at(world.made - 1)
    const l = add_row('grass')
    // Never right behind water, nor where the player would search for the hole in front of a fox.
    if ((before.kind === 'grass' || before.kind === 'road') && !before.fox && !rnd(3)) add_fence(l)
    else if (!fox && i < n - 1) { // always with free grass behind it
      l.fox = fox = true
      l.x = [rnd(140) / 10]
    }
  }
}

export function thing_x(l: Row, i: number) {
  const v = l.x[i] + l.speed * world.now, loop = l.kind === 'rail' ? TRACK : l.traffic === 'police' ? BEAT : LOOP
  return v - loop * Math.floor(v / loop + 0.5)
}

/** A train or police car. True from TRAIN_WARNING before it comes into view until it has left the columns the bunny can use. */
export function rushing(l: Row) {
  if (l.kind !== 'rail' && l.traffic !== 'police') return false
  const along = l.speed < 0 ? -thing_x(l, 0) : thing_x(l, 0), half = l.len[0] / 2
  return along + half > -12 - TRAIN_WARNING * Math.abs(l.speed) && along - half < EDGE + 1
}

const touches = (l: Row, x: number, margin: number) => l.len.some((len, i) => Math.abs(thing_x(l, i) - x) < len / 2 + margin)

export const in_mask = (mask: number, x: number) => ((mask >> (clamp(round(x), -EDGE, EDGE) + EDGE)) & 1) === 1
export const is_open = (l: Row, x: number) => in_mask(l.open, x)

/** The tractor drops its bales the first time it passes; they stay. */
export function has_bale(l: Row, x: number) {
  const dir = l.speed < 0 ? -1 : 1
  return l.traffic === 'tractor' && !is_open(l, x) && dir * round(x) < dir * (l.x[0] + l.speed * world.now)
}

/** Some river logs are crocodiles: safe to ride, except for the jaws at the leading end. */
export const is_croc = (l: Row, i: number) => l.kind === 'river' && l.tint[i] < 60 && l.len[i] > 2.4

const in_jaws = (l: Row, x: number) => l.len.some((len, i) => {
  const ahead = (x - thing_x(l, i)) * (l.speed < 0 ? -1 : 1), half = len / 2
  return is_croc(l, i) && ahead > half - 0.9 && ahead < half + 0.2
})

/** 0 = quiet, 1 = bubbling, 2 = erupting */
export function geyser(l: Row) {
  const t = (world.now + l.x[0]) % 3
  return t < 1.4 ? 0 : t < 2 ? 1 : 2
}

/** How far the drawbridge is raised, 0 to 1. Its lights blink for a second before it moves. */
export const bridge_time = (l: Row) => (world.now + l.x[0]) % 7
export function bridge_lift(l: Row) {
  const t = bridge_time(l)
  return clamp(Math.min(t - 5, 7 - t) / 0.3, 0, 1)
}

/** The bunny cannot hop there, but is not harmed either. */
const blocked = (l: Row, x: number) =>
  (l.kind === 'ice' && !is_open(l, x)) || has_bale(l, x) || (l.kind === 'bridge' && is_open(l, x) && bridge_lift(l) > 0)

/** Direction of the gust that is about to come, 0 = none. */
export function wind() {
  if (b.best < WIND_FROM || world.now % WIND_EVERY < WIND_EVERY - WIND_WARNING) return 0
  return (Math.trunc(world.now / WIND_EVERY) * 5) % 3 ? 1 : -1
}

const in_open = (l: Row) => l.kind !== 'road' && l.kind !== 'river' && l.kind !== 'rail'
export const score = () => b.best - START + b.bonus

/** Where on its round a fox is that has not seen the bunny; it walks right during the second half. */
export const fox_round = (l: Row) => (l.x[0] + FOX_WALK * world.now) % 14
/** Between -3.5 and 3.5. */
export const fox_patrol = (l: Row) => Math.abs(fox_round(l) - 7) - 3.5

const patience = (r: number) => PATIENCE - PATIENCE_CUT * hardness(r) + rnd(200) / 100

// ---- Rules ----

export function new_game() {
  world.made = 0
  world.now = 0
  while (world.made < START + 2) add_row('grass')
  while (world.made < START + 14) add_section()
  Object.assign(b, fresh(), { patience: patience(START) + 3 })
}

export function jump(dx: number, dz: number) {
  const to = b.row + dz, l = row_at(to)
  let x = b.x + dx
  b.face_x = dx
  b.face_z = dz
  if (dz < 0 && to < b.best - BACK) return
  const edge = row_at(dz > 0 ? to : b.row) // the row whose near edge is crossed
  if (dz && edge.fence && !in_mask(edge.holes, b.x)) return
  if (l.kind === 'river') {
    if (dx) x += l.speed * HOP // hop along with the log
  } else x = round(x)
  if (dx && Math.abs(x) > EDGE + 0.5) return
  if (l.kind !== 'river') x = clamp(x, -EDGE, EDGE)
  if (blocked(l, x)) return
  b.hop_time = HOP * (row_at(b.row).kind === 'swamp' ? SWAMP_SLOW : 1)
  b.slide = false
  if (dx && l.kind === 'ice')
    while (Math.abs(x + dx) <= EDGE && !blocked(l, x + dx)) {
      x += dx
      b.slide = true
      b.hop_time += HOP / 2
    }
  b.from_x = b.x
  b.to_x = x
  b.from_row = b.row
  b.row = to
  b.hop = 0
  b.sink = 0
}

function land() {
  const l = row_at(b.row)
  if (((l.kind === 'trench' || l.kind === 'pond' || l.kind === 'bridge') && !is_open(l, b.x)) || (l.kind === 'river' && !touches(l, b.x, 0.2)))
    b.fate = 'drowned'
  else if (l.kind === 'river' && in_jaws(l, b.x)) b.fate = 'bitten'
  if ((b.row > b.best && l.kind !== 'swamp') || !in_open(l)) b.patience = patience(b.row) // progress or cover shakes the eagle off
  if (b.row > b.best) b.best = b.row
  if (!b.fate && l.carrot && round(b.x) === l.carrot - EDGE - 1) {
    l.carrot = 0
    b.bonus += CARROT
    b.treat = 0.8
  }
  while (world.made < b.best + 14) add_section()
}

function move_fox(dt: number) {
  if (row_at(b.row).fox && b.fox_row !== b.row) {
    b.fox_row = b.row
    b.fox_x = fox_patrol(row_at(b.row))
    b.alert = 0
  }
  if (!b.fox_row) return
  const same = b.row === b.fox_row
  b.alert = same ? b.alert + dt : 0
  // The bunny may be far past the last fox, whose row is then reused. Nobody sees where that fox goes.
  const home = row_at(b.fox_row)
  const to = !same ? (home.fox ? fox_patrol(home) : b.fox_x) : b.alert > FOX_NOTICE ? b.x : b.fox_x
  const reach = (FOX_RUN + FOX_RUN_UP * hardness(b.fox_row)) * dt
  b.fox_x += clamp(to - b.fox_x, -reach, reach)
  if (round(b.z) === b.fox_row && Math.abs(b.fox_x - b.x) < 0.5) b.fate = 'eaten'
}

export function step(dt: number) {
  const gust = wind()
  world.now += dt
  if (b.fate) return
  if (gust && !wind() && b.hop >= 1) jump(gust, 0)
  b.treat -= dt
  let l = row_at(b.row)
  if (b.hop < 1) {
    b.hop = Math.min(1, b.hop + dt / b.hop_time)
    b.x = b.from_x + (b.to_x - b.from_x) * b.hop
    b.z = b.from_row + (b.row - b.from_row) * b.hop
    if (b.hop >= 1) land()
  } else if (l.kind === 'river') {
    b.x += l.speed * dt
    if (Math.abs(b.x) > EDGE + 0.6) b.fate = 'swept'
  } else if (l.kind === 'bridge' && bridge_lift(l) > 0) b.fate = 'drowned'
  else if (l.kind === 'pond') {
    b.sink += dt / PAD_TIME
    if (b.sink >= 1) b.fate = 'drowned'
  }
  if (!b.fate) move_fox(dt)
  if (b.fate) return
  l = row_at(round(b.z))
  if ((l.kind === 'road' || l.kind === 'rail') && touches(l, b.x, 0.2)) { b.fate = 'hit'; return }
  if (l.kind === 'geyser' && geyser(l) === 2 && in_mask(l.holes, b.x)) { b.fate = 'blasted'; return }
  if (in_open(l)) b.patience -= dt
  b.eagle = Math.max(0, b.eagle + (b.patience < 0 ? dt / DIVE : -2 * dt))
  if (b.eagle >= 1) b.fate = 'caught'
}
