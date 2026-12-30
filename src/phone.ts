// Phones and tablets: fits the board to the screen, reads the motion sensor and keeps the screen on.
import { tilt_from_motion } from './tilt.ts'

const is_phone = matchMedia('(pointer: coarse)')
const board = document.querySelector<HTMLElement>('#board')!
const status = document.querySelector<HTMLElement>('#sensor')!

/** What the motion sensor says, null while there is none. */
export let sensor: { right: number; down: number } | null = null

function fit() {
  const css = getComputedStyle(board)
  const size = (name: string) => Number(css.getPropertyValue(name)) // set in style.css for each phone layout
  board.style.setProperty('zoom', is_phone.matches ? String(Math.min(innerWidth / size('--fit-w'), innerHeight / size('--fit-h'))) : '')
}
addEventListener('resize', fit)
is_phone.addEventListener('change', fit)
fit()

const apple = navigator.vendor.startsWith('Apple')
function on_motion(e: DeviceMotionEvent) {
  const a = e.accelerationIncludingGravity
  if (a?.x == null || a.y == null) return
  sensor = tilt_from_motion(a.x, a.y, screen.orientation?.angle ?? 0, apple)
  status.textContent = 'Tilt the phone to tilt the badge. Lock its rotation, so the picture does not turn.'
}

// iPhones and iPads stay silent until the user agrees, and ask only in answer to a tap. Others may have this too, but need no permission.
const motion = globalThis.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined

async function ask() {
  try {
    if ((await motion!.requestPermission!()) === 'granted') {
      removeEventListener('devicemotion', on_motion) // added before the permission, so start afresh
      addEventListener('devicemotion', on_motion)
    } else if (!sensor) status.textContent = 'Motion sensor refused. Close this tab and open it again to be asked again.'
    removeEventListener('click', ask)
  } catch {} // not accepted as a tap: the next one asks again
}

const keep_awake = () => {
  if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {}) // refused on low battery
}

if (is_phone.matches) {
  document.querySelector<HTMLDetailsElement>('#hardware')!.open = false
  if (!isSecureContext) status.textContent = 'No motion sensor: browsers allow it only over HTTPS (pnpm phone). Drag the screen to tilt.'
  else {
    addEventListener('devicemotion', on_motion)
    if (motion?.requestPermission) addEventListener('click', ask)
    status.textContent = motion?.requestPermission ? 'Tap the screen to allow the motion sensor.' : 'No motion sensor found. Drag the screen to tilt.'
  }
  // Tilting does not count as using the phone, so its screen would turn off during a game.
  keep_awake()
  document.addEventListener('visibilitychange', keep_awake)
}
