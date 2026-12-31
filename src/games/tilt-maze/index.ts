// Tilt Maze: roll the ball to the goal past holes, ghosts and rotating machines. Ported from the firmware's maze.c; rules are in sim.ts.
import {
  BTN_LEFT, BTN_MENU, BTN_RIGHT, badge_buttons, badge_frame, badge_ms, badge_tilt, save_load, save_store,
} from '../../badge.ts'
import { button_hints, leds_all, leds_rainbow } from '../../games.ts'
import { LCD_H, LCD_W, RGB, bg, fb, hsv, hue, lcd_disc, lcd_fill, lcd_pixel, lcd_restore, lcd_text_big, mix } from '../../lcd.ts'
import { BTN_EXIT, play_frame, play_ms } from '../../pause.ts'
import {
  ARM_LEN, BALL_R, CELL, COLS, type Ghost, HOLE_R, type Machine, RING_GAP, ROWS, X0, Y0,
  ball, ball_to_start, fell_into, generate, ghosts, goal, holes, is_wall, machines, move_world, roll, start,
} from './sim.ts'

const DEAD_ZONE = 0.025 // g, hides the sensor's own offset when the badge lies flat

const WHITE = RGB(255, 255, 255), INK = RGB(12, 8, 30), GOLD = RGB(255, 220, 90)

let zero_x = 0, zero_y = 0 // tilt that counts as level; 0 = lying flat
let floor_color: number[]
let wall_color: number[] // per screen column

const centered = (y: number, color: number, s: string) => lcd_text_big(160 - Math.trunc((9 * s.length) / 2), y, 1, color, s)

// ---- Drawing ----

function pick_colors(level: number) {
  const h = level * 47 + 110
  floor_color = [hue(h, 170, 100), hue(h + 8, 170, 125)]
  wall_color = Array.from({ length: LCD_W }, (_, x) => hue(h + 100 + x / 5, 200, 240))
}

/** The parts of the maze that never move. */
function pixel(x: number, y: number) {
  if (is_wall(x, y)) {
    const c = wall_color[x]
    if (!is_wall(x - 1, y - 1)) return mix(c, WHITE, 20)
    if (!is_wall(x + 1, y + 1)) return mix(c, 0, 16)
    return c
  }
  const gx = x - X0, gy = y - Y0
  if (gx < 0 || gy < 0 || gx >= COLS * CELL || gy >= ROWS * CELL) return INK
  let color = floor_color[(Math.trunc(gx / 12) + Math.trunc(gy / 12)) & 1]
  const from_start = (x - start.x) ** 2 + (y - start.y) ** 2
  if (from_start >= 81 && from_start <= 121) color = mix(color, WHITE, 16)
  for (const hole of holes) {
    const dx = x - hole.x, dy = y - hole.y, d2 = dx * dx + dy * dy
    if (d2 <= HOLE_R * HOLE_R) return mix(0, color, dx + dy > 4 ? dx + dy : 0)
    if (d2 <= (HOLE_R + 2) * (HOLE_R + 2)) return mix(color, dx + dy > 0 ? WHITE : 0, 14)
  }
  return is_wall(x - 3, y - 3) ? mix(color, 0, 15) : color
}

function draw_floor(x: number, w: number) {
  for (let j = 16; j < LCD_H; j++) for (let i = x; i < x + w; i++) bg[j][i] = pixel(i, j)
  lcd_restore(x, 16, w, LCD_H - 16)
}

function draw_ball(cx: number, cy: number, r: number) {
  for (let y = -r; y <= r; y++)
    for (let x = -r; x <= r; x++)
      if (x * x + y * y <= r * r) lcd_pixel(cx + x + 2, cy + y + 3, mix(fb[cy + y + 3][cx + x + 2], 0, 14))
  for (let y = -r; y <= r; y++)
    for (let x = -r; x <= r; x++) {
      if (x * x + y * y > r * r + 1) continue
      const light = (x + 2) * (x + 2) + (y + 2) * (y + 2) // distance from the highlight
      lcd_pixel(cx + x, cy + y, light < 4 ? WHITE : mix(RGB(240, 245, 255), RGB(60, 70, 110), light > 64 ? 32 : light >> 1))
    }
}

function draw_machine(m: Machine) {
  const ux = Math.cos(m.angle), uy = Math.sin(m.angle)
  for (let y = -31; y <= 31; y++)
    for (let x = -31; x <= 31; x++) {
      const d2 = x * x + y * y
      if (d2 > 31 * 31) continue
      if (m.kind === 'ring') {
        if (d2 < 26 * 26 || d2 > 30 * 30) continue
        const turn = Math.atan2(y * ux - x * uy, x * ux + y * uy) // 0 = middle of the opening
        if (Math.abs(turn) < RING_GAP) continue
        const c = Math.trunc((turn + 3.2) * 4) % 2 ? RGB(255, 200, 40) : RGB(250, 110, 20)
        lcd_pixel(m.x + x, m.y + y, d2 < 27 * 27 ? mix(c, WHITE, 16) : d2 > 29 * 29 ? mix(c, 0, 14) : c)
      } else {
        const along = Math.abs(x * ux + y * uy), across = Math.abs(y * ux - x * uy)
        const near = Math.min(along, across), out = Math.max(along, across)
        if (d2 <= 25) lcd_pixel(m.x + x, m.y + y, d2 <= 6 ? WHITE : RGB(90, 90, 120))
        else if (near <= 2.5 && out <= ARM_LEN + 2) lcd_pixel(m.x + x, m.y + y, Math.trunc(out / 6) % 2 ? RGB(255, 40, 60) : WHITE)
      }
    }
}

const GHOST_HALF = [3, 5, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7] // body width per row

function draw_ghost(g: Ghost, i: number, t: number) {
  const cx = Math.trunc(g.x), cy = Math.trunc(g.y), next = Math.min(Math.trunc(g.at) + 1, g.track.length - 1)
  const look = (d: number) => (Math.abs(d) > 9 ? Math.sign(d) * g.dir : 0)
  const ex = look(g.track[next].x - g.track[next - 1].x), ey = look(g.track[next].y - g.track[next - 1].y)
  const body = hue(i * 80 + 225, 170, 255), hem = 20 + (Math.trunc(t / 150) % 2) * 2
  for (let y = 0; y < 13; y++)
    for (let x = -GHOST_HALF[y]; x <= GHOST_HALF[y]; x++) {
      if (y > 10 && (x + hem) % 4 < 2) continue // rippling hem
      lcd_pixel(cx + x, cy - 7 + y, mix(body, 0, x > 4 ? 10 : 0))
    }
  for (const side of [-3, 3]) {
    lcd_disc(cx + side, cy - 2, 2, WHITE)
    lcd_fill(cx + side + ex - 1 + (ex < 0 ? 1 : 0), cy - 2 + ey, 2, 2, RGB(20, 20, 120))
  }
}

function draw_goal(t: number) { // pulsing rainbow rings
  for (let y = -13; y <= 13; y++)
    for (let x = -13; x <= 13; x++) {
      if (x * x + y * y > 13 * 13) continue
      const d = Math.trunc(Math.sqrt(x * x + y * y))
      lcd_pixel(goal.x + x, goal.y + y, mix(hue(d * 14 - Math.trunc(t / 6), 200, 255), WHITE, d < 4 ? 24 : 0))
    }
}

let covered: { x: number; y: number; size: number }[] = []

/** Puts back the floor under last frame's moving things, then draws them in their new places. */
function draw_scene(t: number, ball_x: number, ball_y: number, ball_r: number) {
  ball_x = Math.trunc(ball_x)
  ball_y = Math.trunc(ball_y)
  for (const { x, y, size } of covered) lcd_restore(x - size, y - size, 2 * size + 1, 2 * size + 1)
  for (const m of machines) lcd_restore(m.x - 31, m.y - 31, 63, 63)
  lcd_restore(goal.x - 13, goal.y - 13, 27, 27)

  draw_goal(t)
  if (ball_r) draw_ball(ball_x, ball_y, ball_r)
  machines.forEach(draw_machine)
  ghosts.forEach((g, i) => draw_ghost(g, i, t))
  covered = [{ x: ball_x, y: ball_y, size: 11 }, ...ghosts.map((g) => ({ x: Math.trunc(g.x), y: Math.trunc(g.y), size: 9 }))]
}

function hud(level: number, falls: number, right: string) {
  lcd_fill(0, 0, LCD_W, 16, INK)
  lcd_text_big(14, 0, 1, GOLD, `LEVEL ${level}`)
  lcd_text_big(118, 0, 1, RGB(255, 120, 120), `LOST ${falls}`)
  lcd_text_big(306 - 9 * right.length, 0, 1, WHITE, right)
}

const clock = (seconds: number) => `${Math.trunc(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** Shrinks the ball into the hole. The rest of the maze keeps moving. */
async function fall_animation() {
  const { x, y } = ball, hole = fell_into
  for (let i = 0; i <= 24; i++) {
    move_world(0.02)
    draw_scene(play_ms(), x + ((hole.x - x) * i) / 24, y + ((hole.y - y) * i) / 24, i < 24 ? BALL_R - (i >> 2) : 0)
    leds_all(40 - i, 0, 0)
    await badge_frame()
  }
}

/** The ball bursts into shards that fly apart and shrink. */
async function break_animation() {
  const x = Math.trunc(ball.x), y = Math.trunc(ball.y), top = Math.max(16, y - 44)
  for (let i = 0; i <= 30; i++) {
    lcd_restore(x - 44, top, 89, y + 45 - top)
    move_world(0.02)
    draw_scene(play_ms(), x, y, 0)
    for (let k = 0; k < 14 && i < 30; k++) {
      const far = i * (0.7 + (k % 4) * 0.2), size = 4 - Math.trunc(i / 9), py = Math.trunc(y + far * Math.sin(k * 0.45))
      if (py >= 20) lcd_fill(x + far * Math.cos(k * 0.45), py, size, size, k % 3 ? RGB(220, 230, 255) : RGB(255, 150, 40))
    }
    const on = i % 6 < 3
    leds_all(on ? 45 - i : 0, on ? 14 - Math.trunc(i / 3) : 0, 0)
    await badge_frame()
  }
}

// ---- Game ----

/** False if the player wants to leave. */
async function level_won(level: number, falls: number, seconds: number) {
  lcd_fill(36, 66, 248, 112, WHITE)
  lcd_fill(39, 69, 242, 106, RGB(40, 20, 90))
  centered(122, WHITE, `Time ${clock(seconds)}   Lost ${falls}`)
  centered(146, GOLD, `Next: level ${level + 1}`)
  lcd_fill(0, 220, LCD_W, 20, RGB(40, 20, 90))
  button_hints(['MENU', '', '', '', 'NEXT'], WHITE)
  while (true) {
    const t = badge_ms() % 1000000
    ;[...'LEVEL CLEAR!'].forEach((c, i) => lcd_text_big(52 + i * 18, 80, 2, hue(Math.trunc(t / 5) + i * 18, 170, 255), c))
    leds_rainbow(t / 2)
    const pressed = await badge_frame()
    if (pressed & BTN_MENU) return false
    if (pressed & BTN_RIGHT) return true
  }
}

const dead_zone = (v: number) => (Math.abs(v) < DEAD_ZONE ? 0 : v)

/** True when the next level should start, false when the player leaves. */
async function play_level(level: number) {
  let falls = 0, shown_second = -1, notice_until = 0
  let held_from = -1 // since when an arrow is held, -1 = none

  generate(level)
  pick_colors(level)
  covered = []
  ball_to_start()
  hud(level, falls, ['NEW: GHOST', 'NEW: RING', 'NEW: SPINNER'][level - 2] ?? 'GET READY')
  const glow = hsv(level * 47 + 210, 230, 14)
  leds_all(...glow)

  // Draw the maze column by column.
  for (let x = 0; x < LCD_W; x += 8) {
    draw_floor(x, 8)
    if ((await play_frame()) & BTN_EXIT) return false
  }

  const begin = play_ms()
  let last = begin, fx = 0, fy = 0 // smoothed tilt
  while (true) {
    const now = play_ms()
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now
    const tilt = badge_tilt()
    fx += (tilt.right - zero_x - fx) * 0.5
    fy += (tilt.down - zero_y - fy) * 0.5

    const seconds = Math.trunc((now - begin) / 1000)
    const result = roll(dead_zone(fx), dead_zone(fy), dt)
    draw_scene(now, ball.x, ball.y, BALL_R)
    if (seconds !== shown_second) {
      hud(level, falls, seconds < notice_until ? 'ANGLE SET' : clock(seconds))
      shown_second = seconds
    }
    const pressed = await play_frame()
    if (pressed & BTN_EXIT) return false
    // Holding an arrow for a second makes the current angle "level". A tap must not: thumbs brush the buttons.
    if (pressed) held_from = now
    if (!(badge_buttons() & ~BTN_MENU)) held_from = -1
    if (held_from >= 0 && now - held_from >= 1000) {
      held_from = -1
      zero_x = tilt.right
      zero_y = tilt.down
      notice_until = seconds + 2
      shown_second = -1
    }
    if (result === 'fell' || result === 'broken') {
      falls++
      shown_second = -1
      if (result === 'fell') await fall_animation()
      else await break_animation()
      ball_to_start()
      leds_all(...glow)
      last = play_ms()
    }
    if (result === 'won') {
      save_store('tilt-maze', level + 1)
      return level_won(level, falls, seconds)
    }
  }
}

/** Continue or start over. Returns the level to play, 0 to leave.
 *  Starting over replaces the saved level only once level 1 is cleared, so a slip costs nothing. */
async function choose_level(reached: number) {
  lcd_fill(0, 0, LCD_W, LCD_H, INK)
  lcd_text_big(79, 50, 2, GOLD, 'TILT MAZE')
  centered(110, WHITE, `GO ON: level ${reached}`)
  lcd_text_big(79, 140, 1, WHITE, 'NEW: from level 1')
  button_hints(['MENU', '', '', 'NEW', 'GO ON'], WHITE)
  while (true) {
    leds_rainbow((badge_ms() % 1000000) / 12)
    const pressed = await badge_frame()
    if (pressed & BTN_MENU) return 0
    if (pressed & BTN_RIGHT) return reached
    if (pressed & BTN_LEFT) return 1
  }
}

export async function run() {
  const reached = save_load('tilt-maze') || 1
  let level = reached > 1 ? await choose_level(reached) : 1
  if (!level) return
  zero_x = zero_y = 0
  while (await play_level(level)) level++
}
