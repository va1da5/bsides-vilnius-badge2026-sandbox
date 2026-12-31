import assert from 'node:assert/strict'
import { test } from 'node:test'
import { camera_height, draw_hud, draw_scene, paint_sky } from '../src/games/hover-havoc/draw.ts'
import {
  TRACKS, WALL, CAR, in_tunnel, tunnel, BOOST_TIME, CHAIN, VEHICLES, select_vehicle, COMET, MINE, NITRO, NONE, PICKUP_X, PULSE, SHIELD, danger, pickups, FINISH, FULL, LIMIT, LINE, PRIZE, ROAD, SEG, START, STEP, coin_up, coin_x, combo, curve, g, ground, map_at, new_game, position, launch, medal, medals, CUP, cup_heat, select_track, steering, step,
} from '../src/games/hover-havoc/sim.ts'
import { lcd_flush } from '../src/lcd.ts'

const ALL = TRACKS.map((_, i) => i)

/** Drives to the finish, returns how often the car took off by itself. */
function drive(tilt: () => number, every_step = () => {}, rivals = false) {
  new_game()
  if (!rivals) g.rivals.length = 0
  let takeoffs = 0
  for (let i = 0; !g.finished; i++) {
    assert.ok(i < 600 / STEP, 'reaches the finish')
    const air = g.air
    step(tilt(), false, false)
    if (g.air && !air) takeoffs++
    assert.ok(Math.abs(g.x) <= LIMIT && g.y >= ground(g.z) - 1e-9)
    every_step()
  }
  return takeoffs
}
/** Looks two segments ahead and steers against the push of the bend; full steering is a tilt of 0.28 g (16 degrees). */
const pilot = () => Math.max(-0.28, Math.min(0.28, curve[Math.floor(g.z / SEG) + 2] * g.speed * 0.35 - g.x * 0.08))
/** The same, but passes rivals on the free side. */
const racer = () => {
  const near = g.rivals.filter((r) => r.z - g.z > -3 && r.z - g.z < 25 && Math.abs(r.x) < 3).sort((a, b) => a.z - b.z)[0]
  const aim = near ? (near.x > 0 ? near.x - 2.7 : near.x + 2.7) : 0
  return Math.max(-0.28, Math.min(0.28, curve[Math.floor(g.z / SEG) + 2] * g.speed * 0.35 - (g.x - aim) * 0.08))
}

test('level is straight ahead, tilt works both ways', () => {
  assert.equal(Math.abs(steering(0.02)), 0)
  assert.equal(steering(0.5), 1)
  assert.equal(steering(-0.2), -steering(0.2))
})

test('a gentle tilt keeps the car on the road all the way, and the crests throw it', () => {
  let grass = 0, highest = 0
  const takeoffs = drive(pilot, () => { if (g.grass) grass++; highest = Math.max(highest, g.y - ground(g.z)) })
  assert.equal(grass, 0)
  assert.ok(highest > 0.8 && highest < 2.2, `a hop, not a flight: ${highest} m`)
  assert.ok(g.finished > 45 && g.finished < 65, `${g.finished} s`)
  assert.ok(takeoffs >= 6 && takeoffs <= 14, `${takeoffs} takeoffs`)
})

test('nobody gets stuck, but the grass costs time', () => {
  drive(pilot)
  const good = g.finished
  for (const tilt of [0, -1, 1]) {
    drive(() => tilt)
    assert.ok(g.finished > good + 5, `tilt ${tilt}: ${g.finished} s`)
  }
})

test('leaving the road costs most of the speed at once, and coming back is quick', () => {
  new_game()
  for (let i = 0; i < 300; i++) step(0, false, false)
  const fast = g.speed
  g.rivals.length = 0
  g.x = ROAD + 1
  for (let i = 0; i < 50; i++) step(0, false, false)
  assert.ok(g.speed < fast / 3, `${fast} to ${g.speed}`)
  let steps = 0
  for (; g.x > ROAD - 1; steps++) step(-0.3, false, false)
  assert.ok(steps < 60, `${steps} steps`)
})

test('jump: once per press, also when pressed just before landing', () => {
  new_game()
  g.rivals.length = 0
  for (let i = 0; i < 100; i++) step(0, false, false)
  step(0, true, false)
  assert.ok(g.air)
  while (g.vy > 0) step(0, false, false)
  assert.ok(g.y - ground(g.z) > 1)
  while (g.y - ground(g.z) > 0.3) step(0, false, false)
  step(0, true, false)
  for (let i = 0; i < 20; i++) step(0, false, false)
  assert.ok(g.air && g.vy > 0, 'jumped again')
})

test('nitro: earned with a full meter, once, faster', () => {
  new_game()
  g.rivals.length = 0
  for (let i = 0; i < 400; i++) step(pilot(), false, true)
  assert.ok(g.boost === 0 && g.speed <= 60, 'not charged')
  g.charge = FULL
  step(pilot(), false, false)
  assert.ok(g.power === NITRO)
  step(pilot(), false, true)
  assert.ok(g.boost === BOOST_TIME && g.charge === 0 && g.power === NONE)
  for (let i = 0; i < 100; i++) step(pilot(), false, true)
  assert.ok(g.speed > 75)
  for (let i = 0; i < 400; i++) step(pilot(), false, false)
  assert.ok(g.boost === 0 && g.speed <= 60)
})

for (const which of ALL) test(`boosting whenever possible never costs the road, track ${which}`, () => {
  select_track(which)
  new_game()
  g.rivals.length = 0
  let grass = 0, highest = 0
  while (!g.finished) {
    g.power = NITRO // far more often than in a real race
    step(pilot(), false, g.boost === 0)
    if (g.grass) grass++
    highest = Math.max(highest, g.y - ground(g.z))
  }
  assert.ok(grass === 0 && highest < 2.2, `${grass} steps on grass, ${highest} m high`)
  select_track(0)
})

test('no jump leaves the frame, wherever on the track it starts', () => {
  let highest = 0
  for (let from = 0; from < 26; from += 0.25) {
    drive(pilot, () => {
      if (g.time > from) step(pilot(), true, false) // hops all the time from here on
      highest = Math.max(highest, g.y - ground(g.z))
      const y = 95 - ((g.y + 1.4 - camera_height()) * 220) / 7 // tip of the fins, see draw.ts
      assert.ok(y > 20, `${y} at segment ${g.z / SEG}`) // below the progress bar
    })
  }
  assert.ok(highest > 4, `the test did jump off a slope: ${highest} m`)
})

/** Drives alone for a while, with one rival put next to it and no attacks. */
function duel(place: number, x = 0) {
  select_track(0)
  new_game()
  for (let i = 0; i < 300; i++) step(pilot(), false, false)
  g.rivals.splice(1)
  Object.assign(g.rivals[0], { z: g.z + place, x: g.x + x, speed: 58, vx: 0, aim: g.x + x, dodge: 9, stun: 0 })
  Object.assign(g, { attack_at: 999, duel_at: 999, power: NONE, shots: [], score: 0, charge: 0 })
  return g.rivals[0]
}
const run = (seconds: number, jump_when = () => false) => { for (let i = 0; i < seconds * 100; i++) step(pilot(), jump_when(), false) }

test('power-ups: two different ones side by side, a new one replaces the held one', () => {
  for (const which of ALL) {
    select_track(which)
    const rows = curve.map((_, i) => i).filter((i) => pickups[i * 2])
    assert.ok(rows.length >= 8, `${rows.length} rows`)
    for (const i of rows) assert.ok(pickups[i * 2] !== pickups[i * 2 + 1] && pickups[i * 2 + 1] > 0 && coin_x[i] !== coin_x[i])
    assert.equal(new Set(rows.flatMap((i) => [pickups[i * 2], pickups[i * 2 + 1]])).size, 5, 'all kinds')
  }
  select_track(0)
  const row = curve.findIndex((_, i) => pickups[i * 2] > 0)
  new_game()
  g.rivals.length = 0
  Object.assign(g, { z: row * SEG - 0.3, y: ground(row * SEG), x: PICKUP_X, speed: 50, power: SHIELD })
  step(0, false, false)
  assert.equal(g.power, pickups[row * 2 + 1])
})

test('comet, mine and pulse hit rivals and pay', () => {
  let r = duel(40, 2)
  g.power = COMET
  step(pilot(), false, true)
  run(1.5)
  assert.ok(g.score >= 150 && g.shots.length === 0, 'comet')

  r = duel(-20)
  g.power = MINE
  step(pilot(), false, true)
  for (let i = 0; i < 100 && r.stun === 0; i++) { r.x = g.shots[0]?.x ?? r.x; step(pilot(), false, false) }
  assert.ok(r.stun > 0 && g.score >= 150, 'mine')

  r = duel(10, 2)
  g.power = PULSE
  step(pilot(), false, true)
  assert.ok(r.stun > 0 && g.score >= 150, 'pulse')
})

test('attacks: a comet hits, unless jumped over, shielded or destroyed', () => {
  const attack = (what: { power?: number; jump?: boolean }) => {
    duel(-300)
    g.chain = CHAIN * 2
    g.shots.push({ kind: COMET, z: g.z - 30, x: g.x, owner: 0, target: -1, age: 0, from_z: 0, from_x: 0 })
    assert.ok(danger() > 1, 'time to react')
    if (what.power) { g.power = what.power; step(pilot(), false, true) }
    run(2, () => !!what.jump && danger() < 0.25)
    assert.equal(g.shots.length, 0)
    return g.time - g.hit_at < 3
  }
  assert.ok(attack({}))
  assert.equal(combo(), 2, 'costs one level')
  assert.ok(!attack({ jump: true }), 'jump')
  assert.ok(!attack({ power: SHIELD }), 'shield')
  assert.ok(!attack({ power: PULSE }), 'pulse')
})

for (const which of ALL) test(`rivals attack fairly, track ${which}`, () => {
  select_track(which)
  const hits: number[] = []
  let attacks = 0, before = 0
  drive(racer, () => {
    const now = g.shots.filter((s) => s.target === -1).length
    assert.ok(now <= 1 && g.shots.length <= 8, 'one at a time')
    if (now > before) attacks++
    before = now
    if (g.hit_at === g.time) hits.push(g.time)
  }, true)
  assert.ok(attacks >= g.finished / 20 && attacks <= g.finished / 7, `${attacks} attacks`)
  assert.ok(hits.every((t, i) => i === 0 || t - hits[i - 1] > 5), `hit at ${hits}`)
  select_track(0)
})

test('coins pay the combo, high ones need a jump, a bump ends the combo', () => {
  select_track(0)
  const at = coin_x.findIndex((x, i) => x === x && coin_up[i] === 0), high = coin_up.findIndex((up) => up > 0)
  const pass = (segment: number, up: number) => {
    new_game()
    g.rivals.length = 0
    Object.assign(g, { z: segment * SEG - 0.3, x: coin_x[segment], speed: 50, chain: CHAIN, y: ground(segment * SEG) + up, air: up > 0 })
    step(0, false, false)
    return g.score
  }
  assert.equal(pass(at, 0), 20)
  assert.equal(pass(high, 0), 0)
  assert.equal(pass(high, 1.5), 20)

  new_game()
  for (let i = 0; i < 400; i++) step(0, false, false)
  g.chain = CHAIN * 2
  assert.equal(combo(), 3)
  const r = g.rivals[0]
  Object.assign(r, { z: g.z + 3, x: g.x, speed: 20, dodge: 9, aim: g.x })
  for (let i = 0; i < 30; i++) step(0, false, false)
  assert.equal(combo(), 1)
  assert.ok(r.z > g.z, 'nobody drives through a rival')
})

test('overtaking pays once, not for hanging around', () => {
  new_game()
  for (let i = 0; i < 400; i++) step(0, false, false)
  const r = g.rivals[0]
  g.rivals.splice(1)
  Object.assign(r, { z: g.z + 6, x: 3, aim: 3, dodge: 9, speed: 30, lead: 6 })
  g.x = -2
  const before = g.score
  for (let i = 0; i < 60; i++) step(0, false, false)
  assert.ok(g.score >= before + 100 && g.news.startsWith('OVERTAKE'), g.news)
  const paid = g.score, coins = g.coins
  for (let i = 0; i < 3; i++) { // side by side, a little ahead and behind
    r.z = g.z + 5
    step(0, false, false)
    r.z = g.z - 5
    step(0, false, false)
  }
  assert.ok(g.score - paid <= (g.coins - coins) * 50, `${paid} to ${g.score}`)
})

for (const which of ALL) test(`rivals leave room to overtake, track ${which}`, () => {
  select_track(which)
  let behind = 0, blocked = 0
  drive(racer, () => {
    const xs = g.rivals.filter((r) => r.z - g.z > 2 && r.z - g.z < 25).map((r) => r.x).sort((a, b) => a - b)
    if (!xs.length) return
    behind++
    let from = -ROAD + 1, room = 0
    for (const x of [...xs, 99]) {
      room = Math.max(room, Math.min(ROAD - 1, x - 1.7) - from)
      from = Math.max(from, x + 1.7)
    }
    if (room < 1.2) blocked++
  }, true)
  assert.ok(behind > 500 && blocked / behind < 0.12, `${blocked} of ${behind} steps blocked`)
  select_track(0)
})

for (const which of ALL) test(`a race stays a race, track ${which}`, () => {
  select_track(which)
  const positions = new Set<number>()
  drive(racer, () => {
    positions.add(position())
    for (const r of g.rivals) assert.ok(Math.abs(r.x) <= ROAD && Math.abs(r.z - g.z) < 500)
  }, true)
  assert.ok(positions.size >= 4, `positions held: ${[...positions]}`)
  assert.ok(g.place >= 1 && g.place <= 3 && g.score > PRIZE[g.place - 1] + 300, `place ${g.place}, ${g.score} points`)
  select_track(0)
})

test('no track takes longer than 90 s, except Nebula Ring, which the user knows as long', () => {
  select_vehicle(0) // the slowest
  for (const which of ALL) if (which !== 1) {
    select_track(which)
    drive(pilot)
    assert.ok(g.finished < 90, `${TRACKS[which].name}: ${g.finished} s`)
  }
  select_vehicle(1)
  select_track(0)
})

test('Neon Harbour: walls hold the car at a price, the tunnel has a ceiling', () => {
  select_track(4)
  for (const tilt of [-1, 1]) {
    let scraped = 0
    drive(() => tilt, () => {
      assert.ok(Math.abs(g.x) <= WALL - CAR + 1e-9 && !g.grass)
      if (g.scraped_at === g.time) scraped++
    })
    assert.ok(scraped > 500 && g.finished > 90 && g.finished < 160, `${g.finished} s along the wall`)
  }
  let low = 0
  new_game()
  g.rivals.length = 0
  while (!g.finished) {
    step(pilot(), true, false) // hops all the way
    const inside = in_tunnel(Math.floor(g.z / SEG))
    if (inside) low = Math.max(low, g.y - ground(g.z))
    if (inside) assert.ok(camera_height() - ground(g.z) < 5.2, 'the camera stays below the ceiling')
  }
  assert.ok(tunnel[1] - tunnel[0] > 50 && low > 1.5 && low <= 2.6, `${low} m`)
  select_track(0)
})

test('Nebula Ring: length, corners in order, a closed lap', () => {
  select_track(1)
  assert.ok(Math.abs((FINISH - LINE) * SEG - 7057) < 15, `${(FINISH - LINE) * SEG} m`)
  const [x1, y1] = map_at(0), [x2, y2] = map_at(1)
  assert.ok(Math.hypot(x2 - x1, y2 - y1) < 1)
  assert.ok(Math.abs(height_step()) < 0.5 && curve[LINE + 3] === curve[FINISH + 3])
  // Which way each corner goes, as on the outline
  for (const [metres, way] of [[468, 1], [672, -1], [1038, 1], [1212, -1], [1356, -1], [2274, -1], [2532, 1], [2922, 1], [3612, 1], [4284, -1], [4968, -1], [5922, 1], [6576, -1], [6720, 1]]) {
    const at = LINE + Math.round(metres / SEG), turn = curve.slice(at, at + 25).reduce((sum, bend) => sum + bend, 0)
    assert.equal(Math.sign(turn), way, `${metres} m`)
  }
})
const height_step = () => ground(FINISH * SEG + 1) - ground(LINE * SEG + 1)

test('rocket start: a press close to GO, once; too soon chokes, much too soon does not count', () => {
  const after = (press: number, later = -1) => { // seconds before GO; metres after 1.5 s
    new_game()
    g.rivals.length = 0
    if (press > 0) launch(press)
    for (let i = 0; i < 150; i++) step(0, false, i === later)
    return g.z - START * SEG
  }
  const plain = after(0)
  assert.ok(after(0.2) > plain + 15 && g.score === 100)
  assert.ok(after(0, 20) > plain + 15 && g.score === 100, 'also shortly after GO')
  assert.ok(after(0.5) < plain - 5 && g.score === 0)
  assert.ok(after(0.5, 5) < plain - 5, 'no second try')
  assert.equal(after(1.5), plain)
  assert.ok(after(1.5, 5) > plain + 15, 'an early press leaves the chance')
  assert.equal(after(0, 60), plain)
})

test('medals rise, Grand Prix visits every track once and speeds the rivals up', () => {
  for (const which of ALL) {
    select_track(which)
    const [bronze, silver, gold] = medals()
    assert.deepEqual([0, bronze - 1, bronze, silver, gold].map(medal), [0, 0, 1, 2, 3])
  }
  select_track(0)
  assert.deepEqual([...CUP].sort(), ALL)
  const reach = (round: number) => {
    new_game(cup_heat(round))
    for (let i = 0; i < 1000; i++) step(0, false, false)
    return Math.max(...g.rivals.map((r) => r.z))
  }
  assert.ok(reach(5) > reach(0))
})

for (const which of ALL) test(`the throttle holds the car on the road for somebody who reacts late, track ${which}`, () => {
  select_track(which)
  for (let person = 0; person < 4; person++) {
    const seen: [number, number, number][] = []
    let grass = 0, slowest = 60
    drive(() => {
      seen.push([curve[Math.floor(g.z / SEG) + 2], g.x, g.speed])
      const [bend, x, speed] = seen[Math.max(0, seen.length - 26)] // a quarter of a second ago
      const misjudged = 1 + 0.35 * Math.sin(g.time * 1.7 + person * 2)
      return Math.max(-0.28, Math.min(0.28, bend * speed * 0.33 * misjudged - x * 0.04))
    }, () => {
      if (g.grass) grass++
      if (g.time > 5) slowest = Math.min(slowest, g.speed)
    })
    assert.equal(grass, 0)
    assert.ok(slowest > 30, `keeps going: ${slowest} m/s`)
  }
  select_track(0)
})

for (const which of ALL) test(`the picture stays cheap enough to send, track ${which}`, () => {
  select_track(which)
  paint_sky()
  let sum = 0, frames = 0, steps = 0
  drive(racer, () => {
    if (steps++ % 4) return
    draw_scene(g.time)
    draw_hud()
    const ms = lcd_flush()
    if (frames++) sum += ms // the first one is a full screen
  }, true)
  assert.ok(FINISH > 0 && sum / frames < 36, `${sum / frames} ms per frame`)
  select_track(0)
})

for (const which of ALL) test(`finishing with a boost rolls out within the track, track ${which}`, () => {
  select_track(which)
  new_game()
  Object.assign(g, { z: (FINISH - 30) * SEG, y: ground((FINISH - 30) * SEG), speed: 60, power: NITRO })
  while (!g.finished || g.speed > 0) {
    step(pilot(), false, true)
    draw_scene(g.time)
    draw_hud()
  }
  assert.ok(g.z / SEG > FINISH + 20 && Number.isFinite(g.x + g.y))
  select_track(0)
})

for (const which of ALL) test(`vehicles: harder is faster and asks more of the driver, track ${which}`, () => {
  select_track(which)
  const times: number[] = [], off: number[] = []
  VEHICLES.forEach((v, n) => {
    select_vehicle(n)
    let grass = 0, highest = 0
    drive(pilot, () => { if (g.grass) grass++; highest = Math.max(highest, g.y - ground(g.z)) })
    assert.ok(grass === 0 && highest < 2.4, `${v.name}: ${grass} steps on grass, ${highest} m high`)
    times.push(g.finished)
    // nitro all the way, also over the finish
    new_game()
    g.rivals.length = 0
    while (!g.finished || g.speed > 0) {
      g.power = NITRO
      step(pilot(), false, g.boost === 0)
      if (g.finished) draw_scene(g.time)
    }
    assert.ok(Number.isFinite(g.x + g.y))
    // a late driver who misjudges bends
    const seen: [number, number, number][] = []
    let departures = 0, outside = false
    drive(() => {
      seen.push([curve[Math.floor(g.z / SEG) + 2], g.x, g.speed])
      const [bend, x, speed] = seen[Math.max(0, seen.length - 26)]
      return Math.max(-0.28, Math.min(0.28, bend * speed * 0.33 * (1 + 0.35 * Math.sin(g.time * 1.7)) - x * 0.04))
    }, () => { if (g.grass && !outside) departures++; outside = g.grass })
    off.push(departures)
  })
  select_vehicle(1)
  select_track(0)
  assert.ok(times[0] > times[1] && times[1] > times[2], `${times}`)
  assert.ok(off[0] === 0 && off[1] === 0 && off[2] <= 8, `left the road ${off}`)
})
