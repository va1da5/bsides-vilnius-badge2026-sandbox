// The firmware's game menu (gamebox/main.c), pure drawing. The button hints are drawn by main.ts.
import { LCD_H, LCD_W, RGB, hue, lcd_disc, lcd_fill, lcd_text_big, mix } from './lcd.ts'
import { stars } from './splash.ts'

const WHITE = RGB(255, 255, 255)
const div = (a: number, b: number) => Math.trunc(a / b) // C's integer division

// ---- Icons, 46x46 ----

function maze_icon(x: number, y: number) {
  lcd_fill(x, y, 46, 46, RGB(30, 60, 140))
  lcd_fill(x, y, 46, 4, RGB(255, 170, 40))
  lcd_fill(x, y + 14, 30, 4, RGB(255, 170, 40))
  lcd_fill(x + 16, y + 28, 30, 4, RGB(255, 170, 40))
  lcd_fill(x, y + 42, 46, 4, RGB(255, 170, 40))
  lcd_disc(x + 9, y + 23, 4, 0)
  lcd_disc(x + 37, y + 22, 4, WHITE)
}

function bunny_icon(x: number, y: number) {
  lcd_fill(x, y, 46, 46, RGB(110, 200, 80))
  lcd_fill(x, y + 36, 46, 10, RGB(72, 74, 90))
  for (let i = 0; i < 2; i++) {
    lcd_fill(x + 14 + i * 11, y + 4, 7, 16, WHITE)
    lcd_fill(x + 16 + i * 11, y + 7, 3, 12, RGB(255, 140, 170))
    lcd_fill(x + 15 + i * 12, y + 23, 4, 5, RGB(20, 20, 40))
  }
  lcd_fill(x + 10, y + 18, 26, 5, WHITE)
  lcd_fill(x + 10, y + 28, 26, 8, WHITE)
  lcd_fill(x + 10, y + 23, 5, 5, WHITE)
  lcd_fill(x + 19, y + 23, 8, 5, WHITE)
  lcd_fill(x + 31, y + 23, 5, 5, WHITE)
  lcd_fill(x + 21, y + 28, 4, 3, RGB(255, 140, 170))
}

function blackjack_icon(x: number, y: number) {
  const ink = RGB(20, 10, 24)
  lcd_fill(x, y, 46, 46, RGB(24, 112, 64))
  lcd_fill(x + 5, y + 4, 22, 32, RGB(208, 32, 56))
  lcd_fill(x + 7, y + 6, 18, 28, RGB(248, 200, 72))
  lcd_fill(x + 17, y + 9, 24, 33, ink)
  lcd_fill(x + 18, y + 10, 22, 31, RGB(248, 240, 216))
  for (let i = 0; i < 8; i++) lcd_fill(x + 28 - i, y + 14 + i, 2 * i + 2, 1, ink) // ace of spades
  lcd_disc(x + 25, y + 24, 4, ink)
  lcd_disc(x + 32, y + 24, 4, ink)
  lcd_fill(x + 28, y + 24, 2, 11, ink)
  lcd_fill(x + 26, y + 34, 6, 2, ink)
}

function moon_icon(x: number, y: number) {
  lcd_fill(x, y, 46, 46, RGB(12, 12, 28))
  for (let i = 0; i < 46; i++) { // cave walls
    const w = 4 + ((div(i * 7, 5) + div(i, 9) * 5) % 9)
    lcd_fill(x, y + i, w, 1, RGB(56, 56, 88))
    lcd_fill(x + w, y + i, 1, 1, RGB(168, 168, 208))
    lcd_fill(x + 45 - w, y + i, w + 1, 1, RGB(56, 56, 88))
    lcd_fill(x + 44 - w, y + i, 1, 1, RGB(168, 168, 208))
  }
  lcd_disc(x + 23, y + 17, 6, RGB(96, 224, 240))
  lcd_fill(x + 14, y + 17, 18, 7, WHITE)
  lcd_fill(x + 14, y + 17, 18, 3, RGB(232, 48, 56))
  for (let i = 0; i < 9; i++) { // flames at 45 degrees
    lcd_fill(x + 14 - div(i, 2), y + 25 + i, 5 - div(i, 2), 1, RGB(255, 144, 32))
    lcd_fill(x + 27 + i, y + 25 + i, 5 - div(i, 2), 1, RGB(255, 144, 32))
  }
}

function room_icon(x: number, y: number) {
  lcd_fill(x, y, 46, 46, RGB(74, 46, 48))
  for (let i = 0; i < 3; i++) lcd_fill(x + 12 + i * 7 + (i % 2), y + 6 + (i % 2) * 3, 2, 8, RGB(214, 178, 156)) // steam
  lcd_disc(x + 33, y + 28, 7, RGB(255, 236, 210))
  lcd_disc(x + 33, y + 28, 4, RGB(74, 46, 48))
  lcd_fill(x + 8, y + 19, 24, 20, RGB(255, 236, 210))
  lcd_fill(x + 10, y + 19, 20, 3, RGB(170, 90, 40))
  lcd_disc(x + 17, y + 28, 3, RGB(224, 70, 80))
  lcd_disc(x + 22, y + 28, 3, RGB(224, 70, 80))
  for (let i = 0; i < 6; i++) lcd_fill(x + 14 + i, y + 30 + i, 12 - 2 * i, 1, RGB(224, 70, 80))
}

function hover_icon(x: number, y: number) {
  const ink = RGB(32, 20, 64)
  for (let i = 0; i < 24; i++) lcd_fill(x, y + i, 46, 1, mix(RGB(88, 80, 208), RGB(255, 144, 168), i))
  lcd_disc(x + 36, y + 9, 5, RGB(255, 244, 176))
  lcd_fill(x, y + 24, 46, 22, RGB(56, 188, 164))
  for (let i = 0; i < 22; i++) lcd_fill(x + 21 - i, y + 24 + i, 2 * i + 4, 1, RGB(80, 64, 140))
  lcd_fill(x + 9, y + 39, 28, 3, ink) // shadow
  for (let i = 0; i < 7; i++) lcd_fill(x + 19 - div(i, 2), y + 18 + i, 8 + 2 * div(i, 2), 1, RGB(56, 88, 176))
  for (let i = 0; i < 9; i++) lcd_fill(x + 15 - div(i, 3), y + 25 + i, 16 + 2 * div(i, 3), 1, RGB(255, 96, 72))
  for (const e of [6, 32]) { // engines
    lcd_fill(x + e, y + 24, 8, 10, RGB(236, 228, 255))
    lcd_fill(x + e + 3, y + 17, 2, 7, RGB(255, 96, 72))
    lcd_disc(x + e + 4, y + 29, 3, ink)
    lcd_disc(x + e + 4, y + 29, 2, RGB(96, 240, 255))
  }
}

function test_icon(x: number, y: number) {
  ;[0, 43, 85, 128, 170].forEach((h, i) => lcd_fill(x + i * 9, y + 4 + i * 3, 8, 38 - i * 3, hue(h, 220, 255)))
}

// ---- Cards ----

export type Card = { title: string; about: string; icon?: (x: number, y: number) => void }

/** By directory in src/games, in the firmware's order. 24 characters of `about` fit beside the icon. */
export const cards: Record<string, Card> = {
  'tilt-maze': { title: 'TILT MAZE', about: 'Roll it! Mind the holes', icon: maze_icon },
  'bunny-run': { title: 'BUNNY RUN', about: 'Hop far, beware of cars', icon: bunny_icon },
  blackjack: { title: 'BLACKJACK', about: 'Beat the masked jester', icon: blackjack_icon },
  'moon-cave': { title: 'MOON CAVE', about: 'Two thrusters, no brakes', icon: moon_icon },
  'cosy-room': { title: 'COSY ROOM', about: 'Temperature and humidity', icon: room_icon },
  'hover-havoc': { title: 'HOVER HAVOC', about: 'Armed race, six worlds', icon: hover_icon },
  selftest: { title: 'SELF TEST', about: 'Check the badge hardware', icon: test_icon },
}

// ---- Battery ----

let battery_mv = 0 // 0 = unknown
let charging = false

export function battery_update(now: { mv: number; charging: boolean }) {
  charging = now.charging
  if (!now.mv || Math.abs(now.mv - battery_mv) > 30) battery_mv = now.mv // noise must not make the bars flicker
  return battery_mv
}

/** Voltage only hints at the charge left, so four bars rather than a percentage. It reads high while charging. */
export const battery_bars = (mv: number) => [3550, 3700, 3800, 3950].filter((limit) => mv >= limit).length

function battery_icon(x: number, y: number) {
  if (!battery_mv) return
  const bars = battery_bars(battery_mv)
  const frame = bars || charging ? WHITE : RGB(255, 60, 60)
  lcd_fill(x, y, 26, 14, frame)
  lcd_fill(x + 26, y + 4, 3, 6, frame)
  lcd_fill(x + 2, y + 2, 22, 10, RGB(20, 0, 40))
  for (let i = 0; i < bars; i++) lcd_fill(x + 3 + i * 5, y + 3, 4, 8, bars > 1 ? RGB(80, 220, 100) : RGB(255, 170, 40))
  if (!charging) return
  for (let edge = 1; edge >= 0; edge--) // lightning bolt with a dark outline
    for (let i = 0; i < 12; i++) {
      const left = i < 7 ? 14 - i : 18 - i, width = i < 5 ? 4 : i < 7 ? 9 - (i - 5) : 12 - i
      lcd_fill(x + left - edge, y + 1 + i - edge, width + 2 * edge, 1 + 2 * edge, edge ? RGB(20, 0, 40) : RGB(255, 240, 60))
    }
}

export function menu_draw(games: Card[], selected: number, t: number) {
  for (let y = 0; y < LCD_H; y++) lcd_fill(0, y, LCD_W, 1, mix(RGB(10, 10, 50), RGB(70, 10, 90), div(y * 32, LCD_H)))
  stars(40, LCD_H, t)
  lcd_text_big(45, 12, 2, RGB(20, 0, 40), 'CHOOSE A GAME')
  lcd_text_big(43, 10, 2, hue(t / 16, 150, 255), 'CHOOSE A GAME')
  battery_icon(284, 19)
  games.forEach((_, i) => lcd_disc(315, 108 + i * 12, i === selected ? 3 : 1, WHITE))
  const first = Math.max(0, selected - 1) // two cards fit
  games.slice(first, first + 2).forEach((game, i) => {
    const x = 10, y = 58 + i * 76
    const on = first + i === selected
    if (on) for (let k = 0; k < 300; k += 10) lcd_fill(x + k, y - 3, 10, 68, hue(k / 2 + t / 6, 230, 255)) // rainbow frame running around the card
    lcd_fill(x + 3, y, 294, 62, on ? RGB(50, 30, 110) : RGB(28, 20, 66))
    game.icon?.(x + 11, y + 8)
    lcd_text_big(x + 68, y + 8, 2, on ? WHITE : RGB(150, 140, 180), game.title)
    lcd_text_big(x + 68, y + 41, 1, on ? RGB(255, 220, 90) : RGB(120, 110, 150), game.about)
  })
}
