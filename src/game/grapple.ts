import { body as dimensions } from './body'
import { type Anchor, hand, length3, reach } from './contacts'
import type { Adventure } from './adventure'
import type { Actor, Intent, Surface } from './contracts'
import { add, cast, dot, forward, gap, nearest, sub, unit } from './collision'
import { bodies, logBody, traits, travel } from './motion'
import { direction, clamp, distance, mix, smooth, wrap, random, type Point, type XZ } from './math'
import { onPath, REGION } from '../world/basin'
import { stemAt, stemLean } from '../world/landmarks'

/** These four existing trees have a low, flexible fork. A missing host simply
 * omits that optional interaction. All ordinary holds use the surface query. */
const forks = [
  [12.4, 1741],
  [186.69, 45792],
  [252.18, 88554],
  [293.41, 17032],
]
export const WIND = -1
export const REACH = reach
export const beat = { coil: 6, contact: 16, load: 22, pull: 36, letGo: 44, draw: 13, settle: 10 }
export type Phase = 'idle' | 'windup' | 'cast' | 'latch' | 'pull' | 'hold' | 'return' | 'settle'
export type Result = 'open' | 'blocked' | 'far' | 'bough' | 'log' | 'released' | 'surface' | 'rolled-away'
export interface Bough {
  id: number
  base: Point
  rest: Point
  tip: Point
  delta: Point
  load: number
  speed: number
}
export interface Target {
  id: number | string
  anchor?: Anchor
  point: Point
  bough?: Bough
}
function findBoughs(world: Surface) {
  const list: Bough[] = []
  for (const [station, id] of forks) {
    const p = onPath(station)
    const tree = world.cylinders(p.x, p.z).find((t) => 'seed' in t && t.seed === id)
    if (!tree) continue
    const pine = 'species' in tree && tree.species === 'fir'
    const base = stemAt(tree, 2.39 / tree.height, stemLean(tree.height, pine, random(id)()))
    const x = Math.max(tree.x - 3.74, p.x + 1.12),
      z = tree.z + 0.24
    if (tree.x - x < 1.7) continue
    const rest = { x, y: world.floor(x, z) + 2.02, z }
    list.push({ id, base, rest, tip: { ...rest }, delta: { x: 0, y: 0, z: 0 }, load: 0, speed: 0 })
  }
  return list
}
export function shoulder(a: Actor) {
  return hand(a)
}
function handhold(g: Adventure, displacement = 0) {
  // The last twigs ride with the wood, then flex and slide along the taper
  // as the timber rolls. Clamp both ends to the existing swept capsule.
  const log = logBody(g.log.offset),
    axis = unit(sub(log.b, log.a))
  const carry = 0.78 * Math.tanh(displacement / 0.78)
  const p = nearest(add(nearest(g.actor, log), axis, carry), log)
  const u = distance(p, log.a) / distance(log.a, log.b)
  return { x: p.x, y: g.land.floor(p.x, p.z) + 0.7 - 0.08 * u, z: p.z }
}

/** The first trail obstacle has its own swept track and save field. Keep
 * the fingers on the selected section as that span slides along the bank. */
export function windPoint(g: Adventure, u: number, centre = false) {
  const { a, b, radius } = logBody(g.log.offset)
  const x = mix(a.x, b.x, u),
    z = mix(a.z, b.z, u)
  return { x, y: g.land.floor(x, z) + (centre ? radius : 0.7 - 0.08 * u), z }
}

export function gripTarget(g: Adventure, id: string | number, u: number): Target | undefined {
  if (typeof id === 'string') {
    const anchor = g.contacts.grab(g.actor, g.log.offset, id, u)
    if (anchor) return { id, point: anchor.point, anchor }
  } else if (id === WIND && g.actor.grounded && u >= 0 && u <= 1) {
    const point = windPoint(g, u)
    if (
      length3(hand(g.actor), point) <= reach &&
      distance(g.actor, point) >= 0.54 &&
      reachLimit(g, point, true) >= 1
    )
      return { id, point }
  }
}

/** Conservative swept line with a small allowance for the fork. Stop a
 * miss on the near side of bark, stone or a rising bank. A valid log grip
 * alone may reach the top of the moving windfall. */
export function reachLimit(g: Adventure, end: Point, log = false, clearance = 0.33) {
  const from = shoulder(g.actor),
    d = distance(from, end)
  if (d < 1e-5) return 0
  const nearby = bodies(g.land, from, g.log.offset, d + 0.65)
  const hit = cast(
    from,
    unit(sub(end, from)),
    clearance,
    log ? nearby.filter((c) => c.id !== 'windfall') : nearby,
  )
  const stop = hit ? clamp((hit.distance - 0.095) / d) : 1
  const steps = Math.ceil(d / 0.18)
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    if (t > stop) break
    const y = g.land.floor(mix(from.x, end.x, t), mix(from.z, end.z, t))
    if (y + 0.35 > mix(from.y, end.y, t)) return (i - 1) / steps
  }
  return stop
}

function freeEnd(g: Adventure) {
  const start = shoulder(g.actor),
    pitch = g.view.pitch
  const { x, z } = add(start, forward(g.view.yaw), (traits(g.actor.growth).length + 0.36) * Math.cos(pitch))
  const end = { x, z, y: start.y + 0.25 + Math.sin(pitch) * 1.84 }
  const t = reachLimit(g, end)
  return {
    end: { x: mix(start.x, x, t), y: mix(start.y, end.y, t), z: mix(start.z, z, t) },
    blocked: t < 1,
  }
}

/** One gesture clock for legacy tutorial pulls and geometric surface contacts. */
export class Branch {
  readonly boughs: Bough[]
  phase: Phase = 'idle'
  result: Result = 'open'
  target?: Target
  end?: Point
  /** Original grip point in world space, present only for a live pointer. */
  direct?: Point & { from: XZ; moved: boolean; u: number; roll?: number }
  private fastReturn = false
  // The wheel sets a target distance, never the position of a rigid body.
  // Keep the press plane stable while a second axis moves the hand in depth.
  private spool?: { axis: XZ; origin: number; desired: number; travel: number }
  get distanceGoal() {
    const s = this.spool
    return s && s.origin + s.travel
  }
  dragOffset(input: Intent) {
    const offset = input.grip?.offset
    const s = this.spool
    if (!offset || !s) return offset
    const along = dot(offset, s.axis)
    const shift = Math.max(1.04 - s.origin - along, s.travel)
    return { ...add(offset, s.axis, shift), y: offset.y }
  }
  private reel(a: Actor, amount = 0) {
    const t = this.target?.anchor
    if (!t?.h.mass || !Number.isFinite(amount)) return
    if (amount && !this.spool) {
      const start = this.direct ?? t.point
      const feet = this.direct?.from ?? a
      const origin = distance(feet, start)
      this.spool = { origin, axis: unit(sub(start, feet)), desired: origin, travel: 0 }
    }
    const s = this.spool
    if (!s) return
    const limit = reach - 0.4
    // Limit input backlog against a blocked load and avoid winding up a
    // long spring at either end of travel.
    const room = Math.max(1.04, distance(a, t.point))
    const next = clamp(s.desired + amount, 1.04, limit)
    s.desired = amount ? clamp(next, Math.max(1.04, room - 3), Math.min(limit, room + 3)) : next
    const error = s.desired - s.origin - s.travel
    s.travel += clamp(error * 0.2, -0.078, 0.078)
  }
  age = 0
  extension = 0
  private returning = 0
  private released?: number | string
  private latched = false
  private logAt = 0
  private recast = false
  private queued?: { hook?: number }
  private from = 0
  private feedback = 0
  constructor(world: Surface) {
    this.boughs = findBoughs(world)
  }
  get toggled() {
    return this.latched && !!this.target?.anchor
  }
  get busy() {
    return this.phase !== 'idle'
  }
  get message() {
    return this.busy || this.feedback > 0 ? this.result : undefined
  }
  get caught() {
    return !!this.target && this.age >= beat.contact && !this.returning
  }
  get driving() {
    return (
      this.caught && this.age >= beat.load && this.target?.id === WIND && (!this.direct || this.direct.moved)
    )
  }
  /** Preserve only the curve and finger pose as the branch retracts.
   * A released grip can no longer exert force or grant a story action. */
  get shapeId() {
    return this.target?.id ?? this.released
  }
  get easing() {
    return this.shapeId === undefined ? 0 : 1 - smooth(1, 7, this.returning)
  }
  get tension() {
    return this.easing * smooth(beat.contact, beat.pull, this.age)
  }
  get windup() {
    return this.busy && !this.returning ? Math.sin(Math.PI * smooth(0, beat.coil + 4, this.age)) : 0
  }
  get rebound() {
    return this.returning
      ? Math.sin(Math.PI * smooth(beat.draw - 3, beat.draw + beat.settle, this.returning))
      : 0
  }

  /** An explicit screen target is a request, never proof of a valid hit.
   * Pressing R + E by the log retains the original close-up interaction. */
  focus(
    g: Adventure,
    requested?: number,
    braced = false,
    explain = false,
    halfAngle = 0.68,
    includeScenery = true,
  ): Target | undefined {
    const a = g.actor
    if (g.near || g.gesture) return
    let best: Target | undefined,
      score = Infinity
    const consider = (t: Target) => {
      if (!a.grounded || (requested !== undefined && t.id !== requested)) return
      const p = t.point,
        d = distance(a, p)
      if (d < 0.72 || d > REACH + 2.8) return
      const yaw = Math.abs(wrap(direction(a, p) - g.view.yaw))
      const pitch = Math.abs(Math.atan2(p.y - a.y - dimensions(a).eyes, d) - g.view.pitch)
      const close = t.id === WIND && gap(a, logBody(g.log.offset)) <= traits(a.growth).length
      // A queued leaf tap may arrive after a turn or a lens change.
      // Apply the same view limit as a fresh reach in the current frame.
      if (!(close && braced) && (yaw > Math.min(0.68, halfAngle) || (pitch > 0.75 && !close))) return
      if (Math.hypot(d, p.y - shoulder(a).y) > REACH) {
        if (explain) this.result = 'far'
        return
      }
      if (reachLimit(g, p, t.id === WIND) < 1) {
        if (explain) this.result = 'blocked'
        return
      }
      const rating = yaw + pitch * 0.3 + d * 0.04
      if (rating < score) {
        score = rating
        best = t
      }
    }
    if (g.log.offset < travel && Math.abs(-a.z - REGION.log) < REACH + 3)
      consider({ id: WIND, point: handhold(g) })
    for (const b of this.boughs)
      if (Math.abs(a.z - b.tip.z) < REACH + 3) consider({ id: b.id, point: b.tip, bough: b })
    if (best || requested !== undefined || !includeScenery) return best
    const anchor = g.contacts.aim(a, g.view, g.log.offset, halfAngle)
    if (anchor) return { id: anchor.h.id, point: anchor.point, anchor }
    return undefined
  }
  private spring() {
    for (const b of this.boughs) {
      const held = this.caught && this.target?.bough === b
      if (!held && b.load === 0 && b.speed === 0) continue
      // A damped pull with a slight overshoot and a softer rebound on release.
      const goal = held ? smooth(beat.contact, beat.load + 4, this.age) : 0
      b.speed += (goal - b.load) * 0.137 - b.speed * (held ? 0.45 : 0.34)
      b.load = clamp(b.load + b.speed, -0.24, 1.1)
      if (!held && Math.abs(b.load) + Math.abs(b.speed) < 0.001) b.load = b.speed = 0
      b.tip.x = b.rest.x + b.delta.x * b.load
      b.tip.y = b.rest.y + b.delta.y * b.load
      b.tip.z = b.rest.z + b.delta.z * b.load
    }
  }
  cancel(why: Result = 'released') {
    this.spool = undefined
    if (this.direct) this.fastReturn = true
    this.direct = undefined
    this.queued = undefined
    this.recast = false
    if (!this.busy || this.returning) return
    this.released = this.target?.id
    this.target = undefined
    this.result = why
    this.from = this.extension
    this.returning = 1
    this.phase = 'return'
    this.feedback = why === 'released' ? 20 : 63
  }
  reset() {
    this.spool = undefined
    this.direct = undefined
    this.fastReturn = false
    this.age = this.extension = this.returning = this.feedback = 0
    this.phase = 'idle'
    this.released = undefined
    this.target = this.end = undefined
    this.recast = false
    this.queued = undefined
    for (const b of this.boughs) {
      b.load = b.speed = 0
      Object.assign(b.tip, b.rest)
    }
  }
  step(g: Adventure, input: Intent, press: boolean) {
    if (this.feedback > 0) this.feedback--
    const a = g.actor
    if (g.gesture) {
      this.reset()
      return
    }
    // A direct grip lasts exactly as long as its owner. It cannot turn
    // into a tap latch, an auto-recast, or a climb when the pointer lifts.
    const delta = input.grip?.offset
    const grip = delta && Number.isFinite(delta.x + delta.y + delta.z) ? input.grip : undefined
    if (this.direct && (!grip || grip.id !== this.target?.id)) this.cancel()
    if (grip) {
      press = false
      if (grip.start && !input.cancelReach && !g.traverse.hanging) {
        const target = gripTarget(g, grip.id, grip.u)
        if (target) {
          const transfer = this.target?.id === grip.id && this.caught
          this.reset()
          g.traverse.clear()
          this.latched = false
          const start = target.anchor ? g.contacts.bodies.point(target.anchor.h, grip.u) : target.point
          this.logAt = g.log.offset
          this.direct = { ...start, from: { x: a.x, z: a.z }, moved: false, u: grip.u }
          this.target = target
          this.phase = transfer ? 'hold' : 'windup'
          this.age = transfer ? beat.pull : beat.coil - 2
          this.result = transfer ? (target.anchor ? 'surface' : 'log') : 'open'
        }
      }
      if (this.direct && grip.id === WIND) {
        const { a, b } = logBody(this.logAt)
        const along = dot(grip.offset, unit(sub(b, a)))
        this.direct.roll = clamp(this.logAt + along, 0, travel)
        this.direct.moved ||= Math.abs(this.direct.roll - this.logAt) > 0.04
      }
    }
    if (
      this.recast &&
      (!input.brace || !input.reach || press || input.cancelReach || input.jump || !a.grounded)
    )
      this.recast = false
    if (this.recast && !this.busy) {
      this.recast = false
      press = true
    }
    // A quick follow-up waits for the open wood to travel home. Never cut a
    // partly extended branch straight from its old endpoint to a new windup.
    if (press && input.reachRestart && this.target?.anchor && !this.latched) this.cancel()
    let requested = input.hook
    if (press && this.returning && this.extension > 0) {
      this.queued = { hook: requested }
      press = false
    }
    // A quick repeat can arrive while the first branch is folding back.
    // Keep it even if both feet are now off the ground. Pause, a deliberate
    // release, Q or a jump still withdraw the request. Resolve the new grip
    // from the current aim and shoulder only when the hand is free.
    if (this.queued && input.reachRelease === 'hold') this.queued = undefined
    if (this.queued && this.extension === 0) {
      if (!press) requested = this.queued.hook
      this.queued = undefined
      press = true
    }
    if (
      input.cancelReach ||
      (!this.target?.anchor && (input.jump || (!a.grounded && !press && !this.queued)))
    )
      this.cancel()
    else if (press) {
      if (this.busy && !this.returning) {
        this.cancel()
      } else {
        this.age = this.returning = this.feedback = 0
        this.latched = false
        this.phase = 'windup'
        this.result = 'open'
        this.released = undefined
        this.target = this.focus(g, requested, input.brace || a.grip > 0, true, input.aimWidth)
        this.end = undefined
        this.logAt = g.log.offset
        const b = this.target?.bough
        if (b) {
          const yaw = direction(a, b.rest)
          // A first-person pull bends the fork a little toward the sightline.
          // The player keeps their own aim, including at phone proportions.
          const angle = yaw + (g.view.first ? clamp(wrap(yaw - g.view.yaw), -0.39, 0.39) * 0.96 : 0)
          const travel = clamp(distance(a, b.rest) - 1.05, 0, 1.25)
          b.delta = { x: -Math.sin(angle) * travel, z: Math.cos(angle) * travel, y: -0.58 }
        }
        g.cues.push({ kind: 'coil', at: g.ticks })
      }
    }
    // Both edges can arrive before one display frame. A long release
    // must never be reinterpreted as a one-tick tap in this case.
    if (!this.direct && this.target?.anchor && input.reachRelease === 'hold') this.cancel()
    // A player beside the log can hold either button first, even after
    // reaching into the air. Draw the entire branch back before re-aiming.
    if (this.busy && !this.returning && !this.target && input.reach && input.brace && g.windfall) {
      const log = this.focus(g, WIND, true)
      if (log && this.age <= beat.coil) {
        this.target = log
        this.logAt = g.log.offset
      } else if (log) {
        this.cancel()
        this.recast = true
      }
    }
    if (this.busy && !this.returning) {
      this.age += this.direct && this.age < beat.load ? 2 : 1
      const t = this.target
      if (t?.anchor) {
        if (!this.direct && (input.reachRelease === 'tap' || (!input.reach && this.age <= 12)))
          this.latched = true
        if (!g.traverse.mantling) {
          t.point = g.contacts.refresh(t.anchor)
          this.end = { ...t.point }
          if (length3(hand(a), t.point) > REACH + 0.1) this.cancel('far')
          else if (!g.contacts.clear(hand(a), t.point, g.log.offset, t.anchor.h)) this.cancel('blocked')
        }
      } else if (t) {
        if (t.id === WIND)
          t.point = this.direct ? windPoint(g, this.direct.u) : handhold(g, g.log.offset - this.logAt)
        this.end = { ...t.point }
        const d = distance(a, t.point)
        if (t.id === WIND && !this.direct && g.log.offset >= travel) this.cancel()
        else if (d < 0.54) this.cancel('far')
        else if (Math.hypot(d, t.point.y - shoulder(a).y) > REACH + 0.08) {
          // A braced pull at the short end can move the log far enough to
          // exhaust the branch. Losing a loaded grip is a successful move.
          const rolled = t.id === WIND && this.driving && g.log.offset - this.logAt > 0.15
          this.cancel(rolled ? 'rolled-away' : 'far')
        } else if (reachLimit(g, t.point, t.id === WIND) < 1) this.cancel('blocked')
      } else {
        const miss = freeEnd(g)
        this.end = miss.end
        if (miss.blocked) this.result = 'blocked'
      }
      if (!this.returning) {
        const age = this.age
        this.extension = smooth(beat.coil, beat.contact, age)
        this.phase =
          age <= beat.coil
            ? 'windup'
            : age < beat.contact
              ? 'cast'
              : age < beat.load
                ? 'latch'
                : age < beat.pull && t
                  ? 'pull'
                  : 'hold'
        if (age === beat.coil) g.cues.push({ kind: 'reach-out', at: g.ticks })
        if (age === beat.contact) {
          this.result = t ? (t.anchor ? 'surface' : t.bough ? 'bough' : 'log') : this.result
          this.feedback = 70
          g.cues.push({ kind: t ? 'catch' : 'miss', at: g.ticks })
        }
        if (
          !this.direct &&
          !input.reach &&
          !this.latched &&
          age >= (t?.anchor ? 13 : t?.bough ? beat.letGo : beat.load + 2)
        )
          this.cancel(t ? 'released' : this.result)
      }
    }
    if (this.target?.anchor) this.reel(a, input.reel)
    if (this.returning) {
      const tick = this.returning
      this.returning += this.fastReturn ? 2 : 1
      this.phase = tick < beat.draw ? 'return' : 'settle'
      this.extension = this.from * (1 - smooth(0, beat.draw, tick))
      if (tick >= beat.draw + beat.settle) {
        this.fastReturn = false
        this.age = this.returning = 0
        this.phase = 'idle'
        this.released = undefined
        this.end = undefined
      }
    }
    this.spring()
    if (this.caught && this.target?.bough) this.end = { ...this.target.bough.tip }
  }
}
