/** Phone acceleration (m/s², its own axes) as badge_tilt()'s g towards the screen's right and bottom edges.
 *  angle = screen.orientation.angle. Apple reports the opposite sign of everyone else. */
export function tilt_from_motion(x: number, y: number, angle: number, apple: boolean) {
  const g = (apple ? 1 : -1) / 9.81
  const right = x * g, down = -y * g // of the phone held upright
  if (angle === 90) return { right: down, down: -right }
  if (angle === 180) return { right: -right, down: -down }
  if (angle === 270) return { right: -down, down: right }
  return { right, down }
}
