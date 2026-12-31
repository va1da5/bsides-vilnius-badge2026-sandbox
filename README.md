# Badge Game Sandbox

> **Disclaimer**: This was mostly made with Claude Code.

Simulator of the BSides Vilnius 2026 badge, for trying out game ideas before writing them in C.

    pnpm install
    pnpm dev      # simulator
    pnpm test     # checks the LCD code and the games' rules

## On a phone

    pnpm phone    # prints https://<this computer's address>:4173/

Open the "Network" address on a phone in the same Wi-Fi and accept the certificate warning: the certificate is made on this computer, and phones
give the motion sensor to HTTPS pages only. An iPhone asks for the sensor after the first tap. Tilting the phone then tilts the badge, also in landscape.
Lock the phone's rotation, or the picture turns while you play. Without a sensor, drag the screen.
Run it again after changing the code; it does not reload by itself. It can run next to `pnpm dev`. Any HTTPS web host can serve `dist` (`pnpm build`) as well.

## Welcome animation and menu

`src/splash.ts` and `src/menu.ts` are ports of the firmware's `main.c`; carry changes back there. Any button skips the animation.
It does not play when the address names a game (`#moon-cave`), so saving a file reloads straight into that game.

## Adding a game

Create `src/games/<name>/index.ts` that exports `async function run()`; the menu finds it by itself.
Its title, one-line description and icon go into `cards` in `src/menu.ts`; without them the menu shows the directory name.
`src/games/selftest` is the shortest example. Return from `run()` when `play_frame()` reports `BTN_EXIT`.

While a game is being played, use `await play_frame()` and `play_ms()` from `src/pause.ts` (a port of `pause.c`) instead of `badge_frame()` and `badge_ms()`:
holding MENU then pauses the game, or leaves it after a second. On title and result screens, where a click of MENU leaves, use `badge_frame()`.

Games call the same functions as in the firmware (`src/lcd.ts` is `lcd.h`, `src/badge.ts` is `badge.h`, `src/games.ts`, `src/pause.ts` and `src/rnd.ts` are `games.h`). The differences:

- `await badge_frame()` needs the `await`. A loop without it freezes the browser tab.
- `badge_tilt()` returns `{ right, down }` and always works; on the badge it can fail.
- `badge_air()` returns `{ temperature, humidity }` or null; the sliders beside the board set them.
- `badge_battery()` returns `{ mv, charging }`, also set beside the board.
- `badge_idle()` shows the frame first; in the firmware call `lcd_flush()` before it.
- `hsv()` returns the colour instead of filling an array.
- `save_load` and `save_store` take any name; the firmware has a fixed list. Saves live in the browser's `localStorage`.

Frames take as long as on the badge: at least 20 ms, or the time to send the changed 16x8 tiles (61 ms for the whole screen).
The speed of the badge's CPU is not simulated.
