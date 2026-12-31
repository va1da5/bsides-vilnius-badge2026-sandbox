# Tilt Maze: design and porting guide

For whoever carries changes back to the BSides Vilnius 2026 badge. **The C version came first**: this directory is a port of `/media/vaidas/storage/development/c/bsides-vilnius-badge2026/gamebox/maze.c`.
Where this file and the code disagree, the code wins. Try it: `pnpm dev`, then open `#tilt-maze`.

- **Status:** same behaviour as `maze.c` of 2026-12-29. All 200 first mazes are identical and levels 1 to 8 are drawn pixel for pixel the same.

| File | Contents | In C |
|---|---|---|
| `sim.ts` | Generator, machines, ghosts, ball physics. No drawing | first half of `maze.c` |
| `index.ts` | Drawing, LEDs, level flow, saving | second half |
| `src/rnd.ts` | xorshift32 | `rnd()` in `maze.c` |

## The game

Tilt rolls a ball through a maze to the rainbow target. A hole or a ghost costs a ball ("LOST") and puts it back at the start. No lives, no time limit.
The level number seeds the generator, so a level is always the same maze.

| Level | New |
|---|---|
| 1 | holes: 4 + level / 2, at most 12 |
| 2 | a ghost |
| 3 | a rotating ring: slip in through the opening, avoid the pit, leave by another corner |
| 4 | a turnstile with one pit, two from level 8: ride it round |
| 5, 6 | one ghost and one machine |
| 7+ | two machines and two ghosts, three ghosts from 12 |

Ghosts (26 + level px/s) and machines (0.6 + 0.02 x level rad/s) stop getting faster at level 20.

| Button | Action |
|---|---|
| MENU | in a level held: a bar fills while the game stands still. Let go in the first half (0.5 s): it goes on; in the second: paused until any arrow; at the end (1 s): leaves (`play_frame()`, `play_ms()`); the reached level is already saved. A click leaves the start and `LEVEL CLEAR!` screens |
| any arrow, held for 1 s | the current angle becomes level ("ANGLE SET"), until the game is left |
| LEFT / RIGHT at the start | new game / go on. Starting over replaces the saved level only once level 1 is cleared |
| RIGHT after a level | next |

Decided by the user: flat is always level, with no automatic calibration to the holding angle. A mere tap must not re-level, because thumbs brush the buttons.

## Generator

8x6 cells of 36 px, walls 6 px. `carve()` runs depth-first, so there is exactly one route between two places; the goal is the farthest one.
A machine fills a chamber of 2x2 cells that counts as one place. A maze is thrown away unless the route passes every machine and leaves each by another corner than it entered.
Ghost tracks (3 to 6 cells) hug one side of the corridor (8 px off the middle) so the ball can pass. Dead ends get a hole in the middle, other cells one in a corner.
Nothing is placed in or right outside a machine, where the ball rolls out blind.

**The order of the `rnd()` calls is part of the design:** changing it changes every maze. A test compares a hash of 200 levels.
The proof that levels 1 to 100 can be finished is the automatic player in the firmware's `make check`, which was not ported.

## Physics

`ACCEL` 750 px/s² per g, `DRAG` 1.1 per second, `BOUNCE` 0.35, dead zone 0.025 g. Tilt is smoothed by half each frame. `roll()` splits a frame so that the ball moves at most
2 px per step and cannot jump a wall. Rings and arms push with the speed of their surface. The ball falls when its centre is within 7 px of a hole's centre.

## Screen

`bg` holds floor, walls and holes. `draw_scene()` restores what moved, then draws goal, ball, machines, ghosts: about 6 ms of LCD transfer per frame.

## Differences from the firmware

- `badge_tilt()` cannot fail here. The firmware then rolls nothing and shows `NO IMU` instead of the time.
- Saving cannot fail here. The firmware adds "(not saved)" to the next level's line and keeps the level in RAM.
- `double` instead of `float`: long rolls drift apart, the mazes do not.
