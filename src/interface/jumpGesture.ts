// Only unclaimed touches on open ground can form a pair. Each completed
// pair is consumed, so a triple tap can never fire the aerial kick.
type Tap = { x: number; y: number; at: number }
export class JumpGesture {
  private down?: Tap
  private previous?: Tap

  clear() {
    this.down = this.previous = undefined
  }
  start(x: number, y: number, at: number) {
    this.down = { x, y, at }
  }
  move(x: number, y: number) {
    if (this.down && Math.hypot(x - this.down.x, y - this.down.y) > 11) this.clear()
  }
  finish(x: number, y: number, at: number) {
    this.move(x, y)
    const p = this.previous,
      start = this.down
    this.clear()
    if (!start || at - start.at > 210 || at < start.at) return false
    if (p && start.at >= p.at && start.at - p.at <= 265 && Math.hypot(p.x - x, p.y - y) <= 38) return true
    this.previous = { x, y, at }
    return false
  }
}
