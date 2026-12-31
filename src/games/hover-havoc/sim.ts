// Hover Havoc without the drawing: the track, its scenery and how the car drives. No drawing, so tests can drive it.
// Units: metres and seconds. z runs along the road, x to the right of its middle, y up.

import { HARBOUR, ION, NEBULA, SERPENT, STORM, type Ring } from './rings.ts'

// ---- Feel ----
export const STEP = 0.01
export const MAX_SPEED = 60
const ACCEL = 24
const BOOST = 1.3 // times the top speed
export const BOOST_TIME = 3 // s
const BOOST_ACCEL = 60
export const FULL = 40 // good deeds that earn a nitro
// The car eases off by itself before bends, so that this much of the steering is enough to hold them.
const EFFORT = 0.65, EASE = 30 // EASE = how hard it slows down for that; EFFORT is the rivals', the player's is in VEHICLES
const GRASS_SPEED = 12, GRASS_DRAG = 100 // leaving the road costs most of the speed within half a second
const CHOKE = 1, CHOKED = 0.25 // for a second after the grass only a quarter of the power
const STEER = 21 // m/s sideways at full tilt and full speed
const DEAD_ZONE = 0.03, FULL_TILT = 0.28 // g; 0.28 is about 16 degrees
const STEER_LAG = 18 // higher = more direct
const STEER_SLOW = 25 // m/s: below this the car still steers as if it drove that fast, to get back on the road
const PUSH = 28 // how hard curves push outwards; grows with the square of the speed
const GRAVITY = 36 // also decides how early a crest throws the car
const JUMP = 11.5
const JUMP_EARLY = 0.15 // a press this long before landing still counts

export const ROAD = 4.6 // half the width
export const LIMIT = ROAD + 4.5 // the car gets no further, the crowd stands behind it
export const CAR = 0.9 // half the width
export const WALL = ROAD + 0.7 // where a track has walls instead of grass
const SCRAPE = 60, SCRAPED = 28 // m/s lost per second along a wall, and the least that is left
const HEADROOM = 2.4 // m a car can rise in the tunnel

/** Speed at which a bend of 1 m radius could be held with full steering; divide by the bend. */
const GRIP = STEER / PUSH
const HOLD = EFFORT * GRIP

/**
 * The player's choice is the difficulty. top = m/s, effort = part of the steering that bends need, keep = speed left after a hit,
 * rivals = their speed, pause = time between their attacks, save = added to the track's save name.
 */
export const VEHICLES = [
  { name: 'DRIFTER', level: 'EASY', top: 54, effort: 0.5, keep: 0.65, rivals: 0.87, pause: 1.6, save: '-easy' },
  { name: 'NOVA', level: 'MEDIUM', top: MAX_SPEED, effort: EFFORT, keep: 0.4, rivals: 1, pause: 1, save: '' },
  { name: 'WRAITH', level: 'HARD', top: 68, effort: 0.9, keep: 0.25, rivals: 1.2, pause: 0.75, save: '-hard' },
]
export let vehicle = VEHICLES[1]
export const select_vehicle = (which: number) => { vehicle = VEHICLES[which] }

// ---- Track ----
export const SEG = 4
export const START = 6 // segment
export const VIEW = 45 // segments drawn ahead
const RUN_OUT = VIEW + 65 // segments behind the finish: the fastest car with nitro needs 55 to stop, and still looks ahead

export type Kind = 'crystal' | 'palm' | 'rock' | 'reed' | 'crowd' | 'arrow' | 'pylon' | 'gate'
  | 'meteor' | 'habitat' | 'monolith' | 'probe' | 'crater' // Nebula Ring
  | 'blossom' | 'arch' | 'lantern' | 'bridge' // Twin Serpent
  | 'amber' | 'spire' | 'column' // Ion Temple
  | 'tower' | 'yacht' | 'glint' | 'lamp' // Neon Harbour
  | 'pine' | 'coil' | 'boulder' // Storm Peaks
export type Thing = { kind: Kind; x: number; size: number; look: number }

/** Bend of each segment, 1 / radius, positive = right. */
export const curve: number[] = []
/** Road height at the start of each segment. */
export const height: number[] = []
export const things: Thing[][] = []
export const LINE = START + 4 // segment with the start line
export let FINISH = 0
export let tunnel = [0, 0] // segments, from and to
/** At most one coin per segment: where it is across the road, NaN = none, and how high. */
export const coin_x: number[] = []
export const coin_up: number[] = []
/** Power-ups: two per row, left and right, at [segment * 2] and [segment * 2 + 1]. 0 = none. */
export const pickups: number[] = []
export const PICKUP_X = 2.2

export function hash(n: number) {
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d)
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39)
  return (n ^ (n >>> 15)) >>> 0
}

// ---- The track seen from above ----

let outline: number[] = [] // x to the east, y to the north in metres, from the start line to the finish
let starts: number[] = [] // metres from the line to each point
const px = (i: number) => outline[i * 2], py = (i: number) => outline[i * 2 + 1]

function measure() {
  starts = [0]
  for (let i = 1; i < outline.length / 2; i++) starts.push(starts[i - 1] + Math.hypot(px(i) - px(i - 1), py(i) - py(i - 1)))
  return starts[starts.length - 1]
}

/** East and north in metres after t = 0..1 of the way. */
export function map_at(t: number): [number, number] {
  const d = Math.min(0.99999, Math.max(0, t)) * starts[starts.length - 1]
  let i = 0
  while (starts[i + 1] <= d) i++
  const u = (d - starts[i]) / (starts[i + 1] - starts[i])
  return [px(i) + (px(i + 1) - px(i)) * u, py(i) + (py(i + 1) - py(i)) * u]
}

/** How much of the track lies behind this z, 0..1. */
export const progress = (z: number) => Math.min(1, Math.max(0, (z / SEG - LINE) / (FINISH - LINE)))

function road(segments: number, bend = 0, climb = 0) {
  const from = height[height.length - 1]
  for (let i = 0; i < segments; i++) {
    const t = (i + 0.5) / segments
    curve.push(bend * Math.min(1, t * 4, (1 - t) * 4)) // eases in and out
    height.push(from + (climb * (1 - Math.cos((Math.PI * (i + 1)) / segments))) / 2)
  }
}

/** Crests of 7 m in 12 segments, or 3.5 m in 8, make a fast car hop. Returns where the crowds stand. */
function glow_meadow() {
  road(28)
  road(35, 0.002)
  road(10, 0, 3)
  road(10, 0, -3)
  road(40, -0.003, 6)
  road(12, 0, 7)
  road(12, 0, -7)
  road(40, 0.0045, -4)
  road(25, -0.004)
  road(25, 0.004, 3)
  for (let i = 0; i < 3; i++) {
    road(8, 0, 3.5)
    road(8, 0, -3.5)
  }
  road(45, -0.004, -5)
  road(12, 0, 7)
  road(12, 0, -7)
  road(30)
  road(60, 0.005, 6) // the second half: longer and sharper bends
  road(35, -0.0055)
  road(35, 0.0055, -6)
  road(20)
  for (let i = 0; i < 2; i++) {
    road(12, 0, 7)
    road(12, 0, -7)
  }
  road(70, -0.005, 4)
  road(30, 0.003)
  for (let i = 0; i < 3; i++) {
    road(8, 0, 3.5)
    road(8, 0, -3.5)
  }
  road(50, 0.0045, -4)
  road(35)
  FINISH = curve.length
  outline = [0, 0]
  for (let i = LINE, turned = 0, east = 0, north = 0; i < FINISH; i++) {
    turned += curve[i] * SEG
    east += Math.sin(turned) * SEG
    north += Math.cos(turned) * SEG
    if (i % 8 === 0 || i === FINISH - 1) outline.push(east, north)
  }
  road(RUN_OUT) // room to roll out, and something to see
  return [[8, 24], [112, 136], [212, 256], [396, 430], [520, 560], [690, 730], [FINISH - 24, FINISH + 12]]
}

// The rings are drawn as outlines. Their tightest radii would bend the road off the screen, so bends are squeezed
// to MAX_BEND at most: hairpins become merely tight, gentle bends get up to 1.4 times sharper, so that they can be felt.
const MAX_BEND = 0.015, SQUEEZE = 0.0105
const SMOOTH = 14 // m, spreads the angles of the outline over the road
const RISE_SCALE = 2 // 13 m would hardly show

function lay(ring: Ring) {
  outline = [...ring.points, ring.points[0], ring.points[1]]
  const lap = Math.round(measure() / SEG), bends: number[] = Array(lap).fill(0), legs = ring.points.length / 2
  for (let i = 0; i < legs; i++) {
    const before = (i + legs - 1) % legs
    const angle = Math.atan2(py(before + 1) - py(before), px(before + 1) - px(before)) - Math.atan2(py(i + 1) - py(i), px(i + 1) - px(i))
    const right = angle - Math.round(angle / (2 * Math.PI)) * 2 * Math.PI
    for (let k = -12; k <= 12; k++) { // a bell curve around the point
      const seg = Math.floor(starts[i] / SEG) + k, off = ((seg + 0.5) * SEG - starts[i]) / SMOOTH
      bends[(seg + lap) % lap] += (right * Math.exp((-off * off) / 2)) / (SMOOTH * Math.sqrt(2 * Math.PI))
    }
  }
  const { rise: up } = ring, rise = (i: number) => (up[(i + up.length - 1) % up.length] + 2 * up[i % up.length] + up[(i + 1) % up.length]) / 4
  FINISH = LINE + lap
  height.length = 0
  for (let i = 0; i <= FINISH + RUN_OUT; i++) { // the lap closes: behind the finish it starts again
    const at = (i - LINE + lap) % lap, b = bends[at], t = (at / lap) * up.length, k = Math.floor(t), u = t - k
    height.push(RISE_SCALE * (rise(k) + (rise(k + 1) - rise(k)) * u * u * (3 - 2 * u)))
    if (i < FINISH + RUN_OUT) curve.push(Math.sign(b) * MAX_BEND * (1 - Math.exp(-Math.abs(b) / SQUEEZE)))
  }
  const segment = (metres: number) => LINE + Math.round(metres / SEG)
  for (const crest of ring.crests ?? []) for (let k = -12; k <= 12; k++) height[segment(crest) + k] += 3 * (1 + Math.cos((k / 12) * Math.PI))
  if (ring.tunnel) tunnel = ring.tunnel.map(segment)
  if (ring.bridge) bridge = segment(ring.bridge)
  return ring.stands.map(([from, to]) => [segment(from), segment(to)])
}

type Track = {
  name: string; save: string
  build: () => number[][]
  far: Kind[] // by look
  near: Kind; low: Kind
  walls?: boolean // instead of grass
  medals?: number[]
}
export const TRACKS: Track[] = [
  { name: 'GLOW MEADOW', save: 'cosmo-karts', build: glow_meadow, far: ['rock', 'crystal', 'palm', 'palm'], near: 'crystal', low: 'reed' },
  { name: 'NEBULA RING', save: 'cosmo-nebula', build: () => lay(NEBULA), far: ['habitat', 'monolith', 'meteor', 'meteor'], near: 'probe', low: 'crater', medals: [6000, 12000, 18000] },
  { name: 'TWIN SERPENT', save: 'cosmo-serpent', build: () => lay(SERPENT), far: ['arch', 'blossom', 'blossom', 'blossom'], near: 'lantern', low: 'reed' },
  { name: 'ION TEMPLE', save: 'cosmo-ion', build: () => lay(ION), far: ['spire', 'column', 'amber', 'amber'], near: 'column', low: 'reed' },
  { name: 'NEON HARBOUR', save: 'cosmo-harbour', build: () => lay(HARBOUR), far: ['yacht', 'glint', 'tower', 'tower'], near: 'glint', low: 'glint', walls: true },
  { name: 'STORM PEAKS', save: 'cosmo-storm', build: () => lay(STORM), far: ['coil', 'boulder', 'pine', 'pine'], near: 'boulder', low: 'reed' },
]
/** Points for bronze, silver and gold, with every vehicle. */
const MEDALS = [3000, 6000, 10000]
export const medals = () => track.medals ?? MEDALS
/** 0 = none, 1..3 = bronze, silver, gold. */
export const medal = (score: number) => medals().filter((points) => score >= points).length

/** Grand Prix: all tracks in this order, the longest last. Only the podium goes on, and the rivals get faster. */
export const CUP = [0, 3, 2, 5, 4, 1]
export const PODIUM = 3
export const cup_heat = (round: number) => 1 + round * HEAT
const HEAT = 0.03

let bridge = 0 // segment below another part of the track, 0 = none
export let track = TRACKS[0]

/** Rows of coins: on the outside of bends, where the risk is, else in a lane. Every third row on a straight hangs in the air. */
function place_coins() {
  coin_x.length = coin_up.length = pickups.length = 0
  for (let i = 0; i < curve.length; i++) coin_x.push(NaN), coin_up.push(0), pickups.push(0, 0)
  for (let i = LINE + 16, row = 0; i < FINISH - 14; row++) {
    const h = hash(i + 500), bend = curve[i + 4], high = row % 3 === 2 && Math.abs(bend) < 0.0025
    const x = Math.abs(bend) > 0.0025 ? -Math.sign(bend) * (ROAD - 1.2) : ((h % 3) - 1) * 2.6
    for (let k = 0; k < (high ? 3 : 6); k++, i += 2) {
      coin_x[i] = x
      coin_up[i] = high ? 1.7 : 0
    }
    if (row % 2 === 0) { // two different power-ups to choose from
      const first = (h >>> 8) % 5
      pickups[(i + 5) * 2] = 1 + first
      pickups[(i + 5) * 2 + 1] = 1 + ((first + 1 + ((h >>> 12) % 4)) % 5)
    }
    i += 12 + ((h >>> 4) % 8)
  }
}

export const in_tunnel = (segment: number) => segment >= tunnel[0] && segment < tunnel[1]

export function select_track(which: number) {
  track = TRACKS[which]
  curve.length = things.length = 0
  height.length = 1
  height[0] = 0
  tunnel = [0, 0]
  bridge = 0
  const crowds = track.build()
  measure()
  place_coins()
  for (let i = 0; i < curve.length; i++) {
    const here: Thing[] = []
    if (!in_tunnel(i)) for (const side of [-1, 1]) {
      const h = hash(i * 2 + (side + 1) / 2 + 7), look = (h >>> 8) & 3, some = ((h >>> 12) & 15) / 15
      const add = (kind: Kind, x: number, size: number) => here.push({ kind, x: side * x, size, look })
      const crowd = crowds.some(([a, b]) => i >= a && i < b)
      if (crowd && i % 2 === 0) add('crowd', LIMIT + 1.5 + some, 1)
      if (h % 5 === 0) add(track.far[look], LIMIT + 4 + some * 9, look === 1 ? 2 + some : 1 + some * 0.6)
      if (Math.abs(curve[i]) > 0.0025 && curve[i] * side < 0) {
        if (i % 5 === 0) add('arrow', ROAD + 1.7, 1) // on the outside
      } else if (i > LINE && !crowd && h % 9 === 1) add(track.near, ROAD + 2.2 + some * 2, 0.8 + some * 0.5)
      else if (h % 3 === 2) add(track.low, ROAD + 1.2 + some * 6, 1)
      if (track.walls ? i % 12 === 0 : i % 4 === 0) add(track.walls ? 'lamp' : 'pylon', ROAD + 0.8, 1) // regular, so that they show the speed
    }
    if (i === LINE || i === FINISH) here.push({ kind: 'gate', x: 0, size: 1, look: i === FINISH ? 1 : 0 })
    if (i === bridge && bridge) here.push({ kind: 'bridge', x: 0, size: 1, look: 0 })
    things.push(here)
  }
}

const slope_of = (i: number) => (height[i + 1] - height[i]) / SEG

export function ground(z: number) {
  const i = Math.max(0, Math.min(curve.length - 1, Math.floor(z / SEG)))
  return height[i] + slope_of(i) * (z - i * SEG)
}

/** Without the kinks between segments, or the car would hop at each of them. */
function slope(z: number) {
  const t = Math.max(0, Math.min(curve.length - 1.001, z / SEG - 0.5)), i = Math.floor(t)
  return slope_of(i) + (slope_of(i + 1) - slope_of(i)) * (t - i)
}

// ---- Car ----

const RADIUS: Partial<Record<Kind, number>> = { crystal: 0.7, arrow: 0.5, probe: 0.6, lantern: 0.5, column: 0.6, boulder: 0.8 } // only these are solid

// ---- Power-ups ----

export const NONE = 0, NITRO = 1, COMET = 2, PULSE = 3, MINE = 4, SHIELD = 5
export const POWERS = ['', 'NITRO', 'COMET', 'PULSE', 'MINE', 'SHIELD']
const HIT = 150, BLOCKED = 50 // points
const COMET_SPEED = 100 // of the player's
const COMET_CLOSING = 22 // m/s faster than the player, of those that hunt the player: slow enough to react
const PULSE_REACH = 18 // m
export const SHIELD_TIME = 6
const TOSS = 0.5 // s a thrown mine flies, harmless
const LOW = 0.9 // m: whoever is higher jumps over comets and mines
const STUN = 1.3 // s a rival spins
const FIRST_ATTACK = 14 // s
const MAX_SHOTS = 8

/** A comet or a mine. owner and target: -1 = the player, 0..3 = a rival, -2 = nobody. */
export type Shot = { kind: number; z: number; x: number; owner: number; target: number; age: number; from_z: number; from_x: number }

export const RIVALS = 4
export type Rival = {
  z: number; x: number; speed: number
  vx: number // sideways
  aim: number // x it steers to
  dodge: number // seconds left to keep aim, while it gets past somebody
  turbo: boolean
  stun: number // seconds left of spinning
  lead: number // the most it was ahead since it was last overtaken; -1 = overtaken and not yet 8 m ahead again
}
// Top speeds on a straight; the player reaches MAX_SPEED.
const PACE = [58, 56.5, 55, 53.5]
// Now and then one gets a boost and passes the player, who can win the points for overtaking again.
const TURBO = 1.35, TURBO_TIME = 6, TURBO_EVERY = 20
const REACH = 2.5, WIDTH = 1.6 // two cars touch when closer than this

// Points, all but the last times the combo
const COIN = 10, OVERTAKE = 100, CLOSE = 50, LEAP = 100, BIG_AIR = 50, ROCKET = 100
export const PRIZE = [1000, 600, 300, 100, 0]
export const CHAIN = 8 // good deeds for one more in the combo
export const MAX_COMBO = 5

export type Game = {
  heat: number // times the speed of the rivals
  launched: boolean // the power button has decided the start
  rivals: Rival[]
  convoy: number // -1 or 1: side of the road where rivals line up when the player comes from behind
  taken: Uint8Array // by segment: 1 = coin, 2 and 4 = left and right power-up
  score: number; coins: number
  chain: number // good deeds in a row
  place: number // at the finish, 1..5
  news: string; news_at: number // what the last points were for
  coin_at: number; picked_at: number; scraped_at: number
  flying: number // seconds in the air
  z: number; x: number; y: number // y is absolute, like height
  speed: number; vy: number
  steer: number // -1..1, smoothed
  kick: number // sideways speed after a bump
  heading: number // radians turned since the start, moves the mountains
  air: boolean; grass: boolean
  charge: number // 0..FULL
  boost: number // seconds left
  power: number // held power-up
  shield: number // seconds left
  shots: Shot[]
  pulse_at: number; hit_at: number
  attack_at: number; duel_at: number // when a rival next attacks the player, or another rival
  choke: number // seconds left of weak engines
  jump_asked: number // seconds left to honour it
  time: number // since GO
  finished: number // race time, 0 = still racing
  landed_at: number; bumped_at: number
}
export let g: Game

export function new_game(heat = 1) {
  g = {
    heat, launched: false,
    rivals: PACE.map((_, i) => ({ z: START * SEG + 5 + (i >> 1) * 6, x: i & 1 ? 2.4 : -2.4, speed: 0, vx: 0, aim: i & 1 ? 2.4 : -2.4, dodge: 0, turbo: false, stun: 0, lead: 0 })),
    convoy: -1, taken: new Uint8Array(curve.length), score: 0, coins: 0, chain: 0, place: 0, news: '', news_at: -9, coin_at: -9, picked_at: -9, scraped_at: -9, flying: 0,
    z: START * SEG, x: 0, y: ground(START * SEG), speed: 0, vy: 0, steer: 0, kick: 0, heading: 0, air: false, grass: false, charge: 0, boost: 0, power: NONE, shield: 0, shots: [], pulse_at: -9, hit_at: -9, attack_at: FIRST_ATTACK, duel_at: 9,
    choke: 0, jump_asked: 0, time: 0, finished: 0, landed_at: -9, bumped_at: -9,
  }
}

/** Tilt in g to -1..1. */
export function steering(tilt: number) {
  return Math.sign(tilt) * Math.min(1, Math.max(0, Math.abs(tilt) - DEAD_ZONE) / (FULL_TILT - DEAD_ZONE))
}

export const combo = () => Math.min(MAX_COMBO, 1 + Math.floor(g.chain / CHAIN))
/** 1 = leading. */
export const position = () => g.place || 1 + g.rivals.filter((r) => r.z > g.z).length

function award(points: number, deeds: number, what = '') {
  const won = points * combo()
  g.score += won
  if (g.boost === 0) g.charge = Math.min(FULL, g.charge + deeds)
  g.chain = Math.min(g.chain + deeds, CHAIN * (MAX_COMBO - 1))
  if (what) {
    g.news = `${what} +${won}`
    g.news_at = g.time
  }
}

/** Ends the combo. */
function lose_combo() {
  if (combo() > 1) {
    g.news = 'COMBO LOST'
    g.news_at = g.time
  }
  g.chain = 0
}

function bump(thing: Thing) {
  lose_combo()
  g.speed *= 0.5
  g.kick = thing.x > 0 ? -11 : 11 // always back to the road
  g.vy = 5
  g.air = true
  g.bumped_at = g.time
}

const YIELD = 45 // m ahead of the player, within which rivals leave one side of the road free

/** Rivals drive on rails: along the road, a lane at a time, slower in tight bends, never into somebody. They always give the player a race. */
function step_rival(r: Rival, i: number) {
  const segment = Math.floor(r.z / SEG)
  if (segment > curve.length - 12) return void (r.speed = 0) // far behind the finish
  const ahead = r.z - g.z, up = g.y - ground(g.z), over = g.finished > 0
  r.turbo = !over && r.stun === 0 && (g.time > 12 ? ahead < 40 && (g.time + i * 6.5) % TURBO_EVERY < TURBO_TIME : g.time < 6 - i * 1.2) // at the start it spreads the field
  const patience = 1 - Math.min(0.2, Math.max(0, ahead) / 400) // waits for the player
  let want = PACE[i] * vehicle.rivals * g.heat * (r.turbo ? TURBO : ahead > 0 ? patience : 1 + Math.min(0.35, -ahead / 150)) // or stays at its heels
  r.stun = Math.max(0, r.stun - STEP)
  if (r.stun > 0) want = 18
  for (let k = 0; k < 6; k++) want = Math.min(want, (HOLD * vehicle.rivals * g.heat * patience) / (Math.abs(curve[segment + k]) + 1e-6))

  r.dodge = Math.max(0, r.dodge - STEP)
  const yields = ahead > 0 && ahead < YIELD && !over
  const others: { z: number; x: number; speed: number }[] = up < 1 ? [g, ...g.rivals] : g.rivals
  for (const o of others) {
    const gap = o.z - r.z
    if (o === r || gap <= 0 || gap > 16 || Math.abs(o.x - r.x) > 2) continue
    if (r.dodge === 0 && !yields) {
      r.aim = o.x > 0 ? o.x - 2.6 : o.x + 2.6
      r.dodge = 1.2
    }
    if (gap < (yields ? 8 : 4.5)) want = Math.min(want, o.speed * 0.95)
  }
  if (yields) r.aim = g.convoy * (ROAD - 1.5)
  else if (r.dodge === 0) r.aim = ((hash((segment >> 5) * 4 + i) % 5) - 2) * 1.3 // another lane every 128 m
  r.vx += (Math.max(-6, Math.min(6, (r.aim - r.x) * 2)) - r.vx) * 6 * STEP
  r.x = Math.max(1 - ROAD, Math.min(ROAD - 1, r.x + r.vx * STEP))
  r.speed = want > r.speed ? Math.min(want, r.speed + (g.time < 3 ? 36 : 27) * STEP) : Math.max(want, r.speed - 60 * STEP)
  r.z += r.speed * STEP

  if (over) return
  const now = r.z - g.z, side = g.x - r.x, gap = Math.abs(side)
  if (r.lead >= 0) r.lead = Math.max(r.lead, now)
  if (r.lead >= 0 && now < -1) { // overtaken; pays again only after it got well ahead
    if (r.lead > 4 && r.stun === 0) { // passing a spinning one is no feat, the hit already paid
      if (up > 1 && gap < WIDTH) award(OVERTAKE + LEAP, 6, 'LEAP!')
      else if (gap < WIDTH + 0.9) award(OVERTAKE + CLOSE, 5, 'CLOSE!')
      else award(OVERTAKE, 4, 'OVERTAKE')
    }
    r.lead = -1
  } else if (now > 8) r.lead = Math.max(r.lead, now)
  if (Math.abs(now) > REACH || gap > WIDTH || up > 1) return
  if (now > 0 && (g.boost > 0 || r.stun > 0)) { // a boost pushes it aside, a spinning one gives way
    r.x = Math.max(1 - ROAD, Math.min(ROAD - 1, r.x - (side < 0 ? -1 : 1) * 25 * STEP))
    r.speed = Math.min(r.speed, 45)
  } else if (now > 1 && g.speed > r.speed) { // drove into its back
    lose_combo()
    g.speed = r.speed * 0.6
    r.speed += 8
    g.kick = side < 0 ? -4 : 4
    g.bumped_at = g.time
  } else if (now < -1 && r.speed > g.speed) r.speed = g.speed * 0.9 // its fault costs the player nothing
  else { // side by side
    g.kick = side < 0 ? -5 : 5
    r.x -= (side < 0 ? -1 : 1) * 8 * STEP
  }
}

function shoot(kind: number, z: number, x: number, owner: number, target: number, from_z = z, from_x = x) {
  if (g.shots.length < MAX_SHOTS) g.shots.push({ kind, z, x, owner, target, age: 0, from_z, from_x })
}

/** The next rival ahead of this place, -2 = none. */
function next_ahead(z: number, reach: number, not = -2) {
  let best = -2, near = reach
  g.rivals.forEach((r, i) => {
    if (i !== not && r.z > z && r.z - z < near) {
      best = i
      near = r.z - z
    }
  })
  return best
}

// A press of the power button this close to GO is a rocket start, one shortly before that chokes the engines. Even earlier ones do not count.
const ROCKET_EARLY = 0.25, ROCKET_LATE = 0.3, TOO_SOON = 0.8, ROCKET_TIME = 1.2 // s

/** The power button, pressed this many seconds before GO (negative = after it). */
export function launch(before: number) {
  if (g.launched || before > TOO_SOON) return
  g.launched = true
  if (before > ROCKET_EARLY) {
    g.choke = CHOKE
    g.news = 'TOO SOON'
    g.news_at = g.time
  } else if (before >= -ROCKET_LATE) {
    g.boost = ROCKET_TIME
    award(ROCKET, 4, 'ROCKET START')
  }
}

function use_power() {
  const power = g.power
  g.power = NONE
  if (power === NITRO) g.boost = BOOST_TIME
  else if (power === SHIELD) g.shield = SHIELD_TIME
  else if (power === COMET) shoot(COMET, g.z + 2, g.x, -1, next_ahead(g.z, 150))
  else if (power === MINE) shoot(MINE, g.z - 3, g.x, -1, -2)
  else if (power === PULSE) {
    g.pulse_at = g.time
    g.shots = g.shots.filter((s) => s.owner === -1 || Math.abs(s.z - g.z) > 40) // whatever is already announced
    let hits = 0
    for (const r of g.rivals) if (Math.abs(r.z - g.z) < PULSE_REACH) {
      r.stun = STUN
      r.vx = r.x < g.x ? -9 : 9
      hits++
    }
    if (hits) award(HIT * hits, 5, hits > 1 ? `${hits} HITS!` : 'HIT!')
  }
}

function hit_player() {
  if (g.shield > 0) {
    g.shield = 0
    award(BLOCKED, 2, 'BLOCKED')
    return
  }
  if (g.boost === 0) g.speed *= vehicle.keep
  g.boost = 0
  g.hit_at = g.time
  g.chain = Math.max(0, g.chain - CHAIN)
  g.news = 'HIT!'
  g.news_at = g.time
  g.attack_at = Math.max(g.attack_at, g.time + 6)
}

/** Seconds until a comet reaches the player, 9 = none comes. */
export function danger() {
  let soon = 9
  for (const s of g.shots) if (s.kind === COMET && s.target === -1 && s.z < g.z) soon = Math.min(soon, (g.z - s.z) / COMET_CLOSING)
  return soon
}

/** One attack on the player at a time, always announced: comets from behind, mines thrown far ahead. */
function rivals_attack() {
  const busy = g.shots.some((s) => s.target === -1)
  if (g.time > g.attack_at && !busy) {
    const behind = g.rivals.findIndex((r) => g.z - r.z > 12 && g.z - r.z < 60 && r.stun === 0)
    const ahead = g.rivals.findIndex((r) => r.z - g.z > 6 && r.z - g.z < 60 && r.stun === 0)
    if (behind >= 0) shoot(COMET, Math.min(g.rivals[behind].z + 2, g.z - 30), g.rivals[behind].x, behind, -1)
    else if (ahead >= 0) shoot(MINE, g.z + 100, g.x, ahead, -1, g.rivals[ahead].z, g.rivals[ahead].x)
    if (behind >= 0 || ahead >= 0) g.attack_at = g.time + (position() === 1 ? 7 : 10) * vehicle.pause + (hash(Math.floor(g.time * 10)) % 4)
  }
  if (g.time > g.duel_at) { // near the player, where it can be seen
    const from = g.rivals.findIndex((r) => Math.abs(r.z - g.z) < 50 && r.stun === 0 && next_ahead(r.z, 60) >= 0)
    if (from >= 0) shoot(COMET, g.rivals[from].z + 2, g.rivals[from].x, from, next_ahead(g.rivals[from].z, 60))
    g.duel_at = g.time + 9
  }
}

/** 0..1 of its way for a thrown mine, 1 for everything else. */
export const flight = (s: Shot) => (s.kind === MINE && s.from_z !== s.z ? Math.min(1, s.age / TOSS) : 1)

function step_shot(s: Shot) {
  s.age += STEP
  const target = s.target === -1 ? g : g.rivals[s.target]
  if (s.kind === COMET) {
    const speed = s.target === -1 ? g.speed + COMET_CLOSING : s.owner === -1 ? COMET_SPEED : 80
    s.z += speed * STEP
    if (target) s.x += Math.max(-14, Math.min(14, (target.x - s.x) * 6)) * STEP
    if (s.age > (s.target === -1 ? 5 : 3)) return false
  } else if (flight(s) < 1) return true
  else if (s.age > 20 || s.z < g.z - 90) return false

  const reach = s.kind === MINE ? 1.7 : 1.5
  const near = (z: number, x: number) => Math.abs(z - s.z) < 1.5 && Math.abs(x - s.x) < reach
  if (s.owner !== -1 && (s.kind === MINE || s.target === -1)) {
    if (g.y - ground(g.z) < LOW && near(g.z, g.x)) {
      hit_player()
      return false
    }
    if (s.z > g.z + 3 && s.kind === COMET) { // jumped over
      award(BLOCKED, 2, 'DODGED')
      return false
    }
    if (s.kind === MINE && s.z < g.z - 2) return false
  }
  if (s.target === -1) return true // meant for the player only
  const victim = g.rivals.findIndex((r, i) => i !== s.owner && r.stun === 0 && near(r.z, r.x))
  if (victim < 0) return true
  g.rivals[victim].stun = STUN
  if (s.owner === -1) award(HIT, 5, 'HIT!')
  return false
}

/** The speed that lets the car reach every bend ahead slowly enough. */
function safe_speed() {
  let safe = g.boost > 0 ? vehicle.top * BOOST : vehicle.top
  for (let i = Math.floor(g.z / SEG), k = 0; k < 26; k++) {
    const hold = (vehicle.effort * GRIP) / (Math.abs(curve[i + k]) + 1e-6), far = Math.max(0, (i + k) * SEG - g.z)
    if (hold < safe) safe = Math.min(safe, Math.sqrt(hold * hold + 2 * EASE * far))
  }
  return safe
}

/** tilt in g to the right; jump, use = newly pressed. */
export function step(tilt: number, jump: boolean, use: boolean) {
  g.time += STEP
  const over = g.finished > 0
  g.steer += ((over ? Math.max(-1, Math.min(1, -g.x / 3)) : steering(tilt)) - g.steer) * STEER_LAG * STEP
  const outside = Math.abs(g.x) > ROAD
  if (outside && !g.air && !g.grass && !over) g.chain = Math.max(0, g.chain - CHAIN) // leaving the road costs one level
  g.grass = !g.air && outside
  g.boost = Math.max(0, g.boost - STEP)
  g.shield = Math.max(0, g.shield - STEP)
  if (use && !g.launched) launch(-g.time)
  if (use && !over) use_power()
  if (g.charge === FULL && g.power === NONE) { // coins earn a nitro
    g.power = NITRO
    g.charge = 0
  }
  g.choke = g.grass ? CHOKE : Math.max(0, g.choke - STEP)

  const safe = safe_speed()
  if (over) g.speed = Math.max(0, g.speed - 18 * STEP)
  else if (g.grass && g.speed > GRASS_SPEED) g.speed = Math.max(GRASS_SPEED, g.speed - GRASS_DRAG * STEP)
  else if (g.speed > safe) g.speed = Math.max(safe, g.speed - 1.5 * EASE * STEP)
  else if (!outside || g.speed < GRASS_SPEED) g.speed = Math.min(safe, g.speed + (g.boost > 0 ? BOOST_ACCEL : g.choke > 0 && (g.speed > GRASS_SPEED || g.time < CHOKE) ? ACCEL * CHOKED : ACCEL) * STEP) // hopping along the grass gains nothing

  const segment = Math.floor(g.z / SEG), bend = curve[segment]
  const lift = Math.min(g.speed, MAX_SPEED ** 2 / Math.max(g.speed, 1)) // less above 60 m/s, or a faster car would fly off crests too high
  const old_climb = slope(g.z) * lift
  g.z += g.speed * STEP
  g.heading += bend * g.speed * STEP
  g.x += ((g.steer * STEER * Math.max(g.speed, Math.min(STEER_SLOW, g.speed * 4))) / MAX_SPEED - (PUSH * bend * g.speed * g.speed) / MAX_SPEED + g.kick) * STEP
  const most = track.walls ? WALL - CAR : LIMIT
  if (track.walls && !over && Math.abs(g.x) > most) {
    if (g.time - g.scraped_at > 0.5) g.chain = Math.max(0, g.chain - CHAIN) // like leaving the road
    g.scraped_at = g.time
    g.speed = Math.max(Math.min(g.speed, SCRAPED), g.speed - (SCRAPE + ACCEL) * STEP)
    g.kick = -Math.sign(g.x) * 2
  }
  g.x = Math.max(-most, Math.min(most, g.x))
  g.kick -= g.kick * 4 * STEP

  if (jump && !over) g.jump_asked = JUMP_EARLY
  const climb = slope(g.z) * lift
  if (!g.air) {
    if (g.jump_asked > 0) {
      g.vy = Math.max(0, climb) * 0.6 + JUMP // off a rising road it goes higher
      g.air = true
    } else if (g.boost === 0 && climb - old_climb < -GRAVITY * STEP) { // the road falls away faster than the car; a boost presses it down, or it would fly
      g.vy = old_climb
      g.air = true
    }
  }
  g.jump_asked = Math.max(0, g.jump_asked - STEP)
  const floor = ground(g.z)
  if (g.air) {
    g.vy -= GRAVITY * STEP
    g.flying += STEP
    g.y += g.vy * STEP
    if (in_tunnel(segment) && g.y > floor + HEADROOM) {
      g.y = floor + HEADROOM
      g.vy = Math.min(g.vy, 0)
    }
    if (g.y <= floor && g.vy <= climb) {
      if (climb - g.vy > 4) g.landed_at = g.time
      g.air = false
      if (g.flying > 1 && !over) award(BIG_AIR, 3, 'BIG AIR')
      g.flying = 0
    }
  }
  if (!g.air || g.y < floor) g.y = floor

  const now = Math.floor(g.z / SEG)
  if (now > segment && g.y - floor < 1.5)
    for (const t of things[now]) if (Math.abs(t.x - g.x) < (RADIUS[t.kind] ?? -9) * t.size + CAR) bump(t)
  if (now > segment && !over && !(g.taken[now] & 1) && Math.abs(coin_x[now] - g.x) < 1.4 && Math.abs(coin_up[now] - (g.y - floor)) < 1.1) {
    g.taken[now] |= 1
    g.coins++
    g.coin_at = g.time
    award(COIN, 1)
  }
  if (now > segment && !over && g.y - floor < 1.1) for (const side of [0, 1]) {
    const power = pickups[now * 2 + side]
    if (power && Math.abs((side ? PICKUP_X : -PICKUP_X) - g.x) < 1.6) {
      g.power = power // replaces the held one
      g.picked_at = g.time
      g.taken[now] |= side ? 4 : 2
    }
  }
  if (!over) {
    rivals_attack()
    g.shots = g.shots.filter(step_shot)
  } else g.shots.length = 0
  if (!g.rivals.some((r) => r.z > g.z && r.z - g.z < YIELD + 10)) g.convoy = g.x > 0 ? -1 : 1 // never swaps sides in front of the player
  g.rivals.forEach(step_rival)
  if (!over && g.z >= FINISH * SEG) {
    g.finished = g.time
    g.place = position()
    g.score += PRIZE[g.place - 1]
  }
}

select_track(0)
