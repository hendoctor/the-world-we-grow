import type { Tier } from './lighting'

// Rendering is measured in whole frame intervals. Thread counts and driver
// names do not say how much of a shared GPU the game actually has. Both
// automatic detail tiers share shader programs. Everything above them is
// still available by explicit choice in Settings.
const steps: readonly { tier: Tier; pixels: number }[] = [
  { tier: 'software', pixels: 108000 },
  { tier: 'software', pixels: 164000 },
  { tier: 'software', pixels: 249000 },
  { tier: 'light', pixels: 370000 },
  { tier: 'light', pixels: 535000 },
  { tier: 'light', pixels: 750000 },
]

export class FrameBudget {
  private level: number
  private ceiling: number
  private samples = 0
  private misses = 0
  private stalls = 0
  private stable = 0
  private settle = 2
  private constrained = false
  private slow = 0
  private slowWindows = 0
  constructor(slowDriver = false) {
    this.level = slowDriver ? 1 : 3
    this.ceiling = slowDriver ? 2 : steps.length - 1
  }
  get tier() {
    return steps[this.level].tier
  }
  get pixels() {
    return this.constrained ? 81600 : steps[this.level].pixels
  }
  ratio(width: number, height: number, dpr: number, tierCap: number) {
    const full = Math.max(1, Math.min(tierCap, width * height * dpr * dpr))
    return Math.min(1, Math.sqrt(this.pixels / full))
  }
  resume() {
    // Never count the pause, a context restoration or a shader warmup as
    // slow gameplay. Keep the last sustainable level when coming back.
    this.slow = this.slowWindows = 0
    this.samples = this.misses = this.stalls = this.stable = 0
    this.settle = 2
  }
  sample(ms: number, idle: boolean) {
    if (!Number.isFinite(ms) || ms < 1) return false
    if (this.settle > 0) {
      this.settle--
      return false
    }
    this.samples++
    if (ms > 29) this.misses++
    if (ms > 40) this.slow++
    this.stalls = ms > 70 ? this.stalls + 1 : 0
    // Promote only during a long quiet window. A rejected promotion locks
    // that step out until a new session, avoiding repeated GPU reallocations.
    if (ms > 25 || !idle) this.stable = 0
    else this.stable += ms
    // Only trade the last quarter of the low preset's pixels when it
    // still cannot make 25 Hz across three consecutive windows. Keep
    // the UI native and allow the image to recover in a calm interval.
    if (this.level === 0) {
      if (this.samples >= 24) this.slowWindows = this.slow >= 12 ? this.slowWindows + 1 : 0
      if (this.constrained ? this.stable > 3100 : this.slowWindows >= 3) {
        this.constrained = !this.constrained
        this.resume()
        return true
      }
    }
    let target = this.level
    if (this.stalls >= 3) target = Math.max(0, this.level - (ms > 115 ? 3 : 2))
    else if (this.samples >= 24 && this.misses >= 9) target = Math.max(0, this.level - 1)
    else if (this.stable > 3100) target = Math.min(this.ceiling, this.level + 1)
    if (this.samples >= 24) this.samples = this.misses = this.slow = 0
    if (target === this.level) return false
    if (target < this.level) this.ceiling = Math.min(this.ceiling, this.level - 1)
    this.level = target
    this.resume()
    return true
  }
}
