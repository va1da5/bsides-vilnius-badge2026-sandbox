import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { rnd } from '../src/rnd.ts'
import {
  CELL, COLS, RING_GAP, RING_R, ROWS, X0, Y0, ball, ball_to_start, generate, ghosts, goal, holes, hwall, is_wall, machines, roll, turn_of, vwall,
} from '../src/games/tilt-maze/sim.ts'

test('levels 1 to 200 are the same mazes as in the firmware', () => {
  // The hash was taken when all 200 matched the output of maze.c. Its automatic player can finish levels 1 to 100:
  // if you change the generator on purpose, that proof is gone until the firmware's `make check` passes with the same change.
  const all = createHash('sha256')
  for (let level = 1; level <= 200; level++) {
    generate(level)
    all.update(JSON.stringify([goal, vwall, hwall, holes, machines.map((m) => [m.kind, m.x, m.y, Math.sign(m.speed)]), ghosts.map((g) => g.track)]))
  }
  assert.equal(all.digest('hex'), 'bdd18c1884496cecbfa66cd644f36e838ed9fb45bac7a473e9d29c30904efc1e')
})

test('shaking never pushes the ball through a wall or a ring, or out of the maze', () => {
  for (let level = 1; level <= 12; level++) {
    generate(level)
    holes.length = ghosts.length = 0
    ball_to_start()
    let tx = 0, ty = 0, inside = 0
    for (let i = 0; i < 20000; i++) {
      if (i % 25 === 0) { tx = (rnd(400) - 200) / 100; ty = (rnd(400) - 200) / 100 }
      if (i % 1000 === 0 && machines.length) { // visit the machines too
        const m = machines[(i / 1000) % machines.length]
        Object.assign(ball, { x: m.x + 14, y: m.y + 1, vx: 0, vy: 0 })
      }
      if (roll(tx, ty, i % 7 ? 0.02 : 0.05) !== 'rolling') ball_to_start()
      const at = `level ${level}, step ${i}, ball at ${ball.x},${ball.y}`
      assert.ok(ball.x >= X0 + 8 && ball.x <= X0 + COLS * CELL - 8 && ball.y >= Y0 + 8 && ball.y <= Y0 + ROWS * CELL - 8, at)
      assert.ok(!is_wall(Math.trunc(ball.x), Math.trunc(ball.y)), at)
      for (const m of machines) {
        if (m.kind !== 'ring') continue
        const dx = ball.x - m.x, dy = ball.y - m.y, d = Math.hypot(dx, dy)
        if (d < 20) inside++
        if (Math.abs(turn_of(Math.atan2(dy, dx) - m.angle)) > RING_GAP + 0.05) assert.ok(Math.abs(d - RING_R) > 5, at)
      }
    }
    if (machines.length === 2) assert.ok(inside > 100)
  }
})

test('holes, ghosts and the goal end the roll; a flat badge leaves the ball alone', () => {
  generate(2)
  ball_to_start()
  const { x, y } = ball
  assert.equal(roll(0, 0, 0.02), 'rolling')
  assert.deepEqual([ball.x, ball.y], [x, y])
  for (const [place, result] of [[holes[0], 'fell'], [goal, 'won']] as const) {
    Object.assign(ball, { x: place.x, y: place.y, vx: 0, vy: 0 })
    assert.equal(roll(0, 0, 0.001), result)
  }
  Object.assign(ball, { x: ghosts[0].x, y: ghosts[0].y, vx: 0, vy: 0 })
  assert.equal(roll(0, 0, 0.001), 'broken')
})
