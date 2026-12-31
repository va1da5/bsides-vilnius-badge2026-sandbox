# Blackjack: design and porting guide

For whoever writes the C version for the BSides Vilnius 2026 badge. The TypeScript in this directory is the finished,
playable reference, approved by the user. Where this file and the code disagree about a pixel or a millisecond, the code wins.

- **Status:** complete in the browser simulator. Nothing has been ported or run on the badge.
- **Firmware:** `/media/vaidas/storage/development/c/bsides-vilnius-badge2026/`, game code in `gamebox/`.
  Read its `CLAUDE.md` first: "Adding a game", "Build and flash" and "Gotchas" all apply.
- **Try the reference:** `pnpm dev`, then open `#blackjack`. Rules tests: `pnpm test`.

| File | Contents | Port |
|---|---|---|
| `rules.ts` | Totals, payouts, deck, limits. No drawing | Direct |
| `art.ts` | Table, jester, arms, cards, chips, bubble. No game state except the scratch card sprite | Direct, then optimise |
| `lines.ts` | The jester's 79 lines, grouped by moment | Copy as `const` strings |
| `index.ts` | State, frame drawing, animations, round flow | Drop `async`/`await` |

## The game

The player sits opposite a masked jester who deals, talks and reacts. 16-bit casino look: red curtains, warm wall, wooden rail,
green felt, gold trim, dithered shading. Rounds are quick, with one action per button.

### Decided by the user

| Topic | Choice | Not chosen |
|---|---|---|
| Dealer | Jester in a mask, after the masks on the badge's stock screen | Casino dealer, robot, hooded hacker |
| Look | 16-bit casino | Neon, Game Boy green, DOS |
| Actions | Hit, stand, double | Split, insurance, surrender |
| Progress | Chips and best total, both saved | Series of dealers, quick play without chips |
| Humour | More jokes and roasts, added on request | |

There is no sound: the hardware notes list no speaker.

### Rules

| Topic | Rule | Why |
|---|---|---|
| Deck | One 52-card deck, reshuffled between rounds when fewer than 20 cards are left | More than a round can use |
| Deal order | Player, dealer (face up), player, dealer (face down) | |
| Dealer | Draws below 17, stands on every 17, also with an ace as 11 | |
| Blackjack | If either side has 21 in two cards, the player gets no turn: reveal and settle | Nobody can double into a dealer's blackjack |
| Payout | Win 1:1, blackjack 3:2, tie returns the bet, two blackjacks tie | |
| 21 | Reaching 21 stands automatically | |
| Double | First two cards only, needs chips for a second bet. Doubles the bet, one card, then stands | |
| Bet | 10 to 200 in steps of 10, limited by the chips owned. Next round starts from the undoubled bet | 3:2 stays whole |
| Start | 100 chips | |
| Broke | Below 10 chips: laughed at, then 100 new chips. The record stays. A leftover 5 is replaced, not added to | 3:2 on 10 pays 15, so 5 can remain |
| Player busts | The round ends at once and the hidden card is not shown | Keeps rounds quick |
| Leaving mid-round | The bet is lost | A bad hand cannot be escaped |

### Buttons

`button_hints()` shows the labels above the real buttons. MENU always works, held: a bar fills while the game stands still. Let go in the first half (0.5 s): it goes on; in the second: paused until any arrow; at the end (1 s): leaves (`play_frame()`, `play_ms()`).

| Phase | UP | DOWN | LEFT | RIGHT |
|---|---|---|---|---|
| Betting | `BET +` | `BET -` | `ALL IN` (up to 200) | `DEAL` |
| Player's turn | `DOUBLE`, hidden when not allowed | nothing | `STAND` | `HIT` |
| Animations | faster | faster | faster | faster |

- Holding UP or DOWN repeats after 400 ms, then every 90 ms.
- A press during an animation only sets `fast` (game clock runs 4x until the next decision). It is never kept as a hit or stand,
  so an impatient tap cannot cost money.

## Flow

```
run: reset state, draw_table() into bg, say(hello), wait 1300
loop until MENU was held to the end:
  chips < 10      -> broke()
  otherwise       -> shuffle() if fewer than 20 cards, place_bet(), round()

round: pay_in(bet) [saves], chips slide to the circle, 4 cards
       -> player_turn() unless there is a blackjack
       -> not bust: reveal(), dealer draws unless there is a blackjack
       -> settle() [saves], restore the undoubled bet, clear_table()
```

`quit` is set by `BTN_EXIT` inside `frame()`, which then does nothing any more: MENU is still down and would open the panel again. `progress()` then returns 1, so every animation loop ends by itself, and each step
checks `quit` before the next. Keep this: it is the only exit path, and `settle()` must not run after it.

### Saving

- `pay_in()` saves **before** the cards are dealt (again when doubling), so switching the badge off cannot undo a lost bet.
- `settle()` saves chips and record before the result animation, so leaving during it cannot lose winnings.
- Two numbers: chips and record. A saved 0 equals "nothing saved", so a player who quits broke returns with 100. That is intended.
- The record shown is `max(saved record, chips, 100)`.

## Screen (320x240)

Drawing order each frame: restore `bg`, jester, deck, dealer's hand, both arms, player's hand, banner, bet and prize chips, bet text,
chip counter and record, bubble, confetti, button labels.

| Element | Position |
|---|---|
| Curtains and wall / wooden rail / felt | y 0-85 / 86-95 / 96-220 |
| Jester's face | middle x 160, y about 45. Shoulders and ruff never move and live in `bg` |
| Hands at rest | left (96, 86), right (224, 86). Only the right one deals |
| Deck | (276, 100), 1 to 3 cards thick |
| Cards | 34x46. Dealer y 99, player y 169, both centred on x 165 |
| Card spacing | 38 px, shrinking to `116 / (n - 1)` so rank and small suit stay visible |
| Hand total | pill left of each hand: gold at 21, red above. The hidden card is not counted |
| Bet circle | (36, 197), amount below. While betting, the stack is at (146, 197) with the bet at scale 2 beside it |
| Banner | centred on y 156, 26 px high, so it covers neither hand's ranks |
| Bubble | from (210, 26), up to 3 rows of 11 characters |
| Counter / record | top left `$100` / top right `TOP $100` |

Chips: black and gold = 100, blue = 50, red = 10, largest at the bottom. A bet is at most 6 chips high, 7 when doubled, and winnings flying home with the bet up to 10.

Cards are 0 to 51: `rank = card % 13` (0 = ace, 12 = king), `suit = card / 13` (spade, heart, club, diamond; odd suits are red).
A turn from 0 (back) to 1 (face) is drawn by squeezing the width by `|cos(turn * pi)|` and swapping pictures at 0.5.

## The jester

| Mood | When | Look |
|---|---|---|
| calm | default, tie | light smile, blinks every 3.7 s |
| smug | he shows 10 or an ace and the player has under 17; sometimes while waiting for a bet | one raised brow, narrow eyes, lopsided smile |
| nervous | the player has 20 | wavy mouth, sweat drop, twitching |
| shocked | the player wins with a blackjack | wide eyes, round mouth |
| laugh | the player loses or is broke | head shakes, eyes closed, open mouth |
| sulk | the player wins | head lowered, mouth down |

His eyes follow the badge's tilt, his hat's bells sway, and his mouth moves for 900 ms after he starts to speak.

**Lines:** `/` separates rows. A bubble stays for 2.6 s. The same line is never picked twice in a row. While the player hesitates over a bet,
he speaks every 7 s. Tone: a cheeky roast with infosec jokes for a security conference, never mean about anything personal.
A test checks that every line fits; keep that check in C.

## Effects

| Effect | Time |
|---|---|
| Deal one card | 130 ms reaching for the deck, 380 ms throwing; it flips in the second half |
| Reveal the hidden card | 700 ms, slow on purpose |
| Shuffle | 1300 ms of three riffles, 250 ms back to the deck |
| Chips slide | 300 to 600 ms along an arc |
| Result banner | opens in 140 ms, then its letters hop one after another. Result stays 1 s, a win 1.3 s after the chips arrive |
| Bust | the player's cards shake for 450 ms |
| Blackjack | 60 pieces of confetti, rainbow letters |

| LEDs (levels up to 28 of 255) | When |
|---|---|
| Slow warm pulse | betting, player's turn |
| Gold chase | dealing |
| Alternating green | win |
| Red pulse | loss, broke |
| White pulse | tie |
| Rainbow | blackjack |

## Porting to C

The simulator's `lcd.ts` and `badge.ts` copy the names of `lcd.h` and `badge.h`, so most lines carry over. What does not:

1. **Register the game** as the firmware's `CLAUDE.md` describes: `blackjack.c` with `void blackjack_run(void)`, `games.h`, `games[]` in `main.c`
   (it also wants a 46x46 icon and a description of at most 24 characters), `SRC` and `check` in the Makefile.
2. **Saves:** add `SAVE_CHIPS` and `SAVE_CHIPS_BEST` before `SAVE_COUNT` in `games.h`, each with its own `magic` value in `save.c`.
   Don't change the existing values, they identify the user's saved games.
3. **Random numbers:** use `rnd()` from `maze.c`. Set `rng = badge_ms() | 1` in `blackjack_run()`, as `bunny.c` does: Tilt Maze leaves a fixed seed behind.
4. **Floats:** the FPU is single precision, doubles run in slow software. Use `float`, `sinf`, `sqrtf` and an `f` on every constant.
   Keep the clock an integer; `%f` prints nothing in this firmware.
5. **Names:** `round` and `clock` clash with the C library. `main.c` defines `WHITE`, and the PC test includes several game files
   in one unit, so keep everything `static` and give the test its own file, like `test/test_room.c`.
6. **Memory:** use fixed arrays: 52 cards, 12 per hand, 60 confetti. The card sprite takes 3 KB. `fb`, `shown` and `bg` already use 460 KB, so there is no
   room for 52 prepared cards (160 KB) beside them with a safe margin. Large buffers must be `static`, the stack is 16 KB.
7. **Tilt:** `badge_tilt()` can fail on the badge. Then the eyes look straight ahead.
8. **`bg` is shared** between games: call `draw_table()` on every start.
9. **`hsv()`** fills an array in C instead of returning the colour.

### Speed: the main risk

LCD transfer is fine in the simulator: about 50 fps, and the busiest half-second (confetti) averaged 14 ms per frame of the 20 ms available.
**CPU time is not simulated and has never been measured.** The game redraws all of `fb` every frame at 64 MHz. Measure first; if it is too slow, in this order:

1. Jester and arms: `curve()` draws many overlapping discs, three times per hat horn. Look up disc widths instead of calling `sqrtf`, or use fewer steps.
2. Cards: `render_card()` runs for every card in every frame, the deck included. Copy rows directly when a card is not flipping, and draw the deck into `bg`.
3. Restore and redraw only the regions that changed.

`draw_table()` computes sines and square roots for 76,800 pixels, so a pause on start is possible. It runs once per visit.

Flash: a round writes 1 to 4 records, and the sector is erased once 512 are used up. `save.c` notes that a power cut during that erase
loses every game's save. Blackjack saves far more often than the other games, so it makes this more likely. Tell the user before relying on it.

## Checking the port

Rules, bet 100, chips returned including the stake:

| Player | Dealer | Returned |
|---|---|---|
| 10 9 | 10 8 | 200 |
| 10 8 | 10 9 | 0 |
| 10 9 | 10 9 | 100 |
| 10 9 | 10 6 6 | 200 |
| 10 9 5 | 10 6 6 | 0 |
| A K | 10 9 | 250 |
| A K | A Q | 100 |
| A K | 7 7 7 | 250 |
| 7 7 7 | A K | 0 |

Totals: `A A` = 12, `A A 9` = 21, `A 6` = 17, `A 6 10` = 17, `A A A A 7` = 21, `K Q 2` = 22.

Whole rounds, played in the simulator with these results. Cards are in the order they are dealt:

| Cards | Chips | Bet | Actions | Chips after |
|---|---|---|---|---|
| 0 21 12 30 | 100 | 10 | none, player's blackjack | 115 |
| 4 18 5 22 11 35 | 100 | 30 | double, dealer busts | 160 |
| 1 12 14 6 27 40 2 15 28 0 | 1000 | 200 | hit six times, stand (8 cards, tests the spacing) | 1200 |
| 10 24 5 49 38 | 10 | 10 | hit, bust, broke | 0, then 100 |
| 9 13 8 25 | 100 | 10 | none, dealer's blackjack | 90 |
| 9 24 5 49 | 100 | 10 | MENU held during the player's turn | 90 |

A tie has only been checked by the rules tests, not on screen.
