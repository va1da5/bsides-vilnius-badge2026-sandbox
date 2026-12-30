# Cosy Room: design and porting guide

For whoever carries changes back to the BSides Vilnius 2026 badge. **The C version came first**: this directory is a port of `/media/vaidas/storage/development/c/bsides-vilnius-badge2026/gamebox/room.c`.
Where this file and the code disagree, the code wins. Try it: `pnpm dev`, then open `#cosy-room` and move the "Air sensor" sliders beside the board.
A change shows up at the next reading, so after up to 10 s.

- **Status:** same behaviour as `room.c` of 2026-12-29. All moods were compared with it: LED fades identical, pixels identical when the C code is built with doubles
  (with `float`, about 400 pixels on text edges differ by a shade).

| File | Contents |
|---|---|
| `mood.ts` | Limits, hysteresis, number helpers |
| `index.ts` | Drawing, readings, charts, LEDs, backlight |

## What it does

Not a game: temperature and humidity with charts of the last 10 minutes (61 points, recorded while it is open). A cat, a message and the weather in the window follow the air.

| Mood | When | Window and cat | LEDs |
|---|---|---|---|
| comfy | otherwise | stars, the cat sleeps | off |
| cold | below 19 °C | snow, scarf | blue |
| hot | above 26 °C | stars, tongue out | red |
| dry | below 30 % | stars, awake | yellow |
| humid | above 60 % | rain | teal |
| lost | the sensor does not answer | values show `--`, no chart point | dim white |

Temperature wins over humidity. A mood is kept until the reading is 0.2 °C or 1 % past the limit, so noise does not make it flicker.
MENU leaves. Any arrow only brightens the backlight.

## Made for low power

The badge's own heat spoils the reading, and the backlight uses the most power by far. Keep these:

- One frame per second; its clock runs at 1/8 speed so that looks calm. About 7 ms of LCD transfer per frame.
- One reading every 10 s.
- The backlight drops to 20 % 30 s after the last press. It must be back at 100 % when leaving.
- LEDs fade in and out once within 4 s after a reading (sin², a step every 40 ms), and only when the air needs attention.

## Porting notes

- Readings are integers in tenths: of a degree, of a percent.
- `badge_idle(ms)` shows the frame by itself here. In C call `lcd_flush()` once after drawing, then `badge_idle()` for each LED step.
- `badge_air()` returns null when the sensor does not answer; in C it returns false and blocks for about 20 ms.
- `history` is a growing list cut to 61 here, a fixed array with `memmove` in C.
