import { smooth, mix, clamp, type Point, type XZ } from '../game/math'
import type { Hold, Inventory } from './inventory'
import type { Dynamics } from '../game/dynamics'
import { StreamField, maxObstacles, type Obstruction } from '../game/streamField'
import { middle, width, riverbed, REGION } from './basin'

export const axisX = middle(REGION.dam)
export const reachStart = REGION.dam - 11,
  reachEnd = REGION.dam + 13
export const throat = REGION.dam - 2.53
export const guideSlope = 0.25
export const bridgeLog = 'wrack/old-culvert/alder'
export const bridgeStone = 'wrack/old-culvert/shale'

// Six sleeping pieces share the same rendering, branch, contact and water
// data as the other sticks, cobbles and logs along Cedar's walk.
export const workingBank = { x: axisX + 0.95, z: -throat + 4.97 }
export const binding = 'wrack/old-culvert/willow'
export const wrack = 'wrack/old-culvert/'
const tip = (x: number, y: number, z: number) => ({ x: axisX + x, y, z: -throat + z })
function limb(id: string, name: string, a: Point, b: Point, r: number, mass: number, force: number): Hold {
  return {
    id: wrack + id,
    name,
    kind: 'limb',
    material: 'dry wood',
    a,
    b,
    r,
    mass,
    force,
    retain: true,
    draw: true,
    supports: [bridgeLog],
  }
}
export const solidDebris = (h: Hold) => !!h.lodged || (!h.stone && h.mass > 35)

export function bridgePieces(): Hold[] {
  const x = axisX - 1.97,
    z = -throat + 0.95
  const stone = { x, z, y: riverbed(x, z) + 0.228, rx: 0.288, h: 0.268, rz: 0.292, seed: 97.41 }
  return [
    {
      id: bridgeLog,
      kind: 'log',
      material: 'weathered timber',
      name: 'Lodged alder',
      a: { x: axisX - 2.08, y: 0.002, z: -throat + 0.06 },
      b: { x: axisX + 0.87, y: 0.135, z: -throat - 0.08 },
      r: 0.298,
      mass: 116,
      force: 1360,
      lodged: true,
      retain: true,
      draw: true,
    },
    {
      id: bridgeStone,
      kind: 'rubble',
      material: 'river stone',
      name: 'Creek stone',
      stone,
      a: stone,
      b: stone,
      r: stone.rx,
      mass: 23,
      force: 127,
      shade: 1.12,
      retain: true,
      draw: true,
    },
    // The short willow wedges the fork. Its fibres part before the heavier
    // stem moves. Both halves of the elbow then get their own rigid poses.
    limb('willow', 'Willow wedge', tip(-1.28, 0.026, 0.51), tip(0.21, 0.086, 0.62), 0.103, 10, 123),
    limb('crook', 'Alder elbow', tip(-1.53, 0.38, 0.18), tip(-0.58, 0.45, -0.11), 0.089, 8, 308),
    limb('fork', 'Forked stick', tip(-0.58, 0.45, -0.11), tip(0.23, 0.12, -1.2), 0.076, 6, 195),
    limb('hazel', 'Hazel stem', tip(-0.81, 0.106, 0.36), tip(-1.38, 0.58, -0.39), 0.071, 5, 172),
  ]
}

// Keep the existing climbing surfaces and save IDs. The actual barrel has
// 2.11 m radius. Allow a conservative corridor for a wading cedar's crown.
export const archRadius = 2.1,
  springLine = 0.032,
  trunkHeight = 2.06,
  trunkRadius = 0.46
export const wadeHalf = 1.47
export function soffit(x: number) {
  return springLine + Math.sqrt(Math.max(0, archRadius ** 2 - (x - axisX) ** 2))
}
export function headroom(p: XZ) {
  return Math.abs(p.z + REGION.dam) < 2.21 + trunkRadius && Math.abs(p.x - axisX) < wadeHalf - 0.45
}
// The water-worn trough permits a bent crown to fit. Feet cannot rise
// through the vault or catch the top of the deck on a jump from below.
export function maxFeet(x: number, _growth: number) {
  const edge = Math.abs(x - axisX) + trunkRadius
  return soffit(axisX + edge) - trunkHeight
}
export function inReach(p: XZ, margin = 0) {
  return -p.z > reachStart - margin && -p.z < reachEnd + margin && Math.abs(p.x - axisX) < 7 + margin
}
export function creekWet(p: XZ, open: boolean, flux: number) {
  const s = -p.z
  if (open || s < REGION.dam - 1) return true
  if (s >= REGION.dam + 10.5) return false
  const half =
    width(s) *
    mix(1.45, 0.29 + 0.85 * flux, smooth(REGION.dam - 1, REGION.dam + 2.75, s)) *
    clamp((REGION.dam + 10.5 - s) / 2.5)
  return Math.abs(p.x - middle(s)) < half
}

/** Bridge adapter. Only nearby geometry is projected. Re-solve on layout
 * changes or at 15 Hz while relevant bodies are moving. Sleeping is free. */
export class BridgeReach {
  readonly field = new StreamField({ start: reachStart, end: reachEnd, throat, centre: middle, width })
  private fixed: Hold[]
  // A hydraulic opening and a walkable opening are independent. Keep
  // a conservative continuous route from the approach out under the arch.
  passage?: number
  // Sweep the same nine lanes as the water puzzle. Reuse the records
  // between solves so an active log does not allocate a fresh lane table.
  private readonly lanes = [0, -0.27, 0.27, -0.54, 0.54, -0.78, 0.78, -0.91, 0.91].map((dx) => ({
    x: axisX + dx,
    open: false,
    room: Infinity,
  }))
  private approach = -Infinity
  guideLane(x: number, z?: number) {
    if (this.passage === undefined || this.passage === axisX) return this.passage
    const first = this.lanes.find((l) => l.open)!
    let lane = first
    for (const other of this.lanes) {
      if (other.open && Math.abs(other.x - x) < Math.abs(lane.x - x)) lane = other
    }
    // Preserve the guide's original opening when the other side is tighter
    // and the entire sideways approach clears the near end. Once alongside
    // the beam, stay in the nearest clear corridor instead of crossing wood.
    if (
      z !== undefined &&
      first.room > lane.room + 0.025 &&
      z - guideSlope * Math.abs(first.x - x) > this.approach
    )
      return first.x
    return lane.x
  }
  surge = 0
  private crestAt = -Infinity
  private carriedAt = 0
  private before = 0
  private control = 1
  private seen = -1
  private last = -100
  private moving = false
  constructor(plan: Inventory) {
    this.fixed = plan
      .query({ x: axisX, z: -REGION.dam }, 15)
      .filter((h) => (h.mass || h.stone) && Math.min(h.a.y, h.b.y) - h.r < 0.04 && inReach(h.a, 2))
  }
  update(d: Dynamics, tick: number, force = false) {
    const age = (tick - this.crestAt) / 60
    // Travel with the local water plus shallow-water wave speed. The
    // through-flow can still flicker while fragments turn, but the leading
    // edge of an existing surge cannot jump back to the blockage.
    const f = this.field
    const dt = Math.max(0, tick - this.carriedAt) / 60
    this.carriedAt = tick
    if (age < 4.6 && dt > 0) {
      const at = f.crest || throat,
        x = middle(at)
      const depth = clamp(-riverbed(x, -at), 0.14, 1.2)
      f.crest = at + dt * (Math.sqrt(9.81 * depth) - f.current(x, -at).z)
    }
    this.surge =
      age < 4.6 ? this.before * Math.exp(-age * 0.43) * (1 - smooth(reachEnd - 1.54, reachEnd, f.crest)) : 0
    f.pulse = this.surge
    if (age >= 4.6) {
      f.crest = 0
      if (this.control > f.flux) this.control = Math.max(f.flux, this.control - 0.0008)
    }
    if (!force && this.seen === d.layout && (!this.moving || tick - this.last < 4)) return
    this.seen = d.layout
    this.last = tick
    this.moving = false
    const lanes = this.lanes
    this.approach = -Infinity
    for (const lane of lanes) {
      lane.open = true
      lane.room = Infinity
    }
    const test = (h: Hold, a: Point, b: Point) => {
      if (!solidDebris(h) || Math.min(a.y, b.y) - h.r > 1.58 || Math.max(a.y, b.y) + h.r < -0.59) return
      // Intersect the actual segment with a swept body along the entire
      // portal. Check endpoints and the nearest interior point.
      const dz = b.z - a.z,
        dx = b.x - a.x
      const margin = h.r + trunkRadius + 0.025
      if (Math.max(a.z, b.z) < -REGION.dam - 3.15 - margin || Math.min(a.z, b.z) > -throat + 2.65 + margin)
        return
      this.approach = Math.max(this.approach, Math.max(a.z, b.z) + margin)
      for (const lane of lanes) {
        if (!lane.open) continue
        const x = lane.x
        const lo = -REGION.dam - 3.15,
          hi = -throat + 2.65
        const u = dx ? clamp((x - a.x) / dx) : 0
        const dist = (z: number) => {
          const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / Math.max(1e-6, dx * dx + dz * dz))
          return (a.x + dx * t - x) ** 2 + (a.z + dz * t - z) ** 2
        }
        if (Math.min(dist(lo), dist(hi), dist(clamp(a.z + dz * u, lo, hi))) < margin * margin)
          lane.open = false
        lane.room = Math.min(lane.room, Math.abs(a.x + dx * u - x) - margin)
      }
    }
    const obstacles: (Obstruction & { priority: number; id: string })[] = []
    const add = (h: Hold, a: Point, b: Point) => {
      test(h, a, b)
      const height = h.stone?.h ?? h.r
      if (Math.min(a.y, b.y) > height + 0.03 || Math.max(a.y, b.y) < -height - 0.19) return
      if (
        Math.abs(a.x - middle(-a.z)) > width(-a.z) + h.r + 0.18 &&
        Math.abs(b.x - middle(-b.z)) > width(-b.z) + h.r + 0.18 &&
        (a.x - axisX) * (b.x - axisX) > 0
      )
        return
      const priority = Math.abs(-a.z - throat) / (0.15 + h.r)
      obstacles.push({
        a,
        b,
        radius: h.r,
        halfHeight: height,
        solidity: h.stone ? 1 : 0.94,
        priority,
        id: h.id,
      })
    }
    for (const h of this.fixed) if (!d.changed.has(h.id)) add(h, h.a, h.b)
    for (const [id, pose] of d.changed) {
      if (!inReach(pose.p, 4)) {
        if (d.active.has(id) && inReach(pose.p, 14)) this.moving = true
        continue
      }
      if (d.active.has(id)) this.moving = true
      const h = d.plan.byId.get(id)!
      add(h, d.point(h, 0), d.point(h, 1))
    }
    if (obstacles.length > maxObstacles)
      obstacles.sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : 1))
    this.passage = lanes.find((l) => l.open)?.x
    this.field.solve(obstacles)
    // Accumulate the first release. Small oscillations of floating sticks
    // cannot launch fresh fronts from the same stored head.
    if (force || this.field.revision === 1) {
      this.control = this.field.flux
      this.before = this.surge = this.field.pulse = 0
      this.crestAt = -Infinity
      this.field.crest = 0
    }
    const released = this.field.flux - this.control
    if (released > (age >= 4.6 ? 0.044 : 0.028)) {
      if (age >= 4.6) {
        this.crestAt = tick
        this.field.crest = throat
        this.before = clamp(released * 2.12)
      } else if (age < 0.91) {
        this.before = clamp(this.before + released * 2.12)
      }
      this.control = this.field.flux
    }
  }
}
