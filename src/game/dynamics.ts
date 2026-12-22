import { body as dimensions } from './body'
import R from '@dimforge/rapier3d-compat'
import { type Point, type XZ, distance, clamp } from './math'
import { STEP, type Actor } from './contracts'
import { riverbed, inBounds, FARM, REGION, middle, width } from '../world/basin'
import { roadway } from '../world/landmarks'
import {
  axisX,
  bridgeLog,
  BridgeReach,
  creekWet,
  inReach,
  soffit,
  solidDebris,
  throat,
  trunkRadius,
} from '../world/bridge'
import { type Contact, impactResponse, ContactTrail, normal } from './response'
import { centre, pointAt, span, bridgeDeck, type Hold, type Inventory } from '../world/inventory'

// One shared WASM module. A walk does not allocate a physics world until
// something actually comes loose. The player keeps the swept v4 controller.
// Losing the separate binary (e.g. a stale cache) must not keep a
// previously saved walk, guide or the fixed surfaces from loading.
let status: 'loading' | 'ready' | 'failed' = 'loading'
// Download in parallel with the landscape and fonts. A held pull starts
// automatically once ready, even on a connection slower than the title.
const prepared = Promise.resolve()
  .then(() => R.init())
  .then(
    () => {
      status = 'ready'
    },
    () => {
      status = 'failed'
    },
  )
// Non-browser simulation clients step synchronously from the first frame.
if (typeof document === 'undefined') await prepared
export type Rotation = { x: number; y: number; z: number; w: number }
export type Pose = { p: Point; q: Rotation }
export type Change = [string, number, number, number, number, number, number, number, 0 | 1]
type Live = { h: Hold; body: R.RigidBody; age: number; quiet: number; wet: boolean; placed?: boolean }
export type Disturbance = 'splinter' | 'clatter' | 'splash' | 'tumble'
type Hit = { h: Hold; speed: Point; impulse: number }
const idq = { x: 0, y: 0, z: 0, w: 1 }
const zero = { x: 0, y: 0, z: 0 }
export const maxActive = 16,
  maxChanges = 128,
  maxSpeed = 8.2
const length = (v: Point) => Math.hypot(v.x, v.y, v.z)
const norm = (v: Point, scale: number) => ({ x: v.x * scale, y: v.y * scale, z: v.z * scale })
const delta = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const plus = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const cross = (a: Point, b: Point) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
})
function axisTo(from: Point, v: Point) {
  const to = norm(v, 1 / Math.max(1e-8, length(v)))
  const xyz = cross(from, to)
  const w = 1 + from.x * to.x + from.y * to.y + from.z * to.z
  if (w < 1e-6) return { x: 0, y: 0, z: 1, w: 0 }
  const m = 1 / Math.hypot(xyz.x, xyz.y, xyz.z, w)
  return { ...norm(xyz, m), w: w * m }
}
export function rotate(q: Rotation, p: Point) {
  const t = norm(cross(q, p), 2)
  return plus(plus(p, norm(t, q.w)), cross(q, t))
}
export function moved(h: Hold, pose: Pose, u: number) {
  return plus(pose.p, rotate(pose.q, delta(pointAt(h.a, h.b, u), centre(h))))
}
const round = (x: number) => Math.round(x * 1000) || 0
function encode(id: string, pose: Pose, awake: boolean): Change {
  const { p, q } = pose
  return [
    id,
    round(p.x),
    round(p.y),
    round(p.z),
    round(q.x),
    round(q.y),
    round(q.z),
    round(q.w),
    awake ? 1 : 0,
  ]
}
function decode(row: Change, h: Hold): Pose | undefined {
  if (
    row.length !== 9 ||
    row.slice(1).some((x) => !Number.isSafeInteger(x)) ||
    (row[8] !== 0 && row[8] !== 1)
  )
    return
  const p = { x: row[1] / 1000, y: row[2] / 1000, z: row[3] / 1000 }
  const n = Math.hypot(row[4], row[5], row[6], row[7]) / 1000
  if (!inBounds(p.x, p.z) || n < 0.997 || n > 1.003 || !h.mass) return
  const ground = riverbed(p.x, p.z)
  if (p.y < ground - 0.12 || p.y > ground + 18) return
  if (
    !row[8] &&
    p.y > ground + Math.max(2.6, span(h) + 0.49) &&
    distance(p, FARM) > 11 &&
    Math.abs(p.z + REGION.dam) > 6
  )
    return
  return { p, q: { x: row[4] / 1000, y: row[5] / 1000, z: row[6] / 1000, w: row[7] / 1000 } }
}
const stoneRadius = (h: Hold) => 0.86 * Math.min(h.r, h.stone!.h, h.stone!.rz)
const attached = (h: Hold) =>
  !!h.supports?.length || h.kind === 'snag' || h.kind === 'post' || h.kind === 'rail'
export class Dynamics {
  get available() {
    return status === 'ready'
  }
  get loading() {
    return status === 'loading'
  }
  readonly changed = new Map<string, Pose>()
  readonly active = new Map<string, Live>()
  readonly falling = new Set<string>()
  private world?: R.World
  private events?: R.EventQueue
  private colliders = new Map<number, Hold>()
  private pieces = new Map<string, R.RigidBody>()
  private player?: R.RigidBody
  private playerWidth = 0
  private playerHalf = 0
  private origin?: XZ
  private idle = 0
  private time = 0
  private lastImpact = -20
  private liveIsland = false
  private staged?: { at: XZ; list: Hold[]; next: number }
  // At most one 65 × 65 CPU tile per active reach. Do not instantiate a
  // physics world just because the player is aiming or testing a grip.
  private relief?: { x: number; z: number; next: number; heights: Float32Array }
  readonly trail = new ContactTrail()
  reach?: BridgeReach
  private lastGrip?: string
  sampleBridge(p: XZ, force = false) {
    if (!inReach(p, 35)) return
    this.reach ??= new BridgeReach(this.plan)
    this.reach.update(this, this.time, force)
  }
  wet(p: XZ, chapterOpen: boolean) {
    return creekWet(p, chapterOpen, this.reach?.field.flux ?? 0.26)
  }
  readonly impacts: { h: Hold; at: Point; kind: Disturbance }[] = []
  revision = 0
  layout = 0
  maxAwake = 0
  constructor(
    readonly plan: Inventory,
    rows?: Change[],
  ) {
    if (!Array.isArray(rows)) return
    for (const row of rows.slice(0, maxChanges)) {
      if (!Array.isArray(row)) continue
      const h = plan.byId.get(row[0])
      if (!h?.mass || this.changed.has(h.id)) continue
      const pose = decode(row, h)
      if (!pose) continue
      this.changed.set(h.id, pose)
      if (row[8]) this.falling.add(h.id)
    }
  }
  // Old completed saves have no movable log pose. Place their stranded
  // wood beside the east bank once. Never replace recorded transforms.
  restoreOpenReach() {
    const h = this.plan.byId.get(bridgeLog)
    if (!h || this.changed.has(bridgeLog)) return
    const pieces = [h, ...(this.plan.links.get(bridgeLog) ?? [])]
    for (const [index, item] of pieces.entries()) {
      if (this.changed.has(item.id)) continue
      if (this.changed.size >= maxChanges) {
        const far = [...this.changed]
          .filter(([key]) => {
            const h = this.plan.byId.get(key)!
            return !h.retain && h.kind !== 'rail' && h.kind !== 'post'
          })
          .sort((a, b) => a[1].p.z - b[1].p.z)[0]
        if (!far) break
        this.changed.delete(far[0])
        this.falling.delete(far[0])
      }
      const x = axisX + 2.03 + 0.31 * index,
        z = -throat + 2.51 + (index % 2) * 0.88
      const p = { x, y: riverbed(x, z) + item.r * 0.94, z }
      const angle = 0.71 + index * 0.15
      const q = { x: 0, y: Math.sin(angle), z: 0, w: Math.cos(angle) }
      const pose = decode(encode(item.id, { p, q }, false), item)
      if (pose) this.changed.set(item.id, pose)
    }
    this.layout++
  }
  save(): Change[] | undefined {
    if (!this.changed.size) return
    return [...this.changed.keys()]
      .sort()
      .map((id) => encode(id, this.changed.get(id)!, this.active.has(id) || this.falling.has(id)))
  }
  point(h: Hold, u = 0.5) {
    const pose = this.changed.get(h.id)
    return pose ? moved(h, pose, u) : u === 0 ? h.a : u === 1 ? h.b : pointAt(h.a, h.b, u)
  }
  nearby(p: XZ, d: number) {
    const original = this.plan.query(p, d)
    if (!this.changed.size) return original
    const out = original.filter((h) => !this.changed.has(h.id))
    for (const [id, pose] of this.changed)
      if (distance(pose.p, p) < d + 4.2) out.push(this.plan.byId.get(id)!)
    return out
  }
  private rupture(h: Hold, kind: Disturbance) {
    if (this.impacts.length < 8) this.impacts.push({ kind, h, at: this.point(h) })
  }
  clear() {
    this.dispose()
    this.changed.clear()
    this.falling.clear()
    this.active.clear()
    this.settling.clear()
    this.impacts.length = 0
    this.trail.clear()
    this.lastGrip = undefined
    this.revision++
    this.layout++
  }
  dispose() {
    this.relief = undefined
    this.staged = undefined
    this.world?.free()
    this.events?.free()
    this.world = undefined
    this.events = undefined
    this.origin = undefined
    this.player = undefined
    this.colliders.clear()
    this.pieces.clear()
    this.liveIsland = false
  }

  /** A charging branch can amortize terrain sampling. The synchronous
   * fallback for a kick, a changed tile or resumed debris uses the same
   * grid samples, orientation and precision, independent of frame rate. */
  private sampleRelief(p: XZ, columns: number) {
    const x = Math.round(p.x),
      z = Math.round(p.z)
    const n = 64
    let r = this.relief
    if (!r) {
      r = this.relief = { x, z, next: 0, heights: new Float32Array((n + 1) ** 2) }
    } else if (x !== r.x || z !== r.z) {
      r.x = x
      r.z = z
      r.next = 0
    }
    const stop = Math.min(n + 1, r.next + columns)
    for (let i = r.next; i < stop; i++) {
      const u = x + (i - n / 2) * 0.5
      for (let j = 0; j <= n; j++) r.heights[i * (n + 1) + j] = riverbed(u, z + (j - n / 2) * 0.5)
    }
    r.next = stop
    return r
  }

  private build(a: Actor, staged = false) {
    const keep = [...this.active.values()].map(({ body, h, age, quiet, wet, placed }) => ({
      h,
      age,
      quiet,
      wet,
      placed,
      v: body.linvel(),
      w: body.angvel(),
    }))
    const { x, z, heights } = this.sampleRelief(a, 65)
    this.active.clear()
    this.dispose()
    const w = (this.world = new R.World({ x: 0, y: -9.81, z: 0 }))
    w.timestep = STEP
    this.events = new R.EventQueue(true)
    this.origin = { x, z }
    this.idle = 0
    // Local 50 cm relief. Only the streambed is baked here. Loose stones
    // and timber have their own shapes and disappear from their old footprint.
    // A column-major height field lets the solver visit the cells under
    // a contact while retaining the exact 50 cm samples used by the walk.
    const n = 64
    w.createCollider(
      R.ColliderDesc.heightfield(n, n, heights, { x: n * 0.5, y: 1, z: n * 0.5 })
        .setTranslation(x, 0, z)
        .setFriction(0.69),
    )
    if (Math.abs(a.z + REGION.dam) < 19)
      w.createCollider(
        R.ColliderDesc.cuboid(4.44, 0.14, 2.13).setTranslation(roadway, bridgeDeck - 0.14, -REGION.dam),
      )
    if (distance(a, FARM) < 22) {
      for (const s of [-1, 1])
        w.createCollider(
          R.ColliderDesc.cuboid(4.86, 0.11, 2.08)
            .setTranslation(FARM.x, 10.49, FARM.z + 1.79 * s)
            .setRotation({
              x: Math.sin(s * Math.atan(0.58) * 0.5),
              y: 0,
              z: 0,
              w: Math.cos(Math.atan(0.58) * 0.5),
            }),
        )
    }
    const fit = dimensions(a)
    const player = (this.player = w.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(a.x, a.y + fit.centre, a.z),
    ))
    this.playerWidth = fit.radius
    this.playerHalf = fit.half
    w.createCollider(R.ColliderDesc.capsule(fit.half, fit.radius).setFriction(0.22), player)
    const list = this.nearby(a, 14)
    if (staged && !keep.length) {
      this.staged = { at: { x: a.x, z: a.z }, list, next: 0 }
      return
    }
    for (const h of list) this.install(h)
    for (const row of keep) {
      const body = this.pieces.get(row.h.id)
      if (!body) {
        this.falling.add(row.h.id)
        continue
      }
      body.setBodyType(R.RigidBodyType.Dynamic, true)
      body.setLinvel(row.v, true)
      body.setAngvel(row.w, true)
      this.active.set(row.h.id, {
        h: row.h,
        age: row.age,
        quiet: row.quiet,
        wet: row.wet,
        placed: row.placed,
        body,
      })
    }
    this.liveIsland = true
  }
  private install(h: Hold) {
    const world = this.world!
    let p = this.point(h)
    const size = span(h),
      dir = delta(h.b, h.a)
    let shape: R.ColliderDesc
    if (h.kind === 'arch' && h.a.z === h.b.z) {
      // The old full-width slab blocked water-borne debris. Build the
      // two piers and an inset stepped soffit, preserving the deck above.
      for (const sign of [-1, 1]) {
        world.createCollider(
          R.ColliderDesc.cuboid(1.18, 2.29, h.r).setTranslation(roadway + sign * 3.27, 1.17, p.z),
        )
        for (let i = 0; i < 5; i++) {
          const dx = (i + 0.5) * 0.42
          const low = soffit(roadway + dx)
          world.createCollider(
            R.ColliderDesc.cuboid(0.21, (3.46 - low) / 2, 1.09).setTranslation(
              roadway + sign * dx,
              (low + 3.46) / 2,
              (p.z + REGION.dam) * 0.67 - REGION.dam,
            ),
          )
        }
      }
      return
    }
    if (h.stone) {
      // Slightly inset from the chipped visual radius so stream-bed beds
      // of stones do not start by ejecting one another.
      shape = R.ColliderDesc.ball(stoneRadius(h))
    } else if (h.kind === 'stem' || h.kind === 'apple' || h.kind === 'buttress') {
      const high = h.top! - h.low!
      p = { x: h.a.x, y: h.low! + high / 2, z: h.a.z }
      shape = R.ColliderDesc.cylinder(high / 2, h.r)
    } else if (h.top !== undefined) {
      const high = h.top - h.low!
      p.y = h.top - high / 2
      shape = R.ColliderDesc.cuboid(size / 2 + h.r, high / 2, h.r).setRotation(
        axisTo({ x: 1, y: 0, z: 0 }, dir),
      )
    } else if (h.kind === 'rail' || h.kind === 'post') {
      shape = R.ColliderDesc.cuboid(size * 0.494, h.r, h.kind === 'post' ? h.r : 0.059).setRotation(
        axisTo({ x: 1, y: 0, z: 0 }, dir),
      )
    } else {
      shape = R.ColliderDesc.capsule(Math.max(0.01, size / 2 - h.r * 0.64), h.r * 0.9).setRotation(
        axisTo({ x: 0, y: 1, z: 0 }, dir),
      )
    }
    if (!h.mass) {
      world.createCollider(shape.setTranslation(p.x, p.y, p.z))
      return
    }
    const body = world.createRigidBody(
      R.RigidBodyDesc.fixed()
        .setTranslation(p.x, p.y, p.z)
        .setRotation(this.changed.get(h.id)?.q ?? idq)
        .setLinearDamping(0.57)
        .setAngularDamping(1.45)
        .setCcdEnabled(true),
    )
    this.pieces.set(h.id, body)
    const c = world.createCollider(
      shape
        .setMass(h.mass)
        .setFriction(h.stone ? 0.46 : 0.58)
        .setRestitution(h.stone ? 0.24 : 0.17)
        .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(75),
      body,
    )
    this.colliders.set(c.handle, h)
  }

  private wake(h: Hold) {
    if (this.active.has(h.id)) return this.active.get(h.id)!.body
    if (!h.mass || this.active.size >= maxActive) return
    const dependents = (this.plan.links.get(h.id) ?? []).filter((child) => !this.changed.has(child.id))
    if (
      this.active.size + 1 + dependents.length > maxActive ||
      dependents.some((child) => !this.pieces.has(child.id))
    )
      return
    const body = this.pieces.get(h.id)
    if (!body) return
    const first = !this.changed.has(h.id)
    // A post and all rails that lose a bearing must be a single change.
    // Reserve the whole group before touching either the journal or Rapier.
    const need = this.changed.size + 1 + dependents.length - maxChanges
    if (first && need > 0) {
      const candidates: { id: string; range: number }[] = []
      for (const [id, pose] of this.changed) {
        const other = this.plan.byId.get(id)!
        if (
          other.retain ||
          other.kind === 'rail' ||
          other.kind === 'post' ||
          this.pieces.has(id) ||
          this.active.has(id)
        )
          continue
        candidates.push({ id, range: distance(pose.p, this.origin!) })
      }
      if (candidates.length < need) return
      // Stable ties even after a journal round trip reorders the keys.
      candidates.sort((a, b) => b.range - a.range || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      for (const { id } of candidates.slice(0, need)) {
        this.changed.delete(id)
        this.falling.delete(id)
      }
    }
    // Shoal stones start embedded to blend into the banks. Lift the
    // collider onto the upper side of the bed before freeing it. Starting
    // on the underside of a two-sided terrain mesh pushes a stone down.
    if (h.stone) {
      const p = body.translation()
      const surface = riverbed(p.x, p.z) + stoneRadius(h)
      if (p.y < surface) body.setTranslation({ ...p, y: surface }, false)
    }
    body.setBodyType(R.RigidBodyType.Dynamic, true)
    body.wakeUp()
    this.changed.set(h.id, { p: body.translation(), q: body.rotation() })
    this.falling.delete(h.id)
    this.active.set(h.id, { h, age: 0, body, quiet: 0, wet: body.translation().y < 0 })
    this.maxAwake = Math.max(this.maxAwake, this.active.size)
    this.layout++
    if (first) {
      this.rupture(h, attached(h) ? 'splinter' : h.stone ? 'clatter' : 'tumble')
      // Rails lose bearing when either mortise is gone. No named reaction
      // sites, timers or scripted trajectories. Gravity and contact take over.
      for (const link of this.plan.links.get(h.id) ?? []) {
        if (!this.changed.has(link.id)) this.wake(link)
      }
    }
    return body
  }
  // A planted, sustained pull gives us time to prepare local colliders.
  // Keep their insertion order identical to immediate creation. No solver
  // step or change to the journal is permitted while we are staging.
  private assemble(count: number) {
    const batch = this.staged!
    const end = Math.min(batch.next + count, batch.list.length)
    while (batch.next < end) this.install(batch.list[batch.next++])
  }
  private prepare(a: Actor) {
    if (this.staged) {
      if (this.staged.at.x === a.x && this.staged.at.z === a.z) {
        this.assemble(Infinity)
        this.staged = undefined
        this.liveIsland = true
      } else this.dispose()
    }
    if (!this.liveIsland || !this.origin || distance(a, this.origin) > 4.5) this.build(a)
  }
  // A damaged WASM download must not strand a walk at the inlet. Keep a
  // planar, force-limited drag for a lodged beam and its actual supports.
  // This does not simulate collisions between loose objects. The same
  // segment positions still drive Cedar's sweep, flow, drawing and saves.
  private settling = new Map<string, { age: number; velocity: XZ; spin: number }>()
  private unseat(h: Hold, a: Actor) {
    if (this.changed.has(h.id)) return true
    if (this.changed.size >= maxChanges) {
      const far = [...this.changed]
        .filter(([id]) => {
          const other = this.plan.byId.get(id)!
          return !other.retain && other.kind !== 'rail' && other.kind !== 'post'
        })
        .sort((l, r) => distance(a, r[1].p) - distance(a, l[1].p))[0]
      if (!far) return false
      this.changed.delete(far[0])
      this.falling.delete(far[0])
    }
    const p = centre(h)
    this.changed.set(h.id, { p, q: idq })
    this.rupture(h, h.lodged ? 'tumble' : 'splinter')
    this.layout++
    this.revision++
    if (!h.lodged) {
      const v = normal(delta(a, p))
      this.settling.set(h.id, {
        age: 0,
        velocity: { x: v.x * 0.42, z: v.z * 0.49 },
        spin: v.z * (h.b.x - h.a.x) * 0.7,
      })
    }
    return true
  }
  private planar(h: Hold, velocity: XZ, spin: number) {
    const pose = this.changed.get(h.id)!
    const x = pose.p.x + velocity.x * STEP,
      z = pose.p.z + velocity.z * STEP
    if (!inBounds(x, z)) return
    const bed = riverbed(x, z)
    const target = Math.max(bed + h.r * 0.79, -0.42 * h.r)
    const y = pose.p.y + clamp(target - pose.p.y, -2 * STEP, 1.6 * STEP)
    const half = Math.atan2(pose.q.y, pose.q.w) + spin * STEP * 0.5
    this.changed.set(h.id, { p: { x, y, z }, q: { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) } })
    if (this.time % 3 === 0) this.layout++
  }
  private tow(a: Actor, h: Hold, u: number, goal: Point, capacity: number) {
    if (this.loading || !h.lodged || !this.unseat(h, a)) return false
    for (const child of this.plan.links.get(h.id) ?? []) this.unseat(child, a)
    const p = this.point(h),
      handle = this.point(h, u),
      err = delta(goal, handle)
    const speed = Math.min(2.28, capacity / (h.mass * 5.8))
    const k = Math.min(3.67, speed / Math.max(0.01, Math.hypot(err.x, err.z)))
    // Distributed drag on the wet span opposes the force at the
    // handle. This turns the free end downstream as Cedar reels it in.
    const water = this.current(p.x, p.z)
    const drag = p.y < h.r ? clamp(1.4 + Math.abs(water.z), 1.4, 2.25) : 0
    const torque = cross(delta(handle, p), { x: err.x - water.x * drag, y: 0, z: err.z + drag }).y
    const turn = clamp((torque * 2.16) / Math.max(0.5, span(h) * 0.5), -speed, speed)
    this.planar(h, { x: err.x * k, z: err.z * k }, turn)
    // Keep the journal quiet while a steady grip rests at the bank.
    if (this.time % 30 === 0 && Math.hypot(err.x, err.z) > 0.005) this.revision++
    return true
  }
  private settlePlanar() {
    for (const [id, s] of this.settling) {
      const h = this.plan.byId.get(id)!,
        p = this.point(h)
      const current = this.current(p.x, p.z)
      const wet = p.y < h.r * 0.66
      s.velocity.x = s.velocity.x * 0.95 + (wet ? current.x * 0.023 : 0)
      s.velocity.z = s.velocity.z * 0.95 + (wet ? current.z * 0.023 : 0)
      this.planar(h, s.velocity, (s.spin *= 0.975))
      if (++s.age >= 170) {
        this.settling.delete(id)
        this.layout++
        this.revision++
      }
    }
  }
  // A supported limb can fail under a fraction of the load transmitted by
  // the parent. Force and leverage decide which fibres yield. Surviving
  // members stay fixed until individually freed or their support is lost.
  stress(actor: Actor, parent: Hold, load: number, towards: Point) {
    const links = this.plan.links.get(parent.id)
    if (!links || load <= 0) return
    for (const member of links) {
      if (member.kind !== 'limb' || this.changed.has(member.id)) continue
      const share = load * (0.085 + (0.046 * member.mass) / 10)
      if (share < member.force) continue
      if (!this.available) {
        if (!this.loading && parent.lodged) this.unseat(member, actor)
        continue
      }
      this.prepare(actor)
      const body = this.wake(member)
      if (!body) continue
      const dir = normal(delta(towards, centre(member)))
      body.applyImpulseAtPoint(
        { x: dir.x * member.mass * 0.75, y: 0.59 * member.mass, z: dir.z * 0.86 * member.mass },
        member.b,
        true,
      )
    }
  }
  /** A force-limited spring pulls the actual point under Cedar's fingers.
   * Heavy pieces drag, light ones can hang. Offset grips create torque. */
  pull(
    a: Actor,
    h: Hold,
    u: number,
    goal: Point,
    capacity: number,
    lift: boolean,
    justFreed: boolean,
    direct = false,
  ) {
    if (!this.available) return this.tow(a, h, u, goal, capacity)
    this.prepare(a)
    const body = this.active.get(h.id)?.body ?? this.wake(h)
    if (!body) return false
    this.lastGrip = h.id
    const hit = this.point(h, u)
    const error = delta(goal, hit),
      v = body.linvel()
    const mass = h.mass
    // Dampen the material point under the fingers. Using centre velocity
    // alone lets a long beam keep spinning around a stationary pointer.
    const velocity = direct ? plus(v, cross(body.angvel(), delta(hit, body.translation()))) : v
    const stiffness = direct ? (lift ? 215 : 116) : lift ? 69 : 37
    const damping = direct ? (lift ? 25 : 16) : lift ? 14 : 7.7
    const force = norm(delta(norm(error, stiffness), norm(velocity, damping)), mass)
    if (direct && !lift) {
      // The hand can lift the near end over gravel, while the far end
      // stays weighted. Avoid losing all upward support on a long pull.
      const cap = capacity * (1 + a.grip * 0.72)
      const horizontal = Math.min(1, cap / Math.max(0.01, Math.hypot(force.x, force.z)))
      force.x *= horizontal
      force.z *= horizontal
      force.y = mass * clamp(44 * error.y - 8.5 * velocity.y, -1.8, 8.8)
    } else force.y = lift ? force.y + mass * 9.81 : clamp(force.y, -mass * 1.8, mass * 4.2)
    // A declared hand-liftable load must actually clear gravity. Body
    // weight supports that load. The horizontal ground pull is separate.
    const grip = lift
      ? Math.max(capacity, mass * (direct ? 36 : 16))
      : direct
        ? capacity * (1 + 1.04 * a.grip)
        : capacity
    const limit = Math.min(1, grip / Math.max(length(force), 0.01))
    const impulse = norm(force, STEP * limit)
    // Bias a braced pull toward the gripped end so the free tail swings
    // out of the approach. The log's mass still carries part of the load.
    const application = pointAt(
      body.translation(),
      hit,
      lift ? 0.14 : h.lodged ? (direct ? 0.73 : 0.86) : 0.46,
    )
    body.applyImpulseAtPoint(impulse, application, true)
    if (justFreed && (attached(h) || h.lodged)) {
      const horizontal = Math.hypot(error.x, error.z)
      const kick = direct ? Math.min(1.94, horizontal * 1.85) : 1.65
      if (horizontal > 0.01)
        body.applyImpulseAtPoint(
          {
            x: (error.x * mass * kick) / horizontal,
            y: mass * 0.44,
            z: (error.z * mass * kick) / horizontal,
          },
          hit,
          true,
        )
    }
    const live = this.active.get(h.id)!
    if (live.placed && !direct) {
      body.setAngularDamping(1.45)
      body.setLinearDamping(0.57)
    }
    live.placed = direct
    live.age = live.quiet = 0
    return true
  }
  /** Begin a short ballistic arc in the same collision island as a drag.
   * Aim for a capped speed instead of stacking force on existing motion. */
  toss(a: Actor, h: Hold, side: XZ, amount: number) {
    if (!this.available) return false
    this.prepare(a)
    const body = this.wake(h)
    if (!body) return false
    const live = this.active.get(h.id)!
    live.placed = false
    live.age = live.quiet = 0
    body.setAngularDamping(1.45)
    body.setLinearDamping(0.57)
    const power = Math.min(1, Math.abs(amount))
    const speed = (3 + 3.4 * power) * Math.sign(amount)
    const target = { x: side.x * speed, y: 1.8 + 1.35 * power, z: side.z * speed }
    const change = delta(target, body.linvel())
    body.applyImpulse(norm(change, body.mass() * Math.min(1, 7.3 / Math.max(length(change), 0.01))), true)
    return true
  }
  /** Let go with a bounded impulse. Never wake an untouched joint, fling
   * the lodged span or replace the solver's collision path. */
  throwPiece(h: Hold, yaw: number, side: number) {
    const live = this.active.get(h.id)
    if (!live || !Number.isFinite(yaw + side)) return false
    const angle = yaw + clamp(side, -1, 1) * 1.1
    const body = live.body
    const speed = clamp(6.35 - h.mass * 0.084, 4, 6)
    const v = body.linvel()
    const aim = { x: Math.sin(angle) * speed, y: 3.1, z: -Math.cos(angle) * speed }
    const change = delta(aim, v)
    live.placed = false
    live.age = live.quiet = 0
    body.setLinearDamping(0.57)
    body.setAngularDamping(1.45)
    body.applyImpulse(norm(change, h.mass * Math.min(1, 7 / Math.max(length(change), 0.001))), true)
    return true
  }
  /** Passive contact uses the same release, links and journal as a branch.
   * The player collider handles contact after the first impulse. */
  touch(a: Actor, h: Hold, c: Contact) {
    if (!this.available || !h.mass || this.lastGrip === h.id || this.active.has(h.id)) return
    const hit = impactResponse(c, h.mass, h.force, this.changed.has(h.id), h.lodged)
    if (!hit.release) return
    this.prepare(a)
    this.wake(h)?.applyImpulseAtPoint(hit.impulse, c.position, true)
  }
  private park(live: Live, falling = false) {
    const { h, body } = live
    const pose = this.changed.get(h.id)!
    const quantized = decode(encode(h.id, pose, falling), h)
    body.setLinvel(zero, false)
    body.setAngvel(zero, false)
    body.setBodyType(R.RigidBodyType.Fixed, false)
    if (live.placed) {
      body.setAngularDamping(1.45)
      body.setLinearDamping(0.57)
    }
    if (quantized) {
      this.changed.set(h.id, quantized)
      body.setTranslation(quantized.p, false)
      body.setRotation(quantized.q, false)
      if (falling) this.falling.add(h.id)
    } else {
      // An invalid transform must never poison a save or another island.
      this.changed.delete(h.id)
      body.setTranslation(centre(h), false)
      body.setRotation(idq, false)
    }
    this.active.delete(h.id)
    this.revision++
    this.layout++
  }
  // Integrate each wave at the fixed step through its current position.
  current(x: number, z: number) {
    const field = this.reach?.field,
      s = -z
    if (field && s >= field.channel.start && s <= field.channel.end) return field.current(x, z)
    const band = (x - middle(s)) / width(s)
    const speed = Math.abs(band) > 1 ? 0 : 0.8
    const slope = (middle(s + 0.15) - middle(s - 0.15) + band * (width(s + 0.15) - width(s - 0.15))) / 0.3
    return { x: speed * slope, z: -speed, foam: 0, cover: 0 }
  }
  private drift() {
    for (const e of this.trail.water) {
      const p = (e.centre ??= { x: e.position.x, z: e.position.z })
      if (this.trail.now <= e.at || this.trail.now - e.at >= e.lifetime) continue
      const v = this.current(p.x, p.z)
      p.x += v.x * STEP * 0.84
      p.z += v.z * STEP * 0.84
    }
  }
  tick(a: Actor, chapterOpen: boolean, held?: string) {
    this.lastGrip = undefined
    this.time++
    if (!this.available && this.settling.size) this.settlePlanar()
    this.sampleBridge(a)
    this.drift()
    if (!this.available) return
    if (!this.liveIsland) {
      const h = held && this.plan.byId.get(held)
      if (this.staged && (!h || this.staged.at.x !== a.x || this.staged.at.z !== a.z)) this.dispose()
      if (this.staged) this.assemble(10)
      else if (h && h.mass) {
        const heavy = h.mass > 55 && a.grounded && a.grip > 0.82 && !this.active.size && !this.falling.size
        const relief = this.sampleRelief(a, heavy ? 8 : 3)
        if (heavy && relief.next === 65) this.build(a, true)
      } else this.relief = undefined
    } else this.relief = undefined
    if (this.falling.size && this.time % 6 === 1) {
      for (const id of this.falling) {
        const p = this.changed.get(id)
        if (!p || distance(a, p.p) > 9) continue
        this.prepare(a)
        this.wake(this.plan.byId.get(id)!)
      }
    }
    if (!this.active.size) {
      if (this.liveIsland && ++this.idle > 180) this.dispose()
      return
    }
    if (!this.origin || distance(a, this.origin) > 4.5) {
      for (const live of this.active.values())
        if (distance(a, live.body.translation()) > 10) this.park(live, true)
      if (!this.active.size) return
      this.prepare(a)
    }
    this.idle = 0
    const fit = dimensions(a)
    this.player!.setNextKinematicTranslation({ x: a.x, y: a.y + fit.centre, z: a.z })
    let guard = false
    const speeds = new Map<string, Point>()
    for (const [id, live] of this.active) {
      const b = live.body,
        p = b.translation(),
        v = b.linvel()
      speeds.set(id, v)
      const h = live.h
      if (live.placed) {
        guard ||= solidDebris(h)
        const released = held !== id
        // A fork opens without kicking the piece. Keep its momentum,
        // but shed spin and the last fraction of hand speed on release.
        // On the bank the rough bark should settle instead of slowly
        // rolling back into the opening. Keep the current free to turn it.
        b.setAngularDamping(!released ? 3.8 : h.lodged && !live.wet ? 16 : 6.8)
        if (released && !live.age) {
          const spin = b.angvel()
          b.setLinvel(norm(v, Math.min(0.78, (h.lodged ? 3.15 : 4.6) / Math.max(0.01, length(v)))), true)
          b.setAngvel(norm(spin, Math.min(0.66, 2.2 / Math.max(0.01, length(spin)))), true)
        }
      }
      const floating = !h.stone && this.reach && inReach(p)
      const both = floating ? [this.point(h, 0.12), this.point(h, 0.88)] : [p]
      const wet = floating
        ? both.some((q) => q.y < h.r && this.wet(q, chapterOpen))
        : p.y < 0 && this.wet(p, chapterOpen)
      if (wet) {
        if (floating) {
          // Sample approaching water upstream of the timber, never in
          // its own shadow. Two buoyancy samples right a listing log.
          const nose = both[0].z > both[1].z ? this.point(h, 0) : this.point(h, 1)
          const current = this.reach!.field.current(nose.x, nose.z + h.r + 0.34)
          for (const q of both) {
            if (q.y >= h.r || !this.wet(q, chapterOpen)) continue
            const immersion = clamp(0.5 - (0.5 * q.y) / h.r)
            const lift = STEP * h.mass * 0.5 * immersion
            b.applyImpulseAtPoint(
              { x: lift * 3.32 * current.x, y: lift * 9.81 * 1.58, z: lift * 3.32 * current.z },
              q,
              true,
            )
          }
        } else {
          const buoyancy = h.stone ? 0.23 : 1.37
          const immersion = clamp(-p.y / h.r)
          const current =
            this.reach && inReach(p) ? this.reach.field.current(p.x, p.z + h.r + 0.24) : undefined
          const carry = STEP * h.mass * immersion * 0.21
          b.applyImpulse(
            {
              x: carry * (current?.x ?? 0),
              y: STEP * 9.81 * h.mass * buoyancy * immersion,
              z: carry * (current?.z ?? 0),
            },
            true,
          )
        }
        b.setLinearDamping(2.37)
        if (!live.wet && v.y < -1) {
          this.rupture(live.h, 'splash')
          this.trail.hit({
            at: this.trail.now,
            position: { x: p.x, y: 0, z: p.z },
            direction: normal(v),
            velocity: v,
            kg: live.h.mass,
            material: 'water',
            motion: 'debris',
          })
        }
        live.wet = true
      } else {
        if (live.placed && held !== id) b.setLinearDamping(h.lodged ? 6 : 3.8)
        else if (live.wet || live.placed) b.setLinearDamping(0.57)
        live.wet = false
      }
    }
    // A timber collider is inset from its bark, especially at the cut
    // ends. Give the kinematic trunk room for that taper while a dragged
    // beam settles, or each overlap correction pushes Cedar down the bank.
    const width = guard ? trunkRadius + 0.25 : fit.radius
    if (Math.abs(width - this.playerWidth) > 0.001) {
      this.player!.collider(0).setRadius(width)
      this.playerWidth = width
    }
    if (Math.abs(fit.half - this.playerHalf) > 0.001) {
      this.player!.collider(0).setHalfHeight(fit.half)
      this.playerHalf = fit.half
    }
    this.world!.step(this.events!)
    // Collect first, change body types only outside the Rapier callback.
    const hits = new Map<string, Hit>()
    const register = (target: Hold, speed: Point, impulse: number) => {
      const threshold = this.changed.has(target.id)
        ? target.mass * 0.13
        : target.force * (target.lodged ? 0.075 : attached(target) ? 0.038 : 0.034)
      if (impulse > Math.max(1.1, threshold) && impulse > (hits.get(target.id)?.impulse ?? 0))
        hits.set(target.id, { h: target, speed, impulse })
    }
    this.events!.drainContactForceEvents((e) => {
      const one = this.colliders.get(e.collider1()),
        two = this.colliders.get(e.collider2())
      if (!one || !two) return
      const target = this.active.has(one.id) ? two : one
      if (this.active.has(target.id)) return
      const source = target === one ? two : one
      const speed = speeds.get(source.id)
      if (!speed || length(speed) < 0.54) return
      register(target, speed, Math.min(e.totalForceMagnitude() * STEP, source.mass * length(speed)))
    })
    // CCD can stop a fast log without emitting a force event. Check only
    // actual touching faces in the narrow phase. The inelastic impulse
    // uses reduced mass and incoming normal speed, never glancing speed.
    const world = this.world!
    for (const [id, { h, body }] of this.active) {
      const v = speeds.get(id)!
      if (length(v) < 0.8) continue
      const source = body.collider(0)
      world.contactPairsWith(source, (other) => {
        const target = this.colliders.get(other.handle)
        if (!target || this.active.has(target.id) || hits.has(target.id)) return
        world.contactPair(source, other, (m, flipped) => {
          if (!m.numSolverContacts()) return
          const n = norm(m.normal(), flipped ? -1 : 1)
          const incoming = n.x * v.x + n.y * v.y + n.z * v.z
          if (incoming < 0.8) return
          for (let i = 0; i < m.numSolverContacts(); i++) {
            if (m.solverContactDist(i) > 0) continue
            register(target, n, (incoming * h.mass * target.mass) / (h.mass + target.mass))
            return
          }
        })
      })
    }
    for (const { h, speed, impulse } of hits.values()) {
      const body = this.wake(h)
      if (!body) continue
      body.applyImpulse(norm(speed, Math.min(h.mass * 3.7, impulse * 0.68) / length(speed)), true)
      if (this.time - this.lastImpact > 12) {
        this.rupture(h, h.stone ? 'clatter' : 'tumble')
        this.lastImpact = this.time
      }
    }
    for (const [id, live] of this.active) {
      const { body, h } = live,
        p = body.translation(),
        v = body.linvel(),
        spin = body.angvel()
      if (!Number.isFinite(p.x + p.y + p.z) || !inBounds(p.x, p.z) || p.y < riverbed(p.x, p.z) - 2.5) {
        this.park(live)
        continue
      }
      // Bound errors on steep lips and contact seams in the 50 cm mesh.
      const bed = riverbed(p.x, p.z)
      const bottom = bed + (h.stone ? stoneRadius(h) * 0.77 : -0.012)
      if (p.y < bottom) {
        p.y = bottom
        body.setTranslation(p, true)
        if (v.y < 0) {
          v.y = 0
          body.setLinvel(v, true)
        }
      }
      const speed = length(v),
        roll = length(spin)
      if (speed > maxSpeed) body.setLinvel(norm(v, maxSpeed / speed), true)
      if (roll > 7.2) body.setAngvel(norm(spin, 7.2 / roll), true)
      this.changed.set(id, { p, q: body.rotation() })
      if (held === id) continue
      live.age++
      live.quiet = speed < 0.105 && roll < 0.26 ? live.quiet + 1 : 0
      if (live.quiet >= 30 || body.isSleeping() || live.age > 540) this.park(live)
      else if (distance(a, p) > 10.9) this.park(live, true)
      if (
        h.stone &&
        speed > 1.2 &&
        (speeds.get(id)?.y ?? 0) < -0.87 &&
        v.y > 0 &&
        this.time - this.lastImpact > 14
      ) {
        this.rupture(h, 'clatter')
        this.lastImpact = this.time
      }
    }
  }
}
