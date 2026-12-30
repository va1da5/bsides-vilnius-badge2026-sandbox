// How the air feels, and number helpers. No imports, so tests can use it. All readings are in tenths: of a degree Celsius, of a percent.
export type Mood = 'comfy' | 'cold' | 'hot' | 'dry' | 'humid' | 'lost'

const judge = (temp: number, humidity: number): Mood =>
  temp < 190 ? 'cold' : temp > 260 ? 'hot' : humidity < 300 ? 'dry' : humidity > 600 ? 'humid' : 'comfy'

/** Near a limit the old mood stays, so sensor noise does not make it flicker. */
export function next_mood(old: Mood, temp: number, humidity: number): Mood {
  for (const dt of [-2, 2]) for (const dh of [-10, 10]) if (judge(temp + dt, humidity + dh) === old) return old
  return judge(temp, humidity)
}

/** 224 to '22.4' */
export const tenths = (v: number) => (v / 10).toFixed(1)

/** Rounds down to a multiple of `step`, also below zero. */
export const floor_to = (v: number, step: number) => Math.floor(v / step) * step
