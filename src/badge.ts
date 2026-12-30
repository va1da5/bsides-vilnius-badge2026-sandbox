// Same functions as the firmware's badge.h, backed by the page instead of the hardware.
import { LCD_H, LCD_W, lcd_flush, shown } from './lcd.ts'
import { sensor } from './phone.ts'

export const BTN_MENU = 1
export const BTN_UP = 2
export const BTN_DOWN = 4
export const BTN_LEFT = 8
export const BTN_RIGHT = 16
export const LED_COUNT = 14
export type Led = { r: number; g: number; b: number }

const FRAME_MS = 20
const MAX_TILT = 45 // degrees
const KEY_TILT = 15

const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector)!
const board = $<HTMLElement>('#board')
const lcd = $<HTMLCanvasElement>('#lcd').getContext('2d')!
const image = lcd.createImageData(LCD_W, LCD_H)
const pixels = new Uint32Array(image.data.buffer)
const stats = $<HTMLElement>('#stats')

// ---- Buttons ----

const KEYS: Record<string, number> = {
  Escape: BTN_MENU, KeyM: BTN_MENU, ArrowUp: BTN_UP, ArrowDown: BTN_DOWN, ArrowLeft: BTN_LEFT, ArrowRight: BTN_RIGHT,
}
const buttons = [...document.querySelectorAll<HTMLElement>('#buttons button')]
let held = 0
let newly_pressed = 0
let wake = () => {} // ends badge_idle()

function set_button(bit: number, down: boolean) {
  if (down) newly_pressed |= bit & ~held
  if (newly_pressed) wake()
  held = down ? held | bit : held & ~bit
  buttons.forEach((b, i) => b.classList.toggle('down', !!((held >> i) & 1)))
}

buttons.forEach((b, i) => {
  b.addEventListener('pointerdown', (e) => {
    b.setPointerCapture(e.pointerId)
    set_button(1 << i, true)
  })
  b.addEventListener('lostpointercapture', () => set_button(1 << i, false))
})

// ---- Tilt: drag the board, or hold WASD; a phone's motion sensor (phone.ts) replaces both ----

const TILT_KEYS: Record<string, [number, number]> = { KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, -1], KeyS: [0, 1] }
const tilt_keys = new Set<string>()
let tilt_right = 0 // degrees
let tilt_down = 0

function set_tilt(right: number, down: number) {
  const limit = (v: number) => Math.max(-MAX_TILT, Math.min(MAX_TILT, v))
  tilt_right = limit(right)
  tilt_down = limit(down)
  board.style.transform = right || down ? `rotateX(${-tilt_down}deg) rotateY(${tilt_right}deg)` : ''
}

let drag: { x: number; y: number } | null = null
board.addEventListener('pointerdown', (e) => {
  if ((e.target as Element).closest('button')) return
  board.setPointerCapture(e.pointerId)
  drag = { x: e.clientX, y: e.clientY }
})
board.addEventListener('pointermove', (e) => {
  if (drag) set_tilt((e.clientX - drag.x) / 5, (e.clientY - drag.y) / 5)
})
board.addEventListener('lostpointercapture', (e) => {
  if (e.target !== board) return // a button's
  drag = null
  set_tilt(0, 0)
})

function key(e: KeyboardEvent, down: boolean) {
  if (down && (e.ctrlKey || e.metaKey || e.altKey)) return // leave browser shortcuts alone
  if (down && e.target instanceof HTMLInputElement && e.code !== 'Escape') return // the arrows move the focused slider
  if (e.code in KEYS) set_button(KEYS[e.code], down)
  else if (e.code in TILT_KEYS) {
    if (down) tilt_keys.add(e.code)
    else tilt_keys.delete(e.code)
    let right = 0, bottom = 0
    for (const k of tilt_keys) {
      right += TILT_KEYS[k][0] * KEY_TILT
      bottom += TILT_KEYS[k][1] * KEY_TILT
    }
    set_tilt(right, bottom)
  } else return
  e.preventDefault()
}
addEventListener('keydown', (e) => key(e, true))
addEventListener('keyup', (e) => key(e, false))
addEventListener('contextmenu', (e) => e.preventDefault()) // a long press or right click must not interrupt a game
addEventListener('blur', () => { // key releases are not reported to an unfocused page
  set_button(31, false)
  tilt_keys.clear()
  set_tilt(0, 0)
})

// ---- What games call ----

export const badge_ms = () => Math.trunc(performance.now())

/** Bits of the buttons held right now. */
export const badge_buttons = () => held

/** In g, towards the screen's right and bottom edges. */
export function badge_tilt() {
  if (sensor) return sensor
  const g = (degrees: number) => Math.sin((degrees * Math.PI) / 180)
  return { right: g(tilt_right), down: g(tilt_down) }
}

// The arrows go back to the game once the mouse lets go of a slider.
document.querySelectorAll<HTMLInputElement>('aside input').forEach((input) => input.addEventListener('pointerup', () => input.blur()))

/** In 0.1 C and 0.1 %, as set beside the board; null when the sensor does not answer. */
export function badge_air() {
  if (!$<HTMLInputElement>('#air-ok').checked) return null
  const tenths = (selector: string) => Math.round($<HTMLInputElement>(selector).valueAsNumber * 10)
  return { temperature: tenths('#temperature'), humidity: tenths('#humidity') }
}

/** In mV, as set beside the board. */
export const badge_battery = () => ({ mv: $<HTMLInputElement>('#battery').valueAsNumber, charging: $<HTMLInputElement>('#charging').checked })

/** The LED behind the LCD is linear, screens are not. */
export function badge_backlight(percent: number) {
  lcd.canvas.style.filter = percent < 100 ? `brightness(${(percent / 100) ** 0.45})` : ''
}

const leds = Array.from({ length: LED_COUNT }, (_, i) => $<SVGElement>(`#led${i}`))

/** 0..6 = left side top to bottom, 7..13 = right side bottom to top. */
export function badge_leds(colors: Led[]) {
  // LEDs are linear and very bright, screens are not: the 45 of 255 that games use at most is full brightness here.
  const screen = (v: number) => Math.min(255, Math.round(560 * (v / 255) ** 0.45))
  leds.forEach((led, i) => {
    const { r, g, b } = colors[i]
    const on = r || g || b
    const glow = `rgb(${screen(r)} ${screen(g)} ${screen(b)})`
    const white = 0.3 * screen(Math.max(r, g, b)) // the lamp itself looks paler than its glow
    led.style.fill = on ? `rgb(${screen(r) + white} ${screen(g) + white} ${screen(b) + white})` : ''
    led.style.filter = on ? `drop-shadow(0 0 10px ${glow}) drop-shadow(0 0 24px ${glow}) drop-shadow(0 0 50px ${glow})` : ''
  })
}

let next = 0
let stats_at = 0
let frames = 0
let sent_ms = 0

/** Shows the frame. Returns the milliseconds the badge needs for it. */
function show() {
  const send = lcd_flush()
  if (send) {
    for (let i = 0; i < shown.length; i++) {
      const c = shown[i], r = c >> 11, g = (c >> 5) & 63, b = c & 31
      pixels[i] = 0xff000000 | (((b << 3) | (b >> 2)) << 16) | (((g << 2) | (g >> 4)) << 8) | (r << 3) | (r >> 2)
    }
    lcd.putImageData(image, 0, 0)
  }
  return send
}

function count_frame(send: number) {
  frames++
  sent_ms += send
  const now = performance.now()
  if (now - stats_at >= 500) {
    stats.textContent = `${Math.round((frames * 1000) / (now - stats_at))} fps, LCD ${(sent_ms / frames).toFixed(1)} ms per frame`
    stats_at = now
    frames = sent_ms = 0
  }
}

function take_pressed() {
  const pressed = newly_pressed
  newly_pressed = 0
  return pressed
}

/** Shows the frame, waits as long as the badge would, returns the newly pressed buttons. */
export async function badge_frame(): Promise<number> {
  const start = performance.now()
  const send = show()
  // shortcut: only the LCD transfer is slowed down, not the 64 MHz CPU; measure on the badge if a game computes a lot.
  next = Math.max(next + FRAME_MS, start + send)
  await new Promise((done) => setTimeout(done, next - performance.now()))

  count_frame(send)
  return take_pressed()
}

/** Shows the frame, then sleeps `delay` ms or until a button is pressed; returns the newly pressed buttons. */
export async function badge_idle(delay: number): Promise<number> {
  const send = show()
  if (send) count_frame(send)
  if (!newly_pressed)
    await new Promise<void>((done) => {
      wake = done
      setTimeout(done, delay)
    })
  return take_pressed()
}

// ---- Numbers that survive power off ----

/** 0 if none was saved. */
export const save_load = (what: string) => Number(localStorage.getItem(`save:${what}`)) || 0
export const save_store = (what: string, value: number) => localStorage.setItem(`save:${what}`, String(Math.trunc(value)))
