import { random } from '../game/math'
import { bankDistance, trailDistance, floor, inBounds } from './basin'
import { houseBounds } from './housePlan'
import grid from './stone-seeds.json'

// Use v4's least dense common arrangement for the persistent layer.
// Richer tiers still draw the extra small gravel without adding targets.
// Recreate the v4 stream offsets with tools/stone-seeds.mjs.
export function fieldstones(cx: number, cz: number, detail = false) {
  const r = random(84771 + cx * 73 + cz * 10097)
  const skip = grid.counts[cz - grid.minZ]?.[cx - grid.minX] ?? 0
  for (let n = 0; n < skip; n++) r()
  const out = []
  for (let i = 0; i < (detail ? 34 : 17); i++) {
    const x = cx * 12 + 12 * r(),
      z = cz * 12 + 12 * r()
    const bank = bankDistance(x, z),
      path = trailDistance(x, z)
    if (houseBounds({ x, z }, 0.25) || (bank > 2.65 && r() < 0.72) || bank < -1.2) continue
    const size = (0.053 + r() ** 3 * 0.62) * (bank < 1.83 ? 1 : 0.69) * (path < 1.8 ? 0.15 : 1)
    const rx = i < 17 ? size : Math.min(0.171, size)
    const h = rx * (0.65 + 0.32 * r()),
      shade = 0.7 + r() * 0.55,
      seed = r() * 8.17
    out.push({ x, y: floor(x, z) + 0.045, z, rx, h, rz: 0.79 * rx, seed, shade })
  }
  return out
}
export function* fieldHolds() {
  for (let cx = grid.minX; cx < grid.maxX; cx++)
    for (let cz = grid.minZ; cz < grid.maxZ; cz++)
      for (const p of fieldstones(cx, cz)) if (p.rx >= 0.173 && inBounds(p.x, p.z)) yield p
}
