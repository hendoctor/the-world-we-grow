import { REGION } from '../world/basin'
import { roadway } from '../world/landmarks'
import { archRadius, springLine, trunkHeight } from '../world/bridge'
import { bridgeDeck } from '../world/inventory'
import { clamp, mix, smooth, type Point, type XZ } from './math'
import type { Capsule } from './collision'

// Geometry follows creations.culvert and placements.culvertPlan. Use the inner
// chord of the smallest stone, with the deepest arch edge, for a safe opening.
const centreZ = -REGION.dam
const halfDeck = 4.44,
  halfWidth = 2.13,
  halfArch = 2.21
const bank = 2.35,
  rampEnd = 5.47
const lip = 3.465
// A jump out of the channel can rise above the deck threshold while
// still facing solid masonry. Keep the approach on its original level
// through both impulses. A walk or jump on the ramps uses their height.
export function belowDeck(p: Point & { launchY?: number }) {
  const level = bank - 0.24
  return p.y < level || (p.launchY !== undefined && p.launchY < level && Math.abs(p.x - roadway) < halfDeck)
}
export const nearBridge = (p: XZ, pad = 0) =>
  Math.abs(p.z - centreZ) < halfArch + pad && Math.abs(p.x - roadway) < 5.88 + pad
// Anticipate the narrows before the camera arm can touch the portal.
// Stay in the low pose while either end of the boom straddles the arch.
export function tunnelWeight(p: Point, end = 8.6) {
  return (
    (1 - smooth(2.94, end, Math.abs(p.z - centreZ))) *
    (1 - smooth(1.62, 3.6, Math.abs(p.x - roadway))) *
    (1 - smooth(0.72, 2.1, p.y))
  )
}
// Stow upper sprays as the crown reaches the opening. Leave the root
// footprint, working shoulder, reach and game collider in world units.
export function crownTuck(p: Point, scale: number) {
  if (!nearBridge(p, 3) || p.y > 1.1) return 0
  const room = soffit(p.x, centreZ, 0.54) - p.y
  return tunnelWeight(p, 5.1) * clamp(1 - room / (3.35 * scale), 0, 0.52)
}
function legacyArch(c: Capsule) {
  const wall = c.source
  return wall && 'tag' in wall && wall.tag === 'wall' && Math.abs(wall.a.z - centreZ) < 4
}

/** One continuous walking grade over the two exposed stair noses. Feet
 * below this surface cannot acquire the deck through the arch. */
export function bridgeTop(x: number, z: number) {
  const u = Math.abs(x - roadway)
  if (Math.abs(z - centreZ) > halfWidth || u > rampEnd) return -Infinity
  return mix(bridgeDeck, bank, clamp((u - halfDeck) / (rampEnd - halfDeck)))
}

/** Height above the creek datum at the widest point of a vertical cylinder. */
export function soffit(x: number, z: number, radius: number) {
  if (Math.abs(z - centreZ) > halfArch + radius || Math.abs(x - roadway) > 5.34 + radius) return Infinity
  const edge = Math.abs(x - roadway) + radius
  if (edge >= archRadius) return -Infinity
  return springLine + Math.sqrt(archRadius ** 2 - edge ** 2)
}
// The working trunk fits beneath the voussoirs. The upper sprays bend.
// Keep a little space above the 1.87 m kinematic body.
export { trunkHeight }
/** The rejected move crossed the front of the arch, or approached the
 * curved soffit from inside. Project along the surface that was met first.
 * Using the side normal outside the mouth discarded the player's attempt
 * to steer toward the opening, leaving diagonal stick input pinned in place.
 */
export function vaultNormal(from: Point, to: XZ, r: number, ground: (x: number, z: number) => number): XZ {
  const mouth = halfArch + r
  if (Math.abs(from.z - centreZ) > mouth && Math.abs(to.z - centreZ) <= mouth)
    return { x: 0, z: Math.sign(from.z - centreZ) }
  const side = Math.sign(to.x - roadway),
    dz = to.z - from.z
  // The stream bed rises and falls under the barrel. Even a straight
  // heading can approach a gently narrowing wall. Estimate the tangent
  // from the actual next bed height, then sweep that tangent as usual.
  // No steering force in free water, at a step or into a vertical jamb.
  if (side && Math.abs(dz) > 0.001 && Math.abs(from.z - centreZ) <= mouth) {
    const y = ground(from.x, to.z)
    if (y > from.y && y - from.y < Math.abs(dz) * 1.06) {
      const top = Math.max(0, y + trunkHeight - springLine)
      const edge = Math.sqrt(Math.max(0, archRadius * archRadius - top * top))
      const inset = Math.abs(from.x - roadway) + r - edge
      if (inset > 0 && inset < 0.86 * Math.abs(dz)) {
        const slope = (inset + 0.00008) / dz
        const scale = 1 / Math.hypot(1, slope)
        return { x: side * scale, z: slope * scale }
      }
    }
  }
  return { x: side, z: 0 }
}
const wall = (x: number, z: number, xx: number, zz: number, radius = 0): Capsule => ({
  id: 'bridge',
  a: { x: roadway + x, z: centreZ + z },
  b: { x: roadway + xx, z: centreZ + zz },
  radius,
})
const curbs = [-1, 1].map((s) => wall(-4.49, s * 1.89, 4.545, s * 1.89, 0.27))
/** Replace the old four full-height authoring capsules for locomotion.
 * The original anchors stay in the inventory for grip and route selection. */
export function bridgeObstacles(p: Point, shapes: Capsule[]) {
  if (!nearBridge(p, 2)) return shapes
  const out = shapes.filter((c) => !legacyArch(c))
  if (!belowDeck(p)) {
    if (p.y < lip - 0.025) out.push(...curbs)
    return out
  }
  const top = Math.max(0, p.y + trunkHeight - springLine)
  // At the deepest part of the trough the circular crown would
  // allow the shoulders to press into the much steeper stone footing.
  const clear = Math.min(1.64, Math.sqrt(Math.max(0, archRadius ** 2 - top ** 2)))
  for (const side of [-1, 1]) {
    const inner = clear * side,
      outer = 5.34 * side
    out.push(wall(inner, -halfArch, inner, halfArch), wall(outer, -halfArch, outer, halfArch))
    for (const face of [-halfArch, halfArch]) out.push(wall(inner, face, outer, face))
  }
  return out
}

/** Clip the full segment origin + t*delta, 0 <= t <= limit. Return the
 * earliest safe t for a sphere of radius r. A ray along the hollow centre
 * stays free. Crossing the inner vault, slab, step or parapet shortens it. */
export function bridgeArm(o: Point, d: Point, r: number, limit = 1) {
  if (!nearBridge(o, Math.max(Math.abs(d.x), Math.abs(d.z)) + r)) return limit
  const x = o.x - roadway,
    z = o.z - centreZ
  let enter = 0,
    leave = limit
  const clip = (s: number, v: number, lo: number, hi: number) => {
    if (Math.abs(v) < 1e-9) {
      if (s < lo - r || s > hi + r) leave = -1
    } else {
      const a = (lo - r - s) / v,
        b = (hi + r - s) / v
      enter = Math.max(enter, Math.min(a, b))
      leave = Math.min(leave, Math.max(a, b))
    }
  }
  const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number) => {
    enter = 0
    leave = limit
    clip(x, d.x, cx - hx, cx + hx)
    clip(z, d.z, cz - hz, cz + hz)
    clip(o.y, d.y, cy - hy, cy + hy)
    if (enter <= leave) limit = enter
  }
  clip(x, d.x, -halfDeck, halfDeck)
  clip(z, d.z, -halfArch, halfArch)
  clip(o.y, d.y, -5, bridgeDeck)
  if (enter <= leave) {
    const inside = (t: number) =>
      (x + d.x * t) ** 2 + Math.max(0, o.y + d.y * t - springLine) ** 2 < (archRadius - r) ** 2
    if (!inside(enter)) limit = enter
    else if (!inside(leave)) {
      // The hollow is convex, so there can be only one exit after entry.
      for (let i = 0; i < 14; i++) {
        const t = (enter + leave) / 2
        if (inside(t)) enter = t
        else leave = t
      }
      limit = enter
    }
  }
  for (const s of [-1, 1]) {
    box(0.0275, 3.31, s * 1.89, 4.853, 0.155, 0.27)
    for (let i = 0; i < 3; i++) box(s * (4.5 + i * 0.54), 1.29 - 0.2 * i, 0.19, 0.295, 1.57 - i * 0.19, 1.955)
  }
  return limit
}
