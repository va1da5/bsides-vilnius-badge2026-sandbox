import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tilt_from_motion } from '../src/tilt.ts'

test("a phone's motion sensor tilts the badge the same way, however the screen is turned", () => {
  const G = 9.81
  // A resting accelerometer points up, so a lowered right edge reads -x and a lowered bottom edge +y.
  for (const [name, x, y, angle, right, down] of [
    ['right edge down', -G, 0, 0, 1, 0], ['bottom edge down', 0, G, 0, 0, 1],
    // Turned left (90): the screen's right is the phone's bottom, its bottom the phone's left.
    ['right edge down, turned left', 0, G, 90, 1, 0], ['bottom edge down, turned left', G, 0, 90, 0, 1],
    ['right edge down, turned right', 0, -G, 270, 1, 0], ['bottom edge down, turned right', -G, 0, 270, 0, 1],
    ['right edge down, upside down', G, 0, 180, 1, 0],
  ] as const)
    for (const apple of [false, true]) {
      const t = tilt_from_motion(apple ? -x : x, apple ? -y : y, angle, apple)
      assert.ok(Math.abs(t.right - right) < 1e-9 && Math.abs(t.down - down) < 1e-9, `${name}: ${JSON.stringify(t)}`)
    }
})
