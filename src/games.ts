// Same helpers as in the firmware's games.h.
import { LED_COUNT, badge_leds } from './badge.ts'
import { hsv, lcd_text_big } from './lcd.ts'

export function leds_rainbow(phase: number) {
  badge_leds(Array.from({ length: LED_COUNT }, (_, i) => {
    const [r, g, b] = hsv(Math.trunc(phase) + Math.trunc((i * 256) / LED_COUNT), 255, 28)
    return { r, g, b }
  }))
}

export function leds_all(r: number, g: number, b: number) {
  badge_leds(Array(LED_COUNT).fill({ r: Math.trunc(r), g: Math.trunc(g), b: Math.trunc(b) }))
}

/** Labels right above the five buttons, '' for none. */
export function button_hints(labels: string[], color: number) {
  labels.forEach((s, i) => lcd_text_big(5 + i * 62 + (62 - 9 * s.length) / 2, 222, 1, color, s))
}
