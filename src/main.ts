// Welcome animation, then the menu: lists every directory in src/games and runs the chosen game.
import './style.css'
import { BTN_DOWN, BTN_RIGHT, BTN_UP, badge_battery, badge_frame, badge_ms } from './badge.ts'
import { button_hints, leds_rainbow } from './games.ts'
import { LCD_H, LCD_W, RGB, lcd_fill, lcd_text_big } from './lcd.ts'
import { battery_update, cards, menu_draw } from './menu.ts'
import { SPLASH_MS, splash_draw } from './splash.ts'

// The firmware's games in its order, then those that exist only here.
const order = Object.keys(cards)
const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length)
const games = Object.entries(import.meta.glob<{ run: () => Promise<void> }>('./games/*/index.ts'))
  .map(([path, load]) => ({ name: path.split('/')[2], load }))
  .map((game) => ({ ...game, ...(cards[game.name] ?? { title: game.name.toUpperCase(), about: '' }) }))
  .sort((a, b) => rank(a.name) - rank(b.name))

async function splash() {
  const start = badge_ms()
  for (let t = 0; t < SPLASH_MS; t = badge_ms() - start) {
    splash_draw(t)
    leds_rainbow(t / 3)
    if (await badge_frame()) return // any button skips
  }
}

async function menu(selected: number) {
  let second = -1
  while (true) {
    const t = badge_ms() % 1000000
    if (Math.trunc(t / 1000) !== second) {
      second = Math.trunc(t / 1000)
      battery_update(badge_battery())
    }
    menu_draw(games, selected, t)
    button_hints(['', 'UP', 'DOWN', '', 'PLAY'], RGB(200, 200, 255))
    leds_rainbow(t / 12)
    const pressed = await badge_frame()
    if (pressed & BTN_UP) selected = (selected + games.length - 1) % games.length
    if (pressed & BTN_DOWN) selected = (selected + 1) % games.length
    if (pressed & BTN_RIGHT) return selected
  }
}

async function crashed(error: unknown) {
  console.error(error)
  lcd_fill(0, 0, LCD_W, LCD_H, RGB(120, 0, 0))
  const text = `GAME CRASHED (see console)  ${error}`
  for (let i = 0; i * 34 < text.length && i < 12; i++)
    lcd_text_big(7, 8 + i * 18, 1, RGB(255, 255, 255), text.slice(i * 34, i * 34 + 34))
  while (!(await badge_frame())) {}
}

// The address keeps the running game, so saving a file reloads straight into it.
let selected = games.findIndex((game) => game.name === decodeURIComponent(location.hash.slice(1)))
let play = selected >= 0
if (!play) await splash()
while (true) {
  if (!play) {
    selected = await menu(Math.max(0, selected))
    history.replaceState(null, '', `#${encodeURIComponent(games[selected].name)}`)
  }
  play = false
  try {
    await (await games[selected].load()).run()
  } catch (error) {
    await crashed(error)
  }
  history.replaceState(null, '', location.pathname)
}
