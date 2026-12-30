// The firmware's welcome animation (gamebox/main.c), pure drawing.
import { LCD_H, LCD_W, RGB, fb, hue, lcd_fill, lcd_pixel, lcd_text_big, mix } from './lcd.ts'

export const SPLASH_MS = 5000
const WHITE = RGB(255, 255, 255)
const HORIZON = 140
const div = (a: number, b: number) => Math.trunc(a / b) // C's integer division

export function stars(count: number, height: number, t: number) {
  let r = 12345
  for (let i = 0; i < count; i++) {
    r = (Math.imul(r, 1664525) + 1013904223) >>> 0
    const x = (r >>> 8) % LCD_W, y = (r >>> 18) % height
    const glow = (div(t, 8) + i * 37) % 64 // twinkle: up and down again
    lcd_pixel(x, y, mix(fb[y][x], WHITE, glow < 32 ? glow : 63 - glow))
  }
}

/** Falls in, then bounces twice. t and the result run from 0 to 1. */
function bounce(t: number) {
  if (t >= 1) return 1
  if (t < 0.5) return 4 * t * t
  if (t < 0.8) return 0.8 + 0.2 * ((t - 0.65) / 0.15) ** 2
  return 0.93 + 0.07 * ((t - 0.9) / 0.1) ** 2
}

export function splash_draw(t: number) {
  // Sunset sky with a striped sun rising behind the title.
  for (let y = 0; y < HORIZON; y++) lcd_fill(0, y, LCD_W, 1, mix(RGB(20, 0, 60), RGB(230, 40, 120), div(y * 32, HORIZON)))
  stars(50, HORIZON - 40, t)
  const sun = t < 1500 ? HORIZON + 60 - div(90 * t, 1500) : HORIZON - 30
  for (let y = -60; y <= 60 && sun + y < HORIZON; y++) {
    if (y > 0 && y % 12 < div(y, 10)) continue
    const half = Math.trunc(Math.sqrt(3600 - y * y))
    lcd_fill(LCD_W / 2 - half, sun + y, 2 * half, 1, mix(RGB(255, 240, 60), RGB(255, 50, 130), div((y + 60) * 32, 120)))
  }
  // Neon floor rushing towards the viewer.
  lcd_fill(0, HORIZON, LCD_W, LCD_H - HORIZON, RGB(16, 0, 40))
  const neon = hue(t / 20 + 120, 255, 255), dim = mix(neon, 0, 14)
  for (let y = HORIZON; y < LCD_H; y++)
    for (let i = -12; i <= 12; i++) lcd_pixel(LCD_W / 2 + div(i * (y - HORIZON + 12), 2), y, dim)
  for (let k = 0; k < 8; k++) {
    const z = k * 100 + (div(t, 4) % 100)
    lcd_fill(0, HORIZON + div(z * z, 6400), LCD_W, 1 + div(k, 5), neon)
  }
  // Letters drop in one after another.
  ;[...'BSIDES'].forEach((c, i) => {
    const p = (t - 300 - i * 150) / 900
    if (p <= 0) return
    const x = 27 + i * 45, y = -80 + Math.trunc(bounce(p) * 108)
    lcd_text_big(x + 4, y + 4, 5, RGB(20, 0, 40), c)
    lcd_text_big(x, y, 5, hue(t / 8 + i * 24, 170, 255), c)
  })
  if (t > 2000) {
    const x = t < 2400 ? LCD_W - div((t - 2000) * (LCD_W - 53), 400) : 53
    lcd_text_big(x + 3, 153, 3, RGB(20, 0, 40), 'GAME BOX')
    lcd_text_big(x, 150, 3, WHITE, 'GAME BOX')
  }
  if (t > 2600) lcd_text_big(79, 212, 1, RGB(255, 240, 60), 'Welcome to Vilnius!')
}
