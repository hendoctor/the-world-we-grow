import { body } from './body'
import { belowDeck, bridgeObstacles, bridgeTop } from './bridge'
import { type Point, type XZ, clamp, mix, direction, wrap, distance, random, smooth } from './math'
import type { Actor, Surface, View, Barrier } from './contracts'
import { add, sub, unit, forward, dot, nearest, gap, cast, segmentGap, SKIN, type Capsule } from './collision'
import type { MotionSample } from './motionSample'
import { headroom, inReach, soffit, solidDebris } from '../world/bridge'
import { bodies, radius } from './motion'
import {
  inventory,
  type Hold,
  type Inventory,
  pointAt,
  rockId,
  logId,
  bridgeDeck,
  onBridge,
  roofHeight,
  onRoof,
  span,
  stamp,
} from '../world/inventory'
import { type Plant, stemAt, stemLean, roadway, fallen } from '../world/landmarks'
import { bankDistance, trailDistance, raisedSurface, riverbed, inBounds, FARM, REGION } from '../world/basin'
import { Dynamics, type Change } from './dynamics'
import { houseBounds, woodAt } from '../world/housePlan'

export const reach = 5.8
export const vertical = (h: Hold) => h.kind === 'stem' || h.kind === 'apple' || h.kind === 'buttress'
export type Footing = 'earth' | 'moss' | 'water' | 'stone' | 'timber' | 'boards'
export const purchase: Record<Footing, number> = {
  earth: 1470,
  moss: 1240,
  water: 365,
  stone: 630,
  timber: 690,
  boards: 585,
}
export type Anchor = { h: Hold; point: Point; normal: XZ; u: number; y: number }
export const hand = (a: Actor): Point => ({
  x: a.x,
  y: a.y + body(a).socket,
  z: a.z,
})
export const length3 = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
export const projection = (p: XZ, a: XZ, b: XZ) => {
  const dir = sub(b, a)
  return clamp(dot(sub(p, a), dir) / Math.max(1e-7, dot(dir, dir)))
}
export const stemCentre = (h: Hold, y: number) => {
  if (!h.host) return { ...h.a, y }
  const t = h.host
  return stemAt(
    t,
    clamp((y - t.base) / t.height),
    stemLean(t.height, t.species === 'fir' || t.species === 'redwood', random(t.seed)()),
  )
}
function closestStack(h: Hold, p: XZ) {
  return h.stacks?.reduce((a, b) => (Math.abs(a.z - p.z) <= Math.abs(b.z - p.z) ? a : b))
}
function wallTop(h: Hold, p: XZ) {
  return h.kind === 'siding' ? roofHeight(p.z) : (closestStack(h, p)?.y ?? h.top!)
}
export function trunkRadius(h: Hold, y: number) {
  if (!h.host) return h.r
  // Follow the rendered nearTree rings. A redwood's last climbable
  // junction can be only a third of the way to its actual apex.
  const t = clamp((y - h.low!) / h.host.height)
  const k =
    t < 0.1
      ? 1
      : t < 0.31
        ? mix(1, 0.89, (t - 0.1) / 0.21)
        : t < 0.57
          ? mix(0.89, 0.65, (t - 0.31) / 0.26)
          : t < 0.76
            ? mix(0.65, 0.41, (t - 0.57) / 0.19)
            : mix(0.41, 0.18, (t - 0.76) / 0.24)
  return h.r * k
}
// Squared distance between two *finite* 3D segments, including points and
// parallel spans. Checking only a horizontal plan view hides usable holds
// above and below fence rails and old limbs.
const separation = (a: Point, b: Point, c: Point, d: Point) => {
  const ux = b.x - a.x,
    uy = b.y - a.y,
    uz = b.z - a.z
  const vx = d.x - c.x,
    vy = d.y - c.y,
    vz = d.z - c.z
  const wx = a.x - c.x,
    wy = a.y - c.y,
    wz = a.z - c.z
  const aa = ux * ux + uy * uy + uz * uz,
    ab = ux * vx + uy * vy + uz * vz,
    bb = vx * vx + vy * vy + vz * vz
  const ac = ux * wx + uy * wy + uz * wz,
    bc = vx * wx + vy * wy + vz * wz
  let s = 0,
    t = 0
  const det = aa * bb - ab * ab
  if (det > 1e-8) s = clamp((ab * bc - bb * ac) / det)
  if (bb > 1e-8) t = clamp((ab * s + bc) / bb)
  if (aa > 1e-8) s = clamp((ab * t - ac) / aa)
  return (wx + s * ux - t * vx) ** 2 + (wy + s * uy - t * vy) ** 2 + (wz + s * uz - t * vz) ** 2
}
const capsule = (h: Hold): Capsule => ({ a: h.a, b: h.b, id: h.id, radius: h.r })
const rayCaster = (a: XZ, dir: XZ, start: Point, end: Point) => {
  const s = sub(end, start),
    diff = sub(start, a)
  const n = s.x * dir.z - s.z * dir.x
  return Math.abs(n) > 0.001 ? clamp((diff.z * dir.x - diff.x * dir.z) / n) : projection(a, start, end)
}
export class Contacts {
  readonly plan: Inventory
  readonly bodies: Dynamics
  private patch: Hold[] = []
  private last = { x: 1e4, z: 1e4 }
  private version = -1
  private sampled = { x: 0, y: 0, z: 0, layout: -1 }
  constructor(
    readonly land: Surface,
    changes?: Change[],
  ) {
    this.plan = inventory(land)
    this.bodies = new Dynamics(this.plan, changes)
  }
  private absent = (p: XZ) =>
    this.bodies.changed.has('rx' in p ? rockId(p as Parameters<typeof rockId>[0]) : logId(p))
  ground(x: number, z: number, visual?: number) {
    const moved = this.bodies.changed
    if (visual !== undefined) return raisedSurface(x, z, visual, moved.size ? this.absent : undefined)
    // The motion, reach, root and HUD queries repeatedly ask about Cedar's
    // current footprint. A different set of removed supports invalidates it.
    const c = this.sampled
    if (x === c.x && z === c.z && c.layout === this.bodies.layout) return c.y
    c.x = x
    c.z = z
    c.layout = this.bodies.layout
    return (c.y = moved.size ? raisedSurface(x, z, riverbed(x, z), this.absent) : this.land.floor(x, z))
  }
  local(p: XZ) {
    if (distance(this.last, p) > 2 || this.version !== this.bodies.layout) {
      this.version = this.bodies.layout
      this.last = { x: p.x, z: p.z }
      this.patch = this.bodies
        .nearby(p, 6.5)
        .filter(
          (h) =>
            h.kind === 'bough' ||
            h.kind === 'ledge' ||
            h.kind === 'shelf' ||
            h.kind === 'chimney' ||
            h.kind === 'apple' ||
            h.kind === 'buttress' ||
            h.kind === 'rubble' ||
            h.kind === 'field' ||
            !!h.mass,
        )
    }
    return this.patch
  }
  /** Filter by approach height. Roof and branch tops do not pull a walker
   * through the ceiling. A descent can only land from above. */
  support(x: number, z: number, feet: number, visual?: number, fixedOnly = false) {
    let y = this.ground(x, z, visual)
    if (onRoof(x, z) && feet >= roofHeight(z) - 0.21) y = Math.max(y, roofHeight(z))
    const top = bridgeTop(x, z)
    if (feet >= top - 0.24) y = Math.max(y, top)
    const p = { x, z }
    for (const h of this.local(p)) {
      // A loose stone can rebound after a landing. It becomes a
      // foothold again when it settles, never a moving elevator.
      if (h.mass && (fixedOnly || (h.stone && this.bodies.active.has(h.id)))) continue
      if (
        h.mass &&
        !this.bodies.changed.has(h.id) &&
        h.kind !== 'limb' &&
        h.kind !== 'log' &&
        h.kind !== 'rubble' &&
        h.kind !== 'field'
      )
        continue
      const a = this.bodies.point(h, 0),
        b = this.bodies.point(h, 1)
      if (
        x < Math.min(a.x, b.x) - h.r - 0.26 ||
        x > Math.max(a.x, b.x) + h.r + 0.26 ||
        z < Math.min(a.z, b.z) - h.r - 0.26 ||
        z > Math.max(a.z, b.z) + h.r + 0.26
      )
        continue
      const u = projection(p, a, b),
        q = pointAt(a, b, u)
      const pad = h.kind === 'bough' ? 0.24 : 0.11
      const d = distance(p, q)
      if (d > h.r + pad) continue
      const top =
        h.top !== undefined
          ? wallTop(h, p)
          : q.y + (h.stone ? h.stone.h : h.r * (h.kind === 'bough' ? 1 - 0.64 * u : 0.85))
      if (top > y && feet >= top - (h.mass ? 0.32 : 0.23)) y = top
    }
    return y
  }
  substrate(p: XZ, water: boolean, y?: number): Footing {
    const h = this.ground(p.x, p.z)
    if (y !== undefined && y >= 12 && houseBounds(p, 1)) return 'stone'
    if (houseBounds(p, 0.13) || (onRoof(p.x, p.z) && y !== undefined && y >= roofHeight(p.z) - 0.2))
      return 'boards'
    if (y !== undefined && y > h + 0.23) {
      if (onBridge(p.x, p.z)) return 'stone'
      for (const q of this.local(p)) {
        if (!q.stone && q.kind !== 'shelf') continue
        const c = { a: this.bodies.point(q, 0), b: this.bodies.point(q, 1), radius: q.r, id: q.id }
        if (gap(p, c) < 0.16) return q.material === 'planks' ? 'boards' : 'stone'
      }
      return 'timber'
    }
    if (water && h < 0.01) return 'water'
    if (h - riverbed(p.x, p.z) > 0.05) {
      if (p.z < -7 && p.z > -36)
        for (const q of this.local(p))
          if (q.kind === 'drift' && gap(p, capsule(q)) < 0.24 && !this.bodies.changed.has(q.id))
            return 'timber'
      return 'stone'
    }
    return trailDistance(p.x, p.z) < 1.35 || bankDistance(p.x, p.z) < 0.96 ? 'earth' : 'moss'
  }
  /** Contact primitives at Cedar's current altitude, also used in
   * line-of-sight and mantle clearance checks. */
  barriers(a: Point, list: Capsule[]) {
    const out: Capsule[] = []
    for (const c of list) {
      const src = c.source
      if (!src) {
        out.push(c)
        continue
      }
      if ('base' in src) {
        if (a.y > src.base + src.height) continue
        const h = this.plan.byTree.get(src as Plant)
        if (h && a.y > src.base + 0.6) {
          const p = stemCentre(h, a.y + 0.38)
          out.push({ ...c, a: p, b: p, radius: trunkRadius(h, a.y) })
          continue
        }
      } else {
        const h = this.plan.byWall.get(src)
        if (h?.kind === 'siding' && onRoof(a.x, a.z) && a.y >= roofHeight(a.z) - 0.21) continue
        if (h && a.y >= (h.kind === 'arch' ? bridgeDeck : wallTop(h, nearest(a, c))) - 0.22) continue
      }
      out.push(c)
    }
    return out
  }
  // Cast/slide presumes a valid starting capsule. A drop beside a
  // leaning trunk, a mantle cancelled over the lip, or a v4 save in
  // a newly placed rail can introduce contact from above. Reproject
  // only the overlap. Never turn it into a launch impulse.
  separate(a: Actor, shapes: Capsule[], sweep = body(a).sweep) {
    const x = a.x,
      z = a.z
    let first: Capsule | undefined
    let other: Capsule | undefined
    for (let pass = 0; pass < 6; pass++) {
      let touched = false
      for (const c of shapes) {
        // A wider stance at the foot of the log is not a jump onto it.
        // Preserve existing support for a player already above the log.
        if (c.id === 'windfall' && (sweep <= radius || a.y > this.ground(a.x, a.z) + fallen.height * 0.5))
          continue
        const closest = nearest(a, c),
          d = distance(closest, a),
          pad = sweep + c.radius
        // A shoulder can expand by less than a tenth of a millimetre
        // as the crown unfolds. Even that overlap starts a sweep inside
        // the surface, where the ray would miss the entry entirely.
        if (d >= pad) continue
        const n = d > 1e-7 ? unit(sub(a, closest)) : forward(a.yaw + Math.PI)
        a.x = closest.x + n.x * (pad + 0.0001)
        a.z = closest.z + n.z * (pad + 0.0001)
        if (sweep > radius && c.id === 'trunk') {
          first ??= c
          // Remember the trunk that actually pushed us back into the first.
          if (!other && c !== first && gap(a, first) < sweep) other = c
        }
        touched = true
      }
      if (!touched) return shapes
    }
    // Recover a trapped stance only if both stems and every other full-size
    // obstacle were clear before projection. A nearby third contact may
    // have been resolved last, so it must never choose the pair.
    if (!first || !other || (gap(a, first) >= sweep && gap(a, other) >= sweep)) return shapes
    const passage = segmentGap(first, other)
    if (passage >= 2 * sweep) return shapes
    const start = { ...a, x, z }
    const stem = Math.max(radius, body(start).radius)
    if (shapes.some((c) => gap(start, c) < (c === first || c === other ? stem : sweep))) return shapes
    // Fit the passage with one skin to spare. Off centre, keep any unused
    // width on the far shoulder. Never fold the stem or change world geometry.
    const half = Math.max(stem, passage * 0.5 - SKIN)
    const left = Math.max(stem, gap(start, first) - SKIN)
    const right = Math.max(stem, gap(start, other) - SKIN)
    const trim = (side: number, opposite: number) =>
      Math.max(0, sweep - Math.min(side, 2 * half - Math.min(half, opposite)))
    const l = trim(left, right)
    const r = trim(right, left)
    if (first.radius < l || other.radius < r) return shapes
    a.x = x
    a.z = z
    return shapes.map((c) => {
      const tuck = c === first ? l : c === other ? r : 0
      return tuck > 0 ? { ...c, radius: c.radius - tuck } : c
    })
  }
  /** Pure movement collision shapes. Passive impulses are dispatched once
   * the movement lane resolves the actual foot travel for this tick. */
  obstacles(a: Actor, nearby: Capsule[]) {
    const out = bridgeObstacles(a, this.barriers(a, nearby))
    for (const h of this.local(a)) {
      if (!h.mass) continue
      const d = this.bodies
      const changed = d.changed.has(h.id)
      const fence = h.kind === 'post' || h.kind === 'rail'
      const jam = h.lodged || (inReach(a) && solidDebris(h))
      if (!jam && (!fence || changed)) continue
      const l = d.point(h, 0),
        r = d.point(h, 1)
      if (
        a.x < Math.min(l.x, r.x) - h.r - 0.64 ||
        a.x > Math.max(l.x, r.x) + h.r + 0.64 ||
        a.z < Math.min(l.z, r.z) - h.r - 0.64 ||
        a.z > Math.max(l.z, r.z) + h.r + 0.64
      )
        continue
      // Loose beams can rotate a little farther during the rigid-body
      // solve that follows this sweep. Reserve a centimetre of skin.
      const skin = jam && changed ? 0.01 : 0
      const c = { a: l, b: r, radius: h.r + skin, id: h.id }
      const u = projection(a, l, r)
      const p = pointAt(l, r, u)
      const top = p.y + (h.stone?.h ?? h.r)
      // There isn't room to land on a beam across the low portal. Keep
      // the sweep during a jump so descent cannot reinsert a solid inside Cedar.
      const underLintel = jam && Math.abs(p.z + REGION.dam) < 3.24 && belowDeck(a)
      if (
        (!underLintel && a.y >= top - Math.max(0.03, h.r * 0.16)) ||
        a.y + body(a).top < Math.min(l.y, r.y) - h.r
      )
        continue
      out.push(c)
    }
    return out
  }
  /** The touch envelope includes the moving shoulder during a stride.
   * Project only against the current segment and its true height. */
  sweep(a: Actor, sample: MotionSample) {
    const d = this.bodies
    const { current: foot, previous, velocity, mass } = sample
    const skin = Math.min(0.115, 0.016 + distance(previous, foot))
    for (const h of this.local(foot)) {
      if (!h.mass || (h.stone && h.mass > 35) || d.active.has(h.id)) continue
      const l = d.point(h, 0),
        r = d.point(h, 1)
      const p = pointAt(l, r, projection(foot, l, r))
      if (
        distance(p, foot) > radius + h.r + skin ||
        p.y + (h.stone?.h ?? h.r) <= foot.y + 0.043 ||
        p.y - h.r > foot.y + 1.72
      )
        continue
      const n = unit(sub(p, foot))
      const joint = h.kind === 'post' || h.kind === 'rail' || h.kind === 'snag'
      d.touch(a, h, {
        at: d.trail.now,
        position: { ...add(p, n, -h.r), y: p.y },
        velocity: { x: velocity.x, y: 0, z: velocity.z },
        direction: { ...n, y: 0 },
        kg: mass,
        material: h.stone ? 'stone' : joint ? 'joint' : 'wood',
        motion: a.sprinting ? 'sprint' : 'walk',
      })
    }
  }
  /** Transfer the signed impulse once to the closest load-bearing piece.
   * Terrain absorbs the remainder. Never multiply it across a pile. */
  landed(a: Actor, sample: MotionSample, impulseY: number) {
    const { current: foot, velocity, landingSpeed, mass } = sample
    if (!sample.landed || impulseY >= 0) return
    let support: Hold | undefined
    let height = 0,
      best = Infinity
    for (const h of this.local(foot)) {
      if (!h.mass) continue
      const l = this.bodies.point(h, 0),
        r = this.bodies.point(h, 1)
      const p = pointAt(l, r, projection(foot, l, r))
      const top = p.y + (h.stone?.h ?? h.r * 0.85)
      const offset = distance(foot, p)
      const diff = Math.abs(foot.y - top)
      if (offset > h.r + 0.11 || diff > 0.084) continue
      const cost = diff + 0.052 * offset
      if (cost > best || (cost === best && support && h.id > support.id)) continue
      best = cost
      support = h
      height = top
    }
    if (!support) return
    this.bodies.touch(a, support, {
      at: this.bodies.trail.now,
      position: { x: foot.x, y: height, z: foot.z },
      velocity: { ...velocity, y: -landingSpeed },
      direction: { x: 0, y: -1, z: 0 },
      kg: mass,
      motion: 'landing',
      material: support.stone
        ? 'stone'
        : support.kind === 'limb' || support.kind === 'log'
          ? 'wood'
          : 'joint',
      impulseY,
    })
  }
  clear(
    from: Point,
    end: Point,
    offset: number,
    except?: Hold | 'windfall',
    thickness = 0.078,
    checkMembers = false,
  ) {
    const ignore = except === 'windfall' ? undefined : except
    const d = distance(from, end)
    if (d < 0.05) return true
    const ray = unit(sub(end, from))
    for (const c of bodies(this.land, from, offset, d + 0.75)) {
      if (c.id === 'windfall' && except === 'windfall') continue
      if (c.source && (c.source === ignore?.source || (c.source === ignore?.host && ignore.kind === 'stem')))
        continue
      const hit = cast(from, ray, thickness, [c])
      if (!hit || hit.distance >= d - 0.062) continue
      const y = mix(from.y, end.y, hit.distance / d)
      const src = c.source
      if (src && 'base' in src) {
        if (y > src.base + src.height) continue
      } else if (src) {
        const other = this.plan.byWall.get(src as Barrier)
        if (other && y > wallTop(other, add(from, ray, hit.distance)) + 0.08) continue
        if (other?.kind === 'arch' && other.a.z === other.b.z) {
          const hitX = from.x + ray.x * hit.distance
          if (Math.abs(hitX - roadway) + thickness < 2.08 && y + thickness < soffit(hitX)) continue
        }
      } else if (c.id === 'windfall' && y > this.ground(c.a.x, c.a.z) + 0.9) continue
      return false
    }
    // Thin scenery screens the initial cast. Once a span is gripped,
    // sliding through its neighbours while emptying a pile is legitimate.
    if (checkMembers) {
      for (const h of this.bodies.nearby(from, d + 0.15)) {
        if (!h.draw || h.id === ignore?.id || h.stone) continue
        const a = this.bodies.point(h, 0),
          b = this.bodies.point(h, 1)
        if (
          Math.min(a.y, b.y) - h.r > Math.max(from.y, end.y) + thickness ||
          Math.max(a.y, b.y) + h.r < Math.min(from.y, end.y) - thickness
        )
          continue
        if (separation(from, end, a, b) < (h.r * 0.78 + thickness * 0.42) ** 2) return false
      }
    }
    const n = Math.ceil(d / 0.194)
    for (let i = 1; i < n; i++) {
      const u = i / n,
        p = pointAt(from, end, u)
      if (this.ground(p.x, p.z) > p.y - 0.028 && distance(p, end) > (ignore?.r ?? 0) + 0.1) return false
      if (ignore?.kind !== 'siding' && onRoof(p.x, p.z) && Math.abs(p.y - roofHeight(p.z)) < 0.16)
        return false
      if (
        ignore?.kind !== 'arch' &&
        onBridge(p.x, p.z) &&
        p.y + thickness > soffit(p.x) &&
        p.y < bridgeDeck + 0.16
      )
        return false
    }
    return true
  }
  refresh(t: Anchor) {
    const { h, u, y, normal } = t
    if (h.kind === 'stem' || h.kind === 'apple' || h.kind === 'buttress') {
      t.point = { ...add(stemCentre(h, y), normal, trunkRadius(h, y)), y }
    } else if (h.top !== undefined) {
      const line = pointAt(h.a, h.b, u)
      const depth = h.kind === 'siding' ? 0.18 : h.r
      let height = Math.min(wallTop(h, line), y)
      if (h.kind === 'shelf') {
        const stack = closestStack(h, line)
        if (stack) line.z = clamp(line.z, stack.z - 0.42, stack.z + 0.42)
        height = wallTop(h, line)
      }
      if (h.kind === 'ladder') {
        line.z = FARM.z + 2.1 + (0.066 * (height - 5.87)) / 0.327
        line.x = (line.x > (h.a.x + h.b.x) * 0.5 ? h.b : h.a).x
      }
      if (h.kind === 'siding' && h.source) {
        const grip = woodAt(h.source, line, height - 5.6)
        if (h.a.z === h.b.z) line.x = grip + FARM.x
        else line.z = grip + FARM.z
        height = Math.min(wallTop(h, line), height)
      }
      if (h.kind === 'arch' && h.a.z === h.b.z) {
        const r = 2.135 ** 2 - (line.x - roadway) ** 2
        if (r > 0) height = Math.max(height, 0.032 + Math.sqrt(r))
      }
      t.point = { ...add(line, normal, depth), y: height }
    } else {
      const p = this.bodies.point(h, u)
      if (h.stone) {
        const d = h.mass ? 0.32 : 0.5
        t.point = { ...add(p, normal, d * h.r), y: p.y + h.stone.h * (h.mass ? 0.83 : 0.79) }
      } else t.point = p
    }
    return t.point
  }
  /** Resolve the press against live bodies on the simulation tick. A stale
   * screen hit must never reach through a wall or pull a distant object. */
  grab(a: Actor, offset: number, id: string, u: number): Anchor | undefined {
    const h = this.plan.byId.get(id)
    if (!h?.mass || !Number.isFinite(u) || u < 0 || u > 1) return
    const p = this.bodies.point(h, u)
    const t: Anchor = { h, point: p, normal: unit(sub(a, p)), u, y: p.y }
    const point = this.refresh(t)
    const start = hand(a)
    if (length3(start, point) > reach || !inBounds(point.x, point.z)) return
    if (point.y < this.ground(point.x, point.z) - 0.25) return
    if (this.clear(start, point, offset, h, 0.078, true)) return t
  }
  /** A high, exposed bank lip can take a root without becoming a loose
   * body. This is a fallback after authored and geometric targets. Keep
   * shallow ground, roofs and the crossing-stone bed out of this test. */
  private bank(a: Actor, v: View, offset: number, from: Point, eye: number, dir: XZ): Anchor | undefined {
    if (
      !a.grounded ||
      !this.plan.byId.size ||
      v.pitch > 0.17 ||
      v.pitch < -0.79 ||
      a.y > this.ground(a.x, a.z) + 0.23 ||
      houseBounds(a, 4)
    )
      return
    for (let i = 0; i < 10; i++) {
      const d = 1.26 + i * 0.47
      const p = add(a, dir, d)
      const y = riverbed(p.x, p.z)
      if (!inBounds(p.x, p.z) || y < a.y + 0.86 || y < a.y + d * 0.36 || y > eye + 1.25) continue
      const grade =
        riverbed(p.x + dir.x * 0.45, p.z + dir.z * 0.45) - riverbed(p.x - dir.x * 0.45, p.z - dir.z * 0.45)
      if (grade < 0.558 || Math.abs(Math.atan2(y - eye, d) - v.pitch) > 0.21) continue
      if (this.ground(p.x, p.z) > y + 0.04 || houseBounds(p, 2) || onBridge(p.x, p.z, 1.2)) continue
      const point = { ...p, y: y + 0.067 }
      if (length3(from, point) > reach) continue
      const h: Hold = {
        id: 'bank/' + stamp(p),
        kind: 'bank',
        name: 'Steep bank',
        a: point,
        b: point,
        r: 0.066,
        material: 'earth',
        force: Infinity,
        mass: 0,
      }
      if (this.clear(from, point, offset, h, 0.078, true))
        return { h, point, normal: unit(sub(a, p)), u: 0.5, y }
    }
  }
  aim(a: Actor, v: View, offset: number, halfAngle = 0.7) {
    const start = hand(a),
      dir = forward(v.yaw)
    const eye = a.y + body(a).eyes
    const under = a.y < 0.25 && headroom(a)
    const options: { score: number; t: Anchor }[] = []
    // Aim from the actor's view axis, never from the chase-camera boom.
    // Project onto long rails and walls so the grip follows the sightline.
    for (const h of this.bodies.nearby(a, reach + 0.65)) {
      if (h.kind === 'arch' && onBridge(a.x, a.z) && a.y >= bridgeDeck - 0.24) continue
      // There is no path through a gable from inside the potting room.
      if (h.kind === 'siding' && houseBounds(a) && a.y < roofHeight(a.z) - 0.2) continue
      const b0 = this.bodies.point(h, 0),
        b1 = this.bodies.point(h, 1)
      // The underside has no climbing holds. Loose debris is reachable
      // within the barrel, never through masonry to the rails above.
      if (under && (!h.mass || Math.min(b0.y, b1.y) - h.r > soffit(a.x))) continue
      const isStem = vertical(h)
      let u = isStem ? 0 : rayCaster(a, dir, b0, b1)
      if (h.kind === 'bough') u = clamp(u, 0.29, 0.96)
      if (h.kind === 'snag' && !this.bodies.changed.has(h.id)) u = clamp(u, 0.19, 0.99)
      let line = pointAt(b0, b1, u)
      const guessed = eye + Math.tan(v.pitch) * Math.max(0.4, distance(a, line) - h.r)
      const high = h.top !== undefined ? wallTop(h, line) : line.y
      let y = h.low !== undefined ? clamp(guessed, Math.min(high, h.low + 0.48), high) : line.y
      if (isStem) line = stemCentre(h, y)
      if (h.kind === 'post' && !this.bodies.changed.has(h.id))
        u = clamp((guessed - h.a.y) / span(h), 0.12, 0.93)
      const normal = unit(sub(a, line))
      const t: Anchor = { h, point: line, u, y, normal }
      const p = this.refresh(t)
      if (!inBounds(p.x, p.z)) continue
      const d = distance(a, p),
        len = length3(start, p)
      if (d < 0.29 || len > reach) continue
      const yaw = Math.abs(wrap(direction(a, p) - v.yaw))
      const pitch = Math.abs(Math.atan2(p.y - eye, d) - v.pitch)
      // The free end of a beam remains a broad hold even in the chase
      // camera. Exact first-person aim still wins over a nearby object.
      const braced = h.lodged && !v.first
      const sweep = clamp(0.135 + (0.26 + Math.min(0.27, h.r * 0.69)) / d, 0.18, 0.52)
      if (
        yaw > Math.min(halfAngle, sweep + (braced ? 0.11 : 0)) ||
        pitch > (braced || isStem || h.top !== undefined ? 0.52 : 0.34) + (d < 1.47 ? 0.28 : 0)
      )
        continue
      // Only sample terrain after the cheap geometric rejections. Most
      // members of a dense river bed lie outside the aiming cone.
      if (p.y < this.ground(p.x, p.z) - 0.25) continue
      // Bias the centre modestly. Distance only breaks ties between
      // similarly directed holds. A player can look past a low rock.
      // Widen the catch for planted roots. A relaxed reach should still
      // pick the stone in front of the beam from either camera.
      const assist = braced && a.grip > 0.18 ? 0.122 : 0
      const score = yaw + pitch * 0.77 + len * 0.024 + (h.stone ? 0.02 : 0) - assist
      options.push({ score, t })
    }
    options.sort((l, r) => l.score - r.score)
    for (const { t } of options) if (this.clear(start, t.point, offset, t.h, 0.078, true)) return t
    return under ? undefined : this.bank(a, v, offset, start, eye, dir)
  }
  top(t: Anchor) {
    if (t.h.top !== undefined) return wallTop(t.h, t.point)
    if (t.h.stone) return t.h.a.y + t.h.stone.h
    return t.point.y + t.h.r * (1 - 0.64 * t.u)
  }
  /** Check the whole arc before changing control modes. A crown on the
   * other side of a live trunk is reached by swinging around the bark.
   * Each sample also has to leave a safe release point. */
  vault(start: Point, t: Anchor, offset: number) {
    const end = this.landing(t)
    if (!end || end.y - start.y > 3.04 || end.y < start.y - 0.84) return
    const h = t.h
    const arc = h.kind === 'stem'
    const axis = arc ? stemCentre(h, t.point.y) : end
    const r1 = distance(start, axis),
      r2 = distance(end, axis)
    const angle = Math.atan2(start.z - axis.z, start.x - axis.x)
    const turn = wrap(Math.atan2(end.z - axis.z, end.x - axis.x) - angle)
    const horizontal = arc ? Math.abs(turn) * 0.5 * (r1 + r2) : distance(start, end)
    if (horizontal > (arc ? 6.7 : 3.91)) return
    const ticks = Math.round(Math.max(30 + length3(start, end) * 5, horizontal * 16 + 20))
    const route: Point[] = []
    const shapes = bodies(this.land, start, offset, horizontal + 2)
    for (let i = 1; i <= ticks; i++) {
      const u = i / ticks
      const across = smooth(arc ? 0.04 : 0.46, 1, u)
      const slide = pointAt(start, end, across)
      if (arc) {
        const theta = angle + turn * across
        const r = mix(r1, r2, across)
        slide.x = axis.x + Math.cos(theta) * r
        slide.z = axis.z + Math.sin(theta) * r
      }
      slide.y = mix(start.y, end.y, smooth(0, 0.73, u)) + 0.12 * Math.sin(Math.PI * u)
      if (!inBounds(slide.x, slide.z)) return
      if (this.barriers(slide, shapes).some((c) => gap(slide, c) < radius - 0.042)) return
      route.push(slide)
    }
    return route
  }
  /** Perches and rooftops are optional extensions to a ground checkpoint.
   * Never trust a height from storage without rediscovering its support. */
  perch(p: Point | undefined, offset: number) {
    if (!p || ![p.x, p.y, p.z].every(Number.isFinite) || !inBounds(p.x, p.z)) return
    if (p.y < this.ground(p.x, p.z) + 0.3) return
    const top = this.support(p.x, p.z, p.y, undefined, true)
    if (Math.abs(top - p.y) > 0.026) return
    if (this.barriers(p, bodies(this.land, p, offset, 2)).some((c) => gap(p, c) < radius - 0.012)) return
    return { x: p.x, y: top, z: p.z }
  }
  /** A validated, unambiguous walkable landing, never a point in a wall. */
  landing(t: Anchor) {
    const { h, normal } = t
    let p: Point | undefined
    if (h.kind === 'ladder') return
    if (h.kind === 'shelf' && h.stacks) {
      p = closestStack(h, t.point)
    } else if (h.kind === 'bank') {
      const shelf = add(t.point, t.normal, -0.58)
      p = { ...shelf, y: this.ground(shelf.x, shelf.z) }
    } else if (h.kind === 'stem') {
      const fork = this.plan.crown.get(h.id)
      if (!fork) return
      const u = clamp((Math.max(h.r * 0.67, trunkRadius(h, h.top!)) + 0.87) / span(fork), 0.39, 0.82)
      p = pointAt(fork.a, fork.b, u)
      p.y += fork.r * (1 - 0.64 * u)
    } else if (h.kind === 'siding') {
      const edge = pointAt(h.a, h.b, t.u)
      const local = add(edge, normal, -0.34)
      if (!onRoof(local.x, local.z, -0.07)) return
      p = { ...local, y: roofHeight(local.z) }
    } else if (h.kind === 'arch') {
      const inside = add(t.point, normal, -1.07)
      if (!onBridge(inside.x, inside.z)) return
      p = { ...inside, y: bridgeDeck }
    } else if (h.stone) {
      p = {
        x: h.a.x,
        z: h.a.z,
        y: h.kind === 'rubble' || h.kind === 'field' ? h.a.y + h.stone.h : this.ground(h.a.x, h.a.z),
      }
    } else if (h.kind === 'bough') {
      const u = clamp(t.u, 0.46, 0.91)
      p = pointAt(h.a, h.b, u)
      p.y += h.r * (1 - 0.64 * u)
    } else if (h.kind === 'ledge') {
      // Benches are fitted against the wall. Land on the room-facing
      // half of the worktop, leaving clearance for Cedar's trunk.
      p = pointAt(h.a, h.b, clamp(t.u, 0.14, 0.86))
      if (Math.abs(h.a.x - h.b.x) < 0.1) p.x += 0.28
      else p.z -= 0.28
    } else if (h.top !== undefined) {
      p = pointAt(h.a, h.b, t.u)
      p.y = wallTop(h, p)
    }
    if (!p || !inBounds(p.x, p.z)) return
    if (this.barriers(p, bodies(this.land, p, 0, 2)).some((c) => gap(p!, c) < radius - 0.02)) return
    return p
  }
}
