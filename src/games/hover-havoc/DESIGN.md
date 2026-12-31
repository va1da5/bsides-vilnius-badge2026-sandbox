# Hover Havoc: design and porting guide

For whoever writes the C version for the BSides Vilnius 2026 badge. The TypeScript in this directory is the playable reference.
Where this file and the code disagree, the code wins.

- **Status:** prototype with six tracks. With rivals, power-ups, coins, combo score, medals and a Grand Prix. Changed after the user's feedback. Not approved by the user yet, nothing ported.
- **Name:** was Cosmo Karts until the user renamed it, as it is no kart game any more. The save names keep `cosmo-`, so that nobody loses a best score.
- **Try it:** `pnpm dev`, then open `#hover-havoc`. Tests: `pnpm test`.

| File | Contents | Port |
|---|---|---|
| `sim.ts` | Tracks, scenery, driving. No drawing | Direct |
| `rings.ts` | Data of the five closed laps: outlines, heights, crowds, with licence notices to keep | `const` tables |
| `draw.ts` | All drawing, needs only `lcd.ts` | Direct |
| `index.ts` | Input, LEDs, title, countdown, race, result | Drop `async`/`await` |
| `test/hover-havoc.test.ts` | Automatic driver, jump, LCD cost | Port it to `make check` |

## The game

A hover car races through an alien meadow at sunset, seen from behind, on an OutRun-style road with bends and hills.
For adults, but child friendly: easy to finish, hard to master. A single race cannot be lost, and the car never stops; the Grand Prix is the challenge.

| Input | Action |
|---|---|
| Tilt left/right | Steers. Flat is always straight ahead; the forward angle does not matter |
| UP | Jumps (0.64 s and 1.8 m on a flat road, higher off a rising one) |
| RIGHT | Uses the power-up shown above it. Starts and plays again on the title and result |
| UP on the title | Next track |
| DOWN on the title | Next vehicle |
| LEFT on the title | `CUP` / `SINGLE`: switches between the Grand Prix and a single race |
| RIGHT close to GO | Rocket start |
| DOWN on the result | `CHANGE`: back to the title, with the same track and vehicle selected, to choose others. Not UP, which may still be pressed for a jump |
| MENU | While racing, in the countdown and between two Grand Prix races held: a bar fills while the game stands still. Let go in the first half (0.5 s): it goes on; in the second: paused until any arrow; at the end (1 s): leaves (`play_frame()`, `pause.c` in the firmware). On the title and the last result a click leaves |

DOWN and LEFT are unused while driving. Between two Grand Prix races only `NEXT` is offered, so that nobody ends it by accident. The car accelerates by itself. `badge_tilt()` can fail on the badge: use 0 then.

### From the user's feedback on the first version

- **Write what a button does right above it** (`hints()`), never its name: the badge's buttons carry no labels. During a race the bar shows until 4 s after GO.
- The two buttons in use are as far apart as possible, one per thumb.
- Faster and more direct: top speed 45 to 60 m/s, sideways 15 to 21 m/s, full steering at 16 instead of 20 degrees, half the lag.
- The car must turn when steered, not slide like a picture. Hence the 3D model.
- Leaving the road costs most of the speed.
- The car must not fill the road: it is about 2 m wide on a road of 9.2 m (`CAR_SIZE`; `CAR` in `sim.ts` is its half width for bumps).
- MENU must be held, so that nobody leaves by accident. It was 2 s without a pause until the user asked for the firmware's way. Race time comes from `play_ms()`, which stands still meanwhile.
- A floating alien vehicle, one consistent style, less cartoon: no mushrooms, lollipops or faces on things.

### Decided with the user, not built yet

- Shortcuts.
- Suggested to the user, not decided: a ghost of the best race, points for near misses, shared high scores.

## Score

Points decide; the place at the finish is one part of them. The best score is saved per track and vehicle (`cosmo-karts`, `cosmo-nebula`, `cosmo-serpent`, `cosmo-ion`, `cosmo-harbour`, `cosmo-storm`: 18 scores, plus 3 of the Grand Prix, with `-easy` or `-hard` added for DRIFTER and WRAITH).

| For | Points | Deeds |
|---|---|---|
| Coin | 10 | 1 |
| Overtaking | 100 | 4 |
| The same with less than 2.5 m between the cars' middles, `CLOSE!` | 150 | 5 |
| Jumping over a rival, `LEAP!` | 200 | 6 |
| Hitting a rival with a power-up, `HIT!` | 150 | 5 |
| Attack blocked or jumped over, `BLOCKED`, `DODGED` | 50 | 2 |
| Rocket start | 100 | 4 |
| More than 1 s in the air, `BIG AIR` (only by jumping off a crest) | 50 | 3 |
| Finish, not multiplied | 1000 / 600 / 300 / 100 / 0 | |

- **Combo:** every 8 deeds raise the multiplier by one, x5 at most. Hitting a rival's back or something solid ends it, leaving the road costs one level.
- **Coins:** rows of 6, on the outside of bends, else in one of three lanes. On straights every third row is 3 coins at 1.7 m, which need a jump. Same place in every race.

- **Medals** (`medals()`, `draw_medals()`): bronze, silver and gold at 3000, 6000 and 10000 points, on the long Nebula Ring 6000, 12000 and 18000; the same for every vehicle.
  The title and the result show the ones won and what the next one takes. They follow from the best score, nothing more is saved.
  Set from simulated drivers: a weak one gets 2000 to 7000, a casual one 2500 to 10000, a good one 7000 to 15000. Not checked with real people yet.

## Start

- **Three lights instead of numbers** (the user's wish), 0.8 s apart, then all turn green with `GO!`. Every world has its own (`signal` in `LOOKS`): crystals, moons that turn into suns,
  paper lanterns, stone discs with an eye, neon signs, coils struck by lightning. The LEDs climb both sides with them, 2, 4, then 7 each, in the colour of the world.
- **Rocket start** (`launch()`): RIGHT from 0.25 s before to 0.3 s after GO gives 1.2 s of nitro, 100 points and 4 deeds. From 0.8 to 0.25 s before GO is `TOO SOON`: weak engines for a second, no second try.
  Earlier presses do not count, as RIGHT also started the race.

## Grand Prix

The user's idea: all tracks in a row with one total score, and whoever misses the podium (top 3) is out.

- Order (`CUP`): Glow Meadow, Ion Temple, Twin Serpent, Storm Peaks, Neon Harbour, Nebula Ring. About 8 minutes with NOVA.
- **The rivals get 3% faster with every race** (`HEAT`, `cup_heat()`), 15% in the last one. Without this even weak drivers nearly always reached the podium.
  Of 12 simulated Grands Prix with NOVA, a weak driver finished 2, a casual one 6, a good one 8, a near perfect one 10. With WRAITH a weak driver never got past the third race.
- The total is the sum of the race scores. The best is saved per vehicle after every race (`cosmo-cup`, `cosmo-cup-easy`, `cosmo-cup-hard`), so leaving early loses nothing. Each race also counts for the best score and medal of its track.
- Out: `OUT!`, red LEDs. After the last race: `CHAMPION!`. `AGAIN` starts from the first race.

## Vehicles

The player's vehicle is the difficulty; the user asked for three. `VEHICLES` in `sim.ts` holds the numbers, `PLAYER_MODELS` the shapes in the same order. NOVA is selected at power on.

| | DRIFTER, easy | NOVA, medium | WRAITH, hard |
|---|---|---|---|
| Look | White and teal, broad | Coral, two pods | Magenta dart, two blades |
| Top speed, with nitro | 54, 70 m/s | 60, 78 m/s | 68, 88 m/s |
| Steering that bends need | 50% | 65% | 90% |
| Speed left after a hit | 65% | 40% | 25% |
| Speed of the rivals | 87% | 100% | 120% |
| Time between attacks on the player | x1.6 | x1 | x0.75 |
| Simulated lap, Glow Meadow / Nebula Ring, no rivals | 61 / 147 s | 55 / 127 s | 49 / 108 s |

- Simulated: with WRAITH and no power-ups a flawless driver comes 4th on Glow Meadow; somebody late who misjudges bends leaves the road twice per lap on Nebula Ring, never with the others.
- Above 60 m/s crests throw the car less (`lift` in `step()`), or WRAITH would fly 3.9 m high; now 2.3 m.

## Power-ups

Five, inspired by Blur, which the user asked for. They home in, hit all around or drop behind, because nobody can aim while steering by tilting.
The player holds one; RIGHT uses it. Its sign and name stand above that button. Another one replaces it.

| Name | Effect |
|---|---|
| NITRO (gold) | 3 s with 1.3 times the top speed and more power. Still slows down for bends. Rivals in the way are pushed aside at no cost |
| COMET (red) | Flies at 100 m/s and homes in on the next rival within 150 m ahead |
| PULSE (violet) | Everyone within 18 m spins; destroys enemy comets and mines within 40 m |
| MINE (orange) | Dropped 3 m behind, lies for 20 s at most |
| SHIELD (blue) | Swallows one hit within 6 s |

- **Where:** every second row of coins is followed by two different ones, 2.2 m left and right of the middle, so steering chooses. Same place in every race (`pickups`). Rivals do not take any.
- **Coins and other deeds** fill the meter below the sign; 40 give a NITRO, but only into an empty hand. The meter does not fill during a nitro. It shows the time left of a nitro or shield.
- A hit rival spins for 1.3 s at 18 m/s and gives way. It pays 150, blocking or jumping over an attack pays 50. Passing a spinning rival pays nothing extra.
- Nitro: crests do not throw the car, or it would fly far too high. It is no help on grass, but overrides the weak engines right after it.

### Attacks on the player

- One at a time, the first after 14 s, then every 10 to 13 s (7 to 10 s for the leader), scaled by the vehicle. After a hit at least 6 s of peace.
- A rival 12 to 60 m behind sends a comet, 22 m/s faster than the player, from at least 30 m: 1.4 s to react.
  With nobody behind, one ahead throws a mine 100 m in front of the player; it flies for 0.5 s and then lies in a blinking red circle.
- **Warning:** LEDs flash red, faster as the comet comes closer, and `! COMET !` shows, then `JUMP NOW!` from 0.65 s before it hits. A jump pressed 0.2 to 0.45 s after that prompt works.
- Ways out: jump, SHIELD, PULSE; steer around a mine. A comet follows sideways with 14 m/s, so steering does not shake it off.
- A hit costs 60% of the speed (NOVA), a running nitro and one combo level.
- Every 9 s one rival also sends a comet at another near the player.
- At most 8 comets and mines exist (`MAX_SHOTS`): use a fixed array in C.

## Rivals

Four, each with its own shape, colour and pace: needle (gold), manta (violet), hauler (green), shark (blue). They need no input of random numbers.

- On rails: a lane, changed every 128 m; slower in tight bends; they steer around others and brake rather than hit them. No jumps, no grass.
- **They leave one side free:** within 45 m ahead of the player all of them line up on the same side (`convoy`). The side is chosen while nobody is near, so it
  never swaps in front of the player. Before, the road was blocked 39% of the time behind them; now about 1%. The user found them too hard to overtake.
- A turbo at the start spreads the field, so that they are overtaken one by one.
- They wait a little when far ahead and stay at the player's heels when behind. Up to 35% faster when far behind. From second 12 each has a turbo of 6 s every 20 s (pink flame)
  and usually passes. Without it a good driver saw no rival after the first 10 s.
- Overtaking pays again only after the rival got 8 m ahead.
- The player runs into a rival's back: speed drops to 60% of the rival's, the rival is pushed on. Side by side: both are pushed apart, no loss.
  A rival that runs into the player only slows itself.
- Simulated: a driver without mistakes who uses power-ups wins on all tracks; on the first two with 8 to 10 changes of position, and leads most of the time (31 to 36 of 52 s on Glow Meadow,
  about 110 of 125 s on Nebula Ring). Without using any: 1st or 2nd everywhere, with 14 to 38 changes. If people win too easily, raise `PACE` or `FULL`.

## Driving (`sim.ts`)

Metres and seconds, fixed step of 10 ms, at most 100 ms per frame. All feel constants are at the top of the file.

- Tilt: dead zone 0.03 g, full steering at 0.28 g (16 degrees), smoothed (`STEER_LAG`).
- Bends push outwards by 28 * bend * speed^2 / 60. Steering is proportional to the speed.
- **The throttle is automatic** (`safe_speed()`): the car looks 26 segments ahead and eases off just early enough to hold each bend with 65% of the steering (NOVA).
  On Nebula Ring it never gets slower than about 34 m/s, on Glow Meadow it stays at 60. The user found braking by hand annoying (the first versions had a brake button): the brake cost too much speed, and without it the car left the road.
  A simulated driver who reacts 0.25 s late and misjudges bends by 35% left the road 16 times per lap without braking and 6 times with it; now never.
- Grass slows from 60 to 12 m/s in half a second. Hopping over it gains no speed. For a second afterwards the engines (then yellow) have a quarter
  of their power. Below 25 m/s the car steers as if faster, to get back quickly. The car cannot leave `LIMIT`; the crowd stands behind it.
- Crystals beside the road and arrow signs are solid: half the speed, a hop and a push **back to the road**, so nobody gets stuck.
- The car takes off when the road falls away faster than gravity, only at the steep crests at high speed: 1.3 to 1.7 m high, 0.7 to 0.9 s.
  It was up to 6 m; the user felt the car would fly away. Gravity, crest height and jump strength decide this together.
  This uses `slope()`, smoothed between segments; with the raw slope the car hops at every joint.
- A jump pressed up to 0.15 s before landing still counts.

## Tracks

`select_track()` fills `curve`, `height`, `things` and `FINISH`. Segments of 4 m with a bend (1 / radius) and a height.

The user wants no real circuit named anywhere: not in the game, the code or the documents. All tracks are open from the start.

| Track | Length | DRIFTER / NOVA / WRAITH | Look | Special |
|---|---|---|---|---|
| Glow Meadow | 3.2 km | 61 / 55 / 49 s | Sunset, teal grass, palms, crystals | Crests |
| Nebula Ring | 7.1 km | 147 / 127 / 108 s | Open space: black sky, green and orange nebula, the far side of the giant ring, silver dust, meteors, glass gardens, monoliths, probes | Long |
| Twin Serpent | 3.7 km | 88 / 74 / 61 s | Rose dawn, one huge sun, blossom trees, floating gates, stone lanterns | S-bends; crosses itself, `bridge` stands over the lower part |
| Ion Temple | 4.1 km | 87 / 76 / 64 s | Golden afternoon, banded planet, mesas, amber trees, ruins | Long straights |
| Neon Harbour | 3.5 km | 84 / 71 / 59 s | Night, city on the water, moon and stars | Walls instead of grass, a tunnel |
| Storm Peaks | 3.7 km | 87 / 74 / 61 s | Dark forest, heavy clouds, lightning | Four crests (`crests`), most height |

- The user set 90 s as the maximum for the four new tracks; a flawless lap of the slowest vehicle stays below it. Nebula Ring is older and longer.
- `TRACKS` in `sim.ts` holds name, save name and the kinds of scenery (`far` far from the road, `near` solid beside it, `low` small). `LOOKS` in `draw.ts`, in the same order,
  holds sky, haze, ground, road, edge and glow colours, the two layers on the horizon and `heavens()`, painted once into `bg`. Switching the track on the title calls `paint_sky()`.
- **Walls** (`walls`): at 5.3 m from the middle; the car stops at 4.4 m. Scraping costs 60 m/s per second down to 28 m/s, and a combo level per contact; the car is pushed back a little. Sparks, yellow LEDs.
- **Tunnel:** 420 m. `draw_walls()` draws both walls and the ceiling per segment, far to near, and the front at the first one. The car rises at most 2.4 m inside, so that the camera stays below the ceiling (5.6 m).
- Nebula Ring first shared the look of Glow Meadow; the user asked for its own. Its sky uses `exp`, `sin` and `atan2` per pixel, but only when `bg` is painted: on the badge paint it once or store it.
- **Something passes in the sky** (`passing` in `LOOKS`), drawn in every frame behind the mountains, on the title too: shooting stars on Nebula Ring and Neon Harbour (every 2.6 s),
  a flock of winged creatures over Glow Meadow, a sky serpent over Twin Serpent, a wedge-shaped star cruiser with two fighters over Ion Temple (each crosses in 8 to 11 s, then a pause of 3 s),
  dark birds and lightning on Storm Peaks. All follow from `now`, without state. Small on purpose: no rain and no moving sky, they would change the whole screen in every frame.

### The rings

`lay()` turns the angles of an outline into bends, spread by a bell curve of 14 m, and the heights into the road. On the badge, compute it on the PC and store `curve` and `height` in flash.
The licence notice (MIT) and the credits for the heights in `rings.ts` must stay, also in the C version. The radii are squeezed to 1 / 67 m at the tightest, because the road would
leave the screen. See `MAX_BEND` and `SQUEEZE`. So the bends of the road do not add up to the outline; only the map shows that shape.
Corners have no names: they were shown before each corner until the user found them irrelevant with the automatic throttle.

### Glow Meadow

805 segments, about 55 s, twice as long as at first: the user asked for longer tracks. The second half has the longer and sharper bends. `road(segments, bend, climb)` eases both in and out.
Scenery comes from `hash(segment)`, so it is the same in every race. In C, build the tables once at the start, or on the PC as `const`.

## Drawing (`draw.ts`)

- A point `d` metres ahead is at y = 95 + 220 * (camera height - its height) / d. The camera is 7 m behind the car and 3 m above the road.
  A jump off a rising road can reach several metres, so `camera_height()` follows it fully from 4.4 m on; the car never leaves the frame.
- Road near to far: each segment fills only the rows still free (`free`). That value is kept per segment and hides things behind crests (`clip_y`).
  Then sky and mountains, then things far to near with the car between them.
- **Style:** flat facets, dark on the left and light on the right where the suns are, with neon accents. Mountains, crystals, floating rocks, palms and car share it.
- Scenery is made of polygons, boxes and ovals in metres times the scale, so nothing needs sprites in several sizes. Pylons every 16 m show the speed.
- **Progress:** during the race only a thin bar (60 x 6 px, top right) shows how much of the track is done. It replaced the map with all cars: the user found it clutter, as the throttle is automatic.
- **Map:** only on the title, to choose a track: top right, north up, scaled to 46 x 70 px. `outline` is stored for the rings and added up from the bends for Glow Meadow.
- **The cars are 3D models:** the player's have 10 to 12 solids between two trapezoids each (`PLAYER_MODELS`, `RIVAL_MODELS`), rolled, pitched and yawed, then projected. Faces turned away are skipped, the rest
  are shaded by their normal. No depth sorting except while spinning after a hit: parts are listed in drawing order, only the two sides swap with the steering direction.
  A rival further than about 55 m is a plain box.
  Yaw is at most 0.4 and roll 0.34 rad; it pitches with the jump and wobbles after a bump.
- Distance fades towards the look's `haze`.
- The sky is dithered once per track into `bg` and stands still. It is about 40% of the screen and costs no LCD time. Keep it that way.
- Mountains: two layers of 640 px that slide with `heading`. `tops` can be `uint8_t`.

The track goes on for 110 segments behind the finish (`RUN_OUT`): WRAITH with nitro needs 55 to stop and the picture shows 45 more. With 70 the game crashed.

LCD transfer on the automatic drive, measured on the PC: 30 to 35 ms on average (Neon Harbour and Twin Serpent 35), 57 ms at worst, so 28 to 32 fps on average if the CPU keeps up.
Neon Harbour cost 40 ms at first; plain tunnel walls, a slower skyline and fewer towers saved 5.
**CPU time on the badge is unknown.** The heaviest parts are the square root per row in `oval()` and `pill()`, the
per-pixel mountains and the cars (60 to 72 faces each, a `hypot` for each visible one). With rivals a frame takes about twice the PC time it did without. If it is too slow: a higher CPU clock, fewer `VIEW` segments, no detail on far things.

LEDs: gold flash = coin, green flash = points for something bigger; otherwise pink and green lights run with the road, brighter on the side steered to; blue = in the air, amber = grass, yellow = bump or wall, colour of the world = start lights, red = hit or out of the Grand Prix, flashing red = comet coming, dark blue = shield, pink and gold = nitro.
