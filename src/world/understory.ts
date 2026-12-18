import { houseBounds } from './housePlan'
import { floor, bankDistance, trailDistance, REGION } from './basin'
import { random, noise, TAU, clamp, type Point } from '../game/math'

export type Tuft = Point & {
  index: number
  type: number
  height: number
  half: number
  body: number
  angle: number
  tone: number
}
const patches = new Map<number, { limit: number; plants: Tuft[] }>()
// The first 148 placements are shared across quality levels. Draw more
// blades on faster GPUs without changing what an animal or Cedar hears.
export function meadow(cx: number, cz: number, limit: number) {
  const key = cx + cz * 1024
  const last = patches.get(key)
  if (last && last.limit >= limit) return last.plants
  const plants: Tuft[] = []
  const r = random(84771 + cx * 73 + cz * 10097)
  const size = 12
  const x0 = cx * size,
    z0 = cz * size
  for (let i = 0; i < limit; i++) {
    const x = x0 + size * r(),
      z = z0 + size * r()
    const path = trailDistance(x, z),
      bank = bankDistance(x, z)
    if (houseBounds({ x, z }, 0.36) || bank < -0.46 || path < 0.69 || Math.abs(REGION.dam + z) < 2.2) continue
    const h = floor(x, z)
    const body = noise(0.38 * x, 0.38 * z)
    const y = h - 0.067
    let height = 0.165 + 0.43 * body + 0.17 * r()
    let type = 0
    const rolls = r()
    if (bank < 0.42) {
      if (r() < 0.68) continue
      type = r() < 0.43 ? 4 : 3
      height *= 1.66
    } else if (rolls < 0.081) {
      type = 1
      height *= 1.29
    } else if (rolls < 0.14) {
      type = 3
      height *= 1.5
    } else if (rolls < 0.17 && body > 0.31) {
      type = noise(x * 0.15, z * 0.15) > 0.51 ? 2 : 12
      height *= 1.44
    }
    if (path < 1.2) height *= 0.52
    const a = r() * TAU

    plants.push({
      x,
      y,
      z,
      index: i,
      height,
      type,
      body,
      angle: a,
      tone: 0.73 + 0.45 * r(),
      half: height * (type === 0 ? 0.73 : type === 1 ? 0.75 : 0.54),
    })
  }
  if (patches.size >= 52 && !last) patches.delete(patches.keys().next().value!)
  patches.set(key, { limit, plants })
  return plants
}
export function brushAt(p: Point) {
  const reach = 1.3
  let strength = 0,
    dx = 0,
    dz = 0
  for (let i = Math.floor((p.x - reach) / 12); i <= Math.floor((p.x + reach) / 12); i++)
    for (let j = Math.floor((p.z - reach) / 12); j <= Math.floor((p.z + reach) / 12); j++)
      for (const t of meadow(i, j, 148)) {
        if (t.index >= 148) break
        const x = t.x - p.x,
          z = t.z - p.z
        if (Math.abs(x) > reach || Math.abs(z) > reach || p.y > t.y + t.height || p.y < t.y - 0.46) continue
        const reach2 = (t.half + 0.42) ** 2
        const d = x * x + z * z
        if (d > reach2) continue
        const weight = clamp((t.height - 0.12) * 1.42) * (1 - d / reach2)
        if (weight > strength) {
          strength = weight
          dx = x
          dz = z
        }
      }
  return strength > 0.07 ? { strength, dx, dz } : undefined
}
