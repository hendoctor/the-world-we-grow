import type { Adventure } from './adventure'
import { builds, sizeAt, stanceTime, stride } from './body'
import type { Footing } from './contacts'
import { clamp, type Point } from './math'
import { sprintScale, traits } from './motion'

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
  const jog = traits(a.growth).speed
  const fast = clamp((speed / jog - 1) / (sprintScale - 1))
  const phase = Math.floor(2 * a.gait)
  const side = single ? (phase % 2 ? 1 : -1) : 0
  const dx = side * builds[a.id].stance * sizeAt(a.growth)
  const ahead =
    single && speed > 0.1
      ? (stride(a.id, fast) * (0.5 * stanceTime(a.id, fast) - (a.gait - 0.5 * phase))) / speed
      : 0
  const x = a.x + dx * Math.cos(a.yaw) + a.vx * ahead
  const z = a.z + dx * Math.sin(a.yaw) + a.vz * ahead
  const y = single ? clamp(g.contacts.support(x, z, a.y), a.y - 0.23, a.y + 0.26) : a.y
  const wet = g.water && y <= 0.03
  const surface = wet && !single ? 'water' : g.contacts.substrate({ x, z }, wet, y)
  return {
    x,
    y,
    z,
    surface,
    side,
    sprint: a.sprinting,
    speed,
    depth: wet ? Math.max(0, -y) : 0,
    impact: g.motion.landingSpeed,
  }
}
