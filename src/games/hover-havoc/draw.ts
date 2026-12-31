// Hover Havoc: all drawing. Needs only lcd.ts, so tests can render frames.
import { LCD_H, LCD_W, RGB, bg, fb, lcd_restore, lcd_text_big, mix } from '../../lcd.ts'
import {
  BOOST_TIME, CHAIN, COMET, FINISH, FULL, LINE, MAX_COMBO, MAX_SPEED, MINE, NITRO, NONE, PICKUP_X, POWERS, PULSE, ROAD, SEG, SHIELD_TIME,
  TRACKS, VEHICLES, VIEW, WALL, type Shot, type Thing, coin_up, coin_x, combo, curve, danger, flight, g, ground, hash, height, in_tunnel, map_at, medal, medals, pickups, position,
  progress, things, track, tunnel, vehicle,
} from './sim.ts'

// ---- Camera ----
const HORIZON = 95
const FOCAL = 220
const CAM_H = 3
const CAR_Z = 7 // the camera is this far behind the car
const NEAR = 1
const CAR_SIZE = 0.72 // of the model below, which is 2.7 m wide

const WHITE = RGB(255, 255, 255), INK = RGB(32, 20, 64), GOLD = RGB(255, 208, 88), RED = RGB(255, 72, 80)
const PINK = RGB(255, 80, 168), CYAN = RGB(96, 240, 255)
const GLOW = [CYAN, PINK, GOLD, RGB(176, 128, 255)]

// ---- Shapes, cut off at clip_y (behind a hill) and faded by haze ----
let clip_y = LCD_H
let haze = 0 // 0..32
const fade = (color: number) => (haze ? mix(color, look.haze, haze) : color)

function span(x1: number, x2: number, y: number, color: number) {
  x1 = Math.max(0, Math.round(x1))
  x2 = Math.min(LCD_W, Math.round(x2))
  if (x1 < x2 && y >= 0 && y < clip_y) fb[y].fill(color, x1, x2)
}

function box(x: number, y: number, w: number, h: number, color: number) {
  color = fade(color)
  const end = Math.min(clip_y, Math.max(Math.round(y) + 1, Math.round(y + h)))
  for (let r = Math.max(0, Math.round(y)); r < end; r++) span(x, Math.max(x + w, x + 1), r, color)
}

/** from, to: the part to fill, -1 = top, 1 = bottom. */
function oval(cx: number, cy: number, rx: number, ry: number, color: number, from = -1, to = 1) {
  color = fade(color)
  const end = Math.min(clip_y, Math.round(cy + ry * to))
  for (let y = Math.max(0, Math.round(cy + ry * from)); y < end; y++) {
    const d = (y + 0.5 - cy) / ry, w = rx * Math.sqrt(Math.max(0, 1 - d * d))
    span(cx - w, cx + w, y, color)
  }
}
const dome = (cx: number, base: number, rx: number, ry: number, color: number) => oval(cx, base, rx, ry, color, -1, 0)

/** Rounded box. */
function pill(x: number, y: number, w: number, h: number, r: number, color: number) {
  color = fade(color)
  for (let row = Math.max(0, Math.round(y)); row < Math.min(clip_y, Math.round(y + h)); row++) {
    const d = Math.max(0, y + r - row - 0.5, row + 0.5 - (y + h - r))
    const cut = r - Math.sqrt(Math.max(0, r * r - d * d))
    span(x + cut, x + w - cut, row, color)
  }
}

/** Filled polygon without dents across, x, y pairs. */
function poly(p: number[], color: number) {
  color = fade(color)
  let top = clip_y, bottom = 0
  for (let i = 1; i < p.length; i += 2) {
    top = Math.min(top, p[i])
    bottom = Math.max(bottom, p[i])
  }
  for (let y = Math.max(0, Math.round(top)); y < Math.min(clip_y, Math.round(bottom)); y++) {
    let a = LCD_W, b = 0
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, y1 = p[i + 1], y2 = p[j + 1], m = y + 0.5
      if (y1 <= m === y2 <= m) continue
      const x = p[i] + ((m - y1) * (p[j] - p[i])) / (y2 - y1)
      a = Math.min(a, x)
      b = Math.max(b, x)
    }
    span(a, b, y, color)
  }
}

export function text(x: number, y: number, scale: number, color: number, s: string) {
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [scale, scale + 1]]) lcd_text_big(x + dx, y + dy, scale, INK, s)
  lcd_text_big(x, y, scale, color, s)
}
export const centered = (y: number, scale: number, color: number, s: string) => text(160 - s.length * 4.5 * scale, y, scale, color, s)

// ---- Sky: painted once into bg. It stands still, so it costs no LCD time. ----

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

// ---- Map on the title: the track from above in the top right corner, north is up ----

const MAP_DOTS = 130
let dots: number[] = [] // x, y on the screen
let mapped: typeof track | null = null

export function draw_map() {
  if (mapped !== track) { // measure once per track
    mapped = track
    const at = Array.from({ length: MAP_DOTS }, (_, i) => map_at(i / (MAP_DOTS - 1)))
    const east = at.map((p) => p[0]), north = at.map((p) => p[1]), left = Math.min(...east), right = Math.max(...east), top = Math.max(...north)
    const scale = Math.min(46 / (right - left), 70 / (top - Math.min(...north)))
    dots = at.flatMap(([x, y]) => [313 + (x - right) * scale, 7 + (top - y) * scale])
  }
  for (const [size, color] of [[5, INK], [2, WHITE]])
    for (let i = 0; i < dots.length; i += 2) box(dots[i] - size / 2, dots[i + 1] - size / 2, size, size, color)
  box(dots[0] - 2, dots[1] - 2, 4, 4, PINK) // start line
}

export function paint_sky() {
  look = LOOKS[TRACKS.indexOf(track)]
  haze = 0
  clip_y = LCD_H
  for (let y = 0; y < LCD_H; y++)
    for (let x = 0; x < LCD_W; x++) {
      const t = (Math.min(y, HORIZON - 1) / HORIZON) * (look.sky.length - 1), i = Math.floor(t)
      fb[y][x] = y > HORIZON ? look.grass[0] : look.sky[(t - i) * 16 > BAYER[(y & 3) * 4 + (x & 3)] ? i + 1 : i]
    }
  look.heavens()
  fb.forEach((row, y) => bg[y].set(row))
}

// ---- Mountains: two layers that slide as the road turns ----

const RING = 640 // px until a layer repeats
type Shape = 'peaks' | 'hills' | 'mesas' | 'pines' | 'city'
type Layer = { tops: number[]; speed: number; body: number; light: number; cap: number; icing: number; windows?: number } // icing = rows of cap; more than 5: snow

function layer(peaks: number, low: number, tall: number, shape: Shape, seed: number) {
  return Array.from({ length: RING }, (_, x) => {
    let top = low
    for (let k = 0; k < peaks; k++) {
      const h = hash(seed + k), middle = (k * RING) / peaks + (h % 24), high = tall * (0.55 + ((h >>> 8) & 15) / 33)
      const d = Math.abs(((x - middle + RING * 1.5) % RING) - RING / 2)
      if (shape === 'city') { // towers side by side
        if (d < 6 + (h & 7)) top = Math.max(top, low + high)
        continue
      }
      const wide = high * (shape === 'hills' ? 1.9 : shape === 'mesas' ? 1.3 : 1.05)
      const part = shape === 'hills' ? Math.cos((d / wide) * Math.PI) / 2 + 0.5 : shape === 'mesas' ? Math.min(1, (1 - d / wide) * 2.5) : 1 - d / wide
      if (d < wide) top = Math.max(top, low + high * part)
    }
    if (shape === 'pines') top += 7 - Math.abs((x % 8) - 4) * 1.6 + (hash(x >> 3) & 3)
    return Math.round(top)
  })
}

function draw_mountains(bottom: number) {
  for (const l of look.layers) {
    const shift = Math.floor(l.speed * g.heading)
    for (let x = 0; x < LCD_W; x++) {
      const at = (((x + shift) % RING) + RING) % RING, top = l.tops[at]
      const color = l.tops[(at + 2) % RING] > top ? l.body : l.light // lit by the suns on the right
      const cap = HORIZON - (l.icing > 5 ? 36 + Math.abs((at % 12) - 6) : top) + (l.icing > 5 ? 0 : l.icing) // icing drips down to a fixed height
      for (let y = HORIZON - top; y < Math.min(bottom, HORIZON + 1); y++) fb[y][x] = y < cap ? l.cap : l.windows && at % 4 < 2 && y % 5 < 2 && hash((at >> 2) * 131 + y) % 3 === 0 ? l.windows : color
    }
  }
}

// ---- What each track looks like, in the order of TRACKS ----

/** Three start lights that belong to the world. lit = the colour it glows in, 0 = still dark. */
type Signal = { color: number; led: number[]; draw: (x: number, y: number, lit: number, now: number) => void }

type Look = {
  sky: number[] // from the top to the horizon
  haze: number; grass: number[]; tar: number[]; edge: number[]; glow: number[]
  layers: Layer[]
  heavens: () => void // painted into the sky once
  signal: Signal
  passing: (now: number) => void // moves in the sky, behind the mountains
}

function clouds(places: number[][], top: number, base: number) {
  for (const [x, y, s] of places) {
    for (const [dx, r] of [[-15, 6], [-4, 10], [9, 8], [18, 5]]) dome(x + dx * s, y, r * s * 1.5, r * s * 0.6, top)
    box(x - 24 * s, y, 50 * s, 2 * s, base)
  }
}

// ---- Start lights, each about 34 px wide and high around x, y ----

const GO = RGB(112, 255, 128)

const crystals: Signal = { color: PINK, led: [120, 16, 60], draw(x, y, lit) {
  const color = lit || RGB(88, 72, 144)
  if (lit) oval(x, y + 2, 18, 18, mix(lit, INK, 16))
  shard(x - 9, y + 17, 5, 20, -5, color)
  shard(x + 9, y + 17, 5, 17, 5, color)
  shard(x, y + 17, 8, 35, 0, color)
} }

/** Dark moons that turn into suns. */
const eclipses: Signal = { color: RGB(255, 144, 56), led: [130, 45, 0], draw(x, y, lit, now) {
  if (lit) for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI + now, c = Math.cos(a), s = Math.sin(a)
    poly([x + c * 18, y + s * 18, x - s * 5 + c * 10, y + c * 5 + s * 10, x + s * 5 + c * 10, y - c * 5 + s * 10], lit)
  }
  oval(x, y, 13, 13, lit || RGB(168, 184, 200))
  oval(x + (lit ? 0 : 2), y + (lit ? 0 : 1), lit ? 9 : 12, lit ? 9 : 12, lit ? WHITE : RGB(28, 32, 52))
} }

const lanterns: Signal = { color: RGB(255, 160, 64), led: [130, 50, 8], draw(x, y, lit, now) {
  const paper = lit || RGB(128, 52, 80), sway = Math.sin(now * 2 + x) * 1.5
  box(x, y - 20, 1, 7, INK)
  x += sway
  if (lit) oval(x, y, 18, 16, mix(lit, RGB(255, 204, 184), 16))
  oval(x, y, 14, 12, mix(paper, INK, 8))
  oval(x, y, 10, 12, paper)
  oval(x, y, 4, 12, lit ? WHITE : mix(paper, WHITE, 6))
  for (const e of [-13, 10]) box(x - 7, y + e, 14, 3, GOLD)
  box(x - 1, y + 13, 2, 6, RGB(232, 72, 88))
} }

/** Stone discs with an eye. */
const discs: Signal = { color: RGB(255, 232, 96), led: [110, 85, 0], draw(x, y, lit) {
  const stone = lit ? mix(RGB(176, 124, 92), lit, 14) : RGB(176, 124, 92)
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a)
    poly([x + c * 18, y + s * 18, x - s * 4 + c * 12, y + c * 4 + s * 12, x + s * 4 + c * 12, y - c * 4 + s * 12], lit || mix(stone, INK, 10))
  }
  oval(x, y, 14, 14, mix(stone, INK, 14))
  oval(x + 1, y - 1, 12, 12, stone)
  poly([x - 10, y, x, y - 6, x + 10, y, x, y + 6], lit || mix(stone, INK, 18))
  oval(x, y, 3, 3, lit ? WHITE : INK)
} }

const neon: Signal = { color: PINK, led: [120, 0, 80], draw(x, y, lit) {
  const tube = lit || RGB(64, 56, 112)
  pill(x - 18, y - 18, 36, 36, 9, tube)
  pill(x - 16, y - 16, 32, 32, 7, lit ? WHITE : tube)
  pill(x - 15, y - 15, 30, 30, 6, tube)
  pill(x - 13, y - 13, 26, 26, 4, RGB(16, 14, 48))
  for (const up of [-7, 2]) for (const e of [-1, 1]) poly([x, y + up - 3, x + e * 9, y + up + 4, x + e * 9, y + up + 8, x, y + up + 1], tube)
} }

/** Lightning strikes the ball of a coil. */
const coils: Signal = { color: CYAN, led: [0, 70, 120], draw(x, y, lit, now) {
  const steel = RGB(136, 152, 176)
  poly([x - 9, y + 18, x + 9, y + 18, x + 2, y, x - 2, y], mix(steel, INK, 12))
  for (const [up, w] of [[14, 9], [9, 7], [4, 5]]) box(x - w, y + up, w * 2, 2, steel)
  if (lit) {
    const jump = (k: number) => (hash(Math.floor(now * 14) * 8 + k + Math.floor(x)) % 13) - 6
    for (const e of [-1, 1]) {
      const a = x + e * 9, b = y - 8 + jump(e), c = x + e * 19, d = y - 6 + jump(e * 2)
      poly([x, y - 8, a, b - 2, c, d, a, b + 2], lit)
    }
    oval(x, y - 6, 12, 12, mix(lit, INK, 12))
  }
  oval(x, y - 6, 9, 9, lit || mix(steel, INK, 14))
  oval(x + 2, y - 8, 5, 5, lit ? WHITE : steel)
} }

const MEADOW: Look = {
  sky: [RGB(48, 56, 160), RGB(88, 80, 208), RGB(152, 96, 224), RGB(224, 112, 208), RGB(255, 144, 168), RGB(255, 200, 152)],
  haze: RGB(232, 144, 200), grass: [RGB(56, 188, 164), RGB(44, 164, 150)], tar: [RGB(80, 64, 140), RGB(70, 54, 124)], edge: [CYAN, PINK], glow: GLOW,
  layers: [
    { tops: layer(11, 6, 50, 'peaks', 90), speed: 60, body: RGB(112, 72, 176), light: RGB(156, 100, 208), cap: RGB(255, 200, 224), icing: 13 },
    { tops: layer(9, 3, 19, 'hills', 40), speed: 130, body: RGB(64, 128, 168), light: RGB(64, 128, 168), cap: RGB(120, 208, 208), icing: 2 },
  ],
  signal: crystals,
  passing: (now) => flock(now, RGB(128, 248, 232)),
  heavens() {
    // Two suns
    oval(236, 34, 21, 21, RGB(255, 208, 168))
    oval(236, 34, 17, 17, RGB(255, 244, 176))
    oval(268, 52, 10, 10, RGB(255, 176, 176))
    oval(268, 52, 7, 7, RGB(255, 224, 200))
    // Ringed planet: the ring's far half, the ball, then the near half
    const ring = (near: boolean) => {
      for (let a = 0; a < 200; a++) {
        const t = (a / 200) * Math.PI + (near ? 0 : Math.PI), x = Math.cos(t) * 30, y = Math.sin(t) * 6
        box(64 + x, 36 + y - x * 0.25, 2, 2, RGB(255, 216, 200))
      }
    }
    ring(false)
    oval(64, 36, 17, 17, RGB(136, 64, 176))
    oval(61, 33, 13, 13, RGB(192, 88, 200))
    oval(57, 29, 5, 4, RGB(232, 136, 216))
    ring(true)
    clouds([[138, 26, 1], [190, 58, 0.7], [14, 64, 0.8], [300, 20, 0.7]], RGB(255, 192, 224), RGB(216, 144, 232))
  },
}

const NEBULA: Look = { // open space, on a giant ring of moon dust
  sky: [RGB(4, 6, 20), RGB(6, 10, 28), RGB(8, 18, 40), RGB(12, 36, 58), RGB(20, 72, 88), RGB(56, 136, 136)],
  haze: RGB(88, 144, 152), grass: [RGB(184, 192, 204), RGB(166, 174, 190)], tar: [RGB(50, 54, 76), RGB(42, 46, 66)],
  edge: [RGB(255, 136, 56), RGB(240, 244, 248)], glow: [RGB(96, 255, 184), RGB(255, 152, 64), CYAN, RGB(255, 112, 120)],
  layers: [
    { tops: layer(10, 5, 42, 'peaks', 203), speed: 60, body: RGB(60, 68, 92), light: RGB(128, 140, 160), cap: RGB(224, 232, 236), icing: 3 },
    { tops: layer(9, 3, 13, 'mesas', 118), speed: 130, body: RGB(92, 104, 124), light: RGB(148, 160, 176), cap: RGB(208, 216, 224), icing: 2 },
  ],
  signal: eclipses,
  passing: shooting_star,
  heavens() {
    for (let k = 0; k < 110; k++) {
      const h = hash(k + 300)
      box(h % LCD_W, (h >>> 10) % 80, 1, 1, h & (1 << 20) ? WHITE : RGB(136, 176, 200))
    }
    // The nebula: a green and an orange veil across the sky, thinned out by waves
    for (let y = 0; y < HORIZON; y++)
      for (let x = 0; x < LCD_W; x++) {
        const wave = Math.sin(x * 0.045 + y * 0.03) + Math.sin(x * 0.021 - y * 0.09 + 2) + Math.sin(x * 0.083 + y * 0.061 + 4) * 0.6
        for (const [middle, wide, color] of [[60 - x * 0.12, 26, RGB(40, 216, 160)], [40 + x * 0.04, 16, RGB(255, 120, 72)]]) {
          const d = (y - middle - wave * 7) / wide, dense = Math.exp(-d * d) * (0.55 + wave * 0.17) * (color === RGB(40, 216, 160) ? 1 : Math.exp(-(((x - 190) / 80) ** 2)))
          fb[y][x] = mix(fb[y][x], color, Math.max(0, Math.floor(dense * 8 + BAYER[(y & 3) * 4 + (x & 3)] / 16)) * 3)
        }
      }
    // The far side of the ring, wider towards the horizon
    for (let y = 8; y < HORIZON; y++)
      for (let x = 0; x < LCD_W; x++) {
        const from = Math.hypot((x - 150) / 178, (y - 128) / 116), to = Math.hypot((x - 150) / 164, (y - 128) / 110)
        if (from < 1 && to > 1) fb[y][x] = to < 1.02 ? RGB(255, 176, 96) : (Math.floor(Math.atan2(y - 128, x - 150) * 40) & 3) === 0 ? RGB(120, 136, 160) : RGB(176, 192, 208)
      }
    // A cratered moon
    oval(74, 50, 19, 19, RGB(112, 124, 148))
    oval(77, 48, 15, 15, RGB(200, 208, 216))
    for (const [x, y, r] of [[72, 42, 4], [84, 50, 5], [72, 55, 3], [81, 39, 2]]) oval(x, y, r, r * 0.8, RGB(152, 164, 184))
  },
}

const SERPENT: Look = { // rose dawn
  sky: [RGB(104, 88, 176), RGB(160, 112, 192), RGB(216, 136, 192), RGB(248, 168, 184), RGB(255, 204, 184), RGB(255, 236, 208)],
  haze: RGB(255, 208, 204), grass: [RGB(152, 196, 124), RGB(134, 180, 114)], tar: [RGB(104, 80, 120), RGB(92, 70, 108)],
  edge: [RGB(255, 244, 236), RGB(232, 72, 88)], glow: [RGB(255, 152, 192), GOLD, RGB(255, 112, 88), WHITE],
  layers: [
    { tops: layer(7, 4, 62, 'peaks', 21), speed: 60, body: RGB(148, 108, 172), light: RGB(192, 144, 196), cap: RGB(255, 244, 240), icing: 13 },
    { tops: layer(11, 4, 16, 'hills', 66), speed: 130, body: RGB(104, 140, 140), light: RGB(104, 140, 140), cap: RGB(168, 196, 160), icing: 2 },
  ],
  signal: lanterns,
  passing: sky_serpent,
  heavens() { // one huge sun, thin bands of cloud
    oval(110, 62, 33, 33, RGB(255, 216, 192))
    oval(110, 62, 28, 28, RGB(255, 246, 220))
    for (const [x, y, w] of [[88, 58, 70], [128, 70, 60], [30, 34, 54], [204, 26, 70], [236, 32, 44], [226, 64, 56]]) pill(x - w / 2, y, w, 4, 2, RGB(255, 226, 226))
  },
}

const ION: Look = { // golden afternoon
  sky: [RGB(32, 104, 144), RGB(56, 144, 168), RGB(112, 184, 176), RGB(192, 208, 152), RGB(255, 212, 120), RGB(255, 236, 176)],
  haze: RGB(255, 220, 152), grass: [RGB(224, 172, 84), RGB(208, 154, 74)], tar: [RGB(112, 80, 92), RGB(98, 69, 82)],
  edge: [RGB(255, 244, 208), RGB(40, 184, 200)], glow: [RGB(64, 216, 208), RGB(255, 236, 128), RGB(255, 136, 64), RGB(152, 240, 224)],
  layers: [
    { tops: layer(8, 5, 40, 'mesas', 12), speed: 60, body: RGB(176, 96, 76), light: RGB(212, 128, 88), cap: RGB(255, 204, 140), icing: 3 },
    { tops: layer(12, 3, 15, 'hills', 77), speed: 130, body: RGB(168, 124, 64), light: RGB(168, 124, 64), cap: RGB(240, 200, 112), icing: 2 },
  ],
  signal: discs,
  passing: cruiser,
  heavens() { // a banded giant and a small white sun
    oval(76, 48, 40, 40, RGB(120, 176, 176))
    for (const [y, h, color] of [[14, 9, RGB(168, 208, 184)], [31, 6, RGB(232, 208, 152)], [45, 11, RGB(168, 208, 184)], [64, 6, RGB(232, 208, 152)]])
      for (let row = y; row < y + h; row++) {
        const w = Math.sqrt(1600 - (row + 0.5 - 48) ** 2)
        span(76 - w, 76 + w, row, color)
      }
    oval(212, 40, 15, 15, RGB(255, 236, 160))
    oval(212, 40, 11, 11, RGB(255, 252, 228))
    clouds([[160, 24, 0.7], [246, 70, 0.8]], RGB(255, 244, 208), RGB(232, 208, 152))
  },
}

const HARBOUR: Look = { // night, a city on the water
  sky: [RGB(8, 10, 44), RGB(16, 18, 68), RGB(36, 26, 100), RGB(76, 34, 132), RGB(136, 44, 148), RGB(208, 72, 156)],
  haze: RGB(84, 44, 132), grass: [RGB(18, 48, 112), RGB(22, 58, 126)], tar: [RGB(58, 54, 88), RGB(50, 46, 78)], edge: [CYAN, PINK], glow: GLOW,
  layers: [
    { tops: layer(38, 6, 46, 'city', 3), speed: 30, body: RGB(44, 32, 96), light: RGB(44, 32, 96), cap: RGB(136, 72, 184), icing: 1, windows: RGB(255, 208, 120) },
    { tops: layer(30, 3, 22, 'city', 140), speed: 60, body: RGB(20, 20, 64), light: RGB(20, 20, 64), cap: RGB(48, 160, 200), icing: 1, windows: RGB(96, 200, 232) },
  ],
  signal: neon,
  passing: shooting_star,
  heavens() { // stars, a crescent and a small moon
    for (let k = 0; k < 90; k++) {
      const h = hash(k + 900)
      box(h % LCD_W, (h >>> 10) % 62, 1, 1, h & (1 << 20) ? WHITE : RGB(152, 152, 232))
    }
    for (let y = 20; y < 53; y++) { // a disc without the part another disc covers
      const w = Math.sqrt(Math.max(0, 289 - (y - 36) ** 2)), d = 225 - (y - 32) ** 2
      span(72 - w, d > 0 ? Math.min(72 + w, 80 - Math.sqrt(d)) : 72 + w, y, RGB(255, 232, 200))
    }
    oval(232, 28, 6, 6, RGB(168, 136, 224))
  },
}

const STORM: Look = { // dark forest under heavy clouds
  sky: [RGB(28, 40, 60), RGB(40, 60, 78), RGB(60, 86, 98), RGB(88, 116, 122), RGB(128, 152, 150), RGB(176, 192, 180)],
  haze: RGB(148, 170, 166), grass: [RGB(52, 112, 92), RGB(43, 98, 82)], tar: [RGB(76, 84, 106), RGB(66, 74, 95)],
  edge: [RGB(232, 240, 240), RGB(255, 200, 64)], glow: [CYAN, RGB(160, 255, 200), GOLD, RGB(176, 160, 255)],
  layers: [
    { tops: layer(9, 8, 52, 'peaks', 57), speed: 60, body: RGB(50, 74, 92), light: RGB(74, 102, 116), cap: RGB(208, 224, 224), icing: 13 },
    { tops: layer(8, 3, 14, 'pines', 31), speed: 130, body: RGB(26, 62, 64), light: RGB(34, 76, 74), cap: RGB(26, 62, 64), icing: 1 },
  ],
  signal: coils,
  passing: (now) => {
    flock(now, RGB(24, 34, 52))
    lightning(now)
  },
  heavens() {
    oval(214, 36, 14, 14, RGB(152, 172, 172)) // the moon behind the clouds
    oval(214, 36, 10, 10, RGB(208, 220, 208))
    clouds([[40, 20, 2], [130, 14, 2.2], [226, 18, 1.9], [306, 24, 2]], RGB(36, 50, 68), RGB(26, 38, 54))
    clouds([[82, 40, 1.3], [180, 44, 1.2], [270, 48, 1.4], [10, 50, 1.2]], RGB(66, 88, 100), RGB(48, 68, 82))
  },
}

/** The start lights: how many of the three glow; 4 = GO, all green. */
export function draw_signal(on: number, now: number) {
  for (let k = 0; k < 3; k++) look.signal.draw(112 + k * 48, 40, on > 3 ? GO : k < on ? look.signal.color : 0, now)
}
export const signal_led = () => look.signal.led

const LOOKS = [MEADOW, NEBULA, SERPENT, ION, HARBOUR, STORM]
let look = MEADOW

// ---- What passes in the sky: small, so that it costs little to send ----

/** One flight in each stretch of `every` seconds: how far it is (0..1) and a number to vary it, or null while the sky is empty. */
function flight_at(now: number, every: number, seconds: number) {
  const n = Math.floor(now / every), h = hash(n + 60), t = (now - n * every) / seconds
  return t < 1 ? { t, h } : null
}

function shooting_star(now: number) {
  const f = flight_at(now, 2.6, 0.7)
  if (!f) return
  const dir = f.h & 1 ? 1 : -1, long = 36 * Math.sin(f.t * Math.PI) // the tail grows, then burns out
  const x = 50 + ((f.h >>> 4) % 220) + dir * f.t * 90, y = 16 + ((f.h >>> 12) % 24) + f.t * 34
  for (let k = 0; k < long; k++) {
    const px = Math.round(x - dir * k), py = Math.round(y - k * 0.38), glow = Math.floor(32 * (1 - k / long))
    for (let row = py; row < py + (k < 8 ? 2 : 1); row++)
      if (px >= 0 && px < LCD_W && row >= 0 && row < clip_y) fb[row][px] = mix(fb[row][px], WHITE, glow)
  }
}

/** Where a slow flyer is on its way across the screen, and its direction. */
function crossing(now: number, every: number, seconds: number, wide: number): [number, number, number] | null {
  const f = flight_at(now, every, seconds)
  if (!f) return null
  const dir = f.h & 1 ? 1 : -1
  return [160 + dir * (f.t - 0.5) * (LCD_W + wide * 2), 32 + ((f.h >>> 4) % 14), dir]
}

/** Winged creatures in a V. */
function flock(now: number, color: number) {
  const at = crossing(now, 11, 8, 50)
  if (!at) return
  const [x, y, dir] = at, dark = mix(color, INK, 10)
  for (const [back, side] of [[0, 0], [15, -7], [15, 7], [30, -13], [30, 14]]) {
    const cx = x - dir * back, cy = y + side + Math.sin(now * 2 + back) * 1.5, tip = cy - 1 - Math.sin(now * 6 + back * 0.4 + side) * 5
    for (const e of [-1, 1]) poly([cx, cy - 1, cx + e * 4, (cy + tip) / 2 - 2, cx + e * 9, tip, cx + e * 4, (cy + tip) / 2 + 1, cx, cy + 2], e === dir ? color : dark) // bent wings
    box(cx - 1 + dir, cy - 1, 3, 3, color)
  }
}

/** A long creature that swims through the air. */
function sky_serpent(now: number) {
  const at = crossing(now, 13, 10, 80)
  if (!at) return
  const [x, y, dir] = at, scale = RGB(232, 88, 112), belly = RGB(255, 200, 168)
  for (let k = 19; k >= 0; k--) {
    const cx = x - dir * k * 3.4, cy = y + Math.sin(now * 3 - k * 0.42) * 6, r = k < 2 ? 4 : 4.2 - k * 0.17
    if (k % 4 === 2) poly([cx - 3, cy, cx + 3, cy, cx - dir * 4, cy - r - 4], GOLD) // fins
    oval(cx, cy, r, r, scale)
    oval(cx, cy + r * 0.4, r * 0.7, r * 0.5, belly)
    if (k === 0) box(cx + dir - 1, cy - 2, 2, 2, INK)
  }
}

/** A wedge-shaped star cruiser led by two fighters. */
function cruiser(now: number) {
  const at = crossing(now, 14, 11, 70)
  if (!at) return
  const [x, y, dir] = at, cy = y + 4 + Math.sin(now * 0.9), light = RGB(216, 224, 232), steel = RGB(148, 160, 180), dark = RGB(84, 92, 120)
  const part = (color: number, ...p: number[]) => poly(p.map((v, k) => (k & 1 ? cy + v : x + dir * v)), color) // written flying to the right
  for (const [k, up] of [-3.5, 0, 3.5].entries()) { // engines
    const long = 9 + Math.sin(now * 20 + k * 2) * 2
    part(RGB(72, 200, 255), -35, up - 1.5, -35, up + 1.5, -35 - long, up)
    box(x - dir * 36 - 1, cy + up - 1, 2, 2, WHITE)
  }
  part(steel, -30, -5, -27, -11, -8, -8, 4, -4) // decks
  part(dark, -26, -10, -24, -16, -17, -16, -16, -9) // the bridge on its tower
  part(light, -28, -19, -13, -18, -14, -15, -28, -15)
  box(x + dir * -20 - 6, cy - 17, 12, 1, CYAN)
  part(light, -35, -6, 44, 1, -35, 1)
  part(dark, -35, 1, 44, 1, -22, 8, -35, 6)
  for (let k = 0; k < 9; k++) box(x + dir * (k * 6 - 30), cy - 1 - (k & 1) * 2, 2, 1, k % 3 ? dark : GOLD) // windows
  for (const [back, up] of [[40, -14], [58, -5]]) {
    const fx = x + dir * back, fy = cy + up + Math.sin(now * 2.3 + back) * 1.5
    poly([fx + dir * 8, fy, fx - dir * 5, fy - 2, fx - dir * 5, fy + 2], light)
    for (const e of [-1, 1]) poly([fx, fy, fx - dir * 6, fy + e * 5, fx - dir * 3, fy + e * 5], steel)
    box(fx - dir * 7 - 1, fy - 1, 3, 2, RGB(255, 136, 64))
  }
}

function lightning(now: number) {
  const n = Math.floor(now / 1.7), h = hash(n + 60), t = now - n * 1.7
  if (h % 3 || t > 0.28 || (t > 0.1 && t < 0.16)) return
  let x = 30 + ((h >>> 5) % 200)
  for (let y = 20, k = 0; y < HORIZON; y += 9, k++) {
    const to = x + ((hash(h + k) % 19) - 9)
    poly([x - 1.5, y, x + 1.5, y, to + 1.5, y + 9, to - 1.5, y + 9], k & 1 ? WHITE : RGB(216, 232, 255))
    x = to
  }
}

// ---- Things beside the road: x, y = foot on the screen, s = px per metre ----

/** Faceted crystal: dark left face, light right face. lean moves the tip, all in pixels. */
function shard(x: number, y: number, w: number, h: number, lean: number, color: number) {
  const shoulder = y - h * 0.72, sx = x + lean * 0.72, tip = y - h
  poly([x - w * 0.7, y, sx - w, shoulder, x + lean, tip, sx + w, shoulder, x + w * 0.7, y], mix(color, INK, 12))
  poly([x + w * 0.1, y, sx - w * 0.1, shoulder, x + lean, tip, sx + w, shoulder, x + w * 0.7, y], color)
  poly([sx - w * 0.1, shoulder, x + lean, tip, sx + w, shoulder], mix(color, WHITE, 16))
}

function draw_thing(t: Thing, x: number, y: number, s: number, i: number, now: number) {
  const color = look.glow[t.look], detail = s * t.size > 4
  x += t.x * s
  s *= t.size
  switch (t.kind) {
    case 'crystal':
      shard(x - s * 0.55, y, s * 0.28, s * 1.3, -s * 0.4, color)
      shard(x + s * 0.6, y, s * 0.26, s * 1, s * 0.35, color)
      shard(x, y, s * 0.42, s * 2.3, s * 0.12, color)
      break
    case 'palm': { // bent trunk, drooping blades with glowing tips
      const bend = t.x < 0 ? 1 : -1, top = y - s * 4.6, tx = x + bend * s * 0.9, bark = RGB(96, 56, 136)
      poly([x - s * 0.3, y, x + s * 0.3, y, x + bend * s * 0.3 + s * 0.17, y - s * 2.6, x + bend * s * 0.3 - s * 0.17, y - s * 2.6], bark)
      poly([x + bend * s * 0.3 - s * 0.17, y - s * 2.6, x + bend * s * 0.3 + s * 0.17, y - s * 2.6, tx + s * 0.1, top, tx - s * 0.1, top], bark)
      const leaf = t.look & 1 ? RGB(232, 72, 144) : RGB(255, 128, 80), sway = Math.sin(now * 1.5 + i) * s * 0.08
      for (const [dx, dy] of [[-2, 1.1], [2, 1.1], [-1.9, 0], [1.9, 0], [-1, -0.9], [1, -0.9]]) {
        const ex = tx + dx * s + sway, ey = top + dy * s, mx = tx + dx * s * 0.5, my = top + (dy * 0.35 - 0.55) * s
        poly([tx, top, mx, my - s * 0.12, ex, ey, mx, my + s * 0.42], dx < 0 ? mix(leaf, INK, 10) : leaf)
        if (detail) oval(ex, ey, s * 0.13, s * 0.13, CYAN)
      }
      break
    }
    case 'rock': { // hovers above its shadow
      const base = y - s * (2.2 + Math.sin(now * 1.2 + i) * 0.12), stone = RGB(132, 88, 176)
      oval(x, y, s * 1.2, s * 0.15, mix(look.grass[1], INK, 12))
      poly([x - s * 1.7, base, x + s * 1.7, base, x + s * 0.7, base + s * 1.1, x + s * 0.1, base + s * 1.8, x - s * 0.8, base + s * 0.9], mix(stone, INK, 14))
      poly([x + s * 0.1, base, x + s * 1.7, base, x + s * 0.7, base + s * 1.1, x + s * 0.1, base + s * 1.8], stone)
      poly([x - s * 1.7, base, x - s * 1.1, base - s * 0.35, x + s * 1.2, base - s * 0.35, x + s * 1.7, base], look.grass[0])
      shard(x + s * 0.5, base - s * 0.3, s * 0.24, s * 1.2, s * 0.15, color)
      shard(x - s * 0.4, base - s * 0.3, s * 0.18, s * 0.8, -s * 0.15, color)
      break
    }
    case 'meteor': { // hovers, hot inside
      const cy = y - s * (2.4 + Math.sin(now * 1.1 + i) * 0.15), stone = RGB(124, 116, 140)
      oval(x, y, s * 1.2, s * 0.15, mix(look.grass[1], INK, 12))
      poly([x - s * 1.5, cy + s * 0.1, x - s * 0.9, cy - s * 1.1, x + s * 0.3, cy - s * 1.4, x + s * 1.4, cy - s * 0.5, x + s * 1.2, cy + s * 0.7, x - s * 0.1, cy + s * 1.3], mix(stone, INK, 14))
      poly([x - s * 0.1, cy - s * 0.2, x + s * 0.3, cy - s * 1.4, x + s * 1.4, cy - s * 0.5, x + s * 1.2, cy + s * 0.7, x - s * 0.1, cy + s * 1.3], stone)
      if (detail) {
        poly([x - s * 1.1, cy - s * 0.2, x - s * 0.1, cy - s * 0.3, x - s * 0.1, cy - s * 0.1, x - s * 0.9, cy + s * 0.1], color)
        poly([x - s * 0.1, cy - s * 0.3, x + s * 0.7, cy + s * 0.5, x + s * 0.6, cy + s * 0.65, x - s * 0.1, cy - s * 0.05], color)
      }
      break
    }
    case 'habitat': { // a garden under glass
      const glass = RGB(72, 168, 184)
      dome(x, y - s * 0.4, s * 2.4, s * 2.3, glass)
      for (const [dx, h] of [[-1.2, 1], [0.1, 1.6], [1.2, 0.9]]) dome(x + dx * s, y - s * 0.4, s * 0.75, h * s, dx > 0 ? RGB(72, 200, 128) : RGB(48, 160, 112))
      poly([x + s * 0.7, y - s * 2.2, x + s * 1.1, y - s * 2, x + s * 1.9, y - s * 0.9, x + s * 1.7, y - s * 0.9], WHITE)
      box(x - s * 2.6, y - s * 0.45, s * 5.2, s * 0.45, RGB(96, 104, 132))
      box(x - s * 2.6, y - s * 0.45, s * 5.2, s * 0.12, color)
      break
    }
    case 'monolith': { // dark slab with lit signs
      const slab = RGB(52, 56, 84)
      poly([x - s * 0.5, y, x + s * 0.2, y, x + s * 0.2, y - s * 2.1, x - s * 0.5, y - s * 1.9], slab)
      poly([x + s * 0.2, y, x + s * 0.5, y, x + s * 0.5, y - s * 1.95, x + s * 0.2, y - s * 2.1], RGB(108, 116, 148))
      for (const [up, w] of [[1.6, 0.4], [1.3, 0.2], [1, 0.4], [0.7, 0.3]]) box(x - s * 0.36, y - up * s, w * s, s * 0.1, color)
      break
    }
    case 'probe': { // a landed one, with solar wings
      const steel = RGB(208, 216, 228)
      for (const e of [-1, 1]) {
        poly([x + e * s * 0.55 - s * 0.05, y, x + e * s * 0.55 + s * 0.05, y, x + e * s * 0.2 + s * 0.05, y - s * 0.7, x + e * s * 0.2 - s * 0.05, y - s * 0.7], INK)
        box(x + (e < 0 ? -1.15 : 0.4) * s, y - s * 1.15, s * 0.75, s * 0.4, RGB(48, 96, 200))
      }
      box(x - s * 0.36, y - s * 1.35, s * 0.72, s * 0.75, RGB(224, 160, 64))
      box(x + s * 0.05, y - s * 1.35, s * 0.31, s * 0.75, GOLD)
      dome(x, y - s * 1.35, s * 0.4, s * 0.3, steel)
      box(x - s * 0.04, y - s * 2, s * 0.08, s * 0.5, steel)
      oval(x, y - s * 2, s * 0.12, s * 0.12, color)
      break
    }
    case 'crater':
      if (s < 3) return
      oval(x, y, s * 1.1, s * 0.2, RGB(224, 230, 236))
      oval(x, y + s * 0.02, s * 0.85, s * 0.13, RGB(100, 108, 132))
      break
    case 'blossom': { // knotted trunk under a cloud of petals
      const lean = t.x < 0 ? 1 : -1, bark = RGB(104, 64, 88), petal = t.look & 1 ? RGB(255, 144, 184) : RGB(255, 184, 208)
      poly([x - s * 0.32, y, x + s * 0.32, y, x + lean * s * 0.7 + s * 0.14, y - s * 3, x + lean * s * 0.7 - s * 0.14, y - s * 3], bark)
      for (const [dx, dy, w] of [[-1.3, 3, 1.1], [1.5, 2.9, 1.1], [0.2, 3.3, 1.5], [0.9, 4.1, 1.1], [-0.5, 4.2, 1]]) {
        const cx = x + (lean * 0.4 + dx) * s
        oval(cx, y - dy * s, w * s, w * s * 0.7, mix(petal, INK, 8))
        oval(cx + w * s * 0.15, y - (dy + w * 0.14) * s, w * s * 0.8, w * s * 0.5, petal)
      }
      break
    }
    case 'arch': { // a floating stone gate
      const base = y - s * (0.6 + Math.sin(now * 1.2 + i) * 0.12), stone = RGB(216, 84, 92), dark = mix(stone, INK, 13)
      oval(x, y, s * 2, s * 0.16, mix(look.grass[1], INK, 12))
      for (const e of [-1.3, 1.3]) {
        poly([x + e * s - s * 0.24, base, x + e * s + s * 0.24, base, x + e * s * 0.92 + s * 0.2, base - s * 3.8, x + e * s * 0.92 - s * 0.2, base - s * 3.8], e < 0 ? dark : stone)
        box(x + e * s - s * 0.24, base - s * 0.12, s * 0.48, s * 0.14, GOLD)
      }
      box(x - s * 1.6, base - s * 3, s * 3.2, s * 0.3, dark)
      poly([x - s * 2.3, base - s * 4.4, x + s * 2.3, base - s * 4.4, x + s * 1.9, base - s * 3.7, x - s * 1.9, base - s * 3.7], stone)
      poly([x - s * 2.3, base - s * 4.4, x, base - s * 4.25, x + s * 2.3, base - s * 4.4, x + s * 2.2, base - s * 4.15, x - s * 2.2, base - s * 4.15], RGB(255, 200, 176))
      break
    }
    case 'lantern': { // stone, with a light inside
      const stone = RGB(136, 128, 152)
      poly([x - s * 0.5, y, x + s * 0.5, y, x + s * 0.18, y - s * 0.7, x - s * 0.18, y - s * 0.7], mix(stone, INK, 10))
      box(x - s * 0.36, y - s * 1.35, s * 0.72, s * 0.65, stone)
      box(x - s * 0.22, y - s * 1.22, s * 0.44, s * 0.4, GOLD)
      poly([x - s * 0.75, y - s * 1.3, x + s * 0.75, y - s * 1.3, x, y - s * 1.95], mix(stone, INK, 14))
      break
    }
    case 'bridge': { // the track crosses itself up there
      const stone = RGB(128, 104, 148), dark = mix(stone, INK, 14), w = s * (ROAD + 2), top = y - s * 8.4, under = y - s * 6
      for (const e of [-1, 1]) {
        const a = x + e * w, b = x + e * (w + s * 34)
        box(Math.min(a, b), top, Math.abs(b - a), y - top, dark)
        poly([a, y, a + e * s * 1.4, y, a + e * s * 1.4, top, a, top], stone)
        poly([a, under - s * 0.2, a, y - s * 3.4, x + e * (w - s * 2.2), under - s * 0.2], stone)
      }
      box(x - w, top, w * 2, under - top, stone)
      box(x - w, under - s * 0.35, w * 2, s * 0.35, dark)
      for (let k = -16; k < 16; k++) box(x + k * s * 1.25, top - s * 0.5, s * 1.27, s * 0.5, k & 1 ? look.edge[0] : look.edge[1])
      break
    }
    case 'amber': { // tall, with flat crowns one above the other
      const leaf = t.look & 1 ? RGB(248, 144, 48) : RGB(255, 184, 56)
      poly([x - s * 0.26, y, x + s * 0.26, y, x + s * 0.1, y - s * 5.6, x - s * 0.1, y - s * 5.6], RGB(120, 72, 64))
      for (const [up, w] of [[2.6, 1.9], [4, 1.5], [5.3, 1]]) {
        const h = y - up * s
        poly([x - w * s, h, x - w * s * 0.6, h - s * 0.9, x + w * s * 0.6, h - s * 0.9, x + w * s, h, x + w * s * 0.3, h + s * 0.35, x - w * s * 0.5, h + s * 0.3], mix(leaf, INK, 9))
        poly([x, h, x + w * s * 0.1, h - s * 0.9, x + w * s * 0.6, h - s * 0.9, x + w * s, h, x + w * s * 0.3, h + s * 0.35], leaf)
      }
      break
    }
    case 'spire': { // stones that hang in line, light between them
      const stone = RGB(216, 176, 136)
      box(x - s * 0.1, y - s * 5.4, s * 0.2, s * 5.4, look.glow[0])
      for (const [k, w] of [0.9, 0.72, 0.54, 0.36].entries()) {
        const foot = y - s * (k * 1.45 + Math.sin(now * 1.4 + i + k) * 0.08), high = foot - s * 1.15
        poly([x - w * s, foot, x + w * s, foot, x + w * s * 0.84, high, x - w * s * 0.84, high], mix(stone, INK, 12))
        poly([x + w * s * 0.1, foot, x + w * s, foot, x + w * s * 0.84, high, x + w * s * 0.1, high], stone)
      }
      break
    }
    case 'column': { // of a ruin, broken off at some height
      const stone = RGB(232, 200, 160), high = [2.2, 3.2, 1.5, 2.7][t.look] * s, top = y - high
      box(x - s * 0.62, y - s * 0.35, s * 1.24, s * 0.35, mix(stone, INK, 8))
      poly([x - s * 0.42, y - s * 0.35, x + s * 0.42, y - s * 0.35, x + s * 0.38, top + s * 0.1, x + s * 0.05, top - s * 0.25, x - s * 0.38, top + s * 0.3], mix(stone, INK, 12))
      poly([x + s * 0.05, y - s * 0.35, x + s * 0.42, y - s * 0.35, x + s * 0.38, top + s * 0.1, x + s * 0.05, top - s * 0.25], stone)
      box(x - s * 0.46, y - s * 1.1, s * 0.92, s * 0.16, look.glow[0])
      break
    }
    case 'tower': { // stands in the water
      const h = hash(i + 31), high = s * (8 + (h % 9)), w = s * 1.9, top = y - high, wall = [RGB(48, 40, 112), RGB(40, 56, 120), RGB(72, 40, 112)][h % 3]
      box(x - w, top, w * 2, high, mix(wall, INK, 14))
      box(x - w * 0.2, top, w * 1.2, high, wall)
      box(x - w, top - s * 0.25, w * 2, s * 0.3, color)
      if (detail) for (let row = 0; row < 7; row++) for (let k = 0; k < 4; k++)
        if (hash(h + row * 4 + k) % 3) box(x + (k - 1.65) * w * 0.48, top + s * (0.9 + row * 1.15), w * 0.26, s * 0.5, row & 1 ? RGB(255, 208, 120) : RGB(152, 224, 255))
      box(x - w, y, w * 2, s * 0.4, mix(color, look.grass[0], 18))
      break
    }
    case 'yacht': {
      const sea = y + Math.sin(now * 1.6 + i) * s * 0.1
      box(x - s * 2, sea + s * 0.1, s * 4, s * 0.25, mix(color, look.grass[0], 16))
      poly([x - s * 2.6, sea - s * 1, x + s * 2.3, sea - s * 1, x + s * 1.7, sea, x - s * 1.8, sea], RGB(216, 216, 248))
      box(x - s * 2.3, sea - s * 0.85, s * 4.4, s * 0.16, color)
      poly([x - s * 0.9, sea - s * 1, x - s * 0.5, sea - s * 1.8, x + s * 1.2, sea - s * 1.8, x + s * 1.6, sea - s * 1], RGB(120, 112, 184))
      box(x - s * 0.4, sea - s * 1.6, s * 1.5, s * 0.3, GOLD)
      break
    }
    case 'glint': // light on the water
      box(x - s * 0.9, y, s * 1.8, s * 0.07, mix(color, look.grass[0], 14))
      box(x - s * 0.4, y - s * 0.2, s * 1.1, s * 0.07, mix(color, look.grass[0], 20))
      break
    case 'lamp': { // leans over the road
      const dir = t.x < 0 ? 1 : -1, top = y - s * 5
      poly([x - s * 0.1, y, x + s * 0.1, y, x + s * 0.06, top, x - s * 0.06, top], RGB(112, 104, 168))
      poly([x, top - s * 0.08, x + dir * s * 1.5, top - s * 0.35, x + dir * s * 1.5, top - s * 0.15, x, top + s * 0.12], RGB(112, 104, 168))
      oval(x + dir * s * 1.6, top - s * 0.15, s * 0.4, s * 0.2, (i / 12) & 1 ? CYAN : PINK)
      break
    }
    case 'pine': {
      const leaf = t.look & 1 ? RGB(36, 96, 84) : RGB(48, 116, 92)
      box(x - s * 0.16, y - s * 0.8, s * 0.32, s * 0.8, RGB(72, 56, 72))
      for (const [up, w] of [[0.6, 1.5], [1.9, 1.15], [3.1, 0.75]]) {
        poly([x - w * s, y - up * s, x, y - (up + 2.1) * s, x + w * s, y - up * s, x, y - (up - 0.25) * s], mix(leaf, INK, 13))
        poly([x, y - (up - 0.25) * s, x, y - (up + 2.1) * s, x + w * s, y - up * s], leaf)
      }
      break
    }
    case 'coil': { // draws the lightning, a spark climbs it
      const high = y - s * 5.2, steel = RGB(136, 152, 176)
      for (const e of [-1, 1]) poly([x + e * s * 0.9 - s * 0.1, y, x + e * s * 0.9 + s * 0.1, y, x + e * s * 0.15 + s * 0.06, high, x + e * s * 0.15 - s * 0.06, high], e < 0 ? mix(steel, INK, 12) : steel)
      for (const k of [0.25, 0.5, 0.75]) box(x - s * (0.95 - k * 0.8), y - s * 5.2 * k, s * (1.9 - k * 1.6), s * 0.12, steel)
      oval(x, high, s * 0.5, s * 0.5, mix(color, INK, 10))
      oval(x, high, s * 0.32, s * 0.32, WHITE)
      const spark = (now * 0.9 + i * 0.37) % 1
      if (detail) oval(x, y - s * 5 * spark, s * 0.22, s * 0.22, color)
      break
    }
    case 'boulder': { // moss on top
      const stone = RGB(108, 120, 140)
      poly([x - s * 0.95, y, x - s * 0.8, y - s * 0.75, x - s * 0.1, y - s * 1.25, x + s * 0.7, y - s * 0.95, x + s * 1, y], mix(stone, INK, 13))
      poly([x + s * 0.05, y, x - s * 0.1, y - s * 1.25, x + s * 0.7, y - s * 0.95, x + s * 1, y], stone)
      poly([x - s * 0.8, y - s * 0.75, x - s * 0.1, y - s * 1.25, x + s * 0.7, y - s * 0.95, x + s * 0.1, y - s * 0.85], RGB(88, 160, 112))
      break
    }
    case 'reed':
      if (s < 3) return
      for (const [dx, h] of [[-0.25, 0.7], [0, 1.1], [0.25, 0.85]]) {
        poly([x + dx * s * 0.6 - s * 0.05, y, x + dx * s * 0.6 + s * 0.05, y, x + dx * s * 1.5, y - h * s], RGB(24, 104, 120))
        oval(x + dx * s * 1.5, y - h * s, s * 0.08, s * 0.12, color)
      }
      break
    case 'pylon':
      poly([x - s * 0.16, y, x + s * 0.16, y, x + s * 0.08, y - s * 0.8, x - s * 0.08, y - s * 0.8], INK)
      box(x - s * 0.08, y - s * 0.8, s * 0.16, s * 0.35, (i >> 2) & 1 ? CYAN : PINK)
      break
    case 'arrow': { // floating light sign on the outside, points inwards
      const dir = t.x < 0 ? 1 : -1
      poly([x - s * 1.1, y - s * 2.1, x + s * 1.1, y - s * 2.1, x + s * 0.95, y - s * 0.8, x - s * 0.95, y - s * 0.8], INK)
      for (const k of [-0.45, 0.35]) {
        const a = x + dir * s * k, w = dir * s * 0.35
        poly([a - w, y - s * 1.95, a, y - s * 1.95, a + w, y - s * 1.45, a, y - s * 1.45], GOLD)
        poly([a, y - s * 1.45, a + w, y - s * 1.45, a, y - s * 0.95, a - w, y - s * 0.95], GOLD)
      }
      break
    }
    case 'crowd':
      for (let k = 2; k >= 0; k--) { // slim aliens with light sticks behind a barrier
        const h = hash(i * 8 + k + (t.x > 0 ? 4 : 0)), skin = [RGB(120, 216, 176), RGB(176, 144, 240), RGB(240, 152, 168), RGB(128, 184, 240)][h & 3]
        const cx = x + (k - 1) * s * 1.1, foot = y - Math.abs(Math.sin(now * 5 + (h & 7))) * s * 0.2, tall = 1.6 + ((h >> 4) & 3) * 0.12
        const wave = Math.sin(now * 6 + (h & 7)) * 0.25, hand = cx + s * (0.45 + wave * 0.4), high = foot - s * (tall + 0.35)
        if (detail) {
          poly([cx + s * 0.1, foot - s * 1, cx + s * 0.2, foot - s * 1.1, hand + s * 0.05, high, hand - s * 0.05, high], skin)
          poly([hand - s * 0.05, high, hand + s * 0.05, high, hand + s * (0.07 + wave), high - s * 0.6, hand + s * (wave - 0.07), high - s * 0.6], look.glow[(h >> 6) & 3])
        }
        poly([cx - s * 0.18, foot, cx + s * 0.18, foot, cx + s * 0.27, foot - s * 1.15, cx - s * 0.27, foot - s * 1.15], RGB(64, 48, 120))
        oval(cx, foot - s * tall, s * 0.32, s * 0.36, skin)
        if (detail) pill(cx - s * 0.27, foot - s * (tall + 0.1), s * 0.54, s * 0.2, s * 0.1, INK) // visor
      }
      box(x - s * 1.8, y - s * 0.7, s * 3.6, s * 0.7, INK)
      box(x - s * 1.8, y - s * 0.6, s * 3.6, s * 0.14, color)
      break
    case 'gate': {
      const w = s * (ROAD + 1.2), top = y - s * 6.4, metal = RGB(88, 72, 152), light = t.look ? PINK : CYAN
      for (const e of [-1, 1]) {
        poly([x + e * w, y, x + e * (w + s * 1.1), y, x + e * (w + s * 0.3), top, x + e * (w - s * 0.5), top], e < 0 ? INK : metal)
        poly([x + e * (w + s * 0.1), y, x + e * (w + s * 0.35), y, x + e * (w - s * 0.2), top, x + e * (w - s * 0.4), top], light)
      }
      poly([x - w - s * 0.9, top - s * 0.4, x + w + s * 0.9, top - s * 0.4, x + w - s * 0.2, top + s * 1.4, x - w + s * 0.2, top + s * 1.4], INK)
      box(x - w - s * 0.5, top - s * 0.4, w * 2 + s, s * 0.2, light)
      if (t.look) for (let k = 0; k < 20; k++) box(x - w + s * 0.6 + (k * (w * 2 - s * 1.2)) / 20, top + s * (k & 1 ? 0.1 : 0.55), (w * 2 - s * 1.2) / 20, s * 0.45, WHITE)
      else for (let k = 0; k < 7; k++) poly([x + (k - 3) * s * 1.3 - s * 0.4, top + s, x + (k - 3) * s * 1.3, top + s * 0.1, x + (k - 3) * s * 1.3 + s * 0.4, top + s], k % 3 ? RGB(120, 96, 200) : GOLD)
    }
  }
}

// ---- The player's hover car: a small 3D model, so it really turns ----

type Part = { points: number[][]; color: number }
const FACES = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]

/** Solid between two trapezoids at z1 (rear) and z2; each is [half width below, above, y below, above]. */
function loft(cx: number, z1: number, a: number[], z2: number, b: number[], color: number): Part {
  const ends = (z: number, [low, high, y1, y2]: number[]) => [[cx - low, y1, z], [cx + low, y1, z], [cx + high, y2, z], [cx - high, y2, z]]
  return { points: [...ends(z1, a), ...ends(z2, b)], color }
}

const HULL = RGB(255, 96, 72), SHELL = RGB(236, 228, 255), GLASS = RGB(56, 88, 176)
const mid = (z1: number, a: number[], z2: number, b: number[], color: number) => loft(0, z1, a, z2, b, color)

/** middle and side are in drawing order: nothing hides a later part when seen from behind and above. side is made for -1 and 1. */
type Model = { middle: Part[]; sides: [Part[], Part[]]; engines: number[][]; color: number }
const model = (color: number, middle: Part[], side: (e: number) => Part[], engines: number[][]): Model => ({ middle, sides: [side(-1), side(1)], engines, color })

const NOVA = model(HULL, [
  mid(0, [0.72, 0.5, 0.2, 0.7], 1.9, [0.16, 0.1, 0.28, 0.4], HULL),
  mid(-1.3, [0.55, 0.42, 0.26, 0.74], 0, [0.72, 0.5, 0.2, 0.7], HULL),
  mid(0.1, [0.36, 0.2, 0.68, 1.08], 1, [0.26, 0.08, 0.5, 0.56], GLASS),
  mid(-0.9, [0.3, 0.12, 0.7, 0.84], 0.1, [0.36, 0.2, 0.68, 1.08], GLASS),
], (e) => [
  loft(e * 0.75, -0.9, [0.3, 0.3, 0.38, 0.52], 0.3, [0.25, 0.25, 0.38, 0.5], RGB(144, 120, 208)), // wing
  loft(e * 1.08, -0.2, [0.27, 0.19, 0.16, 0.68], 1.35, [0.07, 0.05, 0.3, 0.4], SHELL),
  loft(e * 1.08, -1.4, [0.23, 0.17, 0.2, 0.68], -0.2, [0.27, 0.19, 0.16, 0.68], SHELL),
  loft(e * 1.08, -1.5, [0.04, 0.03, 0.66, 1.3], -0.5, [0.04, 0.03, 0.66, 0.74], HULL), // fin
], [[-1.08, 0.44, -1.42], [1.08, 0.44, -1.42]])

const MEDALS = ['BRONZE', 'SILVER', 'GOLD'], METALS = [RGB(224, 136, 72), RGB(208, 216, 232), GOLD]
const GOLDEN = RGB(255, 192, 48), LIME = RGB(120, 224, 96), VIOLET = RGB(184, 88, 248), BLUE = RGB(56, 152, 255), DARK = RGB(72, 60, 128)
const TEAL = RGB(40, 208, 192), MAGENTA = RGB(232, 40, 136)
/** In the order of VEHICLES. */
const PLAYER_MODELS = [
  model(TEAL, [ // drifter: broad and round, with a big canopy
    mid(0.3, [0.92, 0.62, 0.2, 0.74], 1.5, [0.46, 0.3, 0.26, 0.42], SHELL),
    mid(-1.2, [0.8, 0.56, 0.22, 0.76], 0.3, [0.92, 0.62, 0.2, 0.74], SHELL),
    mid(0.2, [0.52, 0.32, 0.72, 1.16], 1, [0.4, 0.16, 0.52, 0.6], GLASS),
    mid(-0.9, [0.44, 0.24, 0.74, 0.96], 0.2, [0.52, 0.32, 0.72, 1.16], GLASS),
  ], (e) => [
    loft(e * 1.12, -0.2, [0.34, 0.26, 0.14, 0.62], 1.1, [0.18, 0.12, 0.22, 0.42], TEAL),
    loft(e * 1.12, -1.3, [0.3, 0.22, 0.18, 0.62], -0.2, [0.34, 0.26, 0.14, 0.62], TEAL),
  ], [[-1.12, 0.42, -1.32], [1.12, 0.42, -1.32]]),
  NOVA,
  model(MAGENTA, [ // wraith: a low dart with forward blades and one big engine
    mid(0, [0.5, 0.26, 0.2, 0.6], 2.3, [0.06, 0.04, 0.26, 0.32], MAGENTA),
    mid(-1.4, [0.42, 0.3, 0.22, 0.7], 0, [0.5, 0.26, 0.2, 0.6], MAGENTA),
    mid(-0.5, [0.2, 0.08, 0.62, 0.88], 0.9, [0.16, 0.05, 0.48, 0.52], GOLDEN),
  ], (e) => [
    loft(e * 0.78, -1, [0.4, 0.36, 0.3, 0.42], 0.3, [0.34, 0.3, 0.3, 0.38], RGB(144, 120, 208)),
    loft(e * 1.2, -1.2, [0.14, 0.1, 0.18, 0.5], 1.7, [0.03, 0.02, 0.26, 0.32], SHELL),
    loft(e * 0.62, -1.5, [0.04, 0.03, 0.44, 1.35], -0.5, [0.04, 0.03, 0.44, 0.56], MAGENTA),
  ], [[-0.2, 0.46, -1.42], [0.2, 0.46, -1.42]]),
]
const RIVAL_MODELS = [
  model(GOLDEN, [ // needle: long and thin, small pods on struts
    mid(0, [0.36, 0.24, 0.2, 0.72], 2.3, [0.06, 0.04, 0.3, 0.38], GOLDEN),
    mid(-1.5, [0.3, 0.22, 0.24, 0.76], 0, [0.36, 0.24, 0.2, 0.72], GOLDEN),
    mid(-0.8, [0.2, 0.1, 0.72, 0.9], 0.6, [0.2, 0.08, 0.62, 0.7], DARK),
  ], (e) => [
    loft(e * 0.62, -1, [0.4, 0.4, 0.4, 0.5], -0.5, [0.4, 0.4, 0.4, 0.5], DARK),
    loft(e * 1.1, -1.3, [0.18, 0.13, 0.24, 0.6], 0.5, [0.05, 0.04, 0.34, 0.44], GOLDEN),
  ], [[-1.1, 0.42, -1.32], [0, 0.5, -1.52], [1.1, 0.42, -1.32]]),
  model(VIOLET, [ // manta: one wide wing
    mid(-1, [0.5, 0.34, 0.2, 0.66], 1.7, [0.12, 0.08, 0.26, 0.36], VIOLET),
    mid(-0.5, [0.26, 0.12, 0.64, 0.86], 0.7, [0.2, 0.08, 0.48, 0.54], DARK),
  ], (e) => [
    loft(e * 0.95, -1.2, [0.55, 0.52, 0.28, 0.42], 0.7, [0.55, 0.3, 0.3, 0.38], VIOLET),
    loft(e * 1.48, -1.4, [0.05, 0.04, 0.26, 1.05], -0.4, [0.05, 0.04, 0.3, 0.5], SHELL),
  ], [[0, 0.44, -1.04]]),
  model(LIME, [ // hauler: a brick with four engines
    mid(0.4, [0.85, 0.6, 0.2, 0.92], 1.4, [0.6, 0.44, 0.24, 0.5], LIME),
    mid(-1.2, [0.85, 0.62, 0.2, 1], 0.4, [0.85, 0.6, 0.2, 0.92], LIME),
    mid(-0.6, [0.5, 0.36, 0.96, 1.26], 0.5, [0.5, 0.3, 0.9, 0.98], DARK),
  ], (e) => [loft(e * 1.05, -1.3, [0.22, 0.18, 0.22, 0.7], 0.3, [0.2, 0.14, 0.24, 0.6], SHELL)],
  [[-1.05, 0.46, -1.32], [-0.4, 0.5, -1.22], [0.4, 0.5, -1.22], [1.05, 0.46, -1.32]]),
  model(BLUE, [ // shark: one tall fin
    mid(0, [0.75, 0.4, 0.2, 0.62], 1.7, [0.14, 0.1, 0.26, 0.38], BLUE),
    mid(-1.2, [0.6, 0.36, 0.22, 0.64], 0, [0.75, 0.4, 0.2, 0.62], BLUE),
    mid(0, [0.26, 0.1, 0.6, 0.86], 0.8, [0.2, 0.08, 0.46, 0.52], DARK),
    mid(-1.4, [0.07, 0.05, 0.62, 1.7], -0.3, [0.07, 0.05, 0.62, 0.8], PINK),
  ], (e) => [loft(e * 0.95, -1, [0.22, 0.16, 0.16, 0.42], 0.9, [0.1, 0.08, 0.2, 0.3], SHELL)], [[-0.36, 0.44, -1.22], [0.36, 0.44, -1.22]]),
]
const SUN = [0.5, 0.8, -0.33] // towards the light, length 1

/** Height of the camera. It rises half as fast as the car, and as fast once the car is near the middle of the screen, so no jump leaves the frame. */
export function camera_height() {
  const up = g.y - ground(g.z)
  return ground(g.z) + CAM_H + Math.max(up * 0.5, up - 2.2)
}

/** How a car sits: metres relative to the camera, y of the road below it; angles in radians. */
type Pose = { x: number; y: number; z: number; up: number; yaw: number; roll: number; pitch: number; power: number; turbo: boolean; braking: boolean; weak: boolean }

function draw_model(m: Model, c: Pose, now: number) {
  const px_m = FOCAL / c.z, s = px_m * CAR_SIZE, gx = 160 + c.x * px_m, gy = HORIZON - c.y * px_m, near = Math.max(0.5, 1 - c.up * 0.12)
  oval(gx, gy, s * 1.45 * near, Math.max(1, s * 0.24 * near), RGB(40, 28, 84)) // the shadow stays on the road
  if (c.up < 1 && s > 6) oval(gx, gy, s * 0.95, s * 0.12, c.weak ? GOLD : RGB(64, 152, 200)) // so does the glow of the hover field
  const lift = c.y + c.up + 0.32
  if (s < 4) { // too far away for a model
    box(gx - s * 1.1, HORIZON - (lift + 0.5) * px_m, s * 2.2, s * 0.6, m.color)
    return
  }
  const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cr = Math.cos(c.roll), sr = Math.sin(c.roll), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch)
  /** Model point to camera space: roll, pitch, yaw. */
  const turn = ([px, py, pz]: number[]) => {
    const x1 = px * cr + (py - 0.5) * sr, y1 = (py - 0.5) * cr - px * sr
    const y2 = y1 * cp + pz * sp, z2 = pz * cp - y1 * sp
    return [c.x + (x1 * cy + z2 * sy) * CAR_SIZE, lift + (0.5 + y2) * CAR_SIZE, c.z + (z2 * cy - x1 * sy) * CAR_SIZE]
  }
  const sx = (p: number[]) => 160 + (p[0] * FOCAL) / p[2], sY = (p: number[]) => HORIZON - (p[1] * FOCAL) / p[2]

  const raised = c.roll < 0 ? 1 : 0 // that side first
  let parts = [...m.middle, ...m.sides[raised], ...m.sides[1 - raised]].map((part) => ({ color: part.color, p: part.points.map(turn) }))
  if (Math.abs(c.yaw) > 0.9) { // spinning: the drawing order holds only from behind
    const depth = (p: number[][]) => p.reduce((sum, q) => sum + q[2], 0)
    parts = parts.sort((a, b) => depth(b.p) - depth(a.p))
  }
  for (const part of parts) {
    const p = part.p
    const middle = [0, 1, 2].map((k) => p.reduce((sum, q) => sum + q[k], 0) / 8)
    for (const face of FACES) {
      const [a, b, d] = face.map((k) => p[k])
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const dot = (q: number[]) => n[0] * q[0] + n[1] * q[1] + n[2] * q[2]
      const out = dot([a[0] - middle[0], a[1] - middle[1], a[2] - middle[2]]) > 0 ? 1 : -1
      if (dot(a) * out >= 0) continue // seen from behind
      const light = (dot(SUN) * out) / Math.hypot(n[0], n[1], n[2])
      const color = light > 0.75 ? mix(part.color, WHITE, Math.trunc((light - 0.75) * 48)) : mix(part.color, INK, Math.trunc((0.75 - light) * 18))
      poly(face.flatMap((k) => [sx(p[k]), sY(p[k])]), color)
    }
  }
  if (Math.abs(c.yaw) < 1.4) m.engines.forEach(([ex, ey, ez], i) => {
    const p = turn([ex, ey, ez]), px = sx(p), py = sY(p), flick = 1 + Math.sin(now * 60 + i * 2) * 0.12
    if (!c.braking && !c.weak) for (let k = 6; k > 0; k--) { // the flame points back at the viewer
      const q = turn([ex, ey, ez - k * 0.15 * c.power * flick])
      oval(sx(q), sY(q), s * 0.17 * (1 - k * 0.13), s * 0.17 * (1 - k * 0.13), c.turbo ? (k > 3 ? PINK : GOLD) : k > 3 ? RGB(64, 128, 255) : k > 1 ? RGB(64, 184, 255) : CYAN)
    }
    oval(px, py, s * 0.2, s * 0.2, INK)
    oval(px, py, s * 0.16, s * 0.16, c.braking ? RED : c.weak ? GOLD : CYAN)
    oval(px, py, s * 0.08, s * 0.08, WHITE)
  })
}

/** x, y = position relative to the camera in metres, y of the road. */
function draw_player(x: number, y: number, now: number) {
  const up = g.y - ground(g.z), landed = g.time - g.landed_at
  const dip = landed < 0.35 ? Math.sin((landed / 0.35) * Math.PI) * 0.25 : 0
  const shake = g.grass && g.speed > 5 ? Math.sin(now * 70) * 0.07 : 0
  const spin = g.time - g.bumped_at < 0.6 ? Math.sin((g.time - g.bumped_at) * 16) * 0.4 : 0
  const hit = g.time - g.hit_at, whirl = hit < 0.9 ? Math.PI * 2 * (1 - (1 - hit / 0.9) ** 2) : 0
  draw_model(PLAYER_MODELS[VEHICLES.indexOf(vehicle)], {
    x, y, z: CAR_Z, up: up - dip + shake + Math.sin(now * 5) * 0.04, yaw: whirl > Math.PI ? whirl - Math.PI * 2 : whirl || g.steer * 0.4 + spin, roll: g.steer * 0.34 + shake,
    pitch: g.air ? Math.max(-0.25, Math.min(0.3, g.vy * 0.025)) : g.finished && g.speed > 1 ? -0.1 : g.boost > 0 ? 0.08 : 0.02,
    power: (g.speed / vehicle.top) * (g.boost > 0 ? 2 : 1), turbo: g.boost > 0, braking: g.finished > 0, weak: g.choke > 0,
  }, now)
  const s = (FOCAL / CAR_Z) * CAR_SIZE, gx = 160 + (x * FOCAL) / CAR_Z, gy = HORIZON - (y * FOCAL) / CAR_Z
  if (g.grass && g.speed > 5) for (let k = 0; k < 8; k++) { // torn up ground
    const t = (now * 3 + k / 8) % 1, e = k & 1 ? 1 : -1
    box(gx + e * s * (0.8 + t * 1.1), gy - Math.sin(t * Math.PI) * s * 0.9, 4 - t * 2, 4 - t * 2, k & 2 ? look.grass[0] : GOLD)
  }
  if (g.time - g.scraped_at < 0.15) for (let k = 0; k < 8; k++) { // sparks off the wall
    const t = (now * 4 + k / 8) % 1, e = Math.sign(g.x)
    box(gx + e * s * (1.3 - t * 0.9), gy - s * (0.3 + t * 1.3) + k, 4 - t * 2, 4 - t * 2, k & 1 ? WHITE : GOLD)
  }
  if (g.boost > 0) for (let k = 0; k < 14; k++) { // wind
    const t = (now * 2.5 + k * 0.37) % 1, a = (k / 14) * Math.PI * 2, r = 60 + t * t * 130, c = Math.cos(a), d = Math.sin(a) * 0.75
    poly([160 + c * r, 110 + d * r, 160 + c * (r + 14 + t * 30) - d * 1.5, 110 + d * (r + 14 + t * 30) + c * 1.5, 160 + c * (r + 14 + t * 30) + d * 1.5, 110 + d * (r + 14 + t * 30) - c * 1.5], k & 1 ? WHITE : CYAN)
  }
  if (hit < 0.5) draw_blast(gx, gy - s * 0.7, s * 2, hit / 0.5)
  if (g.shield > 0 && (g.shield > 1.2 || g.time % 0.2 < 0.12)) { // a bubble, blinking before it ends
    const cy = gy - s * (0.8 + up)
    for (let k = 0; k < 44; k++) {
      const a = (k / 44) * Math.PI * 2
      box(gx + Math.cos(a) * s * 1.75, cy + Math.sin(a) * s * 1.25, 3, 3, (k + Math.floor(now * 20)) % 6 ? CYAN : WHITE)
    }
  }
  const pulse = (g.time - g.pulse_at) / 0.45
  if (pulse < 1) for (let k = 0; k < 72; k++) { // a ring runs over the ground
    const a = (k / 72) * Math.PI * 2, r = 2 + pulse * 16, z = CAR_Z + Math.cos(a) * r
    if (z > 2) box(160 + ((x + Math.sin(a) * r * 0.6) * FOCAL) / z, HORIZON - ((y + 0.3) * FOCAL) / z - 3, 5, 6 * (1 - pulse) + 2, k & 1 ? WHITE : VIOLET)
  }
  const caught = (g.time - g.coin_at) / 0.25
  if (caught < 1) for (let k = 0; k < 6; k++) { // a coin bursts
    const a = k * 1.05, r = s * (0.5 + caught)
    box(gx + Math.cos(a) * r, gy - s * (0.6 + up) + Math.sin(a) * r * 0.7, 3, 3, k & 1 ? WHITE : GOLD)
  }
  const told = g.time - g.news_at
  if (told < 1) text(Math.max(2, Math.min(318 - g.news.length * 9, gx - g.news.length * 4.5)), Math.max(60, gy - s * (up / CAR_SIZE + 2.2) - told * 24), 1, g.news[0] === 'C' && g.chain === 0 ? RED : GOLD, g.news)
}

function draw_blast(x: number, y: number, r: number, t: number) {
  for (let k = 0; k < 9; k++) {
    const a = k * 0.7 + 0.3, far = r * (0.2 + t * (0.7 + (k % 3) * 0.2)), size = r * 0.32 * (1 - t)
    oval(x + Math.cos(a) * far, y + Math.sin(a) * far * 0.7, size, size, [WHITE, GOLD, RED][k % 3])
  }
}

const POWER_COLORS = [WHITE, GOLD, RED, VIOLET, RGB(255, 136, 48), RGB(64, 176, 255)]

/** A round badge with the sign of a power-up. */
function draw_power(power: number, x: number, y: number, r: number) {
  const color = POWER_COLORS[power]
  oval(x, y, r * 1.2, r * 1.2, INK)
  oval(x, y, r * 1.05, r * 1.05, color)
  oval(x, y, r * 0.86, r * 0.86, INK)
  if (r < 3) return oval(x, y, r * 0.5, r * 0.5, color)
  if (power === NITRO) for (const e of [-0.1, 0.4]) poly([x - r * 0.5, y + r * (e + 0.15), x, y + r * (e - 0.45), x + r * 0.5, y + r * (e + 0.15)], e < 0 ? WHITE : color)
  else if (power === COMET) {
    poly([x - r * 0.65, y + r * 0.55, x - r * 0.1, y - r * 0.35, x + r * 0.4, y + r * 0.15], GOLD)
    oval(x + r * 0.2, y - r * 0.15, r * 0.36, r * 0.36, color)
  } else if (power === PULSE) {
    oval(x, y, r * 0.65, r * 0.65, color)
    oval(x, y, r * 0.48, r * 0.48, INK)
    oval(x, y, r * 0.24, r * 0.24, WHITE)
  } else if (power === MINE) {
    for (let k = 0; k < 4; k++) poly([x + [0, 0.7, 0, -0.7][k] * r, y + [-0.7, 0, 0.7, 0][k] * r, x + [0.2, 0, -0.2, 0][k] * r, y + [0, 0.2, 0, -0.2][k] * r, x - [0.2, 0, -0.2, 0][k] * r, y - [0, 0.2, 0, -0.2][k] * r], color)
    oval(x, y, r * 0.42, r * 0.42, color)
    oval(x, y, r * 0.18, r * 0.18, WHITE)
  } else {
    pill(x - r * 0.5, y - r * 0.55, r, r * 0.55, r * 0.1, color)
    oval(x, y - r * 0.05, r * 0.5, r * 0.65, color, 0, 1)
    poly([x, y - r * 0.4, x + r * 0.32, y - r * 0.4, x + r * 0.32, y, x, y + r * 0.45], WHITE)
  }
}

/** x, y = the ground below it on the screen. */
function draw_shot(shot: Shot, x: number, y: number, s: number, now: number) {
  if (shot.kind === COMET) {
    const color = shot.target === -1 ? RED : shot.owner === -1 ? CYAN : VIOLET
    oval(x, y, s * 0.7, s * 0.14, RGB(40, 28, 84))
    for (let k = 5; k >= 0; k--) oval(x + Math.sin(now * 30 + k) * s * 0.08 * k, y - s * (0.7 - k * 0.05), s * (0.55 - k * 0.06), s * (0.5 - k * 0.05), k & 1 ? GOLD : color)
    oval(x, y - s * 0.72, s * 0.26, s * 0.24, WHITE)
    return
  }
  const blink = now % 0.3 < 0.15
  oval(x, y, s * 1.5, s * 0.3, blink ? RED : RGB(120, 24, 72)) // how far it reaches
  for (const e of [-1, 0, 1]) poly([x + e * s * 0.6 - s * 0.16, y - s * 0.5, x + e * s * 0.6 + s * 0.16, y - s * 0.5, x + e * s * 0.95, y - s * (e ? 1.05 : 1.35)], RGB(168, 144, 224))
  oval(x, y - s * 0.5, s * 0.62, s * 0.52, INK)
  oval(x, y - s * 0.52, s * 0.52, s * 0.42, RGB(96, 72, 160))
  oval(x, y - s * 0.55, s * 0.24, s * 0.22, blink ? WHITE : RED)
}

function draw_coin(i: number, x: number, y: number, s: number, now: number) {
  if (g.taken[i] & 1 || Number.isNaN(coin_x[i])) return
  const cx = x + coin_x[i] * s, cy = y - (coin_up[i] + 0.65) * s, wide = Math.abs(Math.cos(now * 4 + i * 0.4)) * 0.85 + 0.15
  if (s > 4) oval(cx, y, s * 0.35, s * 0.07, RGB(40, 28, 84))
  oval(cx, cy, s * 0.48 * wide + 0.5, s * 0.48 + 0.5, RGB(192, 104, 24))
  oval(cx, cy, s * 0.38 * wide, s * 0.38, GOLD)
  if (s > 6) oval(cx - s * 0.08 * wide, cy - s * 0.08, s * 0.16 * wide, s * 0.2, RGB(255, 244, 176))
}

/** The walls between two ends of a segment, in the tunnel also its ceiling. */
function draw_walls(a: Seen, b: Seen, i: number) {
  const inside = in_tunnel(i), high = inside ? 5.6 : 0.9, band = (i >> 1) & 1, glow = band ? CYAN : PINK
  const strip = (e: number, low: number, up: number, color: number) =>
    poly([a.x + e * WALL * a.s, a.y - low * a.s, b.x + e * WALL * b.s, b.y - low * b.s, b.x + e * WALL * b.s, b.y - up * b.s, a.x + e * WALL * a.s, a.y - up * a.s], color)
  if (inside) poly([a.x - WALL * a.s, a.y - high * a.s, a.x + WALL * a.s, a.y - high * a.s, b.x + WALL * b.s, b.y - high * b.s, b.x - WALL * b.s, b.y - high * b.s], RGB(33, 25, 71))
  for (const e of [-1, 1]) {
    strip(e, 0, high, e < 0 ? (RGB(52, 43, 102)) : RGB(79, 66, 141))
    if (b.s > 3) strip(e, inside ? 2.4 : high - 0.16, inside ? 2.8 : high, glow)
  }
  if (inside && i % 6 === 0) { // lights on the ceiling
    poly([a.x - a.s, a.y - high * a.s, a.x + a.s, a.y - high * a.s, b.x + b.s, b.y - high * b.s, b.x - b.s, b.y - high * b.s], RGB(255, 232, 176))
  }
  if (i === tunnel[0]) { // the front
    const { x, y, s } = a, w = s * WALL, top = y - s * 8, stone = RGB(64, 52, 120)
    for (const e of [-1, 1]) box(e < 0 ? x - w - s * 26 : x + w, top, s * 26, y - top, stone)
    box(x - w, top, w * 2, s * 2.4, stone)
    box(x - w - s * 26, top, s * 52 + w * 2, s * 0.3, PINK)
    box(x - w - s * 0.3, y - s * 5.9, w * 2 + s * 0.6, s * 0.3, CYAN)
    for (const e of [-1, 1]) box(x + e * (w + s * 0.15) - s * 0.15, y - s * 5.9, s * 0.3, s * 5.9, CYAN)
  }
}

// ---- The scene ----

type Seen = { x: number; y: number; s: number; clip: number; dist: number; middle: number; turn: number } // middle of the road in metres from the camera, its direction

/** now in seconds runs the animations, also while the car waits. */
export function draw_scene(now: number) {
  look = LOOKS[TRACKS.indexOf(track)]
  const cam_z = g.z - CAR_Z, cam_x = g.x * 0.8, cam_y = camera_height()
  const first = Math.floor(cam_z / SEG)
  haze = 0
  clip_y = LCD_H

  // Road, near to far: each strip fills only what nearer ones left free.
  const seen: Seen[] = []
  let free = LCD_H // rows above this are still empty
  let middle = 0, turn = 0, z = NEAR
  let s = FOCAL / z, x = 160 - cam_x * s, y = HORIZON + (cam_y - ground(cam_z + z)) * s
  seen[Math.floor((cam_z + NEAR) / SEG) - first] = { x, y, s, clip: LCD_H, dist: z, middle: -cam_x, turn }
  for (let i = Math.floor((cam_z + NEAR) / SEG); i < first + VIEW; i++) {
    const far = (i + 1) * SEG - cam_z, long = far - z
    middle += turn * long + (curve[i] * long * long) / 2
    turn += curve[i] * long
    const s2 = FOCAL / far, x2 = 160 + (middle - cam_x) * s2, y2 = HORIZON + (cam_y - height[i + 1]) * s2
    if (y2 < free) {
      const top = Math.max(0, Math.round(y2)), bottom = Math.min(free, LCD_H)
      haze = Math.min(20, Math.max(0, i - first - 8) * 0.55)
      const band = (i >> 1) & 1, grass = fade(look.grass[band]), tar = fade(look.tar[band]), edge = fade(look.edge[band]), line = fade(RGB(224, 208, 255))
      const chequer = i === FINISH || i === LINE
      for (let r = top; r < bottom; r++) {
        const t = Math.max(0, Math.min(1, (r + 0.5 - y2) / (y - y2 || 1))), cx = x2 + (x - x2) * t, px = s2 + (s - s2) * t
        const w = px * ROAD
        fb[r].fill(grass)
        span(cx - w * 1.12, cx + w * 1.12, r, edge)
        span(cx - w, cx + w, r, tar)
        if (chequer) for (let k = 0; k < 10; k += 2) {
          const from = cx - w + ((k + (t > 0.5 ? 1 : 0)) * w) / 5
          span(from, from + w / 5, r, line)
        } else if (band) for (const lane of [-1, 1]) span(cx + (lane / 3 - 0.018) * w, cx + (lane / 3 + 0.018) * w, r, line)
      }
      free = Math.min(free, top)
    }
    seen[i + 1 - first] = { x: x2, y: y2, s: s2, clip: free, dist: far, middle: middle - cam_x, turn }
    z = far
    s = s2
    x = x2
    y = y2
  }
  haze = 0
  lcd_restore(0, 0, LCD_W, free)
  clip_y = Math.min(free, HORIZON)
  look.passing(now)
  clip_y = LCD_H
  draw_mountains(free)

  /** The road at this distance, between the two ends of its segment. */
  const road_at = (dist: number) => {
    const n = Math.floor((cam_z + dist) / SEG) + 1 - first, far = seen[n], near = seen[n - 1] ?? { middle: -cam_x, turn: 0, dist: 0 }
    const t = (dist - near.dist) / (far.dist - near.dist)
    return { n, middle: near.middle + (far.middle - near.middle) * t, turn: near.turn + (far.turn - near.turn) * t }
  }
  // Cars, far to near
  const cars = g.rivals.map((r, i) => ({ dist: r.z - cam_z, i })).filter((c) => c.dist > 3.5 && c.dist < (VIEW - 2) * SEG)
  cars.push({ dist: CAR_Z, i: -1 })
  g.shots.forEach((s, i) => { // from 10 on: comets and mines
    const fly = flight(s), dist = s.from_z + (s.z - s.from_z) * fly - cam_z
    if ((s.kind === COMET ? s.z - cam_z : dist) > 2.5 && dist < (VIEW - 2) * SEG) cars.push({ dist: s.kind === COMET ? s.z - cam_z : dist, i: 10 + i })
  })
  cars.sort((a, b) => b.dist - a.dist)
  const draw_car = ({ dist, i }: { dist: number; i: number }) => {
    const { n, middle, turn } = road_at(dist)
    haze = 0
    if (i < 0) {
      clip_y = LCD_H
      draw_player(middle + g.x, ground(g.z) - cam_y, now)
      return
    }
    if (i >= 10) {
      const s = g.shots[i - 10], fly = flight(s), px_m = FOCAL / dist
      const at = middle + (s.kind === MINE ? s.from_x + (s.x - s.from_x) * fly : s.x), high = Math.sin(fly * Math.PI) * 5
      clip_y = seen[n - 2]?.clip ?? LCD_H
      draw_shot(s, 160 + at * px_m, HORIZON + (cam_y - ground(cam_z + dist) - (s.kind === MINE ? high : 0)) * px_m, px_m, now)
      return
    }
    const r = g.rivals[i], whirl = r.stun > 0 ? r.stun * 9 : 0, lean = Math.max(-1, Math.min(1, r.vx / 8 + curve[Math.floor(r.z / SEG)] * 50))
    clip_y = seen[n - 2]?.clip ?? LCD_H
    haze = Math.min(12, Math.max(0, n - 8) * 0.4)
    draw_model(RIVAL_MODELS[i], {
      x: middle + r.x, y: ground(r.z) - cam_y, z: dist, up: Math.sin(now * 5 + i) * 0.04, yaw: whirl ? Math.atan2(Math.sin(whirl), Math.cos(whirl)) : turn + lean * 0.35, roll: lean * 0.3, pitch: 0.02,
      power: (r.speed / MAX_SPEED) * (r.turbo ? 2 : 1), turbo: r.turbo, braking: false, weak: r.stun > 0,
    }, now)
    if (r.stun > 0.8) draw_blast(160 + ((middle + r.x) * FOCAL) / dist, HORIZON + ((cam_y - ground(r.z) - 0.6) * FOCAL) / dist, (FOCAL / dist) * 1.8, (1.3 - r.stun) / 0.5)
  }

  // Things, far to near, with the cars between them.
  for (let n = VIEW; n > 0; n--) {
    const p = seen[n]
    if (!p) continue
    while (cars.length && cars[0].dist > p.dist) draw_car(cars.shift()!)
    if (track.walls && seen[n - 1]) {
      clip_y = seen[n - 1].clip
      haze = Math.min(20, Math.max(0, n - 8) * 0.55)
      draw_walls(seen[n - 1], p, first + n - 1)
    }
    if (p.dist < 2.5) continue
    clip_y = p.clip // nearer road hides what is behind a crest
    haze = Math.min(20, Math.max(0, n - 8) * 0.55)
    draw_coin(first + n, p.x, p.y, p.s, now)
    for (const side of [0, 1]) {
      const power = pickups[(first + n) * 2 + side], x = p.x + (side ? PICKUP_X : -PICKUP_X) * p.s
      if (!power || g.taken[first + n] & (side ? 4 : 2)) continue
      oval(x, p.y, p.s * 0.7, p.s * 0.13, RGB(40, 28, 84))
      draw_power(power, x, p.y - p.s * (1.15 + Math.sin(now * 4 + side * 2) * 0.12), p.s * 0.75)
    }
    for (const t of things[first + n]) draw_thing(t, p.x, p.y, p.s, first + n, now)
  }
  cars.forEach(draw_car)
  clip_y = LCD_H
  haze = 0
}

export const PLACES = ['1st', '2nd', '3rd', '4th', '5th']

export function draw_hud() {
  text(6, 4, 1, WHITE, String(g.score))
  const level = combo(), color = [WHITE, CYAN, RGB(120, 255, 144), GOLD, PINK][level - 1]
  text(6, 22, 1, color, `x${level}`)
  const back = look === HARBOUR || look === NEBULA ? DARK : INK // to be seen at night
  pill(28, 27, 44, 7, 3, back) // how far to the next level
  if (level === MAX_COMBO || g.chain % CHAIN) pill(30, 29, level === MAX_COMBO ? 40 : ((g.chain % CHAIN) * 40) / CHAIN, 3, 1, color)
  centered(4, 1, position() === 1 ? GOLD : WHITE, PLACES[position() - 1])

  if (!g.finished) { // the held power-up right above its button, below it the meter that earns a nitro
    if (g.power !== NONE) {
      const name = POWERS[g.power], fresh = g.time - g.picked_at < 0.5
      draw_power(g.power, 284, 196, fresh ? 15 : 12)
      text(285 - name.length * 4.5, 212, 1, POWER_COLORS[g.power], name)
    }
    pill(256, 230, 60, 8, 3, back)
    const left = g.boost > 0 ? g.boost / BOOST_TIME : g.shield > 0 ? g.shield / SHIELD_TIME : g.charge / FULL
    if (left > 0) pill(258, 232, 56 * left, 4, 1, g.boost > 0 ? PINK : g.shield > 0 ? CYAN : GOLD)
    const soon = danger() // a comet from behind
    if (soon < 3 && g.time % 0.2 < 0.13) centered(204, 1, RED, soon < 0.65 && g.shield === 0 ? 'JUMP NOW!' : '! COMET !')
  }
  const done = 56 * progress(g.z) // how much of the track is behind the car
  pill(256, 8, 60, 6, 3, back)
  box(258, 10, done, 2, WHITE)
  box(256 + done, 8, 4, 6, HULL)
}

/** Bronze, silver, gold: the ones won so far, and what the next one takes. */
export function draw_medals(y: number, score: number) {
  const won = medal(score), next = won < 3 ? `${MEDALS[won]} AT ${medals()[won]}` : 'GOLD MEDAL!', left = 160 - (66 + next.length * 9) / 2
  for (let k = 0; k < 3; k++) {
    const x = left + 8 + k * 19, color = k < won ? METALS[k] : DARK
    oval(x, y + 8, 8, 8, INK)
    oval(x, y + 8, 6.5, 6.5, mix(color, INK, 8))
    oval(x + 0.5, y + 7.5, 4.5, 4.5, color)
    if (k < won) box(x - 2, y + 4, 2, 3, WHITE)
  }
  text(left + 66, y, 1, won ? METALS[won - 1] : WHITE, next)
}

export const COLORS = { WHITE, INK, GOLD, PINK, CYAN, RED }
