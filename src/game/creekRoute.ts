import type { Adventure } from './adventure'
import { distance, smooth, clamp, type XZ } from './math'
import { type Intent, STEP } from './contracts'
import { inReach, workingBank } from '../world/bridge'
import { bankDistance, riverbed } from '../world/basin'

// Cedar plants one of its own cones in bank soil. This little foothold is
// deliberately separate from the winged seed that belongs beside Redwood.
export class CreekRoute {
  anchor?: XZ
  growth = 0
  // A short-lived result for a deliberate attempt. Never saved as quest state.
  note?: { kind: 'joined' | 'soil' | 'still' | 'near' | 'free'; until: number }
  private quiet = 0
  private openTime = 0
  constructor(p?: XZ) {
    if (
      p &&
      Number.isFinite(p.x) &&
      Number.isFinite(p.z) &&
      distance(p, workingBank) <= 6.5 &&
      riverbed(p.x, p.z) > 0.05 &&
      bankDistance(p.x, p.z) > 0
    ) {
      this.anchor = { x: p.x, z: p.z }
      this.growth = 1
    }
  }
  purchase(p: XZ) {
    return this.anchor
      ? smooth(0.28, 0.92, this.growth) * (1 - smooth(1.07, 3.35, distance(p, this.anchor)))
      : 0
  }
  plant(g: Adventure, key: Intent) {
    const asked = key.plant && !g.story.peel && distance(g.actor, workingBank) <= 5.75
    if (this.note && g.ticks >= this.note.until) this.note = undefined
    if (this.anchor) {
      if (asked) this.note = { kind: this.purchase(g.actor) > 0.38 ? 'joined' : 'near', until: g.ticks + 120 }
      this.growth = clamp(this.growth + STEP * 0.97)
      return
    }
    const a = g.actor
    if (
      g.story.peel ||
      !a.grounded ||
      distance(a, workingBank) > 5.75 ||
      g.traverse.hanging ||
      g.gesture ||
      g.branch.busy ||
      Math.hypot(a.vx, a.vz) > 0.1
    ) {
      if (asked) this.note = { kind: g.branch.busy ? 'free' : 'still', until: g.ticks + 120 }
      this.quiet = 0
      return
    }
    if (asked) this.note = { kind: 'soil', until: g.ticks + 120 }
    const soil = g.contacts.substrate(a, g.water, a.y)
    if (soil !== 'earth' && soil !== 'moss') {
      this.quiet = 0
      return
    }
    this.quiet = key.brace && a.grip > 0.92 ? this.quiet + STEP : 0
    if (!key.plant && this.quiet < 1.65) return
    const dx = Math.cos(g.view.yaw) * 0.69,
      dz = Math.sin(g.view.yaw) * 0.69
    for (const sign of [1, -1]) {
      const x = a.x + dx * sign,
        z = a.z + dz * sign
      if (bankDistance(x, z) < 0.06 || riverbed(x, z) < 0.06 || Math.abs(riverbed(x, z) - a.y) > 0.43)
        continue
      this.anchor = { x, z }
      this.growth = 0.016
      this.note = { kind: 'joined', until: g.ticks + 120 }
      this.quiet = 0
      g.cue('grip')
      g.revision++
      break
    }
  }
  // Advance the chapter only once an open current AND a usable lane have
  // held steady. Movement keeps testing the real pieces even after a save.
  cleared(g: Adventure) {
    if (g.story.peel || !inReach(g.actor, 9)) return false
    const r = g.contacts.bodies.reach
    this.openTime = r && r.passage !== undefined && r.field.flux > 0.54 ? this.openTime + STEP : 0
    return this.openTime > 0.42
  }
}
