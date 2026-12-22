import { clamp } from '../game/math'

// Wheel units differ between a notched mouse, trackpad and Firefox.
// Positive travel is away from the player. Leave browser zoom chords alone.
export function wheelTravel(e: Pick<WheelEvent, 'deltaY' | 'deltaMode'>) {
  if (!Number.isFinite(e.deltaY)) return 0
  const pixels = e.deltaY * (e.deltaMode === 2 ? 320 : e.deltaMode === 1 ? 32 : 1)
  return clamp(pixels * 0.0048, -1.6, 1.6)
}

// Only a deliberate lateral finish on a held prop is a throw. A long slow
// drag can end in a flick. A pause, downward pull or cancellation cannot.
type Pixel = { x: number; y: number; at: number }
export class Finish {
  private path: Pixel[] = []
  move(x: number, y: number, at: number) {
    this.path.push({ x, y, at })
    while (this.path.length > 2 && this.path[1].at < at - 84) this.path.shift()
  }
  release(at: number) {
    const end = this.path.at(-1)
    if (!end || at - end.at > 44 || at < end.at) return
    for (let i = this.path.length - 2; i >= 0; i--) {
      const p = this.path[i]
      const dt = end.at - p.at
      if (dt > 120) break
      const dx = end.x - p.x, dy = end.y - p.y
      if (Math.abs(dx) >= Math.max(58, dt * 1.05, Math.abs(dy) * 2.2))
        return dx > 0 ? 1 : -1
    }
  }
}
