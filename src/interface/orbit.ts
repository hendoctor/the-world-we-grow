import { smooth } from '../game/math'

// Speeds are radians per second. The hand always has 1:1 control of the
// configured pixel-to-angle mapping. Only the release has a speed threshold.
const windowMs = 64
const damping = 10.5
const stopAfter = 0.55
type Sample = { at: number; x: number; y: number }

export class Orbit {
  private trail: Sample[] = []
  private vx = 0
  private vy = 0
  private elapsed = 0
  yaw = 0
  pitch = 0

  stop() {
    this.vx = this.vy = this.elapsed = 0
    this.trail.length = 0
  }

  begin(at: number) {
    this.stop()
    this.trail.push({ at, x: 0, y: 0 })
  }

  move(dx: number, dy: number, at: number) {
    const t = this.trail
    const last = t.at(-1)
    if (!last || (!dx && !dy) || !Number.isFinite(dx + dy + at)) return
    if (at <= last.at) {
      last.x += dx
      last.y += dy
    } else {
      t.push({ at, x: last.x + dx, y: last.y + dy })
      while (t.length > 2 && t[1].at < at - windowMs) t.shift()
    }
  }

  release(at: number) {
    const t = this.trail
    const end = t.at(-1)
    if (t.length < 2 || !end || at - end.at > 60 || at < end.at) return this.stop()
    // Interpolate the start of the window. Packet coalescing and a display
    // running at 30 or 120 Hz should give the same throw for the same stroke.
    const a = t[0], b = t[1]
    const span = Math.min(windowMs, end.at - a.at)
    const part = (end.at - span - a.at) / (b.at - a.at)
    const dx = end.x - (a.x + (b.x - a.x) * part)
    const dy = end.y - (a.y + (b.y - a.y) * part)
    const rate = 1000 / Math.max(20, span)
    const speed = Math.hypot(dx, dy) * rate
    const weight = smooth(1.15, 3.5, speed) * (1 - smooth(14, 60, at - end.at))
    const carry = rate * weight * Math.min(0.64, 3.6 / Math.max(0.001, speed))
    this.elapsed = 0
    this.vx = dx * carry
    this.vy = dy * carry * 0.48
    t.length = 0
  }

  step(seconds: number) {
    const dt = Math.min(seconds, stopAfter - this.elapsed)
    const scale = Math.exp(-damping * dt)
    const area = (1 - scale) / damping
    this.yaw = this.vx * area
    this.pitch = this.vy * area
    this.vx *= scale
    this.vy *= scale
    this.elapsed += dt
    if (this.elapsed >= stopAfter) this.vx = this.vy = 0
  }
}
