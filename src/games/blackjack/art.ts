// Everything blackjack draws: table, jester, cards, chips. No game state here.
import { font } from '../../font.ts'
import { LCD_H, LCD_W, RGB, bg, fb, lcd_fill, lcd_text_big, mix } from '../../lcd.ts'

export const WHITE = RGB(255, 255, 255)
export const GOLD = RGB(248, 200, 72)
export const INK = RGB(20, 10, 24)
export const RED = RGB(208, 32, 56)
export const PURPLE = RGB(104, 48, 168)
const DARK_GOLD = RGB(152, 96, 24)
const CREAM = RGB(248, 240, 216)
const TEAL = RGB(24, 144, 144)

export const CARD_W = 34
export const CARD_H = 46
export const CARD_BACK = -1
export const RAIL_Y = 86

export type Mood = 'calm' | 'smug' | 'nervous' | 'shocked' | 'laugh' | 'sulk'

// ---- Shapes, built from horizontal runs because those are cheap on the badge ----

function ellipse(cx: number, cy: number, rx: number, ry: number, color: number) {
  cx = Math.round(cx)
  cy = Math.round(cy)
  for (let y = -Math.trunc(ry); y <= ry; y++) {
    const w = Math.trunc(rx * Math.sqrt(1 - (y * y) / (ry * ry + 0.01)) + 0.5)
    lcd_fill(cx - w, cy + y, 2 * w + 1, 1, color)
  }
}

/** Curve from 0 to 2, pulled towards 1, with the radius going from ra to rb. */
function curve(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, ra: number, rb: number, color: number) {
  const length = Math.abs(x1 - x0) + Math.abs(y1 - y0) + Math.abs(x2 - x1) + Math.abs(y2 - y1)
  const steps = Math.max(2, Math.ceil(length / Math.max(1, Math.min(ra, rb) * 1.2)))
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t
    const r = ra + (rb - ra) * t
    ellipse(u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * y0 + 2 * u * t * y1 + t * t * y2, r, r, color)
  }
}

export function text_shadow(x: number, y: number, scale: number, color: number, s: string) {
  lcd_text_big(x + scale, y + scale, scale, INK, s)
  lcd_text_big(x, y, scale, color, s)
}

export function panel(x: number, y: number, w: number, h: number, border: number, fill: number) {
  lcd_fill(x + 1, y, w - 2, h, border)
  lcd_fill(x, y + 1, w, h - 2, border)
  lcd_fill(x + 1, y + 1, w - 2, h - 2, fill)
}

function shadow(x: number, y: number, w: number, h: number) {
  x = Math.trunc(x)
  y = Math.trunc(y)
  for (let r = Math.max(0, y); r < Math.min(LCD_H, y + h); r++)
    for (let c = Math.max(0, x); c < Math.min(LCD_W, x + w); c++) fb[r][c] = mix(fb[r][c], 0, 14)
}

// ---- Table: drawn once into bg ----

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

/** a to b in few steps with a 16-bit style dither between them. */
function dither(x: number, y: number, a: number, b: number, t: number) {
  const step = Math.trunc(Math.max(0, Math.min(1, t)) * 8 + BAYER[(y & 3) * 4 + (x & 3)] / 16)
  return mix(a, b, Math.min(8, step) * 4)
}

export function draw_table() {
  for (let y = 0; y < LCD_H; y++)
    for (let x = 0; x < LCD_W; x++) {
      let color
      if (y < RAIL_Y) {
        const edge = 66 - 22 * Math.sin((y / RAIL_Y) * 2.6) // the curtains are tied back
        const side = Math.min(x, LCD_W - 1 - x)
        if (side < edge) color = dither(x, y, RGB(168, 24, 48), RGB(56, 4, 28), 0.5 + 0.5 * Math.sin((side * 40) / (edge + 14)) + y / 400)
        else if (side < edge + 2) color = DARK_GOLD
        else {
          color = dither(x, y, RGB(152, 80, 56), RGB(32, 12, 40), Math.hypot(x - 160, (y - 40) * 1.2) / 105)
          if ((x + y) % 24 === 0 || (x - y + 240) % 24 === 0) color = mix(color, INK, 8)
        }
      } else if (y < RAIL_Y + 10) {
        const grain = Math.sin(x * 0.11 + Math.sin(x * 0.031) * 4 + y) * 0.2
        color = dither(x, y, RGB(184, 104, 48), RGB(72, 32, 24), (y - RAIL_Y) / 10 + grain)
        if (y === RAIL_Y) color = RGB(232, 168, 96)
        if (y === RAIL_Y + 9) color = INK
      } else color = dither(x, y, RGB(24, 128, 72), RGB(8, 48, 40), Math.hypot(x - 160, (y - 150) * 1.4) / 190)
      fb[y][x] = color
    }
  // The jester's shoulders stay still, so they belong to the background.
  for (let y = 70; y < RAIL_Y; y++) {
    const w = 30 + Math.trunc(Math.sqrt((y - 70) * 60))
    lcd_fill(160 - w - 1, y, 2 * w + 3, 1, INK)
    lcd_fill(160 - w, y, w, 1, y < 74 ? RGB(240, 72, 88) : RED)
    lcd_fill(160, y, w, 1, y < 74 ? RGB(144, 88, 208) : PURPLE)
  }
  for (let i = -3; i <= 3; i++) { // ruff with bells
    curve(160 + i * 6, 72, 160 + i * 9, 76, 160 + i * 11, 80 - Math.abs(i), 6, 2.5, INK)
    curve(160 + i * 6, 72, 160 + i * 9, 76, 160 + i * 11, 79 - Math.abs(i), 5, 1.5, i & 1 ? GOLD : CREAM)
  }
  const line = RGB(72, 160, 96)
  for (let x = 60; x < 260; x++) { // two arcs around the lettering
    const dip = Math.trunc(((x - 160) * (x - 160)) / 2500)
    fb[149 - dip][x] = fb[166 - dip][x] = line
  }
  lcd_text_big(66, 148, 1, line, 'BLACKJACK PAYS 3 TO 2')
  ellipse(36, 199, 28, 13, line)
  ellipse(36, 199, 26, 11, RGB(16, 88, 56))
  for (let y = 221; y < LCD_H; y++) lcd_fill(0, y, LCD_W, 1, y === 221 ? DARK_GOLD : RGB(32, 12, 32))
  for (let y = 0; y < LCD_H; y++) bg[y].set(fb[y])
}

// ---- Jester ----

const FACE_TOP = -22
const FACE_BOTTOM = 33
/** Half the width of the mask in each row. */
const face_width = Array.from({ length: FACE_BOTTOM - FACE_TOP + 1 }, (_, i) => {
  const y = i + FACE_TOP
  return Math.trunc(y < 2 ? 24 * Math.sqrt(1 - ((y - 2) / 40) ** 2) : 3 + 21 * (1 - ((y - 2) / 32) ** 2.2))
})

function horn(x: number, y: number, side: number, sway: number, color: number, light: number) {
  // side -1 = left, 0 = middle, 1 = right
  const x0 = x + side * 13, y0 = y - 18
  const x1 = x + side * 36 + (side ? 0 : -4), y1 = y - (side ? 56 : 50)
  const x2 = x + (side ? side * 46 : 14) + sway, y2 = y - (side ? 8 : 34) + Math.abs(sway) * 0.4
  curve(x0, y0, x1, y1, x2, y2, 12, 4, INK)
  curve(x0, y0, x1, y1, x2, y2, 11, 3, color)
  curve(x0 - 3, y0 - 3, x1 - 1, y1 + 1, x2 - 1, y2 - 5, 3, 1, light)
  ellipse(x2, y2 + 5, 5, 5, INK)
  ellipse(x2, y2 + 5, 4, 4, GOLD)
  lcd_fill(x2 - 2, y2 + 3, 2, 2, WHITE)
  lcd_fill(x2 - 2, y2 + 7, 5, 1, DARK_GOLD)
}

/** x, y = bridge of the nose; look_x, look_y from -1 to 1. */
export function draw_jester(now: number, mood: Mood, look_x: number, look_y: number, talking: boolean) {
  let x = 160, y = 45 + Math.round(Math.sin(now / 700))
  if (mood === 'laugh') y += Math.trunc(now / 90) % 2 ? 2 : -1
  if (mood === 'nervous') x += Math.trunc(now / 60) % 8 === 0 ? 1 : 0
  if (mood === 'sulk') y += 5
  const swing = mood === 'laugh' ? 5 : mood === 'shocked' ? 4 : 2
  const speed = mood === 'laugh' ? 90 : mood === 'shocked' ? 130 : 600
  const sway = Math.sin(now / speed) * swing

  horn(x, y, 0, sway, TEAL, RGB(96, 216, 200))
  horn(x, y, -1, sway, RED, RGB(255, 112, 120))
  horn(x, y, 1, sway, PURPLE, RGB(168, 112, 232))

  for (let i = 0; i < face_width.length; i++) {
    const w = face_width[i], row = y + FACE_TOP + i
    lcd_fill(x - w - 1, row, 2 * w + 3, 1, INK)
    lcd_fill(x - w, row, 2 * w + 1, 1, CREAM)
    const shade = Math.trunc(w / 3)
    lcd_fill(x + w - shade, row, shade + 1, 1, RGB(208, 184, 184))
  }
  lcd_fill(x - 2, y + FACE_BOTTOM + 1, 5, 1, INK)

  // Hat band, dipping to a point on the forehead.
  for (let r = -23; r <= -13; r++) {
    lcd_fill(x - 25, y + r, 25, 1, RED)
    lcd_fill(x, y + r, 26, 1, PURPLE)
  }
  for (let i = -26; i <= 26; i++) {
    const dip = Math.max(0, 7 - Math.trunc(Math.abs(i) / 2))
    lcd_fill(x + i, y - 13, 1, dip, i < 0 ? RED : PURPLE)
    lcd_fill(x + i, y - 13 + dip, 1, 2, GOLD)
    lcd_fill(x + i, y - 11 + dip, 1, 1, INK)
  }
  ellipse(x, y - 13, 3, 4, DARK_GOLD)
  ellipse(x, y - 13, 2, 3, RGB(96, 232, 216))

  // Cheeks and nose
  ellipse(x - 15, y + 10, 4, 3, RGB(240, 144, 136))
  ellipse(x + 15, y + 10, 4, 3, RGB(224, 120, 128))
  lcd_fill(x + 1, y + 2, 2, 6, RGB(208, 184, 184))
  lcd_fill(x - 2, y + 8, 5, 1, RGB(168, 136, 144))

  const blink = now % 3700 < 130
  for (const side of [-1, 1]) {
    const ex = x + side * 11, ey = y + 1
    // Brows: how high the inner and outer ends are.
    let inner = -7, outer = -6, arch = -11
    if (mood === 'smug') { inner = -4; arch = side > 0 ? -14 : -9 }
    if (mood === 'nervous' || mood === 'sulk') { inner = -10; outer = -4; arch = -8 }
    if (mood === 'shocked') { inner = -11; outer = -10; arch = -17 }
    curve(ex - side * 6, ey + inner, ex, ey + arch, ex + side * 8, ey + outer, 1.2, 0.6, INK)

    if (mood === 'laugh') curve(ex - 5, ey + 2, ex, ey - 6, ex + 5, ey + 2, 1, 1, INK)
    else if (blink) lcd_fill(ex - 5, ey + 1, 11, 2, INK)
    else {
      const open = mood === 'shocked' ? 6 : mood === 'smug' || mood === 'sulk' ? 3 : 4
      ellipse(ex, ey, 6, open, INK)
      const px = ex + Math.round(look_x * 3), py = ey + Math.round(look_y * (open - 2)) + (mood === 'sulk' ? 1 : 0)
      const pupil = mood === 'shocked' ? 1 : 2
      ellipse(px, py, pupil, pupil, GOLD)
      lcd_fill(px, py - 1, 1, 1, WHITE)
    }
  }

  // Mouth
  const my = y + 17
  const lip = RGB(176, 24, 48)
  const open = mood === 'laugh' ? 4 + (Math.trunc(now / 90) % 2) * 2 : talking && Math.trunc(now / 110) % 2 ? 3 : 0
  if (mood === 'shocked') {
    ellipse(x, my + 4, 4, 6, lip)
    ellipse(x, my + 4, 3, 5, INK)
  } else if (open) {
    ellipse(x, my + 2, mood === 'laugh' ? 11 : 7, open + 1, lip)
    ellipse(x, my + 2, mood === 'laugh' ? 10 : 6, open, INK)
    lcd_fill(x - 6, my + 3 - open, 13, 2, WHITE)
  } else if (mood === 'nervous') {
    for (let i = -8; i <= 8; i++) lcd_fill(x + i, my + 2 + (Math.trunc((i + 8) / 3) % 2), 1, 2, lip)
  } else {
    const smile = mood === 'sulk' ? -7 : mood === 'smug' ? 9 : 6
    curve(x - 10, my + (smile < 0 ? 5 : 0), x, my + 1 + smile, x + 10, my + (smile < 0 ? 5 : mood === 'smug' ? -3 : 0), 0.8, 0.8, lip)
  }
  // Moustache and goatee, like the mask on the badge's stock screen.
  for (const side of [-1, 1]) curve(x + side * 2, y + 11, x + side * 9, y + 15, x + side * 15, y + (mood === 'sulk' ? 16 : 9), 1.4, 0.5, INK)
  for (let i = 0; i < 5; i++) lcd_fill(x - 2 + (i >> 1), y + 28 + i, 5 - 2 * (i >> 1), 1, INK)

  if (mood === 'nervous') { // sweat drop
    const fall = Math.trunc(now / 60) % 24
    ellipse(x + 21, y - 4 + fall, 1, 2, RGB(96, 200, 248))
  }
}

/** side -1 = left, 1 = right; x, y = palm. */
export function draw_arm(side: number, x: number, y: number) {
  const sx = 160 + side * 50, sy = 84
  const color = side < 0 ? RED : PURPLE
  const wx = x - side * 4, wy = y - 5
  curve(sx, sy, (sx + wx) / 2, Math.min(sy, wy) - 3, wx, wy, 7, 6, INK)
  curve(sx, sy, (sx + wx) / 2, Math.min(sy, wy) - 3, wx, wy, 6, 5, color)
  ellipse(wx, wy + 1, 7, 4, INK)
  ellipse(wx, wy + 1, 6, 3, GOLD)
  for (let i = -1; i <= 1; i++) curve(x + i * 3, y, x + i * 4, y + 3, x + i * 5, y + 7, 3.2, 2.6, INK)
  ellipse(x, y, 7, 5, INK)
  for (let i = -1; i <= 1; i++) curve(x + i * 3, y, x + i * 4, y + 3, x + i * 5, y + 7, 2, 1.5, WHITE)
  ellipse(x, y, 6, 4, WHITE)
  lcd_fill(x - 2, y - 1, 1, 4, RGB(176, 168, 184))
  lcd_fill(x + 2, y - 1, 1, 4, RGB(176, 168, 184))
}

// ---- Cards ----

const SUITS = [ // spade, heart, club, diamond
  ['...#...', '..###..', '.#####.', '#######', '#######', '##.#.##', '..###..'],
  ['.##.##.', '#######', '#######', '#######', '.#####.', '..###..', '...#...'],
  ['..###..', '..###..', '##.#.##', '#######', '##.#.##', '...#...', '..###..'],
  ['...#...', '..###..', '.#####.', '#######', '.#####.', '..###..', '...#...'],
]
const RANKS = 'A23456789TJQK'

// g gold, r suit colour, h hair, s skin, k ink, w white
const FACES = [
  [ // jack
    '......rrr.ww.', '....rrrrrww..', '..rrrrrrrrr..', '..ggggggggg..',
    '..hhsssssHh..'.toLowerCase(), '..hskssksh...', '..hsssssssh..', '..hssrrsssh..', '...hsssssh...', '.....sss.....',
    '...ggsssgg...', '..rrrgggrrr..', '.rrrrrgrrrrr.', 'rrrwrrgrrwrrr', 'rrrwrrgrrwrrr', 'rrrwrrgrrwrrr', 'ggggggggggggg',
  ],
  [ // queen
    '......g......', '...g.ggg.g...', '...ggggggg...', '...grgwgrg...',
    '..hhhhhhhhh..', '.hhsssssssh..', '.hhsksssksh..', '.hhsssssssh..', '.hhsssrsssh..', '.hhhsssssh...',
    '.hh..sss..h..', '..rrwsssrrr..', '.rrrrwwrrrrr.', 'rrrgrrwrrgrrr', 'rrrrgrrrgrrrr', 'rrrgrrwrrgrrr', 'ggggggggggggg',
  ],
  [ // king
    '..g...g...g..', '..gg.ggg.gg..', '..ggggggggg..', '..grggwggrg..',
    '..hhhhhhhhh..', '..hsssssssh..', '..hskssskSh..'.toLowerCase(), '..hsssssssh..', '..hhhhhhhhh..', '..hhhrrrhhh..',
    '...hhhhhhh...', '.wwwhhhhhwww.', '.rrwwhhhwwrr.', 'rrrrwwgwwrrrr', 'rrgrrrgrrrgrr', 'rrrrrrgrrrrrr', 'ggggggggggggg',
  ],
]
const HAIR = [RGB(144, 80, 32), RGB(232, 176, 64), RGB(120, 104, 104)]

const KEY = RGB(248, 0, 248) // transparent
const sprite = Array.from({ length: CARD_H }, () => new Uint16Array(CARD_W))

function sprite_fill(x: number, y: number, w: number, h: number, color: number) {
  for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) sprite[r][c] = color
}

function sprite_map(x: number, y: number, scale: number, map: string[], colors: Record<string, number>) {
  map.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) if (row[c] !== '.') sprite_fill(x + c * scale, y + r * scale, scale, scale, colors[row[c]])
  })
}

function sprite_glyph(x: number, color: number, ch: string) {
  const glyph = font[ch.charCodeAt(0) - 32]
  for (let r = 0; r < 16; r++) for (let c = 0; c < 8; c++) if (glyph[r] & (0x80 >> c)) sprite[r + 1][x + c] = color
}

function render_card(card: number) {
  sprite_fill(0, 0, CARD_W, CARD_H, INK)
  if (card === CARD_BACK) {
    sprite_fill(1, 1, CARD_W - 2, CARD_H - 2, CREAM)
    for (let y = 3; y < CARD_H - 3; y++)
      for (let x = 3; x < CARD_W - 3; x++) {
        const a = (x + y + 1) % 8, b = (x - y + 48) % 8
        sprite[y][x] = a === 0 || b === 0 ? GOLD : a === 4 && b === 4 ? CREAM : (x < CARD_W / 2) === (y < CARD_H / 2) ? RED : PURPLE
      }
  } else {
    const rank = card % 13, suit = Math.trunc(card / 13)
    const color = suit & 1 ? RED : INK
    sprite_fill(1, 1, CARD_W - 2, CARD_H - 2, CREAM)
    sprite_fill(1, CARD_H - 3, CARD_W - 2, 2, RGB(208, 192, 176))
    if (RANKS[rank] === 'T') {
      sprite_glyph(1, color, '1')
      sprite_glyph(8, color, '0')
    } else sprite_glyph(3, color, RANKS[rank])
    sprite_map(3, 15, 1, SUITS[suit], { '#': color })
    if (rank >= 10) {
      const robe = suit & 1 ? RED : RGB(48, 64, 144)
      sprite_fill(13, 15, 19, 27, RGB(232, 208, 152))
      sprite_fill(14, 16, 17, 25, RGB(255, 248, 224))
      sprite_map(16, 23, 1, FACES[rank - 10], { g: DARK_GOLD, r: robe, h: HAIR[rank - 10], s: RGB(240, 184, 144), k: INK, w: WHITE })
    } else if (rank === 0) sprite_map(11, 20, 3, SUITS[suit], { '#': color })
    else sprite_map(16, 25, 2, SUITS[suit], { '#': color })
  }
  for (const [y, x] of [[0, 0], [0, CARD_W - 1], [CARD_H - 1, 0], [CARD_H - 1, CARD_W - 1]]) sprite[y][x] = KEY
}

/** turn: 0 = back, 1 = face, between = flipping. lift = height above the table. */
export function draw_card(x: number, y: number, card: number, turn: number, lift: number) {
  render_card(turn < 0.5 ? CARD_BACK : card)
  const w = Math.max(2, Math.round(CARD_W * Math.abs(Math.cos(turn * Math.PI))))
  const left = Math.round(x) + ((CARD_W - w) >> 1)
  const top = Math.round(y - lift)
  shadow(left + 2 + lift / 2, top + 2 + lift, w, CARD_H)
  for (let r = 0; r < CARD_H; r++) {
    if (top + r < 0 || top + r >= LCD_H) continue
    for (let c = 0; c < w; c++) {
      const color = sprite[r][Math.trunc((c * CARD_W) / w)]
      if (color !== KEY && left + c >= 0 && left + c < LCD_W) fb[top + r][left + c] = color
    }
  }
}

// ---- Chips ----

const CHIPS = [
  { value: 100, color: RGB(48, 40, 64), edge: GOLD },
  { value: 50, color: RGB(40, 88, 208), edge: WHITE },
  { value: 10, color: RED, edge: WHITE },
]

export function draw_chip(x: number, y: number, color: number, edge: number) {
  ellipse(x, y + 4, 14, 6, INK)
  for (let i = 3; i >= 0; i--) ellipse(x, y + i, 13, 5, i ? mix(color, 0, 10) : color)
  for (const dx of [-9, -1, 7]) lcd_fill(x + dx, y + (dx === -1 ? 5 : 3), 3, 3, edge)
  ellipse(x, y, 8, 3, edge)
  ellipse(x, y, 7, 2, color)
}

/** x, y = middle of the lowest chip; drop = height of the top chip while it falls. */
export function draw_stack(x: number, y: number, amount: number, drop: number) {
  for (const chip of CHIPS)
    for (; amount >= chip.value; amount -= chip.value) {
      const last = amount - chip.value < 10 // 3:2 can leave 5 over, too little for a chip
      draw_chip(x, y - (last ? drop : 0), chip.color, chip.edge)
      y -= 5
    }
}

/** Speech bubble with its tail towards the jester. */
export function draw_bubble(lines: string[]) {
  const w = Math.max(...lines.map((s) => s.length)) * 9 + 9
  const h = lines.length * 14 + 8
  const y = 26
  for (let i = 0; i < 9; i++) lcd_fill(203 + i, y + 16 + (i >> 2) * 2 - i, 1, i + 2, INK)
  panel(210, y, w, h, INK, WHITE)
  for (let i = 0; i < 8; i++) lcd_fill(205 + i, y + 16 + (i >> 2) * 2 - i, 1, i, WHITE)
  lines.forEach((s, i) => lcd_text_big(215, y + 3 + i * 14, 1, INK, s))
}
