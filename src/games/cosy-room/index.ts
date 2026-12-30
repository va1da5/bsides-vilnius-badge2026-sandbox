// Cosy Room: temperature and humidity on two cards, next to a cat whose window shows how the air feels. Ported from the firmware's room.c.
import { BTN_MENU, badge_air, badge_backlight, badge_idle, badge_ms } from '../../badge.ts'
import { button_hints, leds_all } from '../../games.ts'
import {
  LCD_H, LCD_W, RGB, bg, fb, lcd_fill, lcd_pixel, lcd_restore, lcd_text_big, lcd_text_smooth, mix,
} from '../../lcd.ts'
import { type Mood, floor_to, next_mood, tenths } from './mood.ts'

// Made to run for long on battery and to stay cool, as the badge's own heat spoils the reading.
const FRAME_EVERY = 1000 // ms
const READ_EVERY = 10000 // ms, also between chart points
const POINTS = 61 // 10 minutes
const BREATH = 4000 // ms the LEDs take to fade in and out after a reading, only if the air needs attention
const BREATH_STEP = 40 // ms between LED updates; the screen is left alone
const BRIGHT_FOR = 30000 // ms after the last button press; the backlight uses the most power by far
const DIM = 20 // percent

const WALL = RGB(44, 26, 32), CARD = RGB(74, 46, 48), CREAM = RGB(255, 236, 210), SOFT = RGB(214, 178, 156)
const WOOD = RGB(156, 100, 66), FUR = RGB(236, 150, 74), DARK = RGB(60, 32, 30), HILLS = RGB(52, 50, 88), SCARF = RGB(200, 60, 70)

const MOODS: Record<Mood, { line1: string; line2: string; led: [number, number, number] }> = {
  comfy: { line1: 'Just right,', line2: 'purrfect', led: [0, 0, 0] },
  cold: { line1: 'Bit chilly,', line2: 'grab a scarf', led: [4, 10, 30] },
  hot: { line1: 'Too toasty,', line2: 'fetch a fan', led: [34, 4, 0] },
  dry: { line1: 'Air is dry,', line2: 'sip some tea', led: [30, 20, 2] },
  humid: { line1: 'Rather damp,', line2: 'air the room', led: [0, 20, 20] },
  lost: { line1: 'No answer', line2: 'from sensor', led: [8, 6, 6] },
}

/** The chart's scale ends on multiples of `step`. */
type Card = { name: string; temp: boolean; y: number; step: number; max: number; color: number; history: number[] }
const temperature: Card = { name: 'Temperature', temp: true, y: 12, step: 5, max: 1300, color: RGB(224, 128, 60), history: [] }
const humidity: Card = { name: 'Humidity', temp: false, y: 112, step: 50, max: 1000, color: RGB(31, 163, 189), history: [] }

const int = Math.trunc
const sin = Math.sin

// ---- Shapes ----

/** Smooth-edged line whose thickness goes from r1 to r2; also draws discs, ears and tails. alpha = 32 is solid. */
function stroke(x1: number, y1: number, r1: number, x2: number, y2: number, r2: number, color: number, alpha = 32) {
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy
  const left = Math.max(0, int(Math.min(x1 - r1, x2 - r2) - 1)), right = Math.min(LCD_W, int(Math.max(x1 + r1, x2 + r2) + 2))
  const top = Math.max(0, int(Math.min(y1 - r1, y2 - r2) - 1)), bottom = Math.min(LCD_H, int(Math.max(y1 + r1, y2 + r2) + 2))
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2)) : 0
      const ex = x - x1 - t * dx, ey = y - y1 - t * dy
      const cover = r1 + (r2 - r1) * t + 0.5 - Math.sqrt(ex * ex + ey * ey)
      if (cover > 0) fb[y][x] = mix(fb[y][x], color, cover >= 1 ? alpha : int(cover * alpha))
    }
}

const disc = (x: number, y: number, r: number, color: number) => stroke(x, y, r, x, y, r, color)

function panel(x: number, y: number, w: number, h: number, color: number) {
  const R = 9
  lcd_fill(x + R, y, w - 2 * R, h, color)
  lcd_fill(x, y + R, w, h - 2 * R, color)
  for (const cx of [x + R - 0.5, x + w - R - 0.5]) for (const cy of [y + R - 0.5, y + h - R - 0.5]) disc(cx, cy, R, color)
}

// ---- Cards ----

/** value: null when the sensor did not answer. */
function draw_card({ name, temp, y, step, max, color, history }: Card, value: number | null) {
  const X = 148, W = 104, H = 28
  lcd_fill(X - 2, y + 4, 160, 84, CARD)
  disc(X + 3, y + 13, 3, color)
  lcd_text_big(X + 12, y + 5, 1, SOFT, name)

  // The whole part big, the rest small.
  const [whole, part] = value === null ? ['--'] : tenths(value).split('.')
  lcd_text_smooth(X, y + 17, 3, CREAM, whole)
  let x = X + 27 * whole.length
  if (part && temp) {
    lcd_text_smooth(x - 5, y + 28, 2, CREAM, `.${part}`)
    x += 31
  }
  if (temp) {
    disc(x + 7, y + 25, 3.5, SOFT)
    disc(x + 7, y + 25, 1.7, CARD)
    x += 13
  }
  lcd_text_smooth(x + 2, y + 17, 2, SOFT, temp ? 'C' : '%')

  if (!history.length) return
  let lo = floor_to(Math.min(...history), step), hi = floor_to(Math.max(...history), step) + step
  if (hi > max) {
    hi = max
    if (lo === hi) lo -= step
  }
  const top = y + 56, base = top + H
  for (const [line, v] of [[top, hi], [base, lo]]) {
    lcd_fill(X, line, W, 1, mix(CARD, SOFT, 6))
    const s = temp ? tenths(v) : String(v / 10) // humidity limits are always whole
    lcd_text_big(302 - 9 * s.length, line - 7, 1, SOFT, s)
  }
  // The newest point is at the right end.
  let px = 0, py = 0
  history.forEach((v, i) => {
    const x = X + ((W - 3) * (POINTS - history.length + i)) / (POINTS - 1), y = base - ((v - lo) * H) / (hi - lo)
    if (i) {
      for (let k = Math.ceil(px); k < x; k++) // soft glow under the line
        for (let j = int(py + ((y - py) * (k - px)) / (x - px) + 1); j < base; j++) fb[j][k] = mix(CARD, color, 9)
      stroke(px, py, 0.8, x, y, 0.8, color)
    }
    px = x
    py = y
  })
  disc(px, py, 4.5, CARD)
  disc(px, py, 3, color)
}

// ---- Window, mug and cat ----

/** 0 to 31 and back, as t grows. */
function twinkle(t: number) {
  const glow = t % 64
  return glow < 32 ? glow : 63 - glow
}

function draw_weather(mood: Mood, t: number) {
  for (let i = 0; i < 26; i++) {
    let x = (i * 67) % 104, y = (i * 41) % 84
    if (mood === 'cold') { // snow
      x = int(x + 104 + 5 * sin(t / 900 + i)) % 104
      y = (i * i * 29 + int(t / (28 + (i % 3) * 12))) % 124
      lcd_fill(18 + x, 18 + y, 1 + (i % 2), 1 + (i % 2), RGB(235, 240, 255))
    } else if (mood === 'humid') { // rain
      y = (i * i * 29 + int(t / 4)) % 118
      lcd_fill(18 + x, 18 + y, 1, 6, RGB(110, 140, 190))
    } else lcd_pixel(18 + x, 18 + y, mix(fb[18 + y][18 + x], CREAM, 6 + int((twinkle(int(t / 60) + i * 37) * 26) / 32))) // stars
  }
}

function draw_cat(mood: Mood, t: number) {
  const sway = sin(t / 700), breath = 0.8 * sin(t / 900)
  const asleep = mood === 'comfy', closed = asleep || t % 4200 < 160 // asleep when all is well
  const stripe = RGB(200, 108, 48), inner = RGB(255, 180, 170)
  stroke(106, 146, 4, 120, 151 + sway, 4, FUR)
  stroke(120, 151 + sway, 4, 124 + 3 * sway, 164, 3, stripe)
  stroke(94, 130, 18 + breath, 94, 116, 12, FUR)
  stroke(94, 134, 9, 94, 124, 6, CREAM)
  stroke(87, 145, 4, 88, 146, 4, CREAM)
  stroke(101, 145, 4, 100, 146, 4, CREAM)
  const y = 98 + (asleep ? 3 + breath : 0)
  for (const side of [-1, 1]) {
    stroke(94 + side * 11, y - 8, 6, 94 + side * 15, y - 20, 1, FUR)
    stroke(94 + side * 11, y - 9, 3, 94 + side * 14, y - 16, 0.5, inner)
  }
  stroke(89, y, 15, 99, y, 15, FUR)
  for (const i of [-1, 0, 1]) stroke(94 + i * 5, y - 14, 1, 94 + i * 5, y - (i ? 10 : 8), 0.8, stripe)
  stroke(90, y + 7, 4, 98, y + 7, 4, CREAM)
  for (const side of [-1, 1]) {
    const x = 94 + side * 8
    if (closed) {
      stroke(x - 3, y, 0.8, x, y + 2, 0.8, DARK)
      stroke(x, y + 2, 0.8, x + 3, y, 0.8, DARK)
    } else {
      disc(x, y, 3, DARK)
      disc(x + 1, y - 1, 1, CREAM)
    }
    if (asleep) { // a smile
      stroke(94, y + 6, 0.6, 94 + side * 2.5, y + 8, 0.6, DARK)
      stroke(94 + side * 2.5, y + 8, 0.6, 94 + side * 5, y + 6.5, 0.6, DARK)
    } else stroke(94, y + 6, 0.6, 94 + side * 3, y + 8, 0.6, DARK)
    stroke(94 + side * 11, y + 5, 0.4, 94 + side * 19, y + 3, 0.4, CREAM, 24)
  }
  disc(94, y + 4.5, 1.5, RGB(230, 110, 110))
  if (mood === 'hot') stroke(94, y + 9, 2, 94, y + 11, 2, RGB(240, 110, 120))
  if (mood === 'cold') {
    stroke(82, 115, 4, 106, 115, 4, SCARF)
    stroke(102, 117, 4, 104, 131, 4, SCARF)
    stroke(99, 128, 1, 107, 127, 1, CREAM)
  }
  if (asleep)
    for (let i = 0; i < 2; i++) {
      const rise = (int(t / 90) + i * 16) % 32, x = 110 + (rise >> 2)
      lcd_text_big(x, 74 - rise, 1, mix(fb[70 - rise][x + 2], CREAM, 31 - rise), 'z')
    }
}

/** The glass is 106 x 126 at 18, 18. */
function draw_window(mood: Mood, t: number) {
  t = int(t)
  lcd_restore(0, 0, 137, 160)
  draw_weather(mood, t)
  lcd_fill(69, 18, 4, 126, WOOD)
  lcd_fill(18, 66, 106, 4, WOOD)

  const bulbs = [RGB(255, 190, 90), RGB(255, 120, 90), RGB(255, 220, 150)] // fairy lights
  for (let i = 0; i < 9; i++) {
    const a = i / 8, sag = 18 * (1 - 4 * (((a * 2) % 1) - 0.5) ** 2)
    const x = int(14 + 114 * a), y = int(13 + sag), glow = twinkle(int(t / 50) + i * 23)
    stroke(x, y, 6, x, y, 6, bulbs[i % 3], 2 + int(glow / 5))
    disc(x, y, 2.5, mix(DARK, bulbs[i % 3], 20 + int((glow * 12) / 32)))
  }

  // Mug of tea.
  for (let i = 0; i < 16; i++) { // two wisps of steam, thinning out upwards
    const k = i >> 1, x = 30 + (i % 2) * 8, wave = (i % 2) * 2 - t / 600
    stroke(x + k * 0.4 * sin(k * 0.8 + wave), 128 - k * 4, 1, x + (k + 1) * 0.4 * sin((k + 1) * 0.8 + wave), 124 - k * 4, 1, CREAM, 14 - int((k * 3) / 2))
  }
  disc(45, 139, 5, CREAM)
  disc(45, 139, 2.5, RGB(80, 60, 100))
  stroke(30, 136, 4, 38, 136, 4, CREAM)
  stroke(30, 143, 4, 38, 143, 4, CREAM)
  stroke(28, 134, 1, 40, 134, 1, RGB(170, 90, 40))

  draw_cat(mood, t)
}

/** Everything that never changes. */
function draw_room() {
  lcd_fill(0, 0, LCD_W, LCD_H, WALL)
  panel(12, 12, 118, 138, WOOD)
  for (let y = 0; y < 126; y++) lcd_fill(18, 18 + y, 106, 1, mix(RGB(24, 28, 66), RGB(112, 76, 120), int((y * 32) / 126)))
  disc(46, 47, 12, RGB(255, 240, 200)) // moon
  disc(51, 43, 10, RGB(38, 38, 76))
  for (let x = 18; x < 124; x++) {
    const h = int(20 + 7 * sin(x / 17))
    lcd_fill(x, 144 - h, 1, h, HILLS)
  }
  panel(4, 144, 134, 18, RGB(176, 116, 76)) // sill
  lcd_fill(18, 126, 106, 18, HILLS)
  panel(4, 168, 134, 36, CARD)
  for (const card of [temperature, humidity]) panel(140, card.y, 172, 92, CARD)
  lcd_text_big(312 - 19 * 9, 206, 1, mix(WALL, SOFT, 18), 'charts: last 10 min')
  button_hints(['BACK', '', '', '', ''], SOFT)
  bg.forEach((row, y) => row.set(fb[y]))
}

function draw_message(mood: Mood) {
  const { line1, line2 } = MOODS[mood]
  lcd_fill(12, 170, 118, 32, CARD)
  lcd_text_big(71 - int((9 * line1.length) / 2), 170, 1, CREAM, line1)
  lcd_text_big(71 - int((9 * line2.length) / 2), 186, 1, SOFT, line2)
}

export async function run() {
  const start = badge_ms()
  let next_read = start, read_at = start, touched = start
  let mood: Mood = 'lost', dim = false, pressed = 0
  const cards = [temperature, humidity]
  for (const card of cards) card.history = []
  draw_room()
  do {
    const now = badge_ms()
    if (now >= next_read) {
      const air = badge_air()
      next_read += READ_EVERY
      read_at = badge_ms()
      mood = air ? next_mood(mood, air.temperature, air.humidity) : 'lost'
      if (air) {
        temperature.history.push(air.temperature)
        humidity.history.push(air.humidity)
        for (const card of cards) card.history = card.history.slice(-POINTS)
      }
      draw_card(temperature, air && air.temperature)
      draw_card(humidity, air && air.humidity)
      draw_message(mood)
    }
    draw_window(mood, (now - start) / 8) // slow motion, so that one frame per second looks calm
    let left: number, wait: number
    do { // until the next frame
      const t = badge_ms() - read_at, lit = mood !== 'comfy' && t < BREATH
      const glow = lit ? sin((t * Math.PI) / BREATH) ** 2 : 0 // starts and ends gently
      const [r, g, b] = MOODS[mood].led
      leds_all(r * glow + 0.5, g * glow + 0.5, b * glow + 0.5)
      left = FRAME_EVERY - (badge_ms() - now)
      wait = lit && left > BREATH_STEP ? BREATH_STEP : Math.max(0, left)
      pressed = await badge_idle(wait)
    } while (!pressed && left > wait)
    if (pressed) touched = badge_ms()
    if (dim !== badge_ms() - touched >= BRIGHT_FOR) {
      dim = !dim
      badge_backlight(dim ? DIM : 100)
    }
  } while (!(pressed & BTN_MENU))
  badge_backlight(100)
}
