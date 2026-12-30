// Blackjack rules without any drawing. A card is 0 to 51: rank = card % 13 (0 = ace, 12 = king), suit = card / 13.
export const MIN_BET = 10 // bets are multiples of this, which keeps 3:2 whole
export const MAX_BET = 200
export const START_CHIPS = 100
export const RESHUFFLE_BELOW = 20 // more than one round can ever use

/** rnd(n) returns 0 to n - 1. */
export function new_deck(rnd: (n: number) => number): number[] {
  const deck = Array.from({ length: 52 }, (_, i) => i)
  for (let i = 51; i > 0; i--) {
    const j = rnd(i + 1)
    const swap = deck[i]
    deck[i] = deck[j]
    deck[j] = swap
  }
  return deck
}

/** Best total; one ace counts 11 when that does not bust. */
export function hand_total(cards: number[]): number {
  let total = 0
  let ace = false
  for (const card of cards) {
    const rank = card % 13
    total += Math.min(rank + 1, 10)
    if (rank === 0) ace = true
  }
  return ace && total <= 11 ? total + 10 : total
}

export const is_blackjack = (cards: number[]) => cards.length === 2 && hand_total(cards) === 21

/** The dealer stands on every 17. */
export const dealer_draws = (cards: number[]) => hand_total(cards) < 17

/** Chips handed back at the end, stake included: 0 = lost, bet = tie. */
export function payout(bet: number, player: number[], dealer: number[]): number {
  const p = hand_total(player), d = hand_total(dealer)
  if (p > 21) return 0
  if (is_blackjack(player) !== is_blackjack(dealer)) return is_blackjack(player) ? (bet * 5) / 2 : 0
  if (d > 21 || p > d) return bet * 2
  return p === d ? bet : 0
}

/** Largest allowed bet, a multiple of MIN_BET; 0 when broke. */
export const max_bet = (chips: number) => Math.min(MAX_BET, chips - (chips % MIN_BET))
