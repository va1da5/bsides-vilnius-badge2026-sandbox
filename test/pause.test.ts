import assert from 'node:assert/strict'
import { test } from 'node:test'

// A page without content and a clock that only moves when somebody waits.
const nothing: any = new Proxy(function () {}, { get: (_, key) => (key === Symbol.iterator ? [][Symbol.iterator] : key === 'matches' ? false : key === Symbol.toPrimitive ? () => 0 : nothing), set: () => true, apply: () => nothing })
const listeners: Record<string, (e: object) => void> = {}
let ms = 0
const fakes = {
  document: { querySelector: () => nothing, querySelectorAll: () => [] }, matchMedia: () => nothing, getComputedStyle: () => nothing, navigator: { vendor: '' }, HTMLInputElement: class {},
  addEventListener: (name: string, does: (e: object) => void) => (listeners[name] ??= does),
  performance: { now: () => ms }, setTimeout: (does: () => void, wait: number) => { ms += Math.max(0, wait); queueMicrotask(does) },
}
for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
nothing.data = nothing
const lcd = await import('../src/lcd.ts')
const { BTN_MENU } = await import('../src/badge.ts')
const { BTN_EXIT, play_frame, play_ms } = await import('../src/pause.ts')

const key = (code: string, down: boolean) => listeners[down ? 'keydown' : 'keyup']({ code, preventDefault() {} })
/** Presses and releases MENU, then RIGHT, at these times; returns what play_frame() said, how long it took and how much of that was game time. */
async function hold(menu: number[], arrow = Infinity) {
  const start = ms, played = play_ms(), at = [...menu.map((t, i) => ({ t, code: 'Escape', down: i % 2 === 0 })), { t: arrow, code: 'ArrowRight', down: true }, { t: arrow + 40, code: 'ArrowRight', down: false }]
  const wait = globalThis.setTimeout
  globalThis.setTimeout = ((does: () => void, time: number) => wait(() => {
    while (at.length && at[0].t <= ms - start) { const { code, down } = at.shift()!; key(code, down) }
    does()
  }, time)) as typeof setTimeout
  let got = 0
  for (let i = 0; !got && ms - start < Math.min(arrow, 9000); i++) got = await play_frame()
  globalThis.setTimeout = wait
  for (const { code, down } of at) if (!down) key(code, down)
  return { got, took: ms - start, played: play_ms() - played }
}

test('holding MENU: a click, a pause, leaving; the game clock stands still and the picture comes back', async () => {
  lcd.fb.forEach((row, y) => row.forEach((_, x) => (row[x] = x * 7 + y)))
  const before = lcd.fb.map((row) => row.slice())
  await play_frame() // sends the whole picture
  const click = await hold([0, 400])
  assert.ok(click.got === BTN_MENU && click.took <= 480 && click.played <= 60, JSON.stringify(click))
  const pause = await hold([0, 700], 5000)
  assert.ok(pause.got === 0 && pause.took >= 5000 && pause.played <= 60, JSON.stringify(pause))
  const clicked = await hold([0, 700, 2000, 2200], 5000)
  assert.ok(clicked.got === 0 && clicked.took >= 5000, 'a click does not end the pause')
  const left = await hold([0, 1500])
  assert.ok(left.got === BTN_EXIT && left.took <= 1100, JSON.stringify(left))
  const later = await hold([0, 700, 3000, 4000])
  assert.ok(later.got === BTN_EXIT && later.took <= 3600, JSON.stringify(later))
  assert.deepEqual(lcd.fb, before)
})
