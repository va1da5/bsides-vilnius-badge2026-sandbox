// Moon Cave: a lander with two thrusters collects artifacts in an endless cave. Rules and physics are in sim.ts.
import {
  BTN_LEFT, BTN_MENU, BTN_RIGHT, BTN_UP, LED_COUNT, badge_buttons, badge_frame, badge_leds, badge_ms, save_load, save_store,
} from '../../badge.ts'
import { LCD_H, LCD_W, RGB, lcd_disc, lcd_fill, lcd_text_big, mix } from '../../lcd.ts'
import { BTN_EXIT, play_frame, play_ms } from '../../pause.ts'
import { EYE_R, HOLD, MAX_HULL, STEP, type Thing, eye_room, g, laser_state, new_game, nozzle, row, step } from './sim.ts'

// The outermost buttons beside MENU, one per thumb. LEFT also works: on a keyboard the left and right arrows are handier.
const LEFT_THRUSTER = BTN_UP | BTN_LEFT, RIGHT_THRUSTER = BTN_RIGHT

const HUD_H = 18
const SHIP_Y = 95 // the ship's usual height on the screen: most of the view is below it
const CHASED_Y = 145 // lower while the worm hunts, to see it coming
const ZONE = 1920 // px of cave per colour, half the way from boss to boss

const WHITE = RGB(255, 255, 255), INK = RGB(8, 6, 16), GOLD = RGB(255, 208, 72), RED = RGB(232, 48, 56)
const GREEN = RGB(72, 216, 112), CYAN = RGB(96, 224, 240), ORANGE = RGB(255, 144, 32), GREY = RGB(150, 150, 170)
// Per zone: open cave, rock, lit edge
const ZONES = [
  [RGB(12, 12, 28), RGB(56, 56, 88), RGB(168, 168, 208)],
  [RGB(8, 20, 24), RGB(24, 72, 80), RGB(96, 208, 192)],
  [RGB(20, 8, 28), RGB(80, 32, 96), RGB(216, 120, 224)],
  [RGB(28, 8, 8), RGB(96, 36, 28), RGB(248, 144, 72)],
]

let cam: number // world y of the screen's top row
let best: number

const sy = (y: number) => Math.floor(y) - Math.floor(cam)

// ---- Shapes ----

/** Filled convex polygon of x, y pairs. */
function poly(p: number[], color: number) {
  let top = LCD_H, bottom = 0
  for (let i = 1; i < p.length; i += 2) {
    top = Math.min(top, p[i])
    bottom = Math.max(bottom, p[i])
  }
  for (let y = Math.max(0, Math.ceil(top - 0.5)); y < Math.min(LCD_H, bottom); y++) {
    let a = LCD_W, b = 0
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, y1 = p[i + 1], y2 = p[j + 1], m = y + 0.5
      if (y1 <= m === y2 <= m) continue
      const x = p[i] + ((m - y1) * (p[j] - p[i])) / (y2 - y1)
      a = Math.min(a, x)
      b = Math.max(b, x)
    }
    if (a < b) lcd_fill(Math.round(a), y, Math.max(1, Math.round(b) - Math.round(a)), 1, color)
  }
}

function text(x: number, y: number, scale: number, color: number, s: string) {
  lcd_text_big(x + scale, y + scale, scale, INK, s)
  lcd_text_big(x, y, scale, color, s)
}
const centered = (y: number, scale: number, color: number, s: string) => text(160 - s.length * 4.5 * scale, y, scale, color, s)

// ---- Cave ----

// Every textured tile is sent again while scrolling. So the detail sits along the edges, which change anyway, and is sparse elsewhere.

function hash(n: number) {
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d)
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39)
  return (n ^ (n >>> 15)) >>> 0
}

/** Smooth 0..range along y, a new random value every `every` rows. */
function wave(seed: number, y: number, every: number, range: number) {
  const i = Math.floor(y / every), t = y / every - i
  const a = hash(seed + i * 8) % (range + 1), b = hash(seed + i * 8 + 8) % (range + 1)
  return Math.floor(a + (b - a) * t * t * (3 - 2 * t))
}

/** Lighter rock that frays out away from the edge at x; dir points into the rock. */
function shade_edge(x: number, y: number, w: number, dir: number, limit: number, color: number) {
  const wide = Math.min(limit, 2 + wave(dir + 3, w, 7, 5))
  lcd_fill(dir < 0 ? x - wide : x, y, wide, 1, color)
  for (let i = w & 1; i < 4 && wide + i < limit; i += i < 3 ? 2 : 3) lcd_fill(x + (dir < 0 ? -wide - i - 1 : wide + i), y, 1, 1, color)
}

/** Cracks, pebbles and glints, at most one per 32x32 cell of solid rock. */
function draw_marks() {
  const top = Math.floor(cam) + HUD_H
  const in_rock = (x: number, w: number) => { const [l, r, a, b] = row(w); return x < l - 18 || x > r + 18 || (x > a + 14 && x < b - 14) }
  for (let cy = Math.max(0, top >> 5); cy <= (top + LCD_H) >> 5; cy++)
    for (let cx = 0; cx < LCD_W / 32; cx++) {
      const h = hash(cy * 16 + cx), x = cx * 32 + 4 + (h & 15), w = cy * 32 + 6 + ((h >> 4) & 15), kind = (h >> 8) & 7
      if (kind > 5 || !in_rock(x, w - 4) || !in_rock(x + 8, w + 6)) continue
      const [, rock, edge] = ZONES[Math.floor(w / ZONE) % ZONES.length]
      const y = sy(w), dark = mix(rock, 0, 12), light = mix(rock, edge, 9)
      if (y < HUD_H + 4) continue
      if (kind < 3) for (let i = 0; i < 4; i++) lcd_fill(x + i * 2, y + (kind === 1 ? -i : i) + (i & 1), 3, 1, dark) // crack
      else if (kind < 5) { // pebble
        lcd_fill(x, y, 6, 4, dark)
        lcd_fill(x + 1, y - 1, 4, 4, light)
      } else { // glint
        lcd_fill(x + 1, y - 2, 1, 5, edge)
        lcd_fill(x - 1, y, 5, 1, edge)
      }
    }
}

function draw_cave() {
  for (let y = HUD_H; y < LCD_H; y++) {
    const w = y + Math.floor(cam)
    const [open, rock, edge] = ZONES[Math.floor(Math.max(0, w) / ZONE) % ZONES.length]
    const [l, r, a, b] = row(w)
    lcd_fill(0, y, l, 1, rock)
    lcd_fill(l, y, r - l, 1, mix(open, rock, 9)) // the far wall, which scrolls at a quarter of the speed
    const far = y + Math.floor(cam / 8) * 2 // in steps of 2 px, to be sent half as often
    const fl = Math.max(l, 70 + wave(1, far, 28, 60) + wave(5, far, 9, 12)), fr = Math.min(r, 250 - wave(3, far, 28, 60) - wave(7, far, 9, 12))
    lcd_fill(fl, y, fr - fl, 1, open)
    lcd_fill(r, y, LCD_W - r, 1, rock)
    lcd_fill(a, y, b - a, 1, rock)
    const light = mix(rock, edge, 7)
    shade_edge(l, y, w, -1, l, light)
    shade_edge(r, y, w, 1, LCD_W - r, light)
    if (b > a) {
      shade_edge(a, y, w, 1, (b - a) >> 1, light)
      shade_edge(b, y, w, -1, (b - a) >> 1, light)
    }
    lcd_fill(l - 2, y, 2, 1, edge)
    lcd_fill(r, y, 2, 1, edge)
    const [ul, ur, ua, ub] = row(w - 2) // rock below open cave is a floor: light it
    if (ul < l) lcd_fill(ul, y, l - ul, 1, edge)
    if (ur > r) lcd_fill(r, y, ur - r, 1, edge)
    const [dl, dr] = row(w + 1) // and close the outline below a ledge
    if (dl < l) lcd_fill(dl, y, l - dl, 1, edge)
    if (dr > r) lcd_fill(r, y, dr - r, 1, edge)
    if (b > a) {
      lcd_fill(a, y, 2, 1, edge)
      lcd_fill(b - 2, y, 2, 1, edge)
      if (ub <= ua) lcd_fill(a, y, b - a, 1, edge)
      else {
        if (a < ua) lcd_fill(a, y, ua - a, 1, edge)
        if (b > ub) lcd_fill(ub, y, b - ub, 1, edge)
      }
    }
  }
  draw_marks()
  for (const p of g.pads) {
    const y = sy(p.y), color = p.used ? GREY : g.time % 0.8 < 0.4 ? GREEN : mix(GREEN, 0, 16)
    lcd_fill(p.x, y, p.w, 4, color)
    for (let x = 0; x < p.w; x += 8) lcd_fill(p.x + x, y + 1, 4, 2, INK)
    lcd_fill(p.x, y - 5, 2, 5, color)
    lcd_fill(p.x + p.w - 2, y - 5, 2, 5, color)
  }
}

// ---- Creatures and loot ----

function draw_thing(t: Thing) {
  const x = Math.floor(t.x), y = sy(t.y), c = g.time
  if (y < -30 || y > LCD_H + 30) return
  switch (t.kind) {
    case 'shard':
      poly([x, y - 6, x + 4, y, x, y + 6, x - 4, y], CYAN)
      poly([x, y - 6, x + 1, y, x, y + 6, x - 4, y], WHITE)
      break
    case 'idol': // a little stone head
      lcd_fill(x - 6, y - 7, 12, 14, GOLD)
      lcd_fill(x - 8, y + 5, 16, 3, mix(GOLD, 0, 12))
      lcd_fill(x - 4, y - 3, 3, 3, INK)
      lcd_fill(x + 1, y - 3, 3, 3, INK)
      lcd_fill(x - 3, y + 2, 6, 1, INK)
      break
    case 'relic':
      lcd_disc(x, y, 8, c % 0.5 < 0.25 ? RGB(255, 96, 200) : RGB(200, 64, 255))
      poly([x, y - 6, x + 5, y + 4, x - 5, y + 4], WHITE)
      break
    case 'fuel':
      lcd_fill(x - 6, y - 7, 12, 15, RED)
      lcd_fill(x - 3, y - 9, 6, 2, GREY)
      lcd_text_big(x - 4, y - 8, 1, WHITE, 'F')
      break
    case 'stalactite': {
      const dx = t.on && t.t < 0.5 ? (Math.trunc(c * 40) & 1) * 2 - 1 : 0
      poly([x - 6 + dx, y - 2, x + 6 + dx, y - 2, x + dx, y + 19], t.on ? ORANGE : GREY)
      poly([x - 6 + dx, y - 2, x - 2 + dx, y - 2, x + dx, y + 19], WHITE)
      break
    }
    case 'rock':
      lcd_disc(x, y, 10, RGB(128, 96, 80))
      lcd_disc(x - 2, y - 2, 7, RGB(168, 136, 112))
      lcd_disc(x + 3, y + 3, 2, RGB(96, 64, 56))
      lcd_disc(x - 4, y - 3, 2, RGB(96, 64, 56))
      break
    case 'jelly': {
      const pulse = Math.sin(c * 5) > 0 ? 1 : 0
      for (let i = -7 - pulse; i <= 4; i++) { // the upper part of a disc
        const w = Math.trunc(Math.sqrt((7 + pulse) ** 2 - Math.min(i, 3) ** 2))
        lcd_fill(x - w, y - 1 + i, 2 * w + 1, 1, RGB(144, 248, 112))
      }
      for (let i = -1; i <= 1; i++) lcd_fill(x + i * 5 - 1, y + 4, 2, 6 - pulse * 2, RGB(120, 200, 96))
      lcd_fill(x - 4, y - 3, 3, 4, INK)
      lcd_fill(x + 2, y - 3, 3, 4, INK)
      break
    }
    case 'spitter': {
      const swell = t.t > 1.6 ? 2 : 0 // about to shoot
      const side = g.x > t.x ? 1 : -1
      lcd_disc(x, y, 8 + swell, RGB(200, 56, 104))
      lcd_disc(x + side * 5, y, 4 + swell, swell ? ORANGE : INK)
      lcd_fill(x - 2, y - 7, 4, 4, WHITE)
      lcd_fill(x - 1 + side, y - 6, 2, 2, INK)
      break
    }
    case 'laser': {
      const [l, r] = row(Math.floor(t.y)), state = laser_state(t)
      if (state === 'on') {
        lcd_fill(l, y - 2, r - l, 5, RED)
        lcd_fill(l, y - 1, r - l, 3, WHITE)
      } else if (state === 'warn' && c % 0.16 < 0.08) lcd_fill(l, y, r - l, 1, RED)
      for (const [ex, side] of [[l, 1], [r, -1]]) { // a lamp on each wall shows the state
        lcd_fill(ex - 5, y - 6, 10, 13, GREY)
        lcd_fill(ex + side * 3 - 2, y - 3, 4, 7, state === 'open' ? GREEN : state === 'warn' ? ORANGE : RED)
      }
      break
    }
    case 'shot':
      lcd_disc(x, y, 3, ORANGE)
      lcd_disc(x, y, 1, WHITE)
      break
    case 'missile': {
      const v = Math.hypot(t.vx, t.vy) || 1, dx = t.vx / v, dy = t.vy / v
      poly([x + dx * 8, y + dy * 8, x - dx * 6 - dy * 4, y - dy * 6 + dx * 4, x - dx * 6 + dy * 4, y - dy * 6 - dx * 4], t.on ? RED : GREY)
      lcd_disc(x - dx * 8, y - dy * 8, 2, c % 0.1 < 0.05 ? GOLD : ORANGE)
      break
    }
  }
}

function draw_eye() {
  const e = g.eye
  if (!e) return
  const { top, floor, wall } = eye_room(e)
  const gate = (y: number) => { for (let x = 120; x < 200; x += 10) lcd_fill(x, sy(y), 9, wall, (x / 10) & 1 ? RED : RGB(120, 24, 40)) }
  if (e.state === 'fight') gate(top)
  if (e.state === 'dead') return
  gate(floor)
  const x = Math.floor(e.x), y = sy(e.ey)
  for (let i = 0; i < 8; i++) { // spikes
    const a = (i * Math.PI) / 4 + g.time * 0.6, c = Math.cos(a), s = Math.sin(a), r = EYE_R - 2
    poly([x + c * (r + 7), y + s * (r + 7), x + c * r - s * 5, y + s * r + c * 5, x + c * r + s * 5, y + s * r - c * 5], GREY)
  }
  lcd_disc(x, y, EYE_R, e.hit > 0 && e.hit % 0.2 < 0.1 ? RED : RGB(96, 96, 128))
  if (e.state === 'asleep') return lcd_fill(x - 10, y, 21, 2, INK)
  lcd_disc(x, y, 12, WHITE)
  const dx = g.x - e.x, dy = g.y - e.ey, d = Math.hypot(dx, dy) || 1
  lcd_disc(x + (dx / d) * 5, y + (dy / d) * 5, 6, RED)
  lcd_disc(x + (dx / d) * 6, y + (dy / d) * 6, 3, INK)
  for (let i = 0; i < e.hp; i++) lcd_fill(x - e.hp * 4 + i * 8, y - EYE_R - 12, 6, 4, RED)
}

function draw_worm() {
  const w = g.worm
  if (!w) return
  const y = sy(w.y), skin = RGB(200, 96, 88), dark = RGB(136, 48, 64)
  for (let r = HUD_H; r < Math.min(LCD_H, y - 10); r++) {
    const [a, b] = row(r + Math.floor(cam))
    lcd_fill(a + 2, r, b - a - 4, 1, (y - r) % 28 < 5 ? dark : skin)
  }
  if (y < HUD_H - 12) return
  const [a, b] = row(Math.floor(w.y) - 10)
  const chew = Math.sin(g.time * 14) * 3
  for (let x = a + 4; x < b - 12; x += 14) poly([x, y - 10, x + 13, y - 10, x + 6, y + 2 + ((x / 14) & 1 ? chew : -chew)], WHITE)
  for (const s of [-1, 1]) {
    lcd_disc((a + b) / 2 + s * 26, y - 26, 8, WHITE)
    lcd_disc((a + b) / 2 + s * 26, y - 23, 4, INK)
  }
}

// ---- Ship ----

function draw_ship() {
  if (g.dead || (g.safe > 0 && g.safe % 0.2 < 0.1)) return // blinks while it cannot be hit
  const c = Math.cos(g.angle), s = Math.sin(g.angle), x0 = g.x, y0 = g.y - Math.floor(cam)
  const at = (...p: number[]) => {
    const out: number[] = []
    for (let i = 0; i < p.length; i += 2) out.push(x0 + p[i] * c - p[i + 1] * s, y0 + p[i] * s + p[i + 1] * c)
    return out
  }
  for (const side of [-1, 1]) {
    const n = nozzle(side)
    if (side < 0 ? g.left : g.right) {
      const y = n.y - Math.floor(cam), long = 13 + Math.sin(g.time * 90 + side) * 4
      poly([n.x - n.dy * 4, y + n.dx * 4, n.x + n.dy * 4, y - n.dx * 4, n.x + n.dx * long, y + n.dy * long], ORANGE)
      poly([n.x - n.dy * 2, y + n.dx * 2, n.x + n.dy * 2, y - n.dx * 2, n.x + n.dx * long * 0.6, y + n.dy * long * 0.6], WHITE)
    }
    poly(at(side * 5, 2, side * 8, 0, side * 12, 6, side * 7, 9), GREY) // the 45 degree thruster
    poly(at(side * 3, 5, side * 5, 5, side * 6, 10, side * 3, 10), GOLD) // leg
  }
  poly(at(-8, -1, 8, -1, 6, 6, -6, 6), WHITE)
  poly(at(-8, -1, 8, -1, 7, 2, -7, 2), RED)
  poly(at(-6, -1, -4, -7, 0, -9, 4, -7, 6, -1), CYAN)
  poly(at(-3, -3, -2, -6, 0, -7, 0, -3), WHITE)
}

function draw_bits() {
  for (const b of g.bits) {
    const y = sy(b.y)
    if (y < HUD_H) continue
    if (b.look === 'smoke') lcd_disc(b.x, y, 1, GREY)
    else if (b.look === 'fire') lcd_disc(b.x, y, 1 + b.life * 4, b.life > 0.5 ? GOLD : ORANGE)
    else lcd_fill(b.x, y, 2, 2, b.look === 'spark' ? GOLD : GREY)
  }
}

function draw_hud() {
  lcd_fill(0, 0, LCD_W, HUD_H, INK)
  lcd_text_big(4, 1, 1, WHITE, String(g.score))
  for (let i = 0; i < MAX_HULL; i++) {
    const x = 82 + i * 13, color = i < g.hull ? RED : RGB(56, 40, 56)
    poly([x - 5, 6, x, 4, x + 5, 6, x + 4, 12, x, 15, x - 4, 12], color)
  }
  lcd_fill(118, 4, 82, 10, GREY)
  lcd_fill(119, 5, 80, 8, INK)
  const low = g.fuel < 25
  lcd_fill(119, 5, g.fuel * 0.8, 8, low ? (g.time % 0.4 < 0.2 ? RED : ORANGE) : GREEN)
  lcd_text_big(206, 1, 1, g.cargo >= HOLD ? RED : CYAN, `*${g.cargo}`)
  const deep = `${g.deepest}m`
  lcd_text_big(LCD_W - 3 - deep.length * 9, 1, 1, GREY, deep)
}

function draw() {
  const e = g.eye
  // The boss room fits the screen, so the camera rests there.
  const want = e?.state === 'fight' ? eye_room(e).top - HUD_H : g.y - (g.worm ? CHASED_Y : SHIP_Y) + g.vy * 0.25
  cam += (want - cam) * 0.12
  draw_cave()
  draw_worm()
  draw_eye()
  g.things.forEach(draw_thing)
  draw_bits()
  draw_ship()
  for (const p of g.pops) text(Math.max(2, Math.min(318 - p.text.length * 9, p.x - p.text.length * 4.5)), sy(p.y) - 14 - p.t * 20, 1, GOLD, p.text)
  if (g.time - g.message_at < 2.5) centered(206, 1, WHITE, g.message)
  draw_hud()
}

/** Each side of the badge glows with its thruster; otherwise the LEDs are a dimmer fuel gauge. */
function draw_leds() {
  const boss = g.worm !== null || g.eye?.state === 'fight'
  badge_leds(Array.from({ length: LED_COUNT }, (_, i) => {
    const up = i < 7 ? 6 - i : i - 7 // 0 = lowest
    if (g.safe > 1.2 || (g.dead && g.dead_for < 0.6)) return { r: 140, g: 0, b: 0 }
    if ((i < 7 ? g.left : g.right) && up < 3) return { r: 140 - up * 30, g: 45 - up * 10, b: 0 }
    if (g.pad) return { r: 0, g: 70, b: 15 }
    if (up * 14 >= g.fuel) return { r: 0, g: 0, b: 0 }
    if (boss) return { r: 40 + Math.trunc(30 * Math.sin(g.time * 6)), g: 0, b: 50 }
    return g.fuel < 25 ? { r: 45, g: 0, b: 0 } : { r: 0, g: 20, b: 15 }
  }))
}

// ---- Flow ----

function start() {
  new_game(badge_ms())
  cam = g.y - SHIP_Y
}

/** Waits on a finished picture. True to play, false to leave. */
async function wait_for_start() {
  while (true) {
    const pressed = await badge_frame()
    if (pressed & BTN_MENU) return false
    if (pressed & (LEFT_THRUSTER | RIGHT_THRUSTER)) return true
  }
}

async function title() {
  start()
  draw()
  centered(26, 3, GOLD, 'MOON CAVE')
  lcd_fill(0, 122, LCD_W, 100, INK)
  centered(126, 1, WHITE, 'UP fires the left thruster,')
  centered(142, 1, WHITE, 'RIGHT the right one, both lift.')
  centered(162, 1, CYAN, 'Artifacts are heavy: land on')
  centered(178, 1, CYAN, 'green pads to bank and refuel.')
  centered(200, 1, GOLD, best ? `UP/RIGHT: start   BEST ${best}` : 'UP/RIGHT: start')
  return wait_for_start()
}

async function results(record: boolean) {
  lcd_fill(40, 62, 240, 128, GOLD)
  lcd_fill(42, 64, 236, 124, INK)
  centered(70, 1, RED, g.cause)
  centered(90, 3, WHITE, String(g.score))
  centered(140, 1, record ? GOLD : GREY, record ? 'NEW RECORD!' : `BEST ${best}`)
  centered(156, 1, GREY, `${g.deepest} m deep, ${g.bosses} bosses`)
  centered(172, 1, CYAN, 'UP/RIGHT: again')
  return wait_for_start()
}

/** True when the ship is lost, false when the player leaves. */
async function play() {
  let last = play_ms(), owed = 0
  while (g.dead_for < 1.5) {
    const now = play_ms()
    owed += Math.min(now - last, 100) / 1000
    last = now
    const held = badge_buttons()
    for (; owed >= STEP; owed -= STEP) step((held & LEFT_THRUSTER) !== 0, (held & RIGHT_THRUSTER) !== 0)
    draw()
    draw_leds()
    if ((await play_frame()) & BTN_EXIT) return false
  }
  return true
}

export async function run() {
  best = save_load('moon-cave')
  if (!(await title())) return
  while (true) {
    start()
    const lost = await play()
    const record = g.score > best
    if (record) save_store('moon-cave', (best = g.score)) // also when leaving with MENU
    if (!lost || !(await results(record))) return
  }
}
