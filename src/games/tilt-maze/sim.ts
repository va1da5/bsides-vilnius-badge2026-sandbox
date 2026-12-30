// Tilt Maze without the drawing: maze generator, machines, ghosts and ball physics, ported from the firmware's maze.c.
// Each level number always gives the same maze, the same one as on the badge.
import { rnd, seed } from '../../rnd.ts'

export const COLS = 8
export const ROWS = 6
export const CELL = 36
export const WALL = 6
export const X0 = 16 // centre of the left and top walls
export const Y0 = 20
export const BALL_R = 6
export const HOLE_R = 8
const FALL_R = 7 // the ball drops once its centre is this close to a hole's centre
const GOAL_R = 9

// Feel of the game, tuned on the badge.
const ACCEL = 750 // px/s^2 per g of tilt
const DRAG = 1.1 // share of speed lost per second
const BOUNCE = 0.35

const GHOST_R = 5 // for touching; drawn a little larger
const GHOST_SIDE = 8 // ghosts keep to one side of the corridor so the ball can pass
export const RING_R = 28 // middle of the rotating ring's wall
export const RING_GAP = 0.7 // half of the opening, in radians
export const ARM_LEN = 28 // turnstile arm
const MAX_GHOSTS = 3
const TAU = 2 * Math.PI

export type Point = { x: number; y: number }
/** Fills a chamber of 2x2 cells; cell is its top left one, x and y the middle. */
export type Machine = { kind: 'ring' | 'turnstile'; cell: number; x: number; y: number; angle: number; speed: number }
/** Walks back and forth along a fixed track; at = distance along it in cells. */
export type Ghost = { track: Point[]; dir: number; at: number; speed: number; x: number; y: number }
export type Result = 'rolling' | 'fell' | 'broken' | 'won'

export let vwall: boolean[][], hwall: boolean[][] // [row][column]
export let holes: Point[] = [], machines: Machine[] = [], ghosts: Ghost[] = []
export let start: Point, goal: Point
export let fell_into: Point
export const ball = { x: 0, y: 0, vx: 0, vy: 0 }

const cell_x = (c: number) => X0 + c * CELL + CELL / 2
const cell_y = (r: number) => Y0 + r * CELL + CELL / 2
const row_of = (cell: number) => Math.trunc(cell / COLS)
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

const STEP_R = [0, 0, 1, -1], STEP_C = [1, -1, 0, 0]

function open_way(cell: number, d: number) {
  const r = row_of(cell), c = cell % COLS
  return STEP_C[d] ? !vwall[r][c + (STEP_C[d] > 0 ? 1 : 0)] : !hwall[r + (STEP_R[d] > 0 ? 1 : 0)][c]
}

const machine_at = (cell: number) => machines.find((m) => {
  const r = row_of(cell) - row_of(m.cell), c = (cell % COLS) - (m.cell % COLS)
  return r >= 0 && r < 2 && c >= 0 && c < 2
})

/** Chambers count as one place. Returns that place's first cell. */
const place_of = (cell: number) => machine_at(cell)?.cell ?? cell

/** Carves a random maze. Returns the goal cell, or -1 if the route to it would not lead through
 *  every machine, entering and leaving by different corners. */
function carve(level: number) {
  vwall = Array.from({ length: ROWS }, () => Array(COLS + 1).fill(true))
  hwall = Array.from({ length: ROWS + 1 }, () => Array(COLS).fill(true))
  holes = []

  for (const m of machines) {
    const r = rnd(ROWS - 1), c = rnd(COLS - 1)
    if (r + c === 0) return -1 // keep the start free
    m.cell = r * COLS + c
    m.x = X0 + (c + 1) * CELL
    m.y = Y0 + (r + 1) * CELL
    vwall[r][c + 1] = vwall[r + 1][c + 1] = hwall[r + 1][c] = hwall[r + 1][c + 1] = false
  }
  if (machines.length === 2) {
    const [a, b] = machines
    if (Math.abs(row_of(a.cell) - row_of(b.cell)) < 2 && Math.abs((a.cell % COLS) - (b.cell % COLS)) < 2) return -1
  }

  // Depth-first: exactly one route between any two places.
  const depth: number[] = Array(ROWS * COLS).fill(0), from: number[] = [], into: number[] = []
  const stack = [0]
  let far = 0
  depth[0] = 1
  while (stack.length) {
    const place = stack.at(-1)!, options: [number, number][] = []
    for (let i = 0; i < (machine_at(place) ? 4 : 1); i++)
      for (let d = 0; d < 4; d++) {
        const cell = place + (i % 2) + (i >> 1) * COLS, r = row_of(cell) + STEP_R[d], c = (cell % COLS) + STEP_C[d]
        if (r >= 0 && r < ROWS && c >= 0 && c < COLS && !depth[place_of(r * COLS + c)]) options.push([cell, d])
      }
    if (!options.length) { stack.pop(); continue }
    const [cell, d] = options[rnd(options.length)], r = row_of(cell), c = cell % COLS
    if (STEP_C[d]) vwall[r][c + (STEP_C[d] > 0 ? 1 : 0)] = false
    else hwall[r + (STEP_R[d] > 0 ? 1 : 0)][c] = false
    const next = cell + STEP_R[d] * COLS + STEP_C[d], next_place = place_of(next)
    depth[next_place] = depth[place] + 1
    from[next_place] = cell
    into[next_place] = next
    if (depth[next_place] > depth[far] && !machine_at(next)) far = next_place
    stack.push(next_place)
  }

  // Walk back from the goal and give each machine on the way its pits.
  let passed = 0
  for (let place = far; place;) {
    const leave = from[place], m = machine_at(leave)
    place = place_of(leave)
    if (!m) continue
    if (into[place] === leave) return -1
    passed++
    if (m.kind === 'ring') holes.push({ x: m.x, y: m.y })
    else
      for (let i = 0, pits = level < 8 ? 1 : 2; i < 4 && pits; i++) {
        const corner = place + (i % 2) + (i >> 1) * COLS
        if (corner === leave || corner === into[place]) continue
        holes.push({ x: m.x + (i % 2 ? 22 : -22), y: m.y + (i >> 1 ? 22 : -22) })
        pits--
      }
  }
  return passed === machines.length ? far : -1
}

/** Picks a random stretch of corridor and lays a track along one side of it. */
function add_ghost(level: number, taken: boolean[]) {
  let cell = rnd(ROWS * COLS)
  const want = 4 + rnd(3), cells: number[] = []
  if (taken[cell]) return
  while (true) {
    cells.push(cell)
    if (cells.length === want) break
    const options: number[] = []
    for (let d = 0; d < 4; d++) {
      const next = cell + STEP_R[d] * COLS + STEP_C[d]
      if (open_way(cell, d) && !taken[next] && !cells.includes(next)) options.push(next)
    }
    if (!options.length) break
    cell = options[rnd(options.length)]
  }
  if (cells.length < 3) return
  const side = rnd(2) ? GHOST_SIDE : -GHOST_SIDE
  const direction = (i: number) => [row_of(cells[i + 1]) - row_of(cells[i]), (cells[i + 1] % COLS) - (cells[i] % COLS)]
  const track = cells.map((at, i) => {
    taken[at] = true
    const [ar, ac] = direction(Math.max(0, i - 1)), [br, bc] = direction(Math.min(i, cells.length - 2)) // the steps before and after
    const turn = ar !== br || ac !== bc
    return {
      x: cell_x(at % COLS) - side * (turn ? ar + br : ar),
      y: cell_y(row_of(at)) + side * (turn ? ac + bc : ac),
    }
  })
  ghosts.push({ track, dir: 1, at: 0, speed: (26 + Math.min(level, 20)) / CELL, ...track[0] })
}

export function generate(level: number) {
  seed(Math.imul(level, 2654435761))

  // 1: holes. 2: a ghost. 3: a ring. 4: a turnstile. 5 and 6: ghost plus machine. From 7: everything.
  const want_ghosts = level < 2 || level === 3 || level === 4 ? 0 : level < 7 ? 1 : level < 12 ? 2 : MAX_GHOSTS
  machines = Array.from({ length: level < 3 ? 0 : level < 7 ? 1 : 2 }, (_, i) => ({
    kind: (level + i) % 2 ? 'ring' : 'turnstile',
    cell: 0, x: 0, y: 0, angle: 0,
    speed: (rnd(2) ? 1 : -1) * (0.6 + 0.02 * Math.min(level, 20)),
  }))
  let goal_cell: number
  do goal_cell = carve(level)
  while (goal_cell < 0)
  start = { x: cell_x(0), y: cell_y(0) }
  goal = { x: cell_x(goal_cell % COLS), y: cell_y(row_of(goal_cell)) }

  const taken: boolean[] = Array(ROWS * COLS).fill(false)
  taken[0] = taken[goal_cell] = true
  // No ghosts or holes in the machines or right outside them, where the ball rolls out blind.
  for (let i = 0; i < ROWS * COLS; i++) {
    if (!machine_at(i)) continue
    taken[i] = true
    for (let d = 0; d < 4; d++) if (open_way(i, d)) taken[i + STEP_R[d] * COLS + STEP_C[d]] = true
  }
  ghosts = []
  for (let tries = 0; ghosts.length < want_ghosts && tries < 500; tries++) add_ghost(level, taken)

  // Dead ends get a hole in the middle, other cells one in a corner so the ball can squeeze past.
  let left = level < 18 ? 4 + (level >> 1) : 12
  for (let tries = 0; left && tries < 1000; tries++) {
    const cell = rnd(ROWS * COLS)
    if (taken[cell]) continue
    let ways = 0, x = cell_x(cell % COLS), y = cell_y(row_of(cell))
    for (let d = 0; d < 4; d++) if (open_way(cell, d)) ways++
    if (ways > 1) {
      x += rnd(2) ? 8 : -8
      y += rnd(2) ? 8 : -8
    }
    holes.push({ x, y })
    taken[cell] = true
    left--
  }
}

export function is_wall(x: number, y: number) {
  const gx = x - X0 + WALL / 2, gy = y - Y0 + WALL / 2
  if (gx < 0 || gy < 0 || gx >= COLS * CELL + WALL || gy >= ROWS * CELL + WALL) return false
  const c = Math.trunc(gx / CELL), r = Math.trunc(gy / CELL)
  const on_v = gx % CELL < WALL, on_h = gy % CELL < WALL
  if (on_v && on_h) // a post stands wherever a wall ends
    return (r < ROWS && vwall[r][c]) || (r > 0 && vwall[r - 1][c]) || (c < COLS && hwall[r][c]) || (c > 0 && hwall[r][c - 1])
  return on_v ? vwall[r][c] : on_h ? hwall[r][c] : false
}

export function move_world(dt: number) {
  for (const m of machines) m.angle = (m.angle + m.speed * dt + TAU) % TAU
  for (const g of ghosts) {
    const end = g.track.length - 1
    g.at += g.dir * g.speed * dt
    if (g.at >= end) { g.at = end; g.dir = -1 }
    if (g.at <= 0) { g.at = 0; g.dir = 1 }
    const k = Math.min(Math.trunc(g.at), end - 1), a = g.track[k], b = g.track[k + 1]
    g.x = a.x + (b.x - a.x) * (g.at - k)
    g.y = a.y + (b.y - a.y) * (g.at - k)
  }
}

/** Keeps the ball `reach` px away from a point of a surface that moves with speed (sx, sy). */
function push(x: number, y: number, reach: number, sx: number, sy: number) {
  let dx = ball.x - x, dy = ball.y - y
  const d2 = dx * dx + dy * dy
  if (d2 >= reach * reach || d2 === 0) return
  const d = Math.sqrt(d2)
  dx /= d
  dy /= d
  ball.x = x + dx * reach
  ball.y = y + dy * reach
  const speed = (ball.vx - sx) * dx + (ball.vy - sy) * dy
  if (speed < 0) {
    ball.vx -= (1 + BOUNCE) * speed * dx
    ball.vy -= (1 + BOUNCE) * speed * dy
  }
}

function hit_wall(cx: number, cy: number, vertical: boolean) {
  const half_w = (vertical ? WALL : CELL + WALL) / 2, half_h = (vertical ? CELL + WALL : WALL) / 2
  push(clamp(ball.x, cx - half_w, cx + half_w), clamp(ball.y, cy - half_h, cy + half_h), BALL_R, 0, 0)
}

/** The same direction, as -pi to pi. C: remainderf(a, 2 pi). */
export const turn_of = (a: number) => a - TAU * Math.round(a / TAU)

function hit_machine(m: Machine) {
  const w = m.speed, dx = ball.x - m.x, dy = ball.y - m.y
  if (dx * dx + dy * dy > 40 * 40) return
  if (m.kind === 'ring') {
    const a = Math.atan2(dy, dx)
    if (Math.abs(turn_of(a - m.angle)) >= RING_GAP) {
      push(m.x + RING_R * Math.cos(a), m.y + RING_R * Math.sin(a), BALL_R + 2, 0, 0)
      return
    }
    for (const side of [-1, 1]) { // the two ends beside the opening
      const px = RING_R * Math.cos(m.angle + side * RING_GAP), py = RING_R * Math.sin(m.angle + side * RING_GAP)
      push(m.x + px, m.y + py, BALL_R + 2, -w * py, w * px)
    }
  } else {
    push(m.x, m.y, BALL_R + 5, 0, 0)
    for (let arm = 0; arm < 2; arm++) {
      const ux = Math.cos(m.angle + (arm * Math.PI) / 2), uy = Math.sin(m.angle + (arm * Math.PI) / 2)
      const along = clamp((ball.x - m.x) * ux + (ball.y - m.y) * uy, -ARM_LEN, ARM_LEN), px = along * ux, py = along * uy
      push(m.x + px, m.y + py, BALL_R + 2.5, -w * py, w * px)
    }
  }
}

const ball_within = (p: Point, reach: number) => (ball.x - p.x) ** 2 + (ball.y - p.y) ** 2 < reach * reach

/** Tilt in g. */
export function roll(tilt_x: number, tilt_y: number, dt: number): Result {
  // Small steps: the ball never moves more than 2 px at once, so it cannot jump a wall.
  const steps = 1 + Math.trunc(((Math.abs(ball.vx) + Math.abs(ball.vy) + 2 * ACCEL * dt) * dt) / 2)
  dt /= steps
  for (let i = 0; i < steps; i++) {
    move_world(dt)
    ball.vx += (tilt_x * ACCEL - ball.vx * DRAG) * dt
    ball.vy += (tilt_y * ACCEL - ball.vy * DRAG) * dt
    ball.x += ball.vx * dt
    ball.y += ball.vy * dt
    machines.forEach(hit_machine)
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c <= COLS; c++) if (vwall[r][c]) hit_wall(X0 + c * CELL, cell_y(r), true)
    for (let r = 0; r <= ROWS; r++)
      for (let c = 0; c < COLS; c++) if (hwall[r][c]) hit_wall(cell_x(c), Y0 + r * CELL, false)
    for (const hole of holes)
      if (ball_within(hole, FALL_R)) {
        fell_into = hole
        return 'fell'
      }
    if (ghosts.some((g) => ball_within(g, BALL_R + GHOST_R))) return 'broken'
    if (ball_within(goal, GOAL_R)) return 'won'
  }
  return 'rolling'
}

export function ball_to_start() {
  Object.assign(ball, start, { vx: 0, vy: 0 })
}
