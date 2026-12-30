import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LCD_H, LCD_W, RGB, bg, fb, hsv, lcd_fill, lcd_flush, lcd_pixel, lcd_restore, lcd_text_big, mix, shown } from '../src/lcd.ts'

test('only changed 16x8 tiles are sent, at the speed of the real LCD', () => {
  lcd_fill(0, 0, LCD_W, LCD_H, 0xffff)
  const full = lcd_flush()
  assert.ok(full > 61 && full < 62, `${full} ms`)
  assert.equal(lcd_flush(), 0)
  lcd_pixel(17, 9, 0)
  assert.equal(lcd_flush(), ((11 + 16 * 8 * 2) * 8) / 20000)
  assert.equal(shown[9 * LCD_W + 17], 0)
})

test('drawing clips to the screen and truncates like C', () => {
  lcd_fill(0, 0, LCD_W, LCD_H, 0)
  lcd_fill(-5, -5, 6, 6, 1)
  lcd_fill(LCD_W - 1.5, LCD_H - 1.5, 9, 9, 2)
  lcd_fill(-20, 5, 10, 1, 3)
  lcd_fill(LCD_W + 5, 5, 10, 1, 3)
  lcd_pixel(-1, 0, 4)
  assert.deepEqual([fb[0][0], fb[0][1], fb[1][0], fb[LCD_H - 1][LCD_W - 2]], [1, 0, 0, 2])
  assert.ok(fb[5].every((c) => c === 0))
  bg[0][0] = 7
  lcd_restore(-3, -3, 4, 4)
  assert.equal(fb[0][0], 7)
})

test('colours and text match the firmware', () => {
  assert.equal(RGB(255, 255, 255), 0xffff)
  assert.equal(RGB(255, 0, 0), 0xf800)
  assert.equal(mix(0, 0xffff, 32), 0xffff)
  assert.equal(mix(0xffff, 0, 32), 0)
  assert.deepEqual(hsv(256, 255, 255), [255, 0, 0])
  lcd_fill(0, 0, LCD_W, LCD_H, 0)
  lcd_text_big(0, 0, 1, 1, '|')
  assert.deepEqual([...fb[2].subarray(0, 8)], [0, 0, 0, 1, 1, 0, 0, 0])
})
