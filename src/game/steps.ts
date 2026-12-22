import type { Adventure } from './adventure'
import { fastStride, footContact, soleHeight } from './body'
import type { Footing } from './contacts'
import type { Point } from './math'

export interface Footprint extends Point {
  surface: Footing
  side: number
  sprint: boolean
  speed: number
  depth: number
  impact: number
}

// A frame can contain several fixed steps. Resolve the landing and the
// leading sole *now*, before the character can move onto the next surface.
export function footprint(g: Adventure, single = false): Footprint {
  const a = g.actor
  const speed = Math.hypot(a.vx, a.vz)
  const foot = single ? footContact(a) : undefined
  const side = foot ? (foot.index ? 1 : -1) : 0
  const { x, z } = foot ?? a
  const y = single ? soleHeight(a.y, g.contacts.support(x, z, a.y)) : a.y
  const wet = g.water && y <= 0.03
  const surface = wet && !single ? 'water' : g.contacts.substrate({ x, z }, wet, y)
  return {
    x,
    y,
    z,
    surface,
    side,
    sprint: fastStride(a.growth, speed, wet),
    speed,
    depth: wet ? Math.max(0, -y) : 0,
    impact: g.motion.landingSpeed,
  }
}
