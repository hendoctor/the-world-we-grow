import { clamp, distance, smooth, type XZ } from '../game/math'
import { listenAt, personal, type Range } from './habitat'
import type { Presence, Visitor } from './species'

// One impulse per simulation step. Pass a number for a sound at Cedar's
// feet, or a point for a branch breaking or a stone landing elsewhere.
export type Noise = number | (XZ & { strength: number })
export type Memory = [mark: number, confidence: number, visit: number]
const pace = {
  deer: { seconds: 5.5, gain: 18, ease: 0.92 },
  fox: { seconds: 6, gain: 16, ease: 0.85 },
  rabbit: { seconds: 4.5, gain: 21, ease: 1 },
  bear: { seconds: 8, gain: 11, ease: 0.55 },
}
type Senses = { range: number; intensity: number; sight: number; ear: number; approach: number }

// Per-resident memory. Only the outcome of a visit survives a save, never
// a clock, a path, a sound in flight or a partially earned encounter.
export class Familiarity {
  private points = 0
  private visit = 0 // 0 available, 1 calm, -1 startled
  private away = 0
  private observed = 0
  private quiet = 0
  signal = 0
  readonly origin = { x: 0, z: 0 }

  constructor(readonly site: Range) {}
  get trust() {
    return this.points / 100
  }
  memory(): Memory | undefined {
    return this.points || this.visit ? [this.site.mark, this.points, this.visit] : undefined
  }
  remember(data: unknown) {
    if (!Array.isArray(data) || data.length !== 3 || data[0] !== this.site.mark) return
    const [, score, visit] = data
    if (!Number.isInteger(score) || score < 0 || score > 100 || ![-1, 0, 1].includes(visit)) return
    this.points = score
    this.visit = visit
    this.away = this.observed = 0
  }
  private leave(dt: number) {
    this.observed = this.quiet = 0
    if (!this.visit) return
    this.away += dt
    if (this.away >= 8) this.visit = 0
  }
  asleep(dt: number) {
    this.leave(dt)
    this.signal = 0
  }
  private hear(a: Visitor, source: XZ, loudness: number, attenuation = 1) {
    if (
      !(loudness > this.signal) ||
      !Number.isFinite(loudness) ||
      !Number.isFinite(source.x) ||
      !Number.isFinite(source.z)
    )
      return
    const k = a.kind
    const gain = smooth(listenAt[k] * 1.2, personal[k] * 0.72, distance(a, source))
    const heard = clamp(loudness) * gain * attenuation
    if (heard > this.signal) {
      this.signal = heard
      this.origin.x = source.x
      this.origin.z = source.z
    }
  }
  private reward(restoration: number) {
    const healed = Number.isFinite(restoration) ? clamp(restoration) : 0
    return Math.round(pace[this.site.kind].gain * (1 + 0.58 * healed))
  }
  startle(restoration: number) {
    if (this.visit === -1) return
    // A visit that ends in a chase cannot keep a habitat bonus.
    this.points = Math.max(
      0,
      this.points - (this.visit === 1 ? this.reward(restoration) : pace[this.site.kind].gain),
    )
    this.visit = -1
  }
  // Returns the degree of relaxation. Animals can resume browsing sooner
  // around a familiar, slow-moving Cedar, but never ignore a rush or impact.
  observe(a: Visitor, o: Presence, p: Senses, dt: number, noise: Noise, restoration: number) {
    // Hold brief splashes between staggered perception checks. A distant
    // branch snapping must never drown out Cedar's nearby landing.
    this.signal = Math.max(0, this.signal - dt * 0.37)
    if (o.impact > this.signal) this.hear(a, o, o.impact, p.ear)
    if (typeof noise === 'number') {
      if (noise > this.signal) this.hear(a, o, noise, p.ear)
    } else if (noise) this.hear(a, noise, noise.strength)
    const k = a.kind,
      habit = pace[k],
      room = personal[k]
    const speed = Math.hypot(o.vx, o.vz)
    const still = o.grounded && o.impact < 0.04 && this.signal < 0.08
    const ease = this.trust * habit.ease
    this.quiet = still && speed < 0.071 + 0.83 * ease ? this.quiet + dt : 0
    const far = listenAt[k] * 1.16
    if (p.range > far && distance(o, this.site.home) > far) this.leave(dt)
    else {
      this.away = 0
      const rush = speed > 3.5 && p.approach > 0.25 && p.range < room * 1.35 && p.intensity > 0.28
      if (
        rush ||
        p.range < room * (k === 'bear' ? 0.78 : 0.62) ||
        (p.range < listenAt[k] && this.signal > 0.45)
      )
        this.startle(restoration)
      const calm =
        !this.visit &&
        still &&
        speed <= 0.72 &&
        p.approach < 0.28 &&
        p.sight > 0.18 &&
        p.intensity > 0.09 &&
        p.range >= room &&
        p.range < listenAt[k] * 0.93 &&
        a.mode !== 'shelter' &&
        a.mode !== 'withdraw'
      this.observed = calm ? this.observed + dt : 0
      if (this.observed >= habit.seconds) {
        this.points = Math.min(100, this.points + this.reward(restoration))
        this.visit = 1
      }
    }
    return smooth(3.48 - 2.65 * ease, 13.2 - 9.76 * ease, this.quiet) * smooth(0.591, 1.02, p.range / room)
  }
}
