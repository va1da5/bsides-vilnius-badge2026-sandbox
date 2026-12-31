// Blackjack against a masked jester.
import {
  BTN_DOWN, BTN_LEFT, BTN_RIGHT, BTN_UP, LED_COUNT,
  badge_buttons, badge_leds, badge_tilt, save_load, save_store,
} from '../../badge.ts'
import { LCD_H, LCD_W, RGB, hsv, hue, lcd_fill, lcd_restore, lcd_text_big, mix } from '../../lcd.ts'
import { BTN_EXIT, play_frame, play_ms } from '../../pause.ts'
import {
  CARD_BACK, CARD_W, GOLD, INK, type Mood, RED, WHITE,
  draw_arm, draw_bubble, draw_card, draw_jester, draw_stack, draw_table, panel, text_shadow,
} from './art.ts'
import { LINES } from './lines.ts'
import {
  MIN_BET, RESHUFFLE_BELOW, START_CHIPS, dealer_draws, hand_total, is_blackjack, max_bet, new_deck, payout,
} from './rules.ts'

type Card = { card: number; x: number; y: number; turn: number; lift: number; moving: boolean }
type Lights = 'warm' | 'chase' | 'win' | 'loss' | 'push' | 'rainbow'

const DECK_X = 276, DECK_Y = 100
const DEALER_Y = 99, PLAYER_Y = 169
const HAND_X = 165 // middle of both hands
const SPOT_X = 36, SPOT_Y = 197 // the bet circle
const TRAY_X = 40, TRAY_Y = 12 // where the player's chips are counted
const REST_X = 224, REST_Y = 86 // the dealing hand
const CONFETTI = 60

const rnd = (n: number) => Math.trunc(Math.random() * n)

let quit: boolean // MENU was pressed: every loop below ends at once
let busy: boolean // an animation runs, so the arrows speed it up
let fast: boolean
let clock: number // game time in ms, runs faster while speeding up
let last_ms: number

let deck: number[]
let dealer: Card[]
let player: Card[]
let chips: number // saved; the counter on the screen rolls towards chips_goal
let chips_goal: number
let chips_shown: number
let best: number
let bet: number
let stack: { amount: number; x: number; y: number; drop: number }
let prize: { amount: number; x: number; y: number }

let mood: Mood
let said: string[] | null
let last_line = ''
let said_at: number
let hand: { x: number; y: number }
let hints: string[]
let lights: Lights
let banner: string
let banner_color: number
let banner_at: number
let shake_at: number
let betting: boolean
let confetti: { x: number; y: number; vx: number; vy: number; color: number }[]

const cards_of = (cards: Card[]) => cards.map((c) => c.card)

function say(what: keyof typeof LINES) {
  const lines = LINES[what].filter((line) => line !== last_line) // never the same joke twice in a row
  last_line = lines[rnd(lines.length)]
  said = last_line.split('/')
  said_at = clock
}

function show_banner(text: string, color: number) {
  banner = text
  banner_color = color
  banner_at = clock
}

function hand_x(index: number, count: number) {
  const step = count > 1 ? Math.min(CARD_W + 4, 116 / (count - 1)) : 0
  return HAND_X - (step * (count - 1) + CARD_W) / 2 + step * index
}

// ---- Drawing one frame ----

function draw_hand(cards: Card[], y: number, dx: number) {
  let known = 0
  cards.forEach((c, i) => {
    if (!c.moving) c.x += (hand_x(i, cards.length) - c.x) * 0.25 // make room for new cards
    draw_card(c.x + dx, c.y, c.card, c.turn, c.lift)
  })
  const open = cards.filter((c) => !c.moving && c.turn === 1)
  if (open.length) known = hand_total(cards_of(open))
  if (!known) return
  const text = String(known)
  const x = Math.trunc(hand_x(0, cards.length)) - 33
  const color = known > 21 ? RED : known === 21 ? GOLD : RGB(24, 16, 40)
  panel(x, y + 14, 27, 18, GOLD, color)
  lcd_text_big(x + (28 - 9 * text.length) / 2, y + 15, 1, known === 21 ? INK : WHITE, text)
}

function draw_banner() {
  const age = clock - banner_at
  const grow = Math.min(1, age / 140)
  const h = Math.trunc(22 * grow), y = 156 - (h >> 1) // between the ranks of both hands
  lcd_fill(0, y - 2, LCD_W, h + 4, banner_color)
  lcd_fill(0, y, LCD_W, h, INK)
  if (grow < 1) return
  const x = 160 - banner.length * 9
  for (let i = 0; i < banner.length; i++) {
    const hop = Math.max(0, 4 * Math.sin((age - 140 - i * 40) / 60)) * (age - 140 - i * 40 < 188 ? 1 : 0)
    const color = lights === 'rainbow' ? hue(age / 8 - i * 16, 180, 255) : banner_color
    lcd_text_big(x + i * 18, 143 - Math.trunc(hop), 2, color, banner[i])
  }
}

function draw() {
  lcd_restore(0, 0, LCD_W, LCD_H)
  const tilt = badge_tilt()
  const look = (g: number) => Math.max(-1, Math.min(1, g * 3))
  const talking = said !== null && clock - said_at < 900
  draw_jester(clock, mood, look(tilt.right), look(tilt.down), talking)

  const left_deck = Math.min(3, Math.ceil(deck.length / 16))
  for (let i = 0; i < left_deck; i++) draw_card(DECK_X + i, DECK_Y - i * 2, CARD_BACK, 0, 0)

  const shake_age = clock - shake_at
  const dx = shake_age < 450 ? Math.sin(shake_age / 18) * 6 * (1 - shake_age / 450) : 0
  draw_hand(dealer, DEALER_Y, 0)
  draw_arm(-1, 96, REST_Y)
  draw_arm(1, hand.x, hand.y)
  draw_hand(player, PLAYER_Y, dx)

  if (banner) draw_banner()
  if (stack.amount) draw_stack(stack.x, stack.y, stack.amount, stack.drop)
  if (prize.amount) draw_stack(prize.x, prize.y, prize.amount, 0)
  if (betting) {
    text_shadow(178, 176, 2, GOLD, String(bet))
    text_shadow(178, 164, 1, WHITE, 'YOUR BET')
  } else if (stack.amount && stack.x === SPOT_X) {
    const text = String(stack.amount)
    text_shadow(37 - text.length * 4.5, 205, 1, WHITE, text)
  }

  const gap = chips_goal - chips_shown
  if (gap) chips_shown += Math.sign(gap) * Math.ceil(Math.abs(gap) / 12)
  panel(3, 3, 74, 18, GOLD, INK)
  lcd_text_big(8, 4, 1, chips_shown === chips_goal ? WHITE : GOLD, `$${chips_shown}`)
  const record = `TOP $${best}`
  panel(LCD_W - 12 - 9 * record.length, 3, 9 + 9 * record.length, 18, RGB(152, 96, 24), INK)
  lcd_text_big(LCD_W - 7 - 9 * record.length, 4, 1, RGB(200, 176, 136), record)

  if (said) {
    if (clock - said_at > 2600) said = null
    else draw_bubble(said)
  }
  for (const c of confetti) {
    const w = 1 + Math.trunc(Math.abs(Math.sin(clock / 90 + c.vx)) * 4) // tumbling
    lcd_fill(c.x, c.y, w, 3, c.color)
  }
  hints.forEach((label, i) => {
    if (label) lcd_text_big(5 + i * 62 + (62 - 9 * label.length) / 2, 223, 1, i ? GOLD : RGB(168, 128, 144), label)
  })
}

function light_up() {
  const pulse = 0.5 + 0.5 * Math.sin(clock / 400)
  const blink = Math.trunc(clock / 160) % 2
  badge_leds(Array.from({ length: LED_COUNT }, (_, i) => {
    let r = 0, g = 0, b = 0
    if (lights === 'warm') { r = 10 + 14 * pulse; g = 4 + 6 * pulse }
    if (lights === 'chase') { const on = (i + Math.trunc(clock / 60)) % 7 < 2; r = on ? 28 : 3; g = on ? 18 : 1 }
    if (lights === 'win') g = i % 2 === blink ? 28 : 6
    if (lights === 'loss') r = 4 + 22 * pulse
    if (lights === 'push') r = g = b = 6 + 8 * pulse
    if (lights === 'rainbow') [r, g, b] = hsv(clock / 5 + (i * 256) / LED_COUNT, 255, 28)
    return { r: Math.trunc(r), g: Math.trunc(g), b: Math.trunc(b) }
  }))
}

/** Draws and shows one frame, moves the clock. Returns the newly pressed buttons. */
async function frame(): Promise<number> {
  if (quit) return 0 // the animations left over end without drawing
  draw()
  light_up()
  const pressed = await play_frame()
  const now = play_ms()
  const dt = Math.min(now - last_ms, 60) * (fast ? 4 : 1)
  last_ms = now
  clock += dt
  for (const c of confetti) {
    c.x += (c.vx * dt) / 1000
    c.y += (c.vy * dt) / 1000
    c.vy += dt * 0.15
  }
  confetti = confetti.filter((c) => c.y < LCD_H)
  if (pressed & BTN_EXIT) quit = true
  if (busy && pressed) fast = true
  return pressed
}

// ---- Animations. Each loop runs t from 0 to 1, always ending on 1. ----

const progress = (start: number, ms: number) => (quit ? 1 : Math.min(1, (clock - start) / ms))
const smooth = (t: number) => t * t * (3 - 2 * t)
const between = (a: number, b: number, t: number) => a + (b - a) * t

async function wait(ms: number) {
  for (const start = clock; progress(start, ms) < 1; ) await frame()
}

async function deal(cards: Card[], y: number, face_up: boolean) {
  lights = 'chase'
  for (let start = clock, t = 0; t < 1; ) { // reach for the deck
    t = progress(start, 130)
    hand.x = between(REST_X, DECK_X + 14, smooth(t))
    hand.y = between(REST_Y, DECK_Y + 8, smooth(t))
    await frame()
  }
  const c: Card = { card: deck.pop()!, x: DECK_X, y: DECK_Y, turn: 0, lift: 0, moving: true }
  cards.push(c)
  const x = hand_x(cards.length - 1, cards.length)
  for (let start = clock, t = 0; t < 1; ) { // throw: the hand lets go after a third of the way
    t = progress(start, 380)
    const e = smooth(t)
    c.x = between(DECK_X, x, e)
    c.y = between(DECK_Y, y, e)
    c.lift = Math.sin(e * Math.PI) * 14
    c.turn = face_up ? Math.max(0, (t - 0.45) / 0.55) : 0
    const back = Math.max(0, (t - 0.4) / 0.6)
    hand.x = t < 0.4 ? c.x + 14 : between(hand.x, REST_X, back)
    hand.y = t < 0.4 ? c.y - c.lift + 8 : between(hand.y, REST_Y, back)
    await frame()
  }
  hand.x = REST_X
  hand.y = REST_Y
  c.moving = false
}

async function reveal() {
  const c = dealer[1]
  for (let start = clock, t = 0; t < 1; ) {
    t = progress(start, 700)
    c.turn = smooth(t)
    c.lift = Math.sin(t * Math.PI) * 8
    await frame()
  }
}

async function slide(pile: { x: number; y: number }, x: number, y: number, ms: number) {
  const x0 = pile.x, y0 = pile.y
  for (let start = clock, t = 0; t < 1; ) {
    t = progress(start, ms)
    pile.x = between(x0, x, smooth(t))
    pile.y = between(y0, y, smooth(t)) - Math.sin(t * Math.PI) * 16
    if (t === 1) pile.y = y
    await frame()
  }
}

async function clear_table() {
  banner = ''
  const all = [...dealer, ...player]
  const from = all.map((c) => c.x)
  for (const c of all) c.moving = true
  for (let start = clock, t = 0; t < 1; ) {
    t = progress(start, 260)
    all.forEach((c, i) => { c.x = between(from[i], -CARD_W - 8, t * t) })
    await frame()
  }
  dealer = []
  player = []
}

async function shuffle() {
  say('shuffle')
  mood = 'calm'
  deck = []
  const packets: Card[] = Array.from({ length: 8 }, () => ({ card: CARD_BACK, x: HAND_X, y: DEALER_Y, turn: 0, lift: 0, moving: true }))
  dealer = packets
  for (let start = clock, t = 0; t < 1; ) { // three riffles: apart, then together
    t = progress(start, 1300)
    const apart = Math.abs(Math.sin(t * 3 * Math.PI)) * 52
    packets.forEach((c, i) => {
      c.x = HAND_X - CARD_W / 2 + (i % 2 ? apart : -apart)
      c.y = DEALER_Y + 8 - i
      c.lift = Math.abs(Math.sin(t * 6 * Math.PI + i)) * 5
    })
    await frame()
  }
  for (let start = clock, t = 0; t < 1; ) {
    t = progress(start, 250)
    for (const c of packets) { c.x = between(HAND_X - CARD_W / 2, DECK_X, smooth(t)); c.lift = 0 }
    await frame()
  }
  dealer = []
  deck = new_deck(rnd)
}

function throw_confetti() {
  confetti = Array.from({ length: CONFETTI }, (_, i) => ({
    x: 160, y: 130, vx: rnd(300) - 150, vy: -60 - rnd(140), color: i % 3 ? hue(i * 41, 200, 255) : GOLD,
  }))
}

// ---- One round ----

async function place_bet() {
  mood = 'calm'
  lights = 'warm'
  hints = ['EXIT', 'BET +', 'BET -', 'ALL IN', 'DEAL']
  bet = Math.max(MIN_BET, Math.min(bet, max_bet(chips)))
  stack = { amount: bet, x: 146, y: 197, drop: 0 }
  betting = true
  busy = fast = false
  let repeat_at = 0
  let idle_since = clock
  while (!quit) {
    let pressed = await frame()
    const held = badge_buttons() & (BTN_UP | BTN_DOWN)
    if (pressed) repeat_at = clock + 400
    else if (held && clock >= repeat_at) { // holding keeps counting
      pressed = held
      repeat_at = clock + 90
    }
    const before = bet
    if (pressed & BTN_UP) bet += MIN_BET
    if (pressed & BTN_DOWN) bet -= MIN_BET
    if (pressed & BTN_LEFT) bet = max_bet(chips)
    bet = Math.max(MIN_BET, Math.min(bet, max_bet(chips)))
    stack.amount = bet
    if (bet > before) stack.drop = 18
    else if (bet < before) stack.drop = 0
    stack.drop = Math.max(0, stack.drop - 3)
    if (pressed) idle_since = clock
    else if (clock - idle_since > 7000) {
      say('bet')
      mood = rnd(2) ? 'smug' : 'calm'
      idle_since = clock
    }
    if (pressed & BTN_RIGHT) break
  }
  busy = true
  betting = false
  stack.drop = 0
}

/** The jester judges the table while the player thinks. */
function react() {
  const mine = hand_total(cards_of(player))
  const his = hand_total([dealer[0].card])
  const before = mood
  mood = mine >= 20 ? 'nervous' : his >= 10 && mine < 17 ? 'smug' : 'calm'
  if (mood !== before && mood !== 'calm') say(mood)
}

async function player_turn() {
  while (!quit && hand_total(cards_of(player)) < 21) {
    react()
    lights = 'warm'
    const can_double = player.length === 2 && chips >= bet
    hints = ['EXIT', can_double ? 'DOUBLE' : '', '', 'STAND', 'HIT']
    busy = fast = false
    let pressed = 0
    while (!quit && !(pressed & (BTN_LEFT | BTN_RIGHT | (can_double ? BTN_UP : 0)))) pressed = await frame()
    busy = true
    hints = ['EXIT', '', '', '', '']
    if (quit || pressed & BTN_LEFT) return
    if (pressed & BTN_RIGHT) {
      await deal(player, PLAYER_Y, true)
      continue
    }
    say('double')
    pay_in(bet)
    prize = { amount: bet, x: TRAY_X, y: TRAY_Y }
    await slide(prize, SPOT_X, SPOT_Y - 20, 350)
    prize.amount = 0
    bet *= 2
    stack.amount = bet
    await deal(player, PLAYER_Y, true)
    return
  }
}

/** Takes chips and saves at once, so switching off cannot undo a lost bet. */
function pay_in(amount: number) {
  chips -= amount
  chips_goal = chips
  save_store('blackjack', chips)
}

async function settle() {
  const mine = cards_of(player), his = cards_of(dealer)
  const back = payout(bet, mine, his)
  chips += back
  save_store('blackjack', chips)
  if (chips > best) save_store('blackjack-best', (best = chips))

  if (back > bet) {
    const blackjack = is_blackjack(mine)
    mood = blackjack ? 'shocked' : 'sulk'
    lights = blackjack ? 'rainbow' : 'win'
    say(blackjack ? 'blackjack' : 'win')
    show_banner(blackjack ? 'BLACKJACK!' : hand_total(his) > 21 ? 'DEALER BUSTS!' : 'YOU WIN!', blackjack ? GOLD : RGB(96, 232, 112))
    if (blackjack) throw_confetti()
    prize = { amount: back - bet, x: 160, y: 96 }
    await slide(prize, SPOT_X, SPOT_Y - 24, 500)
  } else if (back === bet) {
    mood = 'calm'
    lights = 'push'
    say('push')
    show_banner('TIE', RGB(200, 200, 216))
  } else {
    const bust = hand_total(mine) > 21
    mood = 'laugh'
    lights = 'loss'
    say(bust ? 'bust' : 'lose')
    if (bust) shake_at = clock
    show_banner(bust ? 'BUST!' : is_blackjack(his) ? 'DEALER BLACKJACK' : 'DEALER WINS', mix(RED, WHITE, 6))
  }
  await wait(back > bet ? 1300 : 1000)
  if (back) {
    if (prize.amount) {
      prize.amount += bet
      stack.amount = 0
      await slide(prize, TRAY_X, TRAY_Y, 450)
    } else await slide(stack, TRAY_X, TRAY_Y, 450)
  } else await slide(stack, 160, 96, 450)
  chips_goal = chips
  stack.amount = prize.amount = 0
  await wait(500)
}

async function round() {
  const first_bet = bet
  hints = ['EXIT', '', '', '', '']
  pay_in(bet)
  say('deal')
  await slide(stack, SPOT_X, SPOT_Y, 300)
  await deal(player, PLAYER_Y, true)
  await deal(dealer, DEALER_Y, true)
  await deal(player, PLAYER_Y, true)
  await deal(dealer, DEALER_Y, false)
  const over = is_blackjack(cards_of(player)) || is_blackjack(cards_of(dealer))
  if (!over) await player_turn()
  if (quit) return // the bet stays with the dealer
  if (hand_total(cards_of(player)) <= 21) {
    await wait(250)
    await reveal()
    while (!over && !quit && dealer_draws(cards_of(dealer))) {
      await wait(300)
      await deal(dealer, DEALER_Y, true)
    }
    await wait(350)
  }
  if (quit) return
  await settle()
  bet = first_bet // undo a double
  await clear_table()
}

async function broke() {
  mood = 'laugh'
  lights = 'loss'
  hints = ['EXIT', '', '', '', '']
  say('broke')
  show_banner('OUT OF CHIPS', mix(RED, WHITE, 6))
  await wait(2400)
  banner = ''
  mood = 'smug'
  lights = 'warm'
  say('gift')
  chips = START_CHIPS
  save_store('blackjack', chips)
  prize = { amount: chips, x: 160, y: 96 }
  await slide(prize, TRAY_X, TRAY_Y, 600)
  prize.amount = 0
  chips_goal = chips
  await wait(900)
}

export async function run() {
  quit = fast = betting = false
  busy = true
  clock = 10000 // so that nothing counts as having just happened
  last_ms = play_ms()
  deck = []
  dealer = []
  player = []
  chips = save_load('blackjack') || START_CHIPS // 0 is also what a player who left broke gets
  chips_goal = chips_shown = chips
  best = Math.max(save_load('blackjack-best'), chips, START_CHIPS)
  bet = MIN_BET
  stack = { amount: 0, x: SPOT_X, y: SPOT_Y, drop: 0 }
  prize = { amount: 0, x: 0, y: 0 }
  mood = 'calm'
  hand = { x: REST_X, y: REST_Y }
  hints = ['EXIT', '', '', '', '']
  lights = 'warm'
  banner = ''
  banner_color = WHITE
  banner_at = shake_at = 0
  confetti = []
  draw_table()
  say('hello')
  await wait(1300)

  while (!quit) {
    if (chips < MIN_BET) await broke()
    else {
      if (deck.length < RESHUFFLE_BELOW) await shuffle()
      await place_bet()
      if (!quit) await round()
    }
  }
}
