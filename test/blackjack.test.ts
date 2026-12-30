import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LINES } from '../src/games/blackjack/lines.ts'
import {
  RESHUFFLE_BELOW, dealer_draws, hand_total, is_blackjack, max_bet, new_deck, payout,
} from '../src/games/blackjack/rules.ts'

/** 'A K 10' to cards, all spades. */
const cards = (s: string) => s.split(' ').map((r) => ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].indexOf(r))
const rnd = (n: number) => Math.trunc(Math.random() * n)

test('hand totals', () => {
  for (const [hand, total] of [['A K', 21], ['A A', 12], ['A A 9', 21], ['A 6', 17], ['A 6 10', 17], ['K Q 2', 22], ['A A A A 7', 21], ['10 J', 20]] as const)
    assert.equal(hand_total(cards(hand)), total, hand)
  assert.ok(is_blackjack(cards('A 10')))
  assert.ok(!is_blackjack(cards('7 7 7')))
})

test('payouts include the stake', () => {
  for (const [player, dealer, back] of [
    ['10 9', '10 8', 200], ['10 8', '10 9', 0], ['10 9', '10 9', 100], ['10 9', '10 6 6', 200],
    ['10 9 5', '10 6 6', 0], // the player busts first
    ['A K', '10 9', 250], ['A K', 'A Q', 100], ['A K', '7 7 7', 250], ['7 7 7', 'A K', 0],
  ] as const) assert.equal(payout(100, cards(player), cards(dealer)), back, `${player} against ${dealer}`)
  assert.equal(payout(10, cards('A K'), cards('10 9')), 25)
})

test('dealer stands on every 17', () => {
  assert.ok(dealer_draws(cards('10 6')))
  assert.ok(!dealer_draws(cards('A 6')))
  assert.ok(!dealer_draws(cards('10 7')))
})

test('bet limits', () => assert.deepEqual([5, 10, 115, 1000].map(max_bet), [0, 10, 110, 200]))

test('a deck has every card once and a round never empties the reserve', () => {
  assert.deepEqual(new_deck(rnd).sort((a, b) => a - b), Array.from({ length: 52 }, (_, i) => i))
  for (let i = 0; i < 20000; i++) {
    const deck = new_deck(rnd).slice(0, RESHUFFLE_BELOW)
    const player = [deck.pop()!, deck.pop()!], dealer = [deck.pop()!, deck.pop()!]
    while (hand_total(player) < 21) player.push(deck.pop()!) // the greediest player
    while (dealer_draws(dealer)) dealer.push(deck.pop()!)
    assert.ok(![...player, ...dealer].includes(undefined!))
  }
})

test('every line of the jester fits his speech bubble', () => {
  for (const line of Object.values(LINES).flat()) {
    const rows = line.split('/')
    assert.ok(rows.length <= 3 && rows.every((row) => row.length <= 11), line)
  }
})
