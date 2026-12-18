import { clamp, distance, smooth, type XZ } from '../game/math'
import type { Species, Visitor } from './species'

// Leaf litter, not vocalizations. The same contact schedule drives both
// the paw animation and these short, quiet, band-limited transients.
const fall: Record<Species, [number, number, number, number]> = {
  deer: [14, 0.044, 706, 0.106],
  fox: [9, 0.026, 1090, 0.087],
  rabbit: [5, 0.017, 1430, 0.057],
  bear: [17, 0.049, 358, 0.174],
}
export function foley(a: Visitor, o: XZ, yaw: number, visibility: number) {
  const [range, strength, hz, span] = fall[a.kind]
  const d = distance(a, o)
  if (d >= range || a.speed < 0.22) return null
  const occlusion = 0.46 + 0.54 * clamp(visibility)
  const pan = clamp(
    ((a.x - o.x) * Math.cos(yaw) + (a.z - o.z) * Math.sin(yaw)) / Math.max(0.92, d),
    -0.83,
    0.83,
  )
  const travel = 0.52 + 0.48 * smooth(0.19, 2.56, a.speed)
  const gain = (strength * occlusion * travel * (1 - smooth(0.26 * range, range, d))) / (1 + 0.157 * d)
  if (gain < 0.0015) return null
  return { pan, gain, hz: hz * occlusion, span }
}
