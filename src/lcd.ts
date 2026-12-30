// Same functions as the firmware's lcd.h / lcd.c, so a game ports to C almost line by line.
import { font } from './font.ts'

export const LCD_W = 320
export const LCD_H = 240
const TILE_W = 16
const TILE_H = 8
const SPI_HZ = 20e6

// Rows share one buffer, so fb[y][x] works as in C.
const rows = (all: Uint16Array) => Array.from({ length: LCD_H }, (_, y) => all.subarray(y * LCD_W, (y + 1) * LCD_W))

/** Everything draws into fb; badge_frame() sends what changed to the panel. */
export const fb = rows(new Uint16Array(LCD_W * LCD_H))
/** Spare picture for games with a fixed background: draw it once, then restore what sprites covered. */
export const bg = rows(new Uint16Array(LCD_W * LCD_H))
/** What the panel displays now. */
export const shown = new Uint16Array(LCD_W * LCD_H)
const shownRows = rows(shown)

export const RGB = (r: number, g: number, b: number) => ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | ((b & 0xff) >> 3)

function tile_changed(x: number, y: number) {
  for (let r = y; r < y + TILE_H; r++)
    for (let c = x; c < x + TILE_W; c++) if (fb[r][c] !== shownRows[r][c]) return true
  return false
}

/** Copies changed tiles to the panel. Returns the milliseconds the badge needs to send them. */
export function lcd_flush(): number {
  let bytes = 0
  for (let y = 0; y < LCD_H; y += TILE_H)
    for (let x = 0; x < LCD_W; x += TILE_W) {
      let end = x
      while (end < LCD_W && tile_changed(end, y)) end += TILE_W
      if (end === x) continue
      for (let r = y; r < y + TILE_H; r++) shownRows[r].set(fb[r].subarray(x, end), x)
      bytes += 11 + (end - x) * TILE_H * 2 // 11 = window and write commands
      x = end
    }
  return (bytes * 8000) / SPI_HZ
}

export function lcd_pixel(x: number, y: number, color: number) {
  lcd_fill(x, y, 1, 1, color)
}

// Truncates like C's int parameters, then clips to the screen.
function clip(x: number, y: number, w: number, h: number) {
  x = Math.trunc(x)
  y = Math.trunc(y)
  const x2 = Math.min(LCD_W, x + Math.trunc(w))
  const y2 = Math.min(LCD_H, y + Math.trunc(h))
  return [Math.max(0, x), Math.max(0, y), x2, y2]
}

export function lcd_fill(x: number, y: number, w: number, h: number, color: number) {
  const [x1, y1, x2, y2] = clip(x, y, w, h)
  if (x1 < x2) for (let r = y1; r < y2; r++) fb[r].fill(color, x1, x2)
}

/** Copies bg to fb. */
export function lcd_restore(x: number, y: number, w: number, h: number) {
  const [x1, y1, x2, y2] = clip(x, y, w, h)
  if (x1 < x2) for (let r = y1; r < y2; r++) fb[r].set(bg[r].subarray(x1, x2), x1)
}

export function lcd_disc(cx: number, cy: number, r: number, color: number) {
  cx = Math.trunc(cx)
  cy = Math.trunc(cy)
  r = Math.trunc(r)
  for (let y = -r; y <= r; y++)
    for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) lcd_pixel(cx + x, cy + y, color)
}

/** 9x16 px per character. */
export function lcd_text(x: number, y: number, fg: number, bg: number, s: string) {
  lcd_fill(x, y, 9 * s.length, 16, bg)
  lcd_text_big(x, y, 1, fg, s)
}

/** Transparent background. */
export function lcd_text_big(x: number, y: number, scale: number, color: number, s: string) {
  x = Math.trunc(x)
  y = Math.trunc(y)
  for (const ch of s) {
    const glyph = font[ch.charCodeAt(0) - 32] ?? font['?'.charCodeAt(0) - 32]
    for (let r = 0; r < 16; r++)
      for (let c = 0; c < 8; c++)
        if (glyph[r] & (0x80 >> c)) lcd_fill(x + c * scale, y + r * scale, scale, scale, color)
    x += 9 * scale
  }
}

/** The same with rounded edges, slower. */
export function lcd_text_smooth(x: number, y: number, scale: number, color: number, s: string) {
  x = Math.trunc(x)
  y = Math.trunc(y)
  for (const ch of s) {
    const glyph = font[ch.charCodeAt(0) - 32] ?? font['?'.charCodeAt(0) - 32]
    const dot = (c: number, r: number) => (c >= 0 && c < 8 && r >= 0 && r < 16 && glyph[r] & (0x80 >> c) ? 1 : 0)
    for (let j = 0; j < 16 * scale; j++)
      for (let i = 0; i < 8 * scale; i++) {
        // Blend the four nearest font dots, then sharpen the edge to about a pixel.
        let u = (i + 0.5) / scale + 0.5, v = (j + 0.5) / scale + 0.5
        const c = Math.trunc(u), r = Math.trunc(v)
        u -= c
        v -= r
        const ink = (dot(c - 1, r - 1) * (1 - u) + dot(c, r - 1) * u) * (1 - v) + (dot(c - 1, r) * (1 - u) + dot(c, r) * u) * v
        const cover = Math.trunc(((ink - 0.5) * scale + 0.5) * 32), px = x + i, py = y + j
        if (cover > 0 && px >= 0 && px < LCD_W && py >= 0 && py < LCD_H) fb[py][px] = mix(fb[py][px], color, Math.min(cover, 32))
      }
    x += 9 * scale
  }
}

/** t = 0 gives a, 32 gives b. */
export function mix(a: number, b: number, t: number) {
  const part = (shift: number, mask: number) => {
    const from = (a >> shift) & mask
    return (from + Math.trunc(((((b >> shift) & mask) - from) * t) / 32)) << shift
  }
  return part(11, 31) | part(5, 63) | part(0, 31)
}

/** All 0..255; h wraps around. */
export function hsv(h: number, s: number, v: number): [number, number, number] {
  h &= 255
  const f = (h * 6) % 256
  const div = (n: number) => Math.trunc(n / 255)
  const p = div(v * (255 - s))
  const down = div(v * (255 - div(s * f)))
  const up = div(v * (255 - div(s * (255 - f))))
  const c: [number, number, number][] = [[v, up, p], [down, v, p], [p, v, up], [p, down, v], [up, p, v], [v, p, down]]
  return c[(h * 6) >> 8]
}

/** hsv as a screen colour. */
export const hue = (h: number, s: number, v: number) => RGB(...hsv(h, s, v))
