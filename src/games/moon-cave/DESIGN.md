# Moon Cave: design and porting guide

For whoever writes the C version for the BSides Vilnius 2026 badge. The TypeScript in this directory is the playable reference.
Where this file and the code disagree, the code wins.

- **Status:** playable in the browser simulator. Feel has not been approved by the user yet. Nothing has been ported or run on the badge.
- **Firmware:** `/media/vaidas/storage/development/c/bsides-vilnius-badge2026/`, game code in `gamebox/`. Read its `CLAUDE.md` first.
- **Try the reference:** `pnpm dev`, then open `#moon-cave`. Tests: `pnpm test`.

| File | Contents | Port |
|---|---|---|
| `sim.ts` | Cave generator, physics, creatures, bosses, score. No imports, no drawing | Direct |
| `index.ts` | Drawing, LEDs, title, results, main loop | Drop `async`/`await` |
| `test/moon-cave.test.ts` | Autopilot that flies the real physics | Port it to `make check` |

## The game

A small lander sinks into an endless, random moon cave. It has two thrusters and no weapons. Collect artifacts, bank them on pads,
get as deep as possible. One life with 3 hull points; the score is all that counts. The best score is saved. Inspired by Loona Landa (Playdate).

### From the user's brief

Two buttons for two 45 degree thrusters, gravity, simulated rotation and acceleration; score instead of levels; a new random cave
each time; artifacts give points; moving obstacles, enemies and aliens deeper down; occasional bosses although the ship is unarmed.

### Added ideas

- **Cargo has mass.** Each artifact makes the ship heavier (fly it differently) and raises the bank bonus with its square. Greed is the main decision.
- **Fuel and landing pads** give a reason to land, the hardest manoeuvre.
- **The flame pushes** jellies, shots and missiles away. It is physics, not a weapon: it harms nothing.
- **Bosses are beaten by flying:** one by luring its own missiles into it, the other by outrunning it.

### Buttons

| Button | Action |
|---|---|
| UP | Fires the **left** thruster: the ship goes up and to the **right**, and leans right |
| RIGHT | Fires the right thruster: up and to the left |
| Both | Straight up |
| MENU | In flight held: a bar fills while the game stands still. Let go in the first half (0.5 s): it goes on; in the second: paused until any arrow; at the end (1 s): leaves, after saving a new record (`play_frame()`, `play_ms()`). On the title and the result a click leaves |

UP and RIGHT are the outermost buttons beside MENU, one per thumb. The user asked for this: LEFT and RIGHT are neighbours on the badge and too close.
LEFT also fires the left thruster, only because the left and right arrows are handier on a keyboard; the port can drop it.
DOWN and tilt are unused. On the title and results the thruster buttons start.

## Physics

Fixed step of 10 ms; the main loop runs as many steps as real time needs (at most 100 ms per frame). Pixels, seconds, radians, y down, positive angle = clockwise.

- Each thruster: force 102 along the axis opposite to its flame, applied at its nozzle, `(+-9, 6)` from the centre and turned with the ship.
  Acceleration = force / mass. Mass = 1 + 0.04 per artifact.
- Torque = lever x force, divided by 42 * mass. The nozzles are further out than down, so the left thruster turns the ship to the right.
- Gravity 60. Both thrusters give 144 upwards on an empty ship (2.4 g), 80 with a full hold (1.33 g).
- `GYRO` (10.5 * sin angle) pulls the ship upright, `SPIN_DRAG` 4.5 damps the swing, `DRAG` 0.25 the speed. Holding one thruster settles at a lean of
  about 29 degrees, where it no longer carries the ship: it slides sideways and sinks. Hovering means tapping both.
- Fuel: 3.5 per second and thruster of 100. Hovering an empty ship lasts about 34 s.
- Collision: the ship is a disc of radius 9. 16 rim points are tested; the sum of the solid ones gives the surface normal, the ship is pushed out by
  0.5 px at most 12 times. Slower than 25 px/s it comes to rest, faster it bounces (35%) and starts to spin. **More than 75 px/s into rock costs one hull.**
- After a hit nothing hurts for 1.5 s and the ship blinks.
- `HOLD` 20 limits cargo. Without it the ship could not lift off with 35 artifacts and was trapped (found by the autopilot).
  Artifacts beyond 20 still score.

All feel constants are at the top of `sim.ts`.

## Cave

For each pixel row: open span `L..R` and one rock island `A..B` in it, in a ring buffer of 1024 rows (8 KB as `int16_t`). `solid(x, y)` is the only collision
query. Rows that fell out of the buffer count as solid, so the player can climb back about 500 px at most.

Built in chunks of 160 rows, at least 480 rows ahead. `difficulty = min(1, chunk / 80)`; 10 px = 1 m.

1. Walls: a middle and a half width (75 to 130, deeper 75 to 100) every 80 rows, joined smoothly, plus roughness of +-7 px every 10 rows.
2. Every 4th chunk (3, 7, 11...) has a **pad** on a ledge and no enemies. Others get a ledge (60%) or perhaps an island. Ledges alternate sides and leave a gap of 92 px,
   shrinking to 64. Both ways round an island are at least 50 px wide.
3. Loot, then enemies. Nothing is placed where it would touch rock.

A segment is 24 chunks (384 m). The boss is in chunk 16, right after the pad in chunk 15.

| Thing | From | Behaviour |
|---|---|---|
| Shard 25, idol 100, relic 250 | start, start, 96 m | shards in a trail down the middle, idols on ledges, relics under a ledge's roof |
| Fuel can | every 4th chunk | +35 |
| Stalactite | 48 m | hangs under a ledge; when the ship is below it shakes for 0.5 s, then falls |
| Floating rock | 96 m | drifts between the walls, 30 to 65 px/s |
| Jelly | 144 m | swims slowly towards a ship within 150 px |
| Laser gate | 208 m | beam from wall to wall, 40% of the chunks without a pad or boss. Open 1.6 s, flickers 0.5 s (still harmless), burns 1 s. Wall lamps: green, orange, red. Each gate starts at a random point of its rhythm; the flame and creatures do not affect it |
| Spitter | 272 m | sits on a wall, swells for 0.8 s, then shoots a straight, slow shot every 2.4 s |

### Bosses

**Sentinel** (260 m, then every second segment). A closed room of 296x200 that fits the screen; the camera rests. The gate shuts behind the ship. The eye drifts
and every 3 s launches a missile **upwards** (at most 2 alive). It turns towards the ship by 1.7 rad/s at 78 px/s, so its smallest circle is wider than the eye: keep the eye
between you and the missile. 3 hits destroy it, one more every second time, at most 5. A missile can hit the eye only after leaving it (then it turns red), and lives 8 s.
Below 40 fuel a can appears, so the fight cannot run dry. Missiles launched straight at the ship made it unbeatable. Reward: 500 x bosses beaten, 3 relics, open gates.

**Worm** (644 m, then every second segment). Fills the cave from above and chases the ship for 1100 px at 40 px/s, 4 faster per segment, at most 60. Never more than 170 px behind.
A bite costs one hull and holds it up for 100 px. No ledges, jellies or pads there. It gets stuck at the next pad chunk. The camera shows more of what is above.
Measured with the autopilot: descending at 45 px/s it bites twice in 8 chases, at 35 px/s 2.5 times per chase.

### Score

1 per metre, artifact values, `5 * n * n` for banking n artifacts (20 = 2000), 500 x number of the boss.
A pad refuels in about 2 s; its first use repairs one hull. Used pads turn grey but still refuel and bank.

The game ends without hull ("cause" is shown), or after 2 s without fuel and movement.

## Screen

Order: cave, pads, worm, eye, things, particles, ship, score texts, message, HUD (top 18 px: score, hull, fuel, `*cargo`, depth).
The ship is at y 95 (145 in the worm chase) because what is below matters; the camera eases by 12% per frame.
Four colour schemes change every 192 m.

**Texture** was added because the user found flat colours bleak. A textured tile is sent again whenever it scrolls, so the detail sits where it is cheap:

| Layer | How | Why cheap |
|---|---|---|
| Rock edge | `shade_edge()`: a lighter band 2 to 7 px wide with a frayed 4 px border | those tiles change anyway |
| Solid rock | `draw_marks()`: a crack, pebble or glint in 3 of 4 cells of 32x32 px, none near an edge | about one tile or two each |
| Far cave wall | two smooth outlines from `wave()`, a slightly lighter colour, scrolling at a quarter of the speed in steps of 2 px | only its outline changes |

Everything comes from `hash()` of the world position, so nothing is stored. Only looks: `solid()` knows nothing about it.

LCD transfer per frame, measured on a PC (average / worst 5%): cave 13 / 23 ms, worm 15 / 26 ms, sentinel 4 / 5 ms. That is 46 to 50 fps.
Without texture it was 9 / 16 ms. If the badge is too slow, drop the far wall first. Texture over the whole rock would approach the 61 ms of a full screen.

LEDs: the lowest three on each side burn orange with that side's thruster; otherwise a dimmer fuel gauge (red below 25), purple during bosses, green on a pad, red flash when hit.
Levels reach 140 of 255 because the user found the first ones (up to 40) too hard to see **in the simulator**. The real LEDs are much brighter:
 notes that 24 already looks well lit there, so check the levels on the badge and probably lower them.

## Porting to C

1. Register the game as the firmware's `CLAUDE.md` describes, and add one save number (`save_load('moon-cave')`) with its own `magic`, before `SAVE_COUNT`.
2. `float` everywhere, `f` on constants, `sinf`, `cosf`, `sqrtf`, `atan2f`. The clock stays an integer. Use a table for the 16 rim directions, see `fly()`.
3. `things`, `bits`, `pads` and `pops` are filtered lists here: use fixed arrays (80, 90, 16, 8) and swap the last entry into a gap. `live()` appends while the list is
   walked (shots, a boss's relics): those must survive the step, see `step()`. Losing them was a bug here once, and a test covers it.
4. The random generator is xorshift32, same as `maze.c`; seed it from `badge_ms() | 1`.
5. `y & (ROWS - 1)` needs `y >= 0`; `row()` handles rows above 0 itself.
6. **CPU time is not simulated and was never measured.** The whole `fb` is redrawn each frame at 64 MHz, with 2 or more physics steps. If too slow, merge the fills per row in
   `draw_cave()` first (texture added several per row, and `wave()` can be kept per row instead of recomputed), then draw discs with row fills instead of pixels.

## Checking the port

- One thruster for 0.4 s from the pad moves the ship up, sideways and leans it; the other mirrors it exactly; both give no sideways movement.
- 6 artifacts banked = 180 points, 1 hull becomes 2, fuel 100.
- 120 px/s into the ground costs one hull. An empty tank ends with `OUT OF FUEL`.
- The autopilot must reach 750 m, past both kinds of boss, in 30 caves. It ignores creatures (hull is refilled), so it proves the caves and bosses, **not** that the difficulty is right.
