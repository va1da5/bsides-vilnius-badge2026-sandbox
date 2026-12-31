// Bunny Run: hop over endless roads, railways, rivers and other dangers, seen in perspective from behind.
// Ported from the firmware's bunny.c; rules and world generator are in sim.ts. h = height above the ground, in cells.
import { BTN_DOWN, BTN_LEFT, BTN_MENU, BTN_RIGHT, BTN_UP, badge_frame, badge_ms, save_load, save_store } from '../../badge.ts'
import { button_hints, leds_all, leds_rainbow } from '../../games.ts'
import { LCD_H, LCD_W, RGB, fb, hue, lcd_fill, lcd_text_big, mix } from '../../lcd.ts'
import { BTN_EXIT, play_frame, play_ms } from '../../pause.ts'
import { seed } from '../../rnd.ts'
import {
  CARROT, EDGE, FOX_NOTICE, LOOP, type Row, START, WIND_EVERY, b, bridge_lift, bridge_time, clamp, fox_patrol, fox_round, geyser,
  has_bale, in_mask, is_croc, is_open, jump, new_game, round, row_at, rushing, score, step, thing_x, wind, world,
} from './sim.ts'

const NIGHT_EVERY = 100 // rows
const NIGHT_ROWS = 40

// Camera: a ground point `d` cells away is drawn at y = HORIZON + GROUND / d.
const NEAR = 7.67 // distance to the bunny
const HORIZON = -94
const GROUND = 2200
const WIDE = 280
const TALL = 220

const WHITE = RGB(255, 255, 255), SKY = RGB(150, 205, 235), GOLD = RGB(255, 220, 90), NAVY = RGB(20, 24, 60)
const DARK = RGB(30, 30, 40), WATER = RGB(36, 140, 150), GLASS = RGB(40, 60, 90)

const int = Math.trunc
const COLUMNS = Array.from({ length: 2 * EDGE + 1 }, (_, i) => i - EDGE)

// ---- Shapes ----

let cam = START // z of the row the camera follows
let haze = 0 // 0 to 32, how far the current row has faded into the sky
let night = 0 // 0 to 32, how dark it is
let lit = false // draws a light, which the night does not dim

function shade(color: number) {
  color = mix(color, SKY, haze)
  return lit ? color : mix(color, RGB(8, 10, 40), night)
}

const sx = (x: number, z: number) => LCD_W / 2 + Math.floor((x * WIDE) / (z - cam + NEAR))
const sy = (z: number, h: number) => HORIZON + int((GROUND - h * TALL) / (z - cam + NEAR))

/** A horizontal rectangle at height h. */
function flat(x0: number, x1: number, z0: number, z1: number, h: number, color: number) {
  const top = sy(z1, h), bottom = sy(z0, h), l = sx(x0, z1), r = sx(x1, z1), dl = sx(x0, z0) - l, dr = sx(x1, z0) - r
  color = shade(color)
  for (let y = Math.max(0, top); y < bottom && y < LCD_H; y++) {
    const left = l + int((dl * (y - top)) / (bottom - top))
    lcd_fill(left, y, r + int((dr * (y - top)) / (bottom - top)) - left, 1, color)
  }
}

/** The upright rectangle facing the player. */
function front(x0: number, x1: number, z: number, h0: number, h1: number, color: number) {
  const x = sx(x0, z), y = sy(z, h1)
  lcd_fill(x, y, sx(x1, z) - x, sy(z, h0) - y, shade(color))
}

function light(x0: number, x1: number, z: number, h0: number, h1: number, color: number) {
  lit = true
  front(x0, x1, z, h0, h1, color)
  lit = false
}

/** Headlights on the road at night, widening away from x in direction dir. */
function beam(x: number, dir: number, z: number, reach: number) {
  const from = sx(x, z), len = int((reach * WIDE) / (z - cam + NEAR)), cy = sy(z, 0)
  for (let i = 0; night && i < len; i++) {
    const px = from + dir * i, h = 2 + int(i / 6)
    if (px < 0 || px >= LCD_W) continue
    for (let y = Math.max(0, cy - h); y <= cy + h && y < LCD_H; y++) fb[y][px] = mix(fb[y][px], RGB(255, 240, 170), int((14 * (len - i)) / len))
  }
}

function box(x0: number, x1: number, z0: number, z1: number, h0: number, h1: number, color: number) {
  // Only the side turned to the middle of the screen can be seen.
  if (x0 > 0 || x1 < 0) {
    const x = x0 > 0 ? x0 : x1
    const near = sx(x, z0), far = sx(x, z1), top = sy(z0, h1), low = sy(z0, h0), far_top = sy(z1, h1), far_low = sy(z1, h0)
    const n = Math.abs(near - far), dark = shade(mix(color, 0, 12))
    for (let i = 0; i < n; i++) {
      const y = far_top + int(((top - far_top) * i) / n)
      lcd_fill(near > far ? far + i : far - 1 - i, y, 1, far_low + int(((low - far_low) * i) / n) - y, dark)
    }
  }
  flat(x0, x1, z0, z1, h1, mix(color, WHITE, 10))
  front(x0, x1, z0, h0, h1, color)
}

/** box() and front() for something at x that points in direction dir: a and b are measured from x towards its nose. */
const box_at = (x: number, dir: number) => (a: number, b: number, z0: number, z1: number, h0: number, h1: number, color: number) =>
  box(Math.min(x + dir * a, x + dir * b), Math.max(x + dir * a, x + dir * b), z0, z1, h0, h1, color)
const front_at = (x: number, dir: number) => (a: number, b: number, z: number, h0: number, h1: number, color: number) =>
  front(Math.min(x + dir * a, x + dir * b), Math.max(x + dir * a, x + dir * b), z, h0, h1, color)

function shadow(x: number, z: number, r: number) {
  const cx = sx(x, z), cy = sy(z, 0), w = int((r * WIDE) / (z - cam + NEAR)), h = w >> 1
  for (let j = -h; j <= h; j++)
    for (let i = -w; i <= w; i++)
      if (i * i + 4 * j * j <= w * w && cx + i >= 0 && cx + i < LCD_W && cy + j >= 0 && cy + j < LCD_H)
        fb[cy + j][cx + i] = mix(fb[cy + j][cx + i], 0, 14)
}

/** Random but fixed 16 bits for the k-th detail of row r. */
const scatter = (r: number, k: number) => Math.imul(Math.imul(r, 73856093) ^ Math.imul(k, 19349663), 2654435761) >>> 16

// ---- Rows ----

function draw_ground(r: number) {
  const l = row_at(r), z0 = r - 0.5, z1 = r + 0.5
  if (l.kind === 'grass') {
    flat(-16, 16, z0, z1, 0, r & 1 ? RGB(80, 160, 60) : RGB(70, 148, 54)) // out of bounds
    flat(-EDGE - 0.5, EDGE + 0.5, z0, z1, 0, r & 1 ? RGB(136, 214, 84) : RGB(122, 200, 76))
    for (let k = 0; k < 4; k++) {
      const s = scatter(r, k), x = (s % 90) / 10 - 4.5, z = r - 0.3 + ((s >> 8) % 6) / 10
      front(x, x + 0.08, z, 0, 0.14, k ? RGB(60, 140, 50) : hue(s, 150, 255)) // tufts and a flower
    }
  } else if (l.kind === 'road') {
    flat(-16, 16, z0, z1, 0, RGB(72, 74, 90))
    if (row_at(r - 1).kind === 'road') for (let x = -14; x < 14; x += 2) flat(x, x + 0.9, z0 - 0.04, z0 + 0.05, 0, RGB(225, 225, 210))
    else flat(-16, 16, z0, z0 + 0.1, 0, RGB(170, 170, 170)) // kerb
  } else if (l.kind === 'ice') {
    flat(-16, 16, z0, z1, 0, RGB(226, 238, 248))
    flat(-EDGE - 0.5, EDGE + 0.5, z0, z1, 0, r & 1 ? RGB(168, 220, 244) : RGB(156, 210, 238))
    for (let k = 0; k < 4; k++) {
      const x = (scatter(r, k) % 80) / 10 - 4, z = r - 0.3 + k * 0.18
      flat(x, x + 0.7, z, z + 0.05, 0, WHITE)
    }
  } else if (l.kind === 'swamp') {
    flat(-16, 16, z0, z1, 0, r & 1 ? RGB(92, 100, 52) : RGB(84, 92, 48))
    for (let k = 0; k < 7; k++) {
      const x = (scatter(r, k) % 200) / 10 - 10, z = r - 0.35 + (k % 3) * 0.22
      flat(x, x + 0.8, z, z + 0.16, 0, RGB(62, 72, 44))
      front(x + 0.9, x + 0.95, z, 0, 0.45, RGB(130, 150, 60)) // reeds
      front(x + 0.88, x + 0.97, z, 0.45, 0.62, RGB(110, 66, 36))
    }
  } else if (l.kind === 'geyser') {
    flat(-16, 16, z0, z1, 0, r & 1 ? RGB(186, 158, 124) : RGB(176, 148, 116))
    for (const c of COLUMNS) {
      if (!in_mask(l.holes, c)) continue
      flat(c - 0.34, c + 0.34, r - 0.28, r + 0.28, 0, RGB(130, 100, 80))
      flat(c - 0.22, c + 0.22, r - 0.18, r + 0.18, 0, geyser(l) ? RGB(120, 210, 230) : RGB(50, 60, 80))
    }
  } else if (l.kind === 'rail') {
    flat(-16, 16, z0, z1, 0, RGB(150, 140, 130))
    for (let x = -13; x <= 13; x++) flat(x - 0.15, x + 0.15, r - 0.38, r + 0.38, 0, RGB(104, 72, 50))
    for (const i of [-1, 1]) flat(-16, 16, r + i * 0.22 - 0.04, r + i * 0.22 + 0.04, 0.04, RGB(215, 220, 230))
  } else { // water
    const trench = l.kind === 'trench', pond = l.kind === 'pond'
    flat(-16, 16, z0, z1, 0, trench ? RGB(96, 62, 36) : pond ? WATER : RGB(40, 120, 220))
    if (trench) flat(-16, 16, r - 0.42, r + 0.28, 0, RGB(36, 96, 130))
    for (let k = 0; k < 7; k++) {
      let x = k * 4.3 + r * 1.7 + l.speed * world.now
      const z = r - 0.3 + (k % 3) * 0.25
      x -= LOOP * Math.floor(x / LOOP + 0.5)
      flat(x, x + 0.6, z, z + 0.07, 0, trench ? RGB(80, 140, 160) : pond ? RGB(90, 185, 185) : RGB(130, 195, 250))
    }
  }
}

function draw_car(x: number, z: number, len: number, paint: number, dir: number) {
  const half = len / 2, part = box_at(x, dir), side = front_at(x, dir)
  beam(x + dir * half, dir, z, 1.8)
  if (len > 2) { // truck
    part(half - 0.75, -half, z - 0.32, z + 0.32, 0.15, 1, RGB(225, 225, 230))
    side(half - 0.75, -half, z - 0.32, 0.5, 0.7, paint)
    part(half, half - 0.7, z - 0.32, z + 0.32, 0.15, 0.9, paint)
    side(half - 0.1, half - 0.45, z - 0.32, 0.5, 0.8, GLASS)
  } else {
    part(-half, half, z - 0.32, z + 0.32, 0.12, 0.48, paint)
    const mid = x - dir * 0.12
    box(mid - 0.45, mid + 0.45, z - 0.26, z + 0.26, 0.48, 0.8, mix(paint, WHITE, 8))
    front(mid - 0.38, mid - 0.04, z - 0.26, 0.5, 0.73, GLASS)
    front(mid + 0.04, mid + 0.38, z - 0.26, 0.5, 0.73, GLASS)
  }
  lit = true
  side(half, half - 0.12, z - 0.32, 0.28, 0.4, RGB(255, 245, 150))
  side(-half + 0.04, -half + 0.16, z - 0.32, 0.28, 0.4, RGB(230, 30, 30))
  lit = false
  for (const wheel of [x - half + 0.35, x + half - 0.35]) {
    front(wheel - 0.15, wheel + 0.15, z - 0.33, 0, 0.26, RGB(20, 20, 26))
    front(wheel - 0.05, wheel + 0.05, z - 0.33, 0.09, 0.18, RGB(170, 170, 180))
  }
}

function draw_police(x: number, r: number, len: number, dir: number) {
  draw_car(x, r, len, RGB(235, 240, 250), dir)
  front(x - len / 2, x + len / 2, r - 0.33, 0.26, 0.34, RGB(30, 60, 200))
  const red = int(world.now * 8) & 1
  light(x - 0.25, x, r - 0.1, 0.8, 0.95, red ? RGB(255, 30, 30) : RGB(60, 0, 0))
  light(x, x + 0.25, r - 0.1, 0.8, 0.95, red ? RGB(0, 0, 60) : RGB(50, 90, 255))
}

function draw_tractor(x: number, r: number, dir: number) {
  const at = box_at(x, dir), at_side = front_at(x, dir), green = RGB(50, 150, 60), tyre = RGB(24, 24, 30)
  const part = (a: number, b: number, h0: number, h1: number, color: number) => at(a, b, r - 0.42, r + 0.42, h0, h1, color)
  const side = (a: number, b: number, h0: number, h1: number, color: number) => at_side(a, b, r - 0.43, h0, h1, color)
  beam(x + dir * 1.2, dir, r, 1.5)
  part(-1.2, -0.35, 0.2, 0.75, RGB(200, 50, 40)) // baler
  part(0.35, 1.2, 0.25, 0.65, green)
  part(-0.25, 0.4, 0.25, 1.15, green)
  side(-0.15, 0.3, 0.7, 1.05, GLASS)
  side(-0.35, 0.25, 0, 0.55, tyre) // big wheel
  side(-0.15, 0.05, 0.18, 0.37, RGB(240, 200, 50))
  side(0.75, 1.1, 0, 0.32, tyre)
  side(-0.95, -0.6, 0, 0.32, tyre)
}

function draw_croc(x: number, r: number, half: number, dir: number) {
  const skin = RGB(70, 140, 60), neck = half - 0.9, snap = 0.12 + 0.1 * Math.sin(world.now * 5), at_x = box_at(x, dir)
  const part = (a: number, b: number, wide: number, h0: number, h1: number, color: number) => at_x(a, b, r - wide, r + wide, h0, h1, color)
  part(-half, -half + 0.7, 0.14, 0, 0.14, skin) // tail
  part(-half + 0.7, neck, 0.32, 0, 0.2, skin)
  for (let at = -half + 0.8; at < neck - 0.2; at += 0.35) part(at, at + 0.14, 0.05, 0.2, 0.28, RGB(50, 105, 48))
  part(neck, half, 0.24, 0, 0.1, RGB(200, 60, 70)) // open mouth
  part(neck, half, 0.24, 0.2 + snap, 0.32 + snap, skin)
  for (let at = neck + 0.15; at < half; at += 0.2) part(at, at + 0.07, 0.24, 0.12 + snap, 0.2 + snap, WHITE)
  part(neck - 0.05, neck + 0.17, 0.2, 0.32 + snap, 0.46 + snap, skin)
  const eye = x + dir * (neck + 0.06)
  light(eye - 0.05, eye + 0.05, r - 0.21, 0.35 + snap, 0.44 + snap, RGB(255, 230, 60))
}

function draw_lamps(x: number, z: number, on: boolean, blink: boolean) {
  front(x - 0.04, x + 0.04, z, 0, 0.8, RGB(235, 235, 235))
  front(x - 0.26, x + 0.26, z, 0.76, 1.02, DARK)
  const lamp = (left: number, bright: boolean) =>
    bright ? light(left, left + 0.16, z, 0.81, 0.97, RGB(255, 40, 30)) : front(left, left + 0.16, z, 0.81, 0.97, RGB(90, 30, 40))
  lamp(x - 0.2, on && blink)
  lamp(x + 0.04, on && !blink)
}

/** Left column of the bridge's two. */
const bridge_column = (l: Row) => COLUMNS.find((c) => is_open(l, c))!

function draw_bridge(l: Row, r: number) {
  const x0 = bridge_column(l) - 0.45, x1 = x0 + 1.9, lift = bridge_lift(l), wood = RGB(190, 130, 70)
  if (lift <= 0) {
    box(x0, x1, r - 0.5, r + 0.5, 0, 0.12, wood)
    for (let i = 0; i < 4; i++) flat(x0, x1, r - 0.4 + i * 0.25, r - 0.36 + i * 0.25, 0.12, mix(wood, 0, 10))
    return
  }
  // The two halves stand up at the banks.
  if (row_at(r - 1).kind !== 'bridge') box(x0, x1, r - 0.5, r - 0.42, 0, 1.2 * lift, wood)
  if (row_at(r + 1).kind !== 'bridge') box(x0, x1, r + 0.42, r + 0.5, 0, 1.2 * lift, wood)
}

function draw_train(l: Row, r: number) {
  const x = thing_x(l, 0), x0 = x - l.len[0] / 2, x1 = x + l.len[0] / 2, z = r - 0.32
  if (x1 < -13 || x0 > 13) return
  box(x0, x1, z, r + 0.32, 0.15, 1.05, hue(l.tint[0], 210, 220))
  front(x0, x1, z, 0.28, 0.38, WHITE)
  front(x0, x1, z, 0.05, 0.15, DARK)
  for (let at = x0 + 0.3; at < x1 - 0.6; at += 0.8) light(at, at + 0.5, z, 0.55, 0.85, RGB(255, 240, 170))
  for (let at = x0 + 4; at < x1 - 2; at += 4) front(at - 0.05, at + 0.05, z, 0.05, 1.05, DARK) // between wagons
  const nose = l.speed < 0 ? x0 : x1 - 0.2
  light(nose, nose + 0.2, z, 0.2, 0.4, RGB(255, 245, 150))
}

/** Warning lights stand on the near edge, between the columns the bunny uses. */
function draw_signals(l: Row, r: number) {
  const blink = (int(world.now * 6) & 1) === 1
  if (l.kind === 'rail') for (const i of [-1, 1]) draw_lamps(i * 2.5, r - 0.5, rushing(l), blink)
  if (l.kind === 'bridge' && row_at(r - 1).kind !== 'bridge')
    for (const beside of [-0.6, 1.6]) draw_lamps(bridge_column(l) + beside, r - 0.5, bridge_time(l) > 4, blink)
}

function draw_pads(l: Row, r: number) {
  for (const c of COLUMNS) {
    if (!is_open(l, c)) continue
    const under = b.row === r && round(b.x) === c
    const leaf = mix(RGB(70, 180, 70), WATER, under ? int(b.sink * 26) : 0), vein = mix(leaf, 0, 8)
    flat(c - 0.28, c + 0.28, r - 0.4, r - 0.24, 0.03, leaf)
    flat(c - 0.43, c + 0.43, r - 0.24, r + 0.22, 0.03, leaf)
    flat(c - 0.28, c + 0.28, r + 0.22, r + 0.38, 0.03, leaf)
    flat(c - 0.03, c + 0.03, r - 0.4, r + 0.2, 0.03, vein)
    flat(c - 0.3, c + 0.3, r - 0.03, r + 0.03, 0.03, vein)
    if (scatter(r, c + 40) % 3 === 0 && !under) box(c + 0.14, c + 0.32, r + 0.02, r + 0.18, 0.03, 0.16, RGB(250, 150, 200))
  }
}

function draw_carrot(l: Row, r: number) {
  if (!l.carrot) return
  const x = l.carrot - EDGE - 1, h = 0.18 + 0.06 * Math.sin(world.now * 5), orange = RGB(255, 130, 20)
  box(x - 0.1, x + 0.1, r - 0.1, r + 0.1, h + 0.2, h + 0.42, orange)
  front(x - 0.06, x + 0.06, r - 0.1, h, h + 0.2, orange)
  for (const i of [-1, 0, 1]) front(x + i * 0.09 - 0.03, x + i * 0.09 + 0.03, r, h + 0.44, h + (i ? 0.58 : 0.68), RGB(40, 170, 50))
}

function draw_fox(l: Row, r: number) {
  if (!l.fox) return
  const met = r === b.fox_row, hunting = met && b.alert > 0
  const x = met ? b.fox_x : fox_patrol(l)
  const right = hunting ? b.x > x : fox_round(l) > 7
  const coat = RGB(235, 110, 30), dark = RGB(60, 34, 30)
  const run = hunting && b.alert > FOX_NOTICE ? 0.07 * Math.sin(world.now * 30) : 0
  const at = box_at(x, right ? 1 : -1)
  const part = (x0: number, x1: number, z0: number, z1: number, h0: number, h1: number, color: number) => at(x0, x1, r + z0, r + z1, h0, h1, color)
  part(-0.24 + run, -0.14 + run, -0.14, -0.06, 0, 0.18, dark)
  part(0.12 - run, 0.22 - run, -0.14, -0.06, 0, 0.18, dark)
  part(-0.62, -0.5, -0.08, 0.08, 0.3, 0.46, WHITE) // tail
  part(-0.5, -0.28, -0.1, 0.1, 0.26, 0.46, coat)
  part(-0.28, 0.26, -0.16, 0.16, 0.16, 0.46, coat)
  part(0.44, 0.58, -0.1, 0.1, 0.36, 0.48, WHITE) // snout
  part(0.18, 0.44, -0.18, 0.16, 0.34, 0.66, coat)
  part(0.2, 0.28, -0.12, -0.04, 0.66, 0.82, dark)
  part(0.32, 0.4, 0.04, 0.1, 0.66, 0.82, dark)
  const eye = right ? x + 0.36 : x - 0.36
  front(eye - 0.03, eye + 0.03, r - 0.18, 0.5, 0.59, 0)
  if (hunting && !b.fate) {
    front(x - 0.05, x + 0.05, r, 1.15, 1.5, RGB(230, 20, 20))
    front(x - 0.05, x + 0.05, r, 1, 1.09, RGB(230, 20, 20))
  }
}

const JUNK = [RGB(176, 120, 62), RGB(150, 160, 170), RGB(200, 90, 60)] // planks, tin, a door

function draw_things(l: Row, r: number) {
  if (l.kind === 'pond') draw_pads(l, r)
  if (l.kind === 'bridge') draw_bridge(l, r)
  for (const c of COLUMNS) {
    if (l.kind === 'ice' && !is_open(l, c)) {
      box(c - 0.38, c + 0.38, r - 0.3, r + 0.3, 0, 0.4, RGB(130, 140, 165))
      box(c - 0.24, c + 0.24, r - 0.2, r + 0.2, 0.4, 0.6, RGB(225, 235, 245))
    }
    if (has_bale(l, c)) {
      box(c - 0.36, c + 0.36, r - 0.3, r + 0.3, 0, 0.5, RGB(226, 186, 80))
      front(c - 0.16, c - 0.1, r - 0.3, 0, 0.5, RGB(150, 110, 40))
      front(c + 0.1, c + 0.16, r - 0.3, 0, 0.5, RGB(150, 110, 40))
    }
    if (l.kind === 'geyser' && geyser(l) && in_mask(l.holes, c)) {
      const wobble = 0.08 * Math.sin(world.now * 25 + c)
      if (geyser(l) === 2) {
        box(c - 0.15, c + 0.15, r - 0.12, r + 0.12, 0, 1.3 + wobble, RGB(150, 220, 245))
        box(c - 0.3, c + 0.3, r - 0.2, r + 0.2, 1.3 + wobble, 1.55 + wobble, RGB(225, 245, 255))
      } else front(c - 0.1, c + 0.1, r, 0, 0.15 + wobble, RGB(225, 245, 255))
    }
    if (l.kind === 'trench' && is_open(l, c)) {
      const color = JUNK[scatter(r, c + 20) % 3]
      box(c - 0.44, c + 0.44, r - 0.4, r + 0.34, 0, 0.12, color)
      for (const i of [-1, 0, 1]) flat(c + i * 0.22 - 0.02, c + i * 0.22 + 0.02, r - 0.4, r + 0.34, 0.12, mix(color, 0, 10))
    }
  }
  if (l.kind === 'grass')
    for (let k = 0; k < 6; k++) {
      if (scatter(r, k + 9) & 1) continue
      const x = (k < 3 ? -1 : 1) * (10 - (k % 3) * 2), h = 1.1 + (scatter(r, k) % 5) * 0.15 // outside first
      box(x - 0.12, x + 0.12, r - 0.1, r + 0.1, 0, 0.4, RGB(110, 70, 40))
      box(x - 0.45, x + 0.45, r - 0.35, r + 0.35, 0.4, h, RGB(40, 130, 60))
    }
  if (l.kind === 'rail') { draw_train(l, r); return }
  l.len.forEach((len, i) => {
    const x = thing_x(l, i), half = len / 2, dir = l.speed < 0 ? -1 : 1
    if (l.traffic === 'tractor') draw_tractor(x, r, dir)
    else if (l.traffic === 'police') draw_police(x, r, len, dir)
    else if (l.kind === 'road') draw_car(x, r, len, hue(l.tint[i], 200, 240), dir)
    else if (is_croc(l, i)) draw_croc(x, r, half, dir)
    else {
      box(x - half, x + half, r - 0.32, r + 0.32, 0, 0.2, RGB(140, 88, 48))
      front(x - half, x - half + 0.12, r - 0.32, 0, 0.2, RGB(222, 180, 120))
      front(x + half - 0.12, x + half, r - 0.32, 0, 0.2, RGB(222, 180, 120))
    }
  })
}

function draw_fence(l: Row, r: number) {
  if (!l.fence) return
  const z = r - 0.5, wood = RGB(214, 164, 100), post = mix(wood, WHITE, 8)
  for (let c = -12; c <= 12; c++) {
    if (c >= -EDGE && c <= EDGE && in_mask(l.holes, c)) continue
    front(c - 0.5, c + 0.5, z, 0.18, 0.3, wood)
    front(c - 0.5, c + 0.5, z, 0.42, 0.54, wood)
    box(c - 0.4, c - 0.26, z - 0.04, z + 0.04, 0, 0.68, post)
    box(c + 0.26, c + 0.4, z - 0.04, z + 0.04, 0, 0.68, post)
  }
}

// ---- Bunny and eagle ----

function floor_h(r: number) {
  const { kind } = row_at(r)
  return kind === 'river' ? 0.2 : kind === 'trench' || kind === 'bridge' ? 0.12 : 0
}

/** after: seconds since the bunny met its fate */
function draw_bunny(after: number) {
  const { x, z } = b, fur = RGB(226, 222, 236), pink = RGB(255, 140, 170), black = RGB(20, 20, 40)
  const in_water = b.fate === 'drowned' || b.fate === 'swept'
  let h = floor_h(b.from_row) + (floor_h(b.row) - floor_h(b.from_row)) * b.hop
  if (b.fate === 'eaten' || b.fate === 'bitten') return
  if (b.fate === 'hit') {
    box(x - 0.42, x + 0.42, z - 0.35, z + 0.3, 0, 0.08, fur)
    front(x - 0.2, x - 0.1, z - 0.35, 0, 0.08, pink)
    return
  }
  if (in_water) {
    for (let k = 0; k < 9 && after < 0.7; k++) { // splash
      const px = x + after * 1.6 * Math.cos(k * 0.7), pz = z + after * Math.sin(k * 0.7), up = Math.max(0, 3 * after - 5 * after * after)
      front(px - 0.06, px + 0.06, pz, up, up + 0.14, RGB(210, 235, 255))
    }
    h -= after * 2.5
    if (h < -0.9) return
  }
  if (b.fate === 'caught' || b.fate === 'blasted') h += after * 4
  else if (!b.fate) shadow(x, z, 0.3 + 0.7 * b.eagle) // grows as the eagle comes down
  h += (b.slide ? 0 : 2 * b.hop * (1 - b.hop)) - (b.fate ? 0 : 0.3 * b.sink) // hopping, or sinking with a lily pad
  const side = b.face_x * 0.14
  const water = in_water || b.sink > 0 ? 0 : h // hides what is under water
  const part = (x0: number, x1: number, z0: number, z1: number, h0: number, h1: number, color: number) => {
    if (h + h1 > water) box(x + x0, x + x1, z + z0, z + z1, Math.max(water, h + h0), h + h1, color)
  }
  part(-0.23, 0.23, -0.25, 0.22, 0, 0.4, fur)
  if (b.face_z > 0) part(-0.08, 0.08, -0.33, -0.25, 0.1, 0.25, WHITE) // tail
  const hz = b.face_z < 0 ? -0.3 : -0.05
  part(side - 0.19, side + 0.19, hz, hz + 0.3, 0.34, 0.68, fur)
  for (const i of [-1, 1]) {
    const ear = side + i * 0.11
    part(ear - 0.06, ear + 0.06, hz + 0.1, hz + 0.18, 0.68, 1.08, fur)
    if (b.face_z <= 0 && h + 0.72 > water) front(x + ear - 0.025, x + ear + 0.025, z + hz + 0.1, h + 0.72, h + 1.02, pink)
    if ((b.face_z < 0 || i === b.face_x) && h + 0.5 > water) front(x + ear - 0.03, x + ear + 0.04, z + hz, h + 0.5, h + 0.6, black)
  }
}

function draw_eagle(after: number) {
  if (b.eagle <= 0) return
  const away = Math.max(0, 1 - b.eagle), x = b.x + away * 4, z = b.z + away * 2, h = 1 + away * 5 + after * 4
  const flap = 0.25 * Math.sin(world.now * 16), brown = RGB(110, 70, 40)
  for (const i of [-1, 1]) {
    const wing = box_at(x, i)
    wing(0.75, 1.25, z - 0.12, z + 0.25, h + 0.2 + 2 * flap, h + 0.28 + 2 * flap, mix(brown, 0, 10))
    wing(0.2, 0.75, z - 0.2, z + 0.3, h + 0.2 + flap, h + 0.3 + flap, brown)
  }
  box(x - 0.2, x + 0.2, z - 0.3, z + 0.4, h, h + 0.35, brown)
  box(x - 0.14, x + 0.14, z - 0.45, z - 0.2, h + 0.2, h + 0.5, WHITE)
  front(x - 0.05, x + 0.05, z - 0.46, h + 0.18, h + 0.3, RGB(255, 190, 30))
  front(x - 0.11, x - 0.05, z - 0.46, h + 0.34, h + 0.41, 0)
  front(x + 0.05, x + 0.11, z - 0.46, h + 0.34, h + 0.41, 0)
}

function draw_world(camera: number, best: number, after: number) {
  cam = camera
  const into = int(cam - START) % NIGHT_EVERY // rows since nightfall
  night = cam < START + NIGHT_EVERY || into >= NIGHT_ROWS ? 0 : clamp(3 * (into < NIGHT_ROWS / 2 ? into + 1 : NIGHT_ROWS - into), 0, 20)
  const first = Math.floor(cam) - 2, last = first + 15, bunny_row = round(b.z)
  const haze_at = (r: number) => clamp(int((r - cam - 5) * 3), 0, 20)
  for (let r = last; r >= first; r--) {
    haze = haze_at(r)
    draw_ground(r)
  }
  for (let r = last; r >= first; r--) {
    const l = row_at(r)
    haze = haze_at(r)
    draw_things(l, r)
    draw_carrot(l, r)
    draw_fox(l, r)
    if (r === bunny_row) { // easier to see at night than the rest
      const dark = night
      night = int(night / 3)
      draw_bunny(after)
      night = dark
    }
    draw_fence(l, r)
    draw_signals(l, r)
  }
  haze = 0
  draw_eagle(after)

  const gust = b.fate ? 0 : wind()
  for (let k = 0; gust && k < 10; k++) {
    const x = ((int((world.now % WIND_EVERY) * 500) + k * 97) % (LCD_W + 60)) - 50
    lcd_fill(gust > 0 ? x : LCD_W - x - 40, 28 + k * 21, 40, 1 + (k % 2), WHITE)
  }
  lcd_fill(0, 0, LCD_W, 16, NAVY)
  lcd_text_big(8, 0, 1, WHITE, `SCORE ${score()}`)
  if (b.treat > 0) lcd_text_big(sx(b.x, b.z) - 18, sy(b.z, 1.2) - 30 - int(20 * (0.8 - b.treat)), 2, RGB(255, 130, 20), `+${CARROT}`)
  if (b.eagle > 0 && !b.fate) lcd_text_big(133, 0, 1, RGB(255, 90, 70), 'EAGLE!')
  else if (gust) lcd_text_big(133, 0, 1, WHITE, gust > 0 ? 'WIND>>' : '<<WIND')
  const s = `BEST ${best}`
  lcd_text_big(LCD_W - 8 - 9 * s.length, 0, 1, GOLD, s)
}

// ---- Game ----

function cause() {
  const l = row_at(round(b.z))
  switch (b.fate) {
    case 'hit': return `Flattened by ${l.kind === 'rail' ? 'a train' : l.traffic === 'tractor' ? 'a tractor' : l.traffic === 'police' ? 'the police' : 'a car'}`
    case 'swept': return 'Carried off by the river'
    case 'caught': return 'Caught by the eagle'
    case 'eaten': return 'Caught by the fox'
    case 'bitten': return 'Eaten by a crocodile'
    case 'blasted': return 'Blown up by a geyser'
    default: return 'Fell into the water'
  }
}

/** False if the player wants to leave. */
async function game_over(best: number, record: boolean) {
  const centered = (y: number, scale: number, color: number, s: string) => lcd_text_big(160 - int((9 * scale * s.length) / 2), y, scale, color, s)
  lcd_fill(36, 62, 248, 112, WHITE)
  lcd_fill(39, 65, 242, 106, RGB(40, 20, 90))
  centered(74, 1, WHITE, cause())
  centered(98, 2, GOLD, `SCORE ${score()}`)
  centered(142, 1, record ? RGB(120, 255, 140) : WHITE, record ? 'NEW BEST!' : `Best ${best}`)
  lcd_fill(0, 220, LCD_W, 20, RGB(40, 20, 90))
  button_hints(['MENU', '', '', '', 'AGAIN'], WHITE)
  while (true) {
    if (record) leds_rainbow((badge_ms() % 1000000) / 2)
    else leds_all(12, 0, 0)
    const pressed = await badge_frame()
    if (pressed & BTN_MENU) return false
    if (pressed & BTN_RIGHT) return true
  }
}

function draw_leds(t: number) {
  const blink = int(t / 120) % 2 === 1
  const danger = [row_at(b.row), row_at(b.row + 1)].find(rushing)
  if (b.fate) leds_all(blink ? 40 : 0, 0, 0)
  else if (b.eagle > 0 || (b.row === b.fox_row && b.alert > 0)) leds_all(blink ? 40 : 6, 0, 0)
  else if (b.treat > 0) leds_all(0, 40, 10)
  else if (danger?.kind === 'rail') leds_all(blink ? 40 : 0, blink ? 14 : 0, 0)
  else if (danger) leds_all(blink ? 40 : 0, 0, blink ? 0 : 40) // police
  else if (night) leds_all(0, 1, 6)
  else leds_all(0, 8, 2)
}

/** True to play again, false to leave. */
async function play() {
  const best = save_load('bunny-run')
  let queued = 0, after = 0, camera = START
  seed(badge_ms() | 1)
  new_game()
  let last = play_ms()
  while (after < 1.3) {
    const t = play_ms()
    const dt = Math.min((t - last) / 1000, 0.1)
    last = t
    if (b.fate) after += dt
    for (let n = 1 + int(dt / 0.02), i = 0; i < n; i++) { // small steps, however slow the screen is
      if (queued && b.hop >= 1 && !b.fate) {
        if (queued & BTN_UP) jump(0, 1)
        else if (queued & BTN_DOWN) jump(0, -1)
        else if (queued & BTN_LEFT) jump(-1, 0)
        else jump(1, 0)
        queued = 0
      }
      step(dt / n)
    }
    // Scrolling redraws the whole screen, so finish it quickly instead of easing out.
    const gap = b.z - camera, move = (3 + 6 * Math.abs(gap)) * dt
    camera = Math.abs(gap) <= move ? b.z : camera + Math.sign(gap) * move

    draw_world(camera, best, after)
    if (b.row === START && b.best === START) {
      lcd_fill(0, 220, LCD_W, 20, NAVY)
      button_hints(['MENU', 'FWD', 'BACK', 'LEFT', 'RIGHT'], WHITE)
    }
    draw_leds(t)
    const pressed = await play_frame()
    if (pressed & BTN_EXIT) return false
    if (pressed & ~BTN_MENU) queued = pressed
  }
  const record = score() > best
  if (record) save_store('bunny-run', score())
  return game_over(Math.max(best, score()), record)
}

export async function run() {
  while (await play()) {}
}
