import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { test } from 'node:test'
import { battery_bars, battery_update, cards } from '../src/menu.ts'

test('battery bars; noise is ignored, a failed reading is not', () => {
  assert.deepEqual([3400, 3600, 3750, 3850, 4150].map(battery_bars), [0, 1, 2, 3, 4])
  const read = (mv: number) => battery_update({ mv, charging: false })
  assert.deepEqual([3400, 3425, 3440, 0].map(read), [3400, 3400, 3440, 0])
})

test('every card belongs to a game and its text fits', () => {
  const dirs = readdirSync(new URL('../src/games', import.meta.url))
  for (const [name, { about }] of Object.entries(cards)) assert.ok(dirs.includes(name) && about.length <= 24, name)
})
