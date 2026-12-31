// Hover Havoc: tilt steers, UP jumps, RIGHT uses the power-up, holding MENU pauses, then leaves. Rules are in sim.ts, drawing in draw.ts.
import {
  BTN_DOWN, BTN_LEFT, BTN_MENU, BTN_RIGHT, BTN_UP, LED_COUNT, badge_frame, badge_leds, badge_ms, badge_tilt, save_load, save_store,
} from '../../badge.ts'
import { button_hints, leds_all, leds_rainbow } from '../../games.ts'
import { LCD_H, LCD_W, lcd_fill } from '../../lcd.ts'
import { BTN_EXIT, play_frame, play_ms } from '../../pause.ts'
import { COLORS, PLACES, centered, draw_hud, draw_map, draw_medals, draw_scene, draw_signal, paint_sky, signal_led } from './draw.ts'
import {
  CUP, PODIUM, PRIZE, STEP, TRACKS, VEHICLES, cup_heat, danger, g, launch, new_game, select_track, select_vehicle, step, track, vehicle,
} from './sim.ts'

const { WHITE, INK, GOLD, PINK, CYAN, RED } = COLORS
const save_name = () => track.save + vehicle.save // a best score per track and vehicle
const cup_name = () => `cosmo-cup${vehicle.save}`
let cup = false // Grand Prix instead of a single race
let round = 0, total = 0 // of the Grand Prix
const seconds = () => play_ms() / 1000

/** What the buttons do, written right above them. */
function hints(...labels: string[]) {
  lcd_fill(0, 220, LCD_W, LCD_H - 220, INK)
  button_hints(labels, WHITE)
}
const driving_hints = () => hints('', 'JUMP', '', '', 'POWER')

/** Lights run down both sides with the road; the side being steered to is brighter. */
function draw_leds() {
  badge_leds(Array.from({ length: LED_COUNT }, (_, i) => {
    const up = i < 7 ? 6 - i : i - 7, side = i < 7 ? -1 : 1
    const power = 12 + 50 * Math.max(0, g.steer * side), lit = (up + Math.floor(g.z / 5)) % 3 === 0
    if (g.time - g.hit_at < 0.5) return { r: 140, g: 0, b: 0 }
    const soon = danger() // flashes faster as the comet comes closer
    if (soon < 3 && g.time % (0.1 + soon * 0.15) < 0.05 + soon * 0.07) return { r: 130, g: 0, b: 0 }
    if (g.shield > 0) return { r: 0, g: 40, b: 100 }
    if (g.boost > 0) return (up + Math.floor(g.time * 20)) % 3 ? { r: 110, g: 20, b: 50 } : { r: 120, g: 90, b: 0 }
    if (g.time - g.bumped_at < 0.4 || g.time - g.scraped_at < 0.1) return { r: 90, g: 70, b: 0 }
    if (g.time - g.coin_at < 0.12) return { r: 80, g: 60, b: 0 }
    if (g.time - g.news_at < 0.5) return { r: 0, g: 80, b: 60 } // overtaken somebody
    if (g.grass) return { r: 50, g: 20, b: 0 }
    if (g.air) return { r: 0, g: 40, b: 70 }
    return lit ? { r: Math.trunc(power), g: 0, b: Math.trunc(power / 2) } : { r: 0, g: Math.trunc(power / 4), b: 0 }
  }))
}

/** Another track, with its sky. */
function go_to(which: number) {
  select_track(which)
  paint_sky()
}

/** Shows the waiting car until a button; true to play, false to leave. */
async function title() {
  let best = 0
  const show = () => {
    new_game()
    best = save_load(cup ? cup_name() : save_name())
  }
  go_to(cup ? CUP[0] : TRACKS.indexOf(track))
  show()
  while (true) {
    draw_scene(seconds())
    centered(10, 2, GOLD, 'HOVER HAVOC')
    if (cup) {
      centered(48, 1, GOLD, 'GRAND PRIX')
      centered(68, 1, WHITE, `${CUP.length} RACES, FASTER AND FASTER`)
      centered(86, 1, WHITE, `ONLY THE TOP ${PODIUM} GOES ON`)
    } else {
      draw_map()
      centered(48, 1, WHITE, track.name)
      draw_medals(66, best)
    }
    centered(198, 1, [CYAN, GOLD, PINK][VEHICLES.indexOf(vehicle)], `${vehicle.name} - ${vehicle.level}${best ? `   BEST ${best}` : ''}`)
    hints('EXIT', cup ? '' : 'TRACK', 'CAR', cup ? 'SINGLE' : 'CUP', 'START')
    leds_rainbow(badge_ms() / 12)
    const pressed = await badge_frame()
    if (pressed & BTN_MENU) return false
    if (pressed & BTN_UP && !cup) go_to((TRACKS.indexOf(track) + 1) % TRACKS.length)
    if (pressed & BTN_DOWN) select_vehicle((VEHICLES.indexOf(vehicle) + 1) % VEHICLES.length)
    if (pressed & BTN_LEFT) {
      cup = !cup
      go_to(CUP[0])
    }
    if (pressed & (BTN_UP | BTN_DOWN | BTN_LEFT)) show()
    if (pressed & BTN_RIGHT) {
      round = total = 0
      return true
    }
  }
}

const LIGHT = 0.8 // s from one start light to the next

/** Three lights, one after the other, then GO. The LEDs climb with them. */
async function countdown() {
  new_game(cup ? cup_heat(round) : 1)
  const start = seconds()
  for (let t = 0; t < 3 * LIGHT; t = seconds() - start) {
    const on = 1 + Math.floor(t / LIGHT), [r, green, b] = signal_led()
    draw_scene(seconds())
    draw_signal(on, seconds())
    driving_hints()
    if (cup) centered(180, 1, GOLD, `RACE ${round + 1} OF ${CUP.length}: ${track.name}`)
    centered(198, 1, CYAN, 'TILT TO STEER')
    badge_leds(Array.from({ length: LED_COUNT }, (_, i) => ((i < 7 ? 6 - i : i - 7) < [2, 4, 7][on - 1] ? { r, g: green, b } : { r: 0, g: 0, b: 0 })))
    const pressed = await play_frame()
    if (pressed & BTN_EXIT) return false
    if (pressed & BTN_RIGHT) launch(3 * LIGHT - (seconds() - start))
  }
  return true
}

/** What the race was worth, over the parked car. */
function draw_result(best: number, best_total: number, out: boolean) {
  const [score, before] = cup ? [total, best_total] : [g.score, best]
  centered(94, 3, GOLD, String(score))
  centered(146, 1, score > before ? GOLD : WHITE, score > before ? 'NEW BEST!' : `BEST ${before}`)
  if (cup) centered(170, 1, WHITE, out ? `ONLY THE TOP ${PODIUM} GOES ON` : `RACE ${round + 1} OF ${CUP.length}: ${g.score}`)
  else draw_medals(170, g.score)
  centered(198, 1, WHITE, `${PLACES[g.place - 1]} +${PRIZE[g.place - 1]}   ${g.coins} coins   ${g.finished.toFixed(1)} s`)
}

async function race(): Promise<'again' | 'title' | 'leave'> {
  const best = save_load(save_name()), best_total = save_load(cup_name())
  let last = play_ms(), owed = 0, jump = false, use = false, saved = false
  while (true) {
    const now = play_ms()
    owed += Math.min(now - last, 100) / 1000
    last = now
    const tilt = badge_tilt().right
    for (; owed >= STEP; owed -= STEP) {
      step(tilt, jump, use)
      jump = use = false
    }
    if (g.finished && !saved) {
      saved = true
      if (g.score > best) save_store(save_name(), g.score)
      if (cup) {
        total += g.score
        if (total > best_total) save_store(cup_name(), total) // after every race, so that leaving early loses nothing
      }
    }
    draw_scene(now / 1000)
    draw_hud()
    const over = g.finished > 0 && g.speed === 0
    const out = cup && g.place > PODIUM, won = cup && !out && round === CUP.length - 1, next = cup && !out && !won
    if (!g.finished && g.time < 4) driving_hints()
    if (!g.finished && g.time < 0.9) {
      draw_signal(4, now / 1000)
      centered(66, 2, GOLD, 'GO!')
    }
    if (g.finished) {
      centered(44, 3, out ? RED : PINK, out ? 'OUT!' : won ? 'CHAMPION!' : 'FINISH!')
      if (out) leds_all(60, 0, 0)
      else leds_rainbow(now / 4)
    } else if (g.time < 0.5) leds_all(0, 90, 20)
    else draw_leds()
    if (over) {
      draw_result(best, best_total, out)
      hints('EXIT', '', next ? '' : 'CHANGE', '', next ? 'NEXT' : 'AGAIN')
    }
    const resting = over && !next // nothing left to lose: a click leaves, else MENU must be held
    const pressed = await (resting ? badge_frame() : play_frame())
    if (pressed & (resting ? BTN_MENU : BTN_EXIT)) return 'leave'
    if (over && pressed & BTN_RIGHT) {
      if (next) round++
      else round = total = 0
      if (cup) go_to(CUP[round])
      return 'again'
    }
    if (resting && pressed & BTN_DOWN) return 'title' // to choose another track or car
    if (pressed & BTN_UP) jump = true
    if (pressed & BTN_RIGHT) use = true
  }
}

export async function run() {
  while (await title()) {
    let next = 'again'
    while (next === 'again') next = (await countdown()) ? await race() : 'leave'
    if (next === 'leave') return
  }
}
