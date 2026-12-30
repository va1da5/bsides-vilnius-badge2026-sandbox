# BSides Vilnius 2026 badge

Goal: turn the badge into a small Game Boy style console: welcome animation, menu, several games.
Done and confirmed on the real badge (2026-12-29): the hardware self test (LCD, LEDs, buttons, IMU).

## Rules

- Each game implementation should have its DESIGN.md document alongside the implementation. Any changes made to the game should be reflected in the document. The document is meant for another AI agent to port the game into an actual MCU.

## Hardware

STM32H563RIT6: Cortex-M33 with FPU, 2 MB flash, 640 KB RAM. The code runs it at 64 MHz (HSI); the chip allows up to 250 MHz.

| Part                              | Connection                                                                                                   | Notes                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| LCD ST7789T3                      | SPI3 at 20 MHz; SCK PC10, SDA PB2, CS PA15, DC PC0, RST PD2, backlight PB4 (high = on)                       | 320x240 landscape: MADCTL 0xA0, inversion on, RGB565 big-endian                                                                            |
| 14 LEDs (SK6805, WS2812 protocol) | SPI1 at 4 MHz + GPDMA1 channel 1, MOSI PA7                                                                   | #1 to #7 run down the left side, #8 to #14 **up** the right side. Sent as **G, R, B**; 4 SPI bits per LED bit; `show_led()`                |
| IMU LSM6DSV                       | SPI2 at 8 MHz; SCK PB13, MOSI PC1, MISO PC2, CS PA3                                                          | WHO_AM_I 0x70. Screen right = -Y, screen down = +X, flat = Z about -1000 mg (measured). Works, although the schematic says "FAULTY SENSOR" |
| Buttons, left to right            | MENU PB6 (active **high**), UP PC8, DOWN PC7, LEFT PB15, RIGHT PB14 (active low, pull-ups)                   | Bits 0 to 4 of `badge_buttons()`                                                                                                           |
| Not used by our firmware          | temperature/humidity I2C2 (0x44), add-on port I2C3 + SPI6, battery ADC PB0, charge status PA4, USB PA11/PA12 | Drivers in `Core/Src`, untested by us                                                                                                      |

## Gotchas

- ST's linker template gives 1 KB of stack and startup enforces it through MSPLIM, which crashed the first
  build. The Makefile raises it to 16 KB. `fb`, `shown` and `bg` use 460 of 640 KB RAM. Keep big buffers static; the PC test cannot catch stack overflows.
- A full-screen redraw takes at least 61 ms at 20 MHz (about 16 fps). `lcd_flush()` therefore sends only
  changed 16x8 tiles. A faster SPI3 clock is untested. `lcd.c` blocks while sending; the stock code sends pixels by DMA.
- `imu_probe()` in `badge.c` keeps CS and SCK driven between transfers and tries SPI mode 0, then 3.
- IMU interrupts are unused. The schematic puts INT1 on PA1, but `main.h` says PA0: check before relying on taps.
- `./Core/Src/main.c` has CRLF line endings, and `NOTICE_ME` in it is a conference CTF challenge.
- `Drivers/` and `build/` are gitignored; `make` re-downloads the latest ST HAL (built with 1.7.0).
- Maze feel is set by `ACCEL`, `DRAG`, `BOUNCE`, `DEAD_ZONE` at the top of `maze.c`. Changing the maze generator
  or ball and hole sizes needs `make check`: an automatic player
  plays levels 1 to 200 through the real physics; 1 to 100 must all finish (142 and 180 beat it, by its own clumsiness
  or not is unknown).
- Maze machines (`RING`, `TURNSTILE`) fill 2x2-cell chambers that `carve()` forces onto the route. Ghost tracks hug
  one side of the corridor so the ball can pass. `draw_scene()` restores the floor from `bg`, then redraws what moves.
- In Tilt Maze flat is always level; the user disliked automatic calibration to the holding angle. Holding an arrow for a second re-levels;
  a tap used to, and accidental taps made the ball pull to one side for the rest of the session.
- Bunny Run feel is set by the defines at the top of `bunny.c`; `make check` proves that 40 random worlds can be crossed for
  400 rows with one move per 0.3 s. Neighbouring river lanes must drift in opposite directions, and fences never follow water or a fox's row.
  Anything that reacts to the bunny (fox, sinking pad) keeps its state in `b`, not in the rows: the test explores many bunnies in one world.
  Everything on a timer (geyser, bridge, bales, wind) is computed from `now`. In a row, `open` = columns to stand on,
  `holes` = fence holes or geyser vents. Colours go through `shade()` (haze and night); use `light()` for things that glow.
- Bunny Run redraws `fb` fully each frame, but about 11% of the screen is sent while standing and 53% while scrolling (PC measurement).
- The reached maze level and Bunny Run's best score survive power off: `save.c` appends records to the last
  flash sector (0x081FE000, empty in the stock dump), which `make flash` does not touch. `NMI_Handler` in `badge.c` must stay:
  reading a half-written record raises an ECC NMI, and without it the badge would hang at every such read.
