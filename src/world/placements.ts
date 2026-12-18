import { random, TAU } from '../game/math'
import { FARM, REGION, atCreek, floor, groundPoint } from './basin'
import { orchard } from './landmarks'

// Both builders start with the original v4 PRNG streams. Rendering and
// physics use the very same placements, regardless of graphics setting.
export function culvertPlan() {
  const r = random(783)
  const stones = Array.from({ length: 23 }, () => ({
    shade: 0.8 + 0.32 * r(),
    outer: 2.74 + 0.064 * r(),
    inner: 2.11 + 0.021 * r(),
    edge: 2.16 + 0.043 * r(),
  }))
  const rubble = [-1, 1].flatMap((side) =>
    Array.from({ length: 25 }, () => {
      const p = atCreek(REGION.dam - 1.2 - r() * 6, side * (2.26 + r() * 2.5))
      const rx = 0.16 + 0.44 * r()
      return { ...p, y: floor(p.x, p.z), rx, h: 0.85 * rx, rz: rx, seed: r() * 6, shade: 0.78 + 0.41 * r() }
    }),
  )
  return { stones, rubble, r }
}
const orchardRng = random(15388)
export const trays = Array.from({ length: 6 }, (_, i) =>
  [0, 1, 2, 3, 7, 8, 9, 10].map((j) => {
    const p = { x: FARM.x + 8 + i * 1.76, z: FARM.z - 10 + j * 1.91 }
    const n = 2 + Math.floor(orchardRng() * 5)
    return { ...p, i, j, n, y: floor(p.x, p.z) + 0.035 + 0.17 * n + 0.0395 }
  }),
).flat()
export const fruitTrees = orchard.map((p) => {
  const root = groundPoint(p)
  const elbow = { x: p.x - 0.19, y: root.y + 1.71, z: p.z + 0.18 }
  const forks = Array.from({ length: 8 }, (_, j) => {
    const a = (j * TAU) / 8
    const tip = {
      x: p.x + 1.93 * Math.cos(a),
      y: root.y + 2.82 + orchardRng() * 0.63,
      z: p.z + 1.93 * Math.sin(a),
    }
    const leaves = Array.from({ length: 4 }, () => [
      0.27 * orchardRng(),
      0.94 * orchardRng(),
      0.14 * orchardRng(),
    ])
    return { tip, leaves }
  })
  return { p, root, elbow, forks }
})
