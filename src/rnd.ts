// The firmware's rnd() (maze.c): the same seed gives the same mazes and worlds as on the badge.
let rng = 1

export function seed(value: number) {
  rng = value >>> 0 || 1 // 0 would stay 0 forever
}

/** xorshift32, 0 to n - 1. */
export function rnd(n: number) {
  rng ^= rng << 13
  rng ^= rng >>> 17
  rng ^= rng << 5
  return (rng >>> 0) % n
}
