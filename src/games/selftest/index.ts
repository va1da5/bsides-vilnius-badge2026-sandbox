// The firmware's hardware check, for comparing the simulator with the real badge.
import { BTN_MENU, LED_COUNT, badge_buttons, badge_frame, badge_leds, badge_tilt } from '../../badge.ts'
import { LCD_H, LCD_W, RGB, lcd_fill, lcd_text } from '../../lcd.ts'

const LED_LEVEL = 24
const WHITE = RGB(255, 255, 255)
const GREEN = RGB(0, 255, 0)
const YELLOW = RGB(255, 255, 0)
const GRAY = RGB(96, 96, 96)

const line = (y: number, color: number, s: string) => lcd_text(7, y, color, 0, s.padEnd(34))

// Steps every 250 ms: 4 steps each of red, green, blue, then one LED at a time.
function leds_step(step: number) {
  step %= 12 + LED_COUNT
  const channel = Math.trunc(step / 4)
  badge_leds(Array.from({ length: LED_COUNT }, (_, i) => {
    const on = (c: number) => (step < 12 ? c === channel : i === step - 12) ? LED_LEVEL : 0
    return { r: on(0), g: on(1), b: on(2) }
  }))
  line(84, WHITE, `LEDS should be: ${['all RED', 'all GREEN', 'all BLUE'][channel] ?? `only #${step - 11}`}`)
}

export async function run() {
  lcd_fill(0, 0, LCD_W, LCD_H, WHITE)
  lcd_fill(1, 1, LCD_W - 2, LCD_H - 2, 0) // one pixel frame: all four edges must be visible
  line(6, WHITE, 'SELF TEST   (hold MENU to exit)')
  const bars: [string, number][] = [
    ['RED', RGB(255, 0, 0)], ['GREEN', GREEN], ['BLUE', RGB(0, 0, 255)], ['WHITE', WHITE], ['YELLOW', YELLOW],
  ]
  bars.forEach(([name, color], i) => {
    lcd_fill(5 + i * 62, 26, 62, 28, color)
    lcd_text(5 + i * 62 + (62 - 9 * name.length) / 2, 58, WHITE, 0, name)
  })

  let seen = 0
  let menu_frames = 0
  for (let frame = 0; menu_frames < 50; frame++) { // MENU held for a second
    seen |= await badge_frame()
    const down = badge_buttons()
    menu_frames = down & BTN_MENU ? menu_frames + 1 : 0
    line(174, seen === 0x1f ? GREEN : WHITE, seen === 0x1f ? 'BUTTONS PASS' : 'BUTTONS: press each one')
    ;['MENU', 'UP', 'DOWN', 'LEFT', 'RIGHT'].forEach((name, i) => {
      const color = (down >> i) & 1 ? YELLOW : (seen >> i) & 1 ? GREEN : GRAY
      lcd_fill(5 + i * 62, 198, 60, 36, color)
      lcd_text(5 + i * 62 + (60 - 9 * name.length) / 2, 208, 0, color, name)
    })
    if (frame % 12 === 0) leds_step(frame / 12)
    if (frame % 10 === 0) {
      const { right, down } = badge_tilt()
      line(120, WHITE, `TILT  right ${right.toFixed(2)}  down ${down.toFixed(2)}`)
    }
  }
}
