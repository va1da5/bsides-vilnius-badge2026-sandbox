# Bunny Run: design and porting guide

For whoever carries changes back to the BSides Vilnius 2026 badge. **The C version came first**: this directory is a port of `/media/vaidas/storage/development/c/bsides-vilnius-badge2026/gamebox/bunny.c`.
Where this file and the code disagree, the code wins. Try it: `pnpm dev`, then open `#bunny-run`.

- **Status:** same behaviour as `bunny.c` of 2026-12-29. The generator was compared over 40 worlds of 400 rows, the drawing with two of the firmware's test screenshots.

| File | Contents | In C |
|---|---|---|
| `sim.ts` | World generator, dangers, rules. No drawing | `bunny.c` up to "Drawing" |
| `index.ts` | Perspective drawing, LEDs, game over, saving | the rest |
| `test/bunny-run.test.ts` | Every rule, and proof that 40 worlds can be crossed | `test/test_bunny.c` |

## The game

Hop forward over an endless, random world. One point per new row, five per carrot. One life; the best score is saved.
UP, DOWN, LEFT, RIGHT hop (0.16 s, one press is remembered during a hop), The bunny may go back at most 6 rows. After the game RIGHT plays again and MENU leaves.
During the game MENU is held: a bar fills while the game stands still. Let go in the first half (0.5 s): it goes on; in the second: paused until any arrow; at the end (1 s): leaves (`play_frame()`, `play_ms()`).

| Row | From | Rule |
|---|---|---|
| Road | start | 2 or more lanes; cars 1.3 to 3.5 cells/s, each lane x 0.6 to 1.5 |
| River | row 4 | ride the logs; neighbouring lanes always drift in opposite directions, so logs meet. Drifting out of the 9 columns kills |
| Trench | row 4 | only some columns have junk to stand on |
| Pond | row 4 | a lily pad sinks 1 s after landing. Each row shares a pad column with the next |
| Railway | row 4 | lights flash at least 1 s before the train |
| Tractor, police | row 16 | the tractor drops bales that block columns; police races at 6 cells/s or more, with warning |
| Fence | start | cross only at a hole. Never follows water or a fox's row |
| Fox | row 15 | patrols a grass row; sees a bunny on it, waits 0.5 s, then runs at it |
| Ice | row 20 | sideways hops slide until a rock |
| Swamp | row 20 | hops out take twice as long; progress does not shake off the eagle |
| Geyser | row 20 | 1.4 s quiet, 0.6 s bubbling, 1 s erupting |
| Drawbridge | row 20 | open 5 of 7 s; lights blink 1 s before it rises |
| Crocodile | row 25 | a log whose leading 0.9 cells bite |
| Wind | row 30 | every 14 s, warned for 1.5 s, pushes a sitting bunny one column |
| Night | row 100 | 40 rows of every 100; lights glow |

**Eagle:** after 5 to 7 s in the open (down to 2.5 s later on) without a new row, it dives for 1.5 s. Roads, rivers and railways count as cover.
Difficulty: `hardness(row)` = row / (row + 80), 0 to 1.

## Structure to keep

- Everything on a timer is computed from `world.now`; everything that reacts to the bunny lives in the flat object `b`.
  The crossing test copies `b` to follow all possible bunnies through one world.
- Bit masks: `open` = columns to stand on, `holes` = fence holes or geyser vents. Bit 0 is column -4.
- Rows live in a ring of 32; 14 rows ahead are generated. `len.length` is the C version's `count`; geysers and bridges have `x[0]` (their phase) but no `len`.
- A frame is split into steps of at most 20 ms, however slow the screen is.

## Screen

A ground point `d` cells ahead is at y = -94 + 2200 / d. Rows are drawn far to near: all ground first, then things. Colours go through `shade()` (haze and night), lights through `light()`.
`fb` is redrawn fully each frame. LCD transfer: 13 ms on average, 61 ms at worst while scrolling. The camera therefore finishes a scroll quickly instead of easing out.

LEDs: green; red blinking = eagle, fox or death; amber blinking = train; red and blue = police; bright green = carrot; dim blue = night.

## Differences from the firmware

- `double` instead of `float`: a lane is now and then one car longer or shorter, after which that world continues differently. Built with doubles, the C generator gives the same worlds.
- `move_fox()` leaves a fox alone once its row has been reused for another kind. In C, `x[0]` of the new row is then read; harmless, because nobody sees that fox.
- Saving cannot fail here. The firmware shows "NEW BEST! (not saved)".
