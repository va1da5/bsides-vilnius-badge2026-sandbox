// Holding MENU during a game: a bar fills, its first half pauses the game, its second half leaves it. Ported from the firmware's pause.c.
import { BTN_MENU, badge_buttons, badge_frame, badge_ms } from './badge.ts'
import { RGB, fb, lcd_fill, lcd_text_big } from './lcd.ts'

export const BTN_EXIT = 32 // play_frame() returns this when the player leaves, BTN_MENU after a mere click

const PAUSE_MS = 500 // the bar's first half
const EXIT_MS = 1000 // the whole bar

const X = 60, Y = 86, W = 200, H = 68, BAR = 176
const WHITE = RGB(255, 255, 255), DARK = RGB(40, 20, 90), GOLD = RGB(255, 220, 90), RED = RGB(255, 80, 80)

let stopped = 0 // ms spent frozen so far

/** Game time: like badge_ms(), but stands still during a pause. */
export const play_ms = () => badge_ms() - stopped

function panel_draw(filled: number, holding: boolean) {
  const paused = filled >= PAUSE_MS
  const text = !paused ? 'keep holding' : holding ? 'let go to pause' : 'any arrow: go on'
  const w = Math.trunc((BAR * filled) / EXIT_MS), x = X + (W - BAR) / 2, half = BAR / 2
  lcd_fill(X, Y, W, H, WHITE)
  lcd_fill(X + 3, Y + 3, W - 6, H - 6, DARK)
  lcd_text_big(Math.trunc(x + (half - 5 * 9) / 2), Y + 5, 1, paused ? GOLD : WHITE, 'PAUSE')
  lcd_text_big(x + half + (half - 4 * 9) / 2, Y + 5, 1, RED, 'EXIT')
  lcd_fill(x, Y + 24, BAR, 16, RGB(16, 8, 40))
  lcd_fill(x, Y + 24, Math.min(w, half), 16, GOLD)
  if (w > half) lcd_fill(x + half, Y + 24, w - half, 16, RED)
  lcd_fill(x + half - 1, Y + 22, 2, 20, WHITE)
  lcd_text_big(Math.trunc(X + (W - 9 * text.length) / 2), Y + 45, 1, WHITE, text)
}

/** The game stands still while this waits, from the moment MENU goes down. */
async function menu_held(pressed: number) {
  const start = badge_ms(), under = fb.slice(Y, Y + H).map((row) => row.slice(X, X + W)) // Tilt Maze redraws only what moves, so put back what the panel covered
  let last = start, filled = 0
  while (true) {
    panel_draw(filled, (badge_buttons() & BTN_MENU) !== 0)
    const now = await badge_frame(), t = badge_ms()
    if (badge_buttons() & BTN_MENU) {
      filled += t - last
      if (filled >= EXIT_MS) {
        pressed = BTN_EXIT
        break
      }
    } else if (filled < PAUSE_MS) {
      pressed |= now | BTN_MENU // a click
      break
    } else {
      filled = PAUSE_MS // paused; holding MENU again fills the second half
      if (now & ~BTN_MENU) {
        pressed = 0
        break
      }
    }
    last = t
  }
  under.forEach((row, y) => fb[Y + y].set(row, X))
  stopped += badge_ms() - start
  return pressed
}

/** badge_frame() for use while a game is being played. Holding MENU pauses, then leaves. */
export async function play_frame() {
  const pressed = await badge_frame()
  return (pressed | badge_buttons()) & BTN_MENU ? menu_held(pressed) : pressed
}
