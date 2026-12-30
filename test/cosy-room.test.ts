import assert from 'node:assert/strict'
import { test } from 'node:test'
import { floor_to, next_mood, tenths } from '../src/games/cosy-room/mood.ts'

test('numbers below zero', () => {
  for (const [v, down] of [[-1, -5], [-5, -5], [224, 220]]) assert.equal(floor_to(v, 5), down)
  assert.deepEqual([-4, 0, 224, 1300].map(tenths), ['-0.4', '0.0', '22.4', '130.0'])
})

test('noise around a limit does not change the mood, a real change does', () => {
  assert.equal(next_mood('comfy', 261, 450), 'comfy')
  assert.equal(next_mood('hot', 259, 450), 'hot')
  assert.equal(next_mood('comfy', 270, 450), 'hot')
  assert.equal(next_mood('cold', 220, 450), 'comfy')
  assert.equal(next_mood('lost', 220, 700), 'humid')
  assert.equal(next_mood('comfy', 220, 200), 'dry')
})
