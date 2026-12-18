import { type Point, type XZ, clamp, distance, random, mix, TAU } from '../game/math'
import { type Surface, type Barrier } from '../game/contracts'
import {
  crossings,
  driftwood,
  shoals,
  inBounds,
  REGION,
  FARM,
  riverbed,
  floor,
  onPath,
  onBank,
  bankDistance,
  trailDistance,
  windfallTrack,
  type ShoalStone,
} from './basin'
import { Basin, stemAt, stemLean, orchard, roadway, type Plant } from './landmarks'
import { bridgePieces } from './bridge'
import { fieldHolds } from './fieldstones'
import { culvertPlan, fruitTrees, trays } from './placements'
import { houseSolids, houseBounds, plate, side } from './housePlan'

export type Kind =
  | 'ladder'
  | 'rubble'
  | 'field'
  | 'bank'
  | 'stem'
  | 'bough'
  | 'snag'
  | 'apple'
  | 'cobble'
  | 'shoal'
  | 'step'
  | 'drift'
  | 'limb'
  | 'log'
  | 'rail'
  | 'post'
  | 'siding'
  | 'chimney'
  | 'arch'
  | 'ledge'
  | 'shelf'
  | 'buttress'
export type Material =
  | 'metal'
  | 'earth'
  | 'bark'
  | 'dry wood'
  | 'weathered timber'
  | 'river stone'
  | 'masonry'
  | 'planks'
export interface Hold {
  id: string
  kind: Kind
  name: string
  material: Material
  /** Centre line of a horizontal or vertical member, in metres. */
  a: Point
  b: Point
  r: number
  /** Zero mass denotes a fixed structure. Force is the initial yield load in N. */
  mass: number
  force: number
  top?: number
  low?: number
  host?: Plant
  shade?: number
  stacks?: Point[]
  stone?: ShoalStone
  source?: Barrier
  supports?: string[]
  parent?: string
  /** Renderer owns only detail. World geometry and save identity never vary with tier. */
  draw?: boolean
  /** Captured by both ends. Apply leverage and retain across journal pressure. */
  lodged?: boolean
  /** Keep the few route-defining pieces when distant scenery is recycled. */
  retain?: boolean
}
export const pointAt = (a: Point, b: Point, u: number): Point => ({
  x: mix(a.x, b.x, u),
  y: mix(a.y, b.y, u),
  z: mix(a.z, b.z, u),
})
export const centre = (h: Hold) => pointAt(h.a, h.b, 0.5)
export const span = (h: Hold) => Math.hypot(h.a.x - h.b.x, h.a.y - h.b.y, h.a.z - h.b.z)
export const roofHeight = (z: number) => 5.6 + plate + 0.58 * (side + 0.13 - Math.abs(z - FARM.z)) + 0.109
export const onRoof = (x: number, z: number, pad = 0) =>
  Math.abs(x - FARM.x) < 4.87 + pad && Math.abs(z - FARM.z) < 3.59 + pad
export const onBridge = (x: number, z: number, pad = 0) =>
  Math.abs(x - roadway) < 4.44 + pad && Math.abs(z + REGION.dam) < 2.13 + pad
export const bridgeDeck = 3.158
export const stamp = (p: XZ) => Math.round(p.x * 1000) + '/' + Math.round(p.z * 1000)
const p3 = (p: XZ, y: number): Point => ({ x: p.x, y, z: p.z })
export const mobileStone = (p: ShoalStone) => p.rx >= 0.173 && p.rx < 0.5 && inBounds(p.x, p.z)
export const rockId = (p: ShoalStone) => 'cobble/' + stamp(p)
export const logId = (a: XZ) => 'drift/' + stamp(a)
const cell = (x: number, z: number) => Math.floor(x / 8) + 256 * Math.floor(z / 8)
const wood = 'weathered timber'

/** Immutable physical inventory, shared across restarts. Only the small
 * displacement journal and awake bodies belong to an individual walk. */
export class Inventory {
  readonly byId = new Map<string, Hold>()
  readonly byWall = new Map<Barrier, Hold>()
  readonly byTree = new Map<Plant, Hold>()
  readonly crown = new Map<string, Hold>()
  readonly links = new Map<string, Hold[]>()
  private readonly cells = new Map<number, Hold[]>()
  private add(h: Hold) {
    if (this.byId.has(h.id)) throw Error('Duplicate surface ' + h.id)
    this.byId.set(h.id, h)
    if (h.source) this.byWall.set(h.source, h)
    const m = centre(h),
      k = cell(m.x, m.z)
    let list = this.cells.get(k)
    if (!list) this.cells.set(k, (list = []))
    list.push(h)
    for (const id of h.supports ?? []) {
      let links = this.links.get(id)
      if (!links) this.links.set(id, (links = []))
      links.push(h)
    }
    return h
  }
  /** Every centre line extends less than 5.5 horizontal metres from its cell. */
  query(p: XZ, range: number) {
    const out: Hold[] = []
    for (let i = Math.floor((p.x - range - 6) / 8); i <= Math.floor((p.x + range + 6) / 8); i++)
      for (let j = Math.floor((p.z - range - 6) / 8); j <= Math.floor((p.z + range + 6) / 8); j++) {
        const items = this.cells.get(i + 256 * j)
        if (!items) continue
        for (const h of items) {
          const d = range + h.r
          if (
            p.x >= Math.min(h.a.x, h.b.x) - d &&
            p.x <= Math.max(h.a.x, h.b.x) + d &&
            p.z >= Math.min(h.a.z, h.b.z) - d &&
            p.z <= Math.max(h.a.z, h.b.z) + d
          )
            out.push(h)
        }
      }
    return out
  }
  constructor(land: Surface) {
    // Synthetic terrain used by movement tests has no procedural forest.
    if (!(land instanceof Basin)) return
    for (const t of land.trees) {
      if (t.species === 'shrub' || !inBounds(t.x, t.z)) continue
      const id = 'stem/' + stamp(t),
        rng = random(t.seed)
      const lean = stemLean(t.height, t.species === 'fir' || t.species === 'redwood', rng())
      const high = Math.min(9.6, t.height * 0.59)
      const base = p3(t, t.base)
      const trunk = this.add({
        id,
        kind: 'stem',
        name: t.species === 'grove' ? 'Grove tree' : t.species[0].toUpperCase() + t.species.slice(1),
        a: base,
        b: stemAt(t, high / t.height, lean),
        r: t.r,
        host: t,
        low: t.base,
        top: t.base + high,
        material: 'bark',
        mass: 0,
        force: Infinity,
      })
      this.byTree.set(t, trunk)
      if (t.height < 4.8) continue
      const angle = rng() * TAU
      // A chunky, permanent crotch at the upper climbing limit, plus one
      // lower offshoot. These cannot switch sides as the forest LOD changes.
      for (const upper of [true, false]) {
        const dry = !upper && t.seed % 3 === 0 && t.species !== 'redwood' && t.species !== 'grove'
        const y = upper ? high : Math.min(high * 0.74, 2.45 + rng() * 1.24)
        const a = stemAt(t, y / t.height, lean)
        const theta = angle + (upper ? 0 : 2.34)
        const len = clamp(t.r * (dry ? 6.3 : 7.5), 1.67, 3.85)
        const b = {
          x: a.x + len * Math.cos(theta),
          z: a.z + len * Math.sin(theta),
          y: a.y + len * (dry ? -0.23 : 0.11),
        }
        if (!inBounds(b.x, b.z) || b.y < floor(b.x, b.z) + 0.91) continue
        const r = dry ? clamp(t.r * 0.32, 0.052, 0.104) : clamp(t.r * 0.49, 0.113, 0.27)
        const h = this.add({
          id: (upper ? 'crown/' : 'fork/') + stamp(t),
          kind: dry ? 'snag' : 'bough',
          name: dry ? 'Dry branch' : 'Stout bough',
          a,
          b,
          r,
          host: t,
          parent: id,
          draw: true,
          material: dry ? 'dry wood' : 'bark',
          mass: dry ? Math.round(4 + len * r * 49) : 0,
          force: dry ? 560 + 180 * rng() : Infinity,
        })
        if (upper) this.crown.set(id, h)
      }
    }
    for (const group of shoals.values())
      for (const p of group) {
        if (!inBounds(p.x, p.z) || p.rx < 0.173) continue
        const loose = mobileStone(p)
        const mass = clamp(Math.round(1790 * p.rx * p.h * p.rz), 5, 194)
        this.add({
          id: loose ? rockId(p) : 'shore/' + stamp(p),
          kind: loose ? 'cobble' : 'shoal',
          name: loose ? (mass <= 26 ? 'Loose stone' : 'Lodged stone') : 'Boulder',
          a: p,
          b: p,
          r: p.rx,
          mass: loose ? mass : 0,
          force: loose ? mass * 5.8 : Infinity,
          stone: p,
          material: 'river stone',
          draw: loose,
        })
      }
    for (const [kind, stones] of [
      ['rubble', culvertPlan().rubble],
      ['field', fieldHolds()],
    ] as const)
      for (const stone of stones) {
        const moving = stone.rx < 0.5
        const mass = moving ? clamp(Math.round(1790 * stone.rx * stone.h * stone.rz), 5, 194) : 0
        this.add({
          id: kind + '/' + stamp(stone),
          kind,
          name: moving
            ? kind === 'field'
              ? mass <= 25
                ? 'Loose stone'
                : 'Fieldstone'
              : 'Creek rubble'
            : 'Footing stone',
          a: stone,
          b: stone,
          r: stone.rx,
          stone,
          mass,
          force: moving ? mass * 5.8 : Infinity,
          shade: stone.shade,
          material: 'river stone',
          draw: moving,
        })
      }
    for (const { stones } of crossings)
      for (const p of stones)
        this.add({
          id: 'step/' + stamp(p),
          kind: 'step',
          name: 'Crossing stone',
          a: p,
          b: p,
          r: p.rx,
          mass: 0,
          force: Infinity,
          stone: p,
          material: 'river stone',
        })
    for (const { a, b, r } of driftwood)
      this.add({
        id: logId(a),
        kind: 'drift',
        name: 'Driftwood',
        a,
        b,
        r,
        mass: Math.round(420 * r * r * distance(a, b)),
        force: 340 + 2300 * r,
        material: wood,
        draw: true,
      })
    for (const w of land.barriers) {
      if (w.tag === 'fallen') continue
      const home = houseSolids.includes(w)
      const apple = orchard.includes(w.a)
      const arch = w.tag === 'wall' && Math.abs(-w.a.z - REGION.dam) < 4
      const kind: Kind = apple
        ? 'apple'
        : arch
          ? 'arch'
          : w.tag === 'wall'
            ? 'buttress'
            : !home
              ? 'shelf'
              : w.height > 6
                ? 'chimney'
                : w.height > 4
                  ? 'siding'
                  : 'ledge'
      const low = home ? 5.6 : arch ? -0.8 : floor(w.a.x, w.a.z)
      const belt = kind === 'shelf' && w.a.z === w.b.z
      const stacks =
        kind === 'shelf' && !belt
          ? trays.filter((p) => Math.abs(p.x - w.a.x) < 0.001 && p.z >= w.a.z - 0.01 && p.z <= w.b.z + 0.01)
          : undefined
      const top = arch
        ? 3.46
        : kind === 'chimney'
          ? 5.6 + 6.8
          : kind === 'ledge'
            ? low + (w.a.x === w.b.x ? 1.016 : 0.775)
            : belt
              ? floor(FARM.x + 10, FARM.z + 12.3) + 1.08
              : (stacks?.[0]?.y ?? low + w.height)
      const name = {
        apple: 'Apple tree',
        arch: 'Stone arch',
        buttress: 'Root arch',
        shelf: 'Seed bench',
        chimney: 'Chimney',
        siding: 'Farmhouse wall',
        ledge: 'Potting bench',
      }[kind]
      this.add({
        id: kind + '/' + stamp(w.a) + '/' + stamp(w.b),
        kind,
        name: belt ? 'Sorting belt' : kind === 'ledge' && w.a.z === w.b.z ? 'Crate edge' : name,
        source: w,
        a: p3(w.a, top),
        b: p3(w.b, stacks?.at(-1)?.y ?? top),
        r: w.r,
        low,
        top,
        mass: 0,
        force: Infinity,
        stacks,
        material: belt
          ? 'metal'
          : arch || kind === 'chimney'
            ? 'masonry'
            : apple || kind === 'buttress'
              ? 'bark'
              : 'planks',
      })
    }
    for (const tree of fruitTrees) {
      const parent = this.byWall.get(land.barriers.find((w) => w.a === tree.p)!)!
      for (const [i, fork] of tree.forks.entries()) {
        this.add({
          id: 'orchard/' + stamp(tree.p) + '/' + i,
          kind: 'bough',
          name: 'Apple bough',
          a: tree.elbow,
          b: fork.tip,
          r: 0.11,
          parent: parent.id,
          material: 'bark',
          mass: 0,
          force: Infinity,
        })
      }
    }
    const ladder = { x: FARM.x - 3.76, z: FARM.z + 2.43, y: 5.6 + 3.03 }
    this.add({
      id: 'ladder/' + stamp(ladder),
      kind: 'ladder',
      name: 'Potting ladder',
      material: 'weathered timber',
      a: { ...ladder, x: ladder.x - 0.23 },
      b: { ...ladder, x: ladder.x + 0.23 },
      r: 0.054,
      top: ladder.y,
      low: 5.6,
      mass: 0,
      force: Infinity,
    })
    for (const piece of bridgePieces()) this.add(piece)
    this.fences()
    this.scatter(land)
  }
  private fences() {
    const fence = (x: number, z: number, dx: number, dz: number, count: number, deck?: number) => {
      const posts: Hold[] = []
      for (let i = 0; i <= count; i++) {
        const p = { x: x + i * dx, z: z + i * dz },
          y = deck ?? riverbed(p.x, p.z)
        const a = p3(p, y - 0.03),
          b = p3(p, y + 1.18)
        posts.push(
          this.add({
            id: 'post/' + stamp(p),
            kind: 'post',
            name: 'Fence post',
            a,
            b,
            r: 0.092,
            draw: true,
            material: wood,
            force: 815,
            mass: 16,
          }),
        )
      }
      for (let i = 1; i < posts.length; i++) {
        const left = posts[i - 1],
          right = posts[i]
        for (const height of deck === undefined ? [0.44, 0.93] : [0.86]) {
          const p = pointAt(left.a, right.a, 0.047),
            q = pointAt(left.a, right.a, 0.953)
          const a = p3(p, p.y + height),
            b = p3(q, q.y + height)
          this.add({
            id: 'rail/' + stamp(left.a) + '/' + Math.round(height * 100),
            kind: 'rail',
            name: 'Split rail',
            a,
            b,
            r: 0.073,
            mass: 10,
            force: 510,
            material: wood,
            supports: [left.id, right.id],
            draw: true,
          })
        }
      }
    }
    // The bridge uses the old post pitch. The same mortised rail assembly
    // carries on along the nursery boundary and abandoned path edges.
    for (const sign of [-1, 1]) fence(roadway - 4.49, -REGION.dam + sign * 1.89, 2.085, 0, 4, 3.33)
    fence(FARM.x - 6.7, FARM.z + 6.1, 2.14, 0, 5)
    fence(FARM.x + 7.33, FARM.z - 12.35, 2.04, 0, 5)
  }
  private scatter(land: Basin) {
    // Repeated windrows on the woodland floor. Keep old saves and the
    // guided route clear, including the windfall's full travel.
    const rng = random(57461)
    for (let s = -33; s < REGION.max - 4; s += 6 + rng() * 5) {
      const at = rng() < 0.6 ? onPath(s, 2.8 + rng() * 1.7) : onBank(s, 3 + rng() * 4, -1)
      if (Math.abs(s - REGION.dam) < 6 || houseBounds(at, 14)) continue
      const n = rng() < 0.62 ? 3 : 2
      const size = 1.35 + rng() * 1.6,
        angle = 1.42 + 0.37 * rng()
      for (let k = 0; k < n; k++) {
        const centre = { x: at.x + 0.44 * k, z: at.z + 0.09 * rng() }
        const half = size * (0.42 + 0.14 * rng())
        const d = { x: half * Math.cos(angle), z: half * Math.sin(angle) }
        const r = k === 0 && n === 3 ? 0.194 : 0.084 + 0.046 * rng()
        const end = (dir: number) => {
          const x = centre.x + d.x * dir,
            z = centre.z + d.z * dir
          return { x, y: riverbed(x, z) + r * 0.89, z }
        }
        const a = end(-1),
          b = end(1)
        if (
          [a, b, centre].some(
            (p) =>
              trailDistance(p.x, p.z) < 1.96 ||
              windfallTrack(p.x, p.z) > 0.03 ||
              bankDistance(p.x, p.z) < 1.1 ||
              land.cylinders(p.x, p.z).some((t) => distance(t, p) < t.r + 0.46),
          )
        )
          continue
        if (Math.abs(a.y - b.y) > 0.92) continue
        const long = r > 0.15,
          mass = Math.round((long ? 678 : 516) * r * r * distance(a, b))
        this.add({
          id: 'limb/' + stamp(centre),
          kind: long ? 'log' : 'limb',
          name: long ? 'Fallen log' : 'Fallen limb',
          a,
          b,
          r,
          draw: true,
          mass,
          force: mass * 4.5,
          material: long ? wood : 'dry wood',
        })
      }
    }
  }
}
const plans = new WeakMap<Surface, Inventory>()
export function inventory(land: Surface) {
  let plan = plans.get(land)
  if (!plan) plans.set(land, (plan = new Inventory(land)))
  return plan
}
