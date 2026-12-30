// Moon Cave without the drawing: cave generator, ship physics, creatures, bosses. No imports, so tests can fly it.
// Units: pixels, seconds, radians. y grows downwards, a positive angle leans right.

// ---- Feel ----
export const STEP = 0.01 // physics step
export const GRAVITY = 60
const THRUST = 102 // force of one thruster; both together lift 2.4 times the empty ship
const NOZZLE_X = 9, NOZZLE_Y = 6 // from the centre of mass, one nozzle on each side
const INERTIA = 42 // smaller = turns faster
const GYRO = 10.5 // pulls the ship upright; without it nobody can fly this
const SPIN_DRAG = 4.5
const DRAG = 0.25
const CARGO_MASS = 0.04 // per artifact, the empty ship is 1
export const HOLD = 20 // a full ship (mass 1.8) can still climb; without a limit it gets stuck on the ground
const BURN = 3.5 // fuel per second and thruster, the tank holds 100
const CRASH_SPEED = 75 // faster into rock costs hull
const SAFE_TIME = 1.5 // no second hit during this
export const SHIP_R = 9
export const MAX_HULL = 3

// ---- Cave: for every pixel row the open span L..R and a rock island A..B inside it ----
export const W = 320
export const CHUNK = 160
const SEGMENT = 24 // chunks from boss to boss
const BOSS_CHUNK = 16 // within a segment; the pad before it is chunk 15
const ROWS = 1024 // ring buffer; what scrolled out of it is solid
const EYE_ROOM = 40 // chamber: rows 40..240 of the boss chunk
const EYE_ROOM_H = 200
const WALL = 12
export const EYE_R = 18
const WORM_BEHIND = 170
const DIAG = Math.SQRT1_2

const L = new Int16Array(ROWS), R = new Int16Array(ROWS), A = new Int16Array(ROWS), B = new Int16Array(ROWS)

export type Kind = 'shard' | 'idol' | 'relic' | 'fuel' | 'stalactite' | 'rock' | 'jelly' | 'spitter' | 'shot' | 'missile' | 'laser'
export type Thing = { kind: Kind; x: number; y: number; vx: number; vy: number; t: number; on: boolean }
export type Pad = { x: number; y: number; w: number; used: boolean }
export type Bit = { x: number; y: number; vx: number; vy: number; life: number; look: 'smoke' | 'fire' | 'spark' | 'dust' }
export type Eye = { y: number; x: number; ey: number; t: number; hp: number; state: 'asleep' | 'fight' | 'dead'; hit: number }

export const RADIUS: Record<Kind, number> = {
  shard: 6, idol: 8, relic: 9, fuel: 8, stalactite: 5, rock: 10, jelly: 8, spitter: 8, shot: 3, missile: 4, laser: 0,
}
const VALUE: Partial<Record<Kind, number>> = { shard: 25, idol: 100, relic: 250 }
// Laser gate: open, then a warning flicker, then deadly
const LASER_OPEN = 1.6, LASER_WARN = 0.5, LASER_ON = 1
const MAX_THINGS = 80, MAX_BITS = 90

export type Game = {
  x: number; y: number; vx: number; vy: number; angle: number; spin: number
  left: boolean; right: boolean // thrusters burning now
  fuel: number; hull: number; safe: number; cargo: number
  score: number; deepest: number
  landed: number // seconds on the ground
  stranded: number
  pad: Pad | null // standing on it
  dead: boolean; dead_for: number; cause: string
  time: number
  things: Thing[]; pads: Pad[]; bits: Bit[]
  pops: { x: number; y: number; t: number; text: string }[]
  eye: Eye | null
  worm: { y: number; end: number; speed: number; gone: number } | null
  message: string; message_at: number
  bosses: number
}
export let g: Game

let rng = 1
function rnd(n: number) { // xorshift32, 0..n-1
  rng ^= rng << 13
  rng ^= rng >>> 17
  rng ^= rng << 5
  return (rng >>> 0) % n
}
const between = (a: number, b: number) => a + rnd(b - a + 1)
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

// ---- Generator ----

let made: number // rows generated so far
let knot: { c: number; h: number }, next_knot: { c: number; h: number }
let jag: number[], next_jag: number[] // roughness of the left and right wall
let shelf_side: number

/** Open span and island of a world row; solid outside the ring buffer. */
export function row(y: number): [number, number, number, number] {
  if (y < 0) return [40, 280, 0, 0]
  if (y >= made || y < made - ROWS) return [0, 0, 0, 0]
  const i = y & (ROWS - 1)
  return [L[i], R[i], A[i], B[i]]
}

export function solid(x: number, y: number): boolean {
  x = Math.floor(x)
  y = Math.floor(y)
  if (y < 0) return x < 40 || x >= 280
  if (y >= made || y < made - ROWS) return true
  const i = y & (ROWS - 1)
  if (x < L[i] || x >= R[i] || (x >= A[i] && x < B[i])) return true
  const e = g.eye
  if (!e || x < 120 || x >= 200) return false
  // The gates of the boss room: the upper one shuts behind the ship, the lower one opens for a dead boss.
  if (y >= e.y - WALL && y < e.y) return e.state === 'fight'
  return y >= e.y + EYE_ROOM_H && y < e.y + EYE_ROOM_H + WALL && e.state !== 'dead'
}

function clear(x: number, y: number, r: number) {
  for (let i = 0; i < 16; i++) if (solid(x + r * Math.cos((i * Math.PI) / 8), y + r * Math.sin((i * Math.PI) / 8))) return false
  return !solid(x, y)
}

function add(kind: Kind, x: number, y: number, vx = 0, vy = 0) {
  if (g.things.length < MAX_THINGS) g.things.push({ kind, x, y, vx, vy, t: 0, on: false })
}

function make_chunk() {
  const n = made / CHUNK, top = made
  const phase = n % SEGMENT, segment = Math.trunc(n / SEGMENT)
  const depth = Math.min(1, n / 80) // difficulty
  const eye_zone = segment % 2 === 0 && (phase === BOSS_CHUNK || phase === BOSS_CHUNK + 1)
  const worm_zone = segment % 2 === 1 && phase >= BOSS_CHUNK && phase < SEGMENT - 1
  const pad = n % 4 === 3 && !worm_zone

  for (let j = 0; j < CHUNK; j++) {
    const y = top + j
    if (j % 80 === 0) {
      knot = next_knot
      const h = eye_zone ? 75 : between(75, 130 - Math.trunc(30 * depth))
      const c = eye_zone ? 160 : clamp(knot.c + between(-60, 60), h + 10, W - 10 - h)
      next_knot = { c, h }
    }
    if (j % 10 === 0) {
      jag = next_jag
      next_jag = [between(-7, 7), between(-7, 7)]
    }
    const t = (j % 80) / 80, s = t * t * (3 - 2 * t), u = (j % 10) / 10
    const c = knot.c + (next_knot.c - knot.c) * s, h = knot.h + (next_knot.h - knot.h) * s
    const i = y & (ROWS - 1)
    L[i] = Math.max(6, c - h + jag[0] + (next_jag[0] - jag[0]) * u)
    R[i] = Math.min(W - 6, c + h + jag[1] + (next_jag[1] - jag[1]) * u)
    A[i] = B[i] = 0
  }
  made += CHUNK

  if (eye_zone) {
    for (let j = 0; j < CHUNK; j++) {
      const r = (phase - BOSS_CHUNK) * CHUNK + j - EYE_ROOM, i = (top + j) & (ROWS - 1)
      if (r >= 0 && r < EYE_ROOM_H) [L[i], R[i]] = [WALL, W - WALL]
      else if (r >= -WALL && r < EYE_ROOM_H + WALL) [L[i], R[i]] = [120, 200]
    }
    if (phase === BOSS_CHUNK) {
      const y = top + EYE_ROOM
      g.eye = { y, x: 160, ey: y + 125, t: 0, hp: Math.min(5, 3 + segment / 2), state: 'asleep', hit: 0 }
    }
    return
  }
  if (n === 0) { // a quiet start on a launch pad
    shelf(top + 90, 90, true)
    return
  }

  let shelf_y = 0
  if (pad || (!worm_zone && rnd(100) < 60)) shelf(shelf_y = top + 70, 92 - Math.trunc(28 * depth), pad)
  else if (rnd(100) < 60) island(top + 80)

  // Loot
  const spot = (kind: Kind, x: number, y: number) => { if (clear(x, y, RADIUS[kind] + 5)) add(kind, x, y) }
  const middle = (y: number) => { const [l, r] = row(y); return (l + r) / 2 }
  const swing = between(-50, 50)
  for (let i = 0, count = between(2, 4); i < count; i++) spot('shard', middle(top + 12 + i * 14) + (swing * i) / count, top + 12 + i * 14)
  if (shelf_y) {
    const [l, r] = row(shelf_y)
    const inner = shelf_side < 0 ? l - 18 : r + 18
    if (!pad && rnd(2)) spot('idol', inner, shelf_y - 16)
    if (n > 5 && rnd(3) === 0) spot('relic', inner + shelf_side * 20, shelf_y + 52) // under the roof, costs a detour
  }
  if (n % 4 === 1 || (worm_zone && n % 2)) spot('fuel', middle(top + 140), top + 140)

  // Trouble. Nothing on pad chunks: they are for breathing.
  if (pad) return
  if (shelf_y && n >= 3 && rnd(100) < 75) {
    const [l, r] = row(shelf_y)
    const x = shelf_side < 0 ? l - between(14, 40) : r + between(14, 40)
    let y = shelf_y
    while (solid(x, y) && y < shelf_y + 40) y++
    if (!solid(x, y)) add('stalactite', x, y)
  }
  if (n >= 13 && !worm_zone && rnd(100) < 40) { // above the ledge or island, so there is room to wait for it
    add('laser', 160, top + 40)
    g.things[g.things.length - 1].t = rnd(300) / 100
  }
  const picks: Kind[] = []
  if (n >= 6) picks.push('rock')
  if (n >= 9 && !worm_zone) picks.push('jelly', 'jelly')
  if (n > BOSS_CHUNK) picks.push('spitter')
  if (!picks.length) return
  for (let i = 0, count = 1 + (rnd(100) < 70 * depth ? 1 : 0); i < count; i++) {
    const kind = picks[rnd(picks.length)], y = top + 115 + i * 25
    const [l, r] = row(y)
    if (kind === 'spitter') add(kind, rnd(2) ? l + 4 : r - 4, y)
    else if (clear(middle(y), y, 14)) add(kind, middle(y), y, kind === 'rock' ? (rnd(2) ? 1 : -1) * (30 + 35 * depth) : 0)
  }
}

/** A ledge from one wall that leaves a gap at the other. The sides alternate, so the ship must fly across. */
function shelf(y: number, gap: number, pad: boolean) {
  shelf_side = -shelf_side
  let end = shelf_side < 0 ? W : 0
  for (let j = 0; j < 30; j++) {
    const [l, r] = row(y + j)
    end = shelf_side < 0 ? Math.min(end, r - gap) : Math.max(end, l + gap)
  }
  for (let j = 0; j < 30; j++) {
    const i = (y + j) & (ROWS - 1), taper = Math.max(0, j - 9) * 4
    if (shelf_side < 0) L[i] = Math.max(L[i], end - taper)
    else R[i] = Math.min(R[i], end + taper)
  }
  if (pad) g.pads.push({ x: shelf_side < 0 ? end - 52 : end + 6, y, w: 46, used: false })
}

function island(y: number) {
  const [l, r] = row(y)
  let half = Math.min(38, (r - l) / 2 - 62)
  for (let j = -24; j <= 24; j++) { // both ways round stay at least 50 wide
    const [a, b] = row(y + j)
    half = Math.min(half, (l + r) / 2 - a - 50, b - (l + r) / 2 - 50)
  }
  if (half < 12) return
  for (let j = -24; j <= 24; j++) {
    const i = (y + j) & (ROWS - 1), w = half * Math.sqrt(1 - (j * j) / 625) + (jag[j & 1] * j) / 24 / 2
    A[i] = (l + r) / 2 - w
    B[i] = (l + r) / 2 + w
  }
}

// ---- Things that happen ----

function say(text: string) {
  g.message = text
  g.message_at = g.time
}

function burst(x: number, y: number, look: Bit['look'], count: number, speed: number) {
  for (let i = 0; i < count && g.bits.length < MAX_BITS; i++) {
    const a = rnd(628) / 100, v = (speed * between(30, 100)) / 100
    g.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: between(30, 90) / 100, look })
  }
}

function gain(points: number, x: number, y: number, text = `+${points}`) {
  g.score += points
  g.pops.push({ x, y, t: 0, text })
}

function hurt(cause: string) {
  if (g.safe > 0 || g.dead) return
  g.hull--
  g.safe = SAFE_TIME
  burst(g.x, g.y, 'spark', 12, 90)
  if (g.hull <= 0) die(cause)
}

function die(cause: string) {
  g.dead = true
  g.cause = cause
  g.left = g.right = false
  burst(g.x, g.y, 'fire', 40, 120)
}

export function new_game(seed: number) {
  rng = seed | 1
  for (let i = 0; i < 8; i++) rnd(2) // small seeds start out alike
  made = 0
  shelf_side = 1
  next_knot = knot = { c: 160, h: 120 }
  next_jag = jag = [0, 0]
  g = {
    x: 160, y: 40, vx: 0, vy: 0, angle: 0, spin: 0, left: false, right: false,
    fuel: 100, hull: MAX_HULL, safe: 0, cargo: 0, score: 0, deepest: 0, landed: 0, stranded: 0, pad: null,
    dead: false, dead_for: 0, cause: '', time: 0, things: [], pads: [], bits: [], pops: [],
    eye: null, worm: null, message: '', message_at: -9, bosses: 0,
  }
  while (made < 640) make_chunk()
  const start = g.pads[0]
  start.used = true
  g.x = start.x + start.w / 2
  g.y = start.y - SHIP_R - 1
}

/** World position of a nozzle (side -1 = left) and the direction its flame points in. */
export function nozzle(side: number) {
  const c = Math.cos(g.angle), s = Math.sin(g.angle)
  const px = side * NOZZLE_X, py = NOZZLE_Y, dx = side * DIAG, dy = DIAG
  return { x: g.x + px * c - py * s, y: g.y + px * s + py * c, dx: dx * c - dy * s, dy: dx * s + dy * c }
}

function fly(left: boolean, right: boolean) {
  const mass = 1 + CARGO_MASS * g.cargo
  g.left = left && g.fuel > 0
  g.right = right && g.fuel > 0
  let ax = 0, ay = GRAVITY, turn = 0
  for (const side of [-1, 1]) {
    if (!(side < 0 ? g.left : g.right)) continue
    const n = nozzle(side)
    const fx = -n.dx * THRUST, fy = -n.dy * THRUST // the ship goes where the flame does not
    ax += fx / mass
    ay += fy / mass
    turn += ((n.x - g.x) * fy - (n.y - g.y) * fx) / (INERTIA * mass) // torque = lever x force
    g.fuel = Math.max(0, g.fuel - BURN * STEP)
    if (rnd(100) < 12 && g.bits.length < MAX_BITS)
      g.bits.push({ x: n.x + n.dx * 14, y: n.y + n.dy * 14, vx: n.dx * 60 + g.vx, vy: n.dy * 60 + g.vy, life: 0.35, look: 'smoke' })
    for (const t of g.things) // the flame is no weapon, but it pushes light things away
      if (t.kind === 'jelly' || t.kind === 'shot' || t.kind === 'missile') {
        const x = t.x - n.x, y = t.y - n.y, d = Math.hypot(x, y)
        if (d < 55 && x * n.dx + y * n.dy > 0.8 * d) {
          t.vx += n.dx * 350 * STEP
          t.vy += n.dy * 350 * STEP
        }
      }
  }
  g.spin += (turn - GYRO * Math.sin(g.angle) - SPIN_DRAG * g.spin) * STEP
  g.angle += g.spin * STEP
  g.vx += (ax - DRAG * g.vx) * STEP
  g.vy += (ay - DRAG * g.vy) * STEP
  g.x += g.vx * STEP
  g.y += g.vy * STEP

  // Rock: the ship is a disc here; the solid points of its rim tell where the surface is.
  let touched = false
  for (let tries = 0; tries < 12; tries++) {
    let nx = 0, ny = 0
    for (let i = 0; i < 16; i++) {
      const dx = Math.cos((i * Math.PI) / 8), dy = Math.sin((i * Math.PI) / 8)
      if (solid(g.x + dx * SHIP_R, g.y + dy * SHIP_R)) {
        nx -= dx
        ny -= dy
      }
    }
    const d = Math.hypot(nx, ny)
    if (d < 0.01) break
    nx /= d
    ny /= d
    g.x += nx * 0.5
    g.y += ny * 0.5
    const into = -(g.vx * nx + g.vy * ny)
    if (into > 0) {
      if (into > CRASH_SPEED) hurt('HIT THE ROCK')
      const along = g.vx * -ny + g.vy * nx
      if (into > 25) {
        burst(g.x - nx * SHIP_R, g.y - ny * SHIP_R, 'dust', 4, 40)
        g.spin += along * 0.02
      }
      const back = into > 25 ? 1.35 : 1 // slow contact does not bounce, so the ship can stand
      g.vx += nx * into * back
      g.vy += ny * into * back
    }
    if (ny < -0.8) touched = true
  }
  // A resting ship is not in contact in every step, so look just below it as well.
  const standing = touched || (Math.abs(g.vy) < 10 && solid(g.x, g.y + SHIP_R + 1.5))
  if (standing) g.vx *= 0.94 // legs on the ground
  g.landed = standing ? g.landed + STEP : 0
}

function stand_on_pad() {
  g.pad = null
  if (g.landed <= 0.15) return
  for (const p of g.pads) if (Math.abs(g.y + SHIP_R - p.y) < 4 && g.x > p.x - 4 && g.x < p.x + p.w + 4) g.pad = p
  if (!g.pad) return
  g.fuel = Math.min(100, g.fuel + 45 * STEP)
  if (!g.pad.used) {
    g.pad.used = true
    if (g.hull < MAX_HULL) {
      g.hull++
      say('HULL REPAIRED')
    }
  }
  if (g.cargo) {
    const bonus = 5 * g.cargo * g.cargo
    say(`${g.cargo} ARTIFACTS SENT HOME`)
    gain(bonus, g.x, g.y - 20, `BANK +${bonus}`)
    g.cargo = 0
  }
}

function toward_ship(t: Thing) {
  const x = g.x - t.x, y = g.y - t.y, d = Math.hypot(x, y) || 1
  return { x: x / d, y: y / d, d }
}

export function laser_state(t: Thing): 'open' | 'warn' | 'on' {
  const phase = t.t % (LASER_OPEN + LASER_WARN + LASER_ON)
  return phase < LASER_OPEN ? 'open' : phase < LASER_OPEN + LASER_WARN ? 'warn' : 'on'
}

/** One step of a thing. Returns false when it is gone. */
function live(t: Thing): boolean {
  t.t += STEP
  const to = toward_ship(t)
  const touching = !g.dead && to.d < RADIUS[t.kind] + SHIP_R
  const e = g.eye
  switch (t.kind) {
    case 'shard': case 'idol': case 'relic':
      if (!touching) return true
      g.cargo = Math.min(HOLD, g.cargo + 1) // more still scores, but earns no bank bonus
      gain(VALUE[t.kind]!, t.x, t.y)
      burst(t.x, t.y, 'spark', 6, 50)
      return false
    case 'fuel':
      if (!touching) return true
      g.fuel = Math.min(100, g.fuel + 35)
      g.pops.push({ x: t.x, y: t.y, t: 0, text: 'FUEL' })
      return false
    case 'stalactite':
      if (!t.on) { // hangs until the ship is below, then shakes for a moment
        if (Math.abs(g.x - t.x) < 26 && g.y > t.y && g.y < t.y + 150) t.on = true
        t.t = 0
        return true
      }
      if (t.t < 0.5) return true
      t.vy += 150 * STEP
      t.y += t.vy * STEP
      if (!g.dead && Math.abs(g.x - t.x) < SHIP_R + 4 && g.y > t.y - 4 && g.y < t.y + 18 + SHIP_R) hurt('STALACTITE')
      else if (!solid(t.x, t.y + 18)) return true
      burst(t.x, t.y + 12, 'dust', 8, 60)
      return false
    case 'rock':
      if (solid(t.x + Math.sign(t.vx) * RADIUS.rock, t.y)) t.vx = -t.vx
      t.x += t.vx * STEP
      if (touching) bump(to, 'FLOATING ROCK')
      return true
    case 'jelly': {
      const pull = to.d < 150 && !g.dead ? 38 : 0
      t.vx += (to.x * pull - t.vx) * STEP
      t.vy += (to.y * pull - t.vy) * STEP
      if (solid(t.x + t.vx * STEP + Math.sign(t.vx) * 8, t.y)) t.vx *= -0.6
      else t.x += t.vx * STEP
      if (solid(t.x, t.y + t.vy * STEP + Math.sign(t.vy) * 8)) t.vy *= -0.6
      else t.y += t.vy * STEP
      if (touching) {
        bump(to, 'STUNG BY A JELLY')
        t.vx = -to.x * 60
        t.vy = -to.y * 60
      }
      return true
    }
    case 'spitter':
      if (to.d > 150 || g.dead) t.t = Math.min(t.t, 1.5) // always a moment of warning
      else if (t.t > 2.4) {
        t.t = 0
        add('shot', t.x + to.x * 10, t.y + to.y * 10, to.x * 70, to.y * 70)
      }
      if (touching) bump(to, 'BITTEN BY A SPITTER')
      return true
    case 'laser':
      if (laser_state(t) === 'on' && Math.abs(g.y - t.y) < SHIP_R) hurt('CUT BY A LASER')
      return true
    case 'shot':
      t.x += t.vx * STEP
      t.y += t.vy * STEP
      if (touching) hurt('SHOT BY A SPITTER')
      return !touching && t.t < 5 && !solid(t.x, t.y)
    case 'missile': {
      // Turns slowly towards the ship: a ship behind the eye makes it fly into the eye.
      const want = Math.atan2(to.y, to.x), now = Math.atan2(t.vy, t.vx)
      const off = Math.atan2(Math.sin(want - now), Math.cos(want - now))
      const a = now + clamp(off, -1.7 * STEP, 1.7 * STEP)
      const v = Math.hypot(t.vx, t.vy)
      const speed = v + (78 - v) * STEP * 2
      t.vx = Math.cos(a) * speed
      t.vy = Math.sin(a) * speed
      t.x += t.vx * STEP
      t.y += t.vy * STEP
      if (rnd(100) < 15 && g.bits.length < MAX_BITS) g.bits.push({ x: t.x, y: t.y, vx: 0, vy: 0, life: 0.4, look: 'smoke' })
      const eye_d = e && e.state === 'fight' ? Math.hypot(t.x - e.x, t.y - e.ey) : 999
      if (eye_d > EYE_R + 14) t.on = true // it left the eye, from now on it can hit it
      const hit_eye = t.on && eye_d < EYE_R + 3
      if (hit_eye) hit_boss(e!)
      if (touching) hurt('MISSILE')
      if (!touching && !hit_eye && t.t < 8 && !solid(t.x, t.y) && e?.state === 'fight') return true
      burst(t.x, t.y, 'fire', 10, 70)
      return false
    }
  }
}

function bump(to: { x: number; y: number }, cause: string) {
  hurt(cause)
  const away = 45 - (g.vx * to.x + g.vy * to.y)
  if (away > 0) {
    g.vx += to.x * away
    g.vy += to.y * away
  }
}

// ---- Bosses ----

function hit_boss(e: Eye) {
  e.hp--
  e.hit = 0.6
  if (e.hp > 0) {
    say(e.hp === 1 ? 'ONE MORE!' : 'IT HIT ITSELF!')
    return
  }
  e.state = 'dead'
  burst(e.x, e.ey, 'fire', 40, 130)
  boss_beaten('SENTINEL DESTROYED', e.x, e.ey)
  for (const dx of [-30, 0, 30]) add('relic', clamp(e.x + dx, 40, 280), e.ey)
}

function boss_beaten(text: string, x: number, y: number) {
  g.bosses++
  say(text)
  gain(500 * g.bosses, x, y)
}

function run_eye(e: Eye) {
  e.hit = Math.max(0, e.hit - STEP)
  if (e.state === 'asleep' && g.y > e.y + 22) {
    e.state = 'fight'
    say('MAKE ITS MISSILES HIT IT')
  }
  if (e.state !== 'fight') return
  const before = e.t
  e.t += STEP
  e.x = 160 + 80 * Math.sin(e.t * 0.5)
  e.ey = e.y + 125 - 35 * Math.sin(e.t * 0.8)
  if (Math.trunc((e.t + 1.5) / 3) !== Math.trunc((before + 1.5) / 3) && !g.dead) { // every 3 s
    if (g.things.filter((t) => t.kind === 'missile').length < 2) add('missile', e.x, e.ey - EYE_R, g.x < e.x ? 12 : -12, -50)
    if (g.fuel < 40 && !g.things.some((t) => t.kind === 'fuel' && t.y > e.y && t.y < e.y + EYE_ROOM_H))
      add('fuel', g.x < 160 ? 270 : 50, e.y + 150)
  }
  // Missiles start upwards, away from the ship: time to get behind the eye before they have turned round.
  const x = g.x - e.x, y = g.y - e.ey, d = Math.hypot(x, y) || 1
  if (!g.dead && d < EYE_R + SHIP_R) bump({ x: x / d, y: y / d }, 'TOUCHED THE SENTINEL')
}

function run_worm() {
  const n = Math.trunc(g.y / CHUNK), segment = Math.trunc(n / SEGMENT)
  const start = (segment * SEGMENT + BOSS_CHUNK) * CHUNK
  if (!g.worm && segment % 2 === 1 && g.y > start + 40 && g.y < start + CHUNK) {
    g.worm = { y: g.y - WORM_BEHIND, end: start + (SEGMENT - 1 - BOSS_CHUNK) * CHUNK, speed: Math.min(60, 36 + 4 * segment), gone: 0 }
    say('A WORM! DIVE!')
  }
  const w = g.worm
  if (!w) return
  if (w.gone) { // stuck in the rock, it pulls back
    w.gone += STEP
    w.y -= 80 * STEP
    if (w.gone > 3) g.worm = null
    return
  }
  w.y = Math.max(w.y + w.speed * STEP, g.y - WORM_BEHIND) // never far behind
  if (g.y > w.end) {
    w.gone = STEP
    boss_beaten('THE WORM IS STUCK', g.x, g.y - 20)
  } else if (!g.dead && g.y - SHIP_R < w.y) {
    hurt('EATEN BY THE WORM')
    g.vy = Math.max(g.vy, 60)
    w.y -= 100 // it chews for a moment
  }
}

/** One physics step of STEP seconds. */
export function step(left: boolean, right: boolean) {
  g.time += STEP
  g.safe = Math.max(0, g.safe - STEP)
  if (g.dead) g.dead_for += STEP
  else {
    fly(left, right)
    stand_on_pad()
    const deepest = Math.trunc((g.y - 80) / 10)
    if (deepest > g.deepest) {
      g.score += deepest - g.deepest // a point per metre
      g.deepest = deepest
    }
    g.stranded = g.fuel <= 0 && Math.hypot(g.vx, g.vy) < 8 ? g.stranded + STEP : 0
    if (g.stranded > 2 && !g.dead) die('OUT OF FUEL')
  }
  while (made < g.y + 480) make_chunk()
  if (g.eye) run_eye(g.eye)
  run_worm()
  const all = g.things, count = all.length
  const kept = all.filter((t) => t.y > g.y - 400 && live(t))
  g.things = kept.concat(all.slice(count)) // plus what live() added: shots, a boss's relics
  g.pads = g.pads.filter((p) => p.y > made - ROWS)
  if (g.eye && g.eye.y < made - ROWS) g.eye = null
  for (const b of g.bits) {
    b.life -= STEP
    b.x += b.vx * STEP
    b.y += b.vy * STEP
    if (b.look !== 'smoke') b.vy += GRAVITY * STEP
  }
  g.bits = g.bits.filter((b) => b.life > 0)
  for (const p of g.pops) p.t += STEP
  g.pops = g.pops.filter((p) => p.t < 1)
}

export const eye_room = (e: Eye) => ({ top: e.y - WALL, floor: e.y + EYE_ROOM_H, wall: WALL })
