import { body } from './body'
import type { Adventure } from './adventure'
import type { Actor, Intent } from './contracts'
import { STEP } from './contracts'
import { distance, clamp, smooth, wrap, direction, type Point } from './math'
import { add, sub, unit, dot, perp, forward, slide } from './collision'
import { approach, bodies } from './motion'
import { type Anchor, purchase, vertical, hand, length3, reach } from './contacts'
import { span, type Hold } from '../world/inventory'
import { branchResponse } from './response'
import { inReach } from '../world/bridge'
import { inBounds, riverbed } from '../world/basin'

export type Effort =
  | 'idle'
  | 'caught'
  | 'reel'
  | 'hang'
  | 'climb'
  | 'mantle'
  | 'brace'
  | 'strain'
  | 'stuck'
  | 'drag'
  | 'push'
  | 'lift'
  | 'heavy'
  | 'blocked'
  | 'unavailable'
export type MovementSound = 'climb' | 'mantle' | 'creak' | 'grind' | 'lift' | 'toss' | 'stone-grip'
export const liftLimit = (a: Actor) => Math.round(25 + (a.growth - 0.5) * 36)
const sideInput = (i: Intent) => clamp(dot(i.move, perp(forward(i.yaw))), -1, 1)
const forwardInput = (i: Intent) => clamp(dot(i.move, forward(i.yaw)), -1, 1)
const resistance = (h: Hold, loose: boolean) => (loose ? h.mass * (h.stone ? 4.2 : 3.6) : h.force)

/** On a deliberate pull Cedar plants roots where he stands. Steering
 * remains available to walk a load, or to find firmer ground. */
export function rootForDrag(g: Adventure, input: Intent) {
  const h = g.branch.target?.anchor?.h
  if (!input.grip || !g.branch.direct || Math.hypot(input.move.x, input.move.z) > 0.1) return false
  if (!h) return g.branch.direct.roll !== undefined && g.branch.direct.moved
  const loose = h.kind === 'drift' || g.contacts.bodies.changed.has(h.id)
  const offset = g.branch.dragOffset(input)!
  return resistance(h, loose) > 215 && Math.hypot(offset.x, offset.z) > 0.06
}

function dragGoal(a: Actor, h: Hold, start: Point, offset: Point, carry: boolean) {
  const shoulder = hand(a)
  // Resolve the horizontal reach before sampling the bank. A pointer can
  // be outside the canvas, or far above a nearly horizontal sightline.
  const across = start.x + offset.x - shoulder.x,
    along = start.z + offset.z - shoulder.z
  const limit = reach - 0.32
  const extent = Math.min(1, limit / Math.max(0.01, Math.hypot(across, along)))
  const x = shoulder.x + across * extent,
    z = shoulder.z + along * extent
  const bed = riverbed(x, z) + h.r
  const y = carry
    ? shoulder.y + 0.2
    : h.mass <= liftLimit(a)
      ? Math.min(shoulder.y + 1.55, Math.max(bed + 0.07, Math.min(start.y, 0), start.y + offset.y))
      : Math.max(bed + 0.25 * a.grip, start.y)
  // Leave room for the radius of the fingers and for a small overshoot.
  // A pointer leaving the canvas does not fling the load across the map.
  const ratio = Math.min(1, limit / Math.max(0.01, length3(shoulder, { x, y, z })))
  return {
    x: shoulder.x + (x - shoulder.x) * ratio,
    y: shoulder.y + (y - shoulder.y) * ratio,
    z: shoulder.z + (z - shoulder.z) * ratio,
  }
}
export const leverage = (h: Hold, u: number) => {
  if (h.lodged) return 0.76 + 0.61 * Math.abs(2 * u - 1)
  switch (h.kind) {
    case 'post':
    case 'snag':
      return 0.29 + 0.96 * u
    case 'rail':
      return 0.71 + 0.62 * Math.abs(2 * u - 1)
    case 'drift':
    case 'log':
      return 0.84 + 0.26 * Math.abs(2 * u - 1)
    default:
      return 1
  }
}
export class Traverse {
  mode: Effort = 'idle'
  private reel = 0
  private ascent?: { route: Point[]; tick: number; pitch: number; follow: boolean }
  private lifted = false
  private weight = 0
  private warning = 0
  private steps = 0
  private anchored = false
  private loose = false
  private slip = 0
  private resisted = 0
  freed = 0
  private obstructed = 0
  private boost = false
  effort = 0
  flex?: { id: string; force: Point }
  get hanging() {
    return this.anchored
  }
  get mantling() {
    return !!this.ascent
  }
  clear() {
    this.mode = 'idle'
    this.slip =
      this.resisted =
      this.effort =
      this.reel =
      this.steps =
      this.freed =
      this.warning =
      this.weight =
      this.obstructed =
        0
    this.ascent = this.flex = undefined
    this.lifted = this.anchored = this.loose = this.boost = false
  }
  /** True when the ordinary ground integrator must not run for this tick. */
  step(g: Adventure, input: Intent) {
    const b = g.branch,
      t = b.target?.anchor
    if (!t || !b.caught) {
      if (this.mode !== 'idle') this.clear()
      return false
    }
    const a = g.actor
    if (this.mode === 'idle') {
      this.mode = 'caught'
      this.reel = distance(a, t.point)
      this.loose = g.contacts.bodies.changed.has(t.h.id)
    }
    if (input.jump) this.boost = true
    if (b.age < 22) return false
    if (t.h.mass) {
      this.work(g, t, input)
      this.boost = false
      return false
    }
    if (!this.anchored && a.grounded && (input.brace || a.grip > 0.33)) {
      this.mode = 'brace'
      if (t.h.kind === 'bough' && t.h.draw)
        this.flex = { id: t.h.id, force: { x: 0, y: -0.088 * b.tension, z: 0 } }
      return false
    }
    this.anchored = true
    this.ascend(g, t, input)
    return true
  }
  /** A flick releases every grip, but only a loose hand-sized load can
   * leave the ground. Never bypass the normal leverage test for a joint. */
  flick(g: Adventure, amount: number) {
    const b = g.branch,
      t = b.target?.anchor
    if (!Number.isFinite(amount) || !amount || !b.direct || !b.caught || !t || g.gesture) return
    const { h } = t,
      a = g.actor,
      dyn = g.contacts.bodies
    if (!h.mass || h.mass > liftLimit(a) || (!dyn.changed.has(h.id) && (h.lodged || h.force >= 250))) return
    if (length3(hand(a), t.point) > reach + 0.1 || !g.contacts.clear(hand(a), t.point, g.log.offset, h))
      return
    const side = perp(forward(g.view.yaw))
    if (dyn.toss(a, h, side, clamp(amount, -1, 1))) g.cue('toss')
  }
  private work(g: Adventure, t: Anchor, input: Intent) {
    const a = g.actor,
      h = t.h,
      dyn = g.contacts.bodies
    if (!dyn.available && (dyn.loading || !h.lodged)) {
      this.mode = 'unavailable'
      return
    }
    if (this.freed) this.freed--
    const ahead = forwardInput(input)
    const liftable = h.mass <= liftLimit(a)
    const canLift = liftable && (this.loose || h.force < 250)
    if (this.warning) this.warning--
    if (this.boost && !canLift) this.warning = 49
    if (this.boost && canLift) {
      this.warning = 0
      this.lifted = !this.lifted
    }
    if (this.boost && this.lifted) g.cue('lift')
    const pulling = input.brace || a.grip > 0.22
    const start = g.branch.direct
    // Walk a loose load with the stick or keyboard. The pointer controls
    // the reach relative to that walk, never the camera or Cedar's feet.
    const drag = g.branch.dragOffset(input)
    const offset = start &&
      drag && {
        x: drag.x + a.x - start.from.x,
        y: drag.y,
        z: drag.z + a.z - start.from.z,
      }
    const stroke = offset ? Math.hypot(offset.x, offset.y, offset.z) : 0
    // Catch a loose piece in flight even if the finger stops at contact.
    // Pressing a resting prop still leaves it untouched until a drag.
    if (start && (stroke >= 0.035 || this.lifted || (canLift && this.loose && dyn.active.has(h.id))))
      start.moved = true
    if (start && !start.moved) {
      this.mode = 'caught'
      this.effort = this.weight = this.slip = 0
      this.flex = undefined
      return
    }
    // Attached mortises need sustained load, unlike a rolling cobble.
    // The applied force grows with root purchase and distance from the joint.
    const threshold = resistance(h, this.loose || (!!offset && h.kind === 'drift'))
    // A longer stroke lets the planted trunk lean into the jam. End
    // grips and a bank cone still need much less travel than the middle.
    const lean = offset && h.lodged && !this.loose ? 0.34 * a.grip * smooth(0.16, 1.24, stroke) : 0
    const { capacity, force, effort, yields } = branchResponse({
      footing: purchase[g.contacts.substrate(a, g.water, a.y)],
      grip: a.grip,
      growth: a.growth,
      seed: g.creek.purchase(a),
      lever: this.loose && h.lodged ? 1 : leverage(h, t.u) + lean,
      tension: offset ? 1 : smooth(19, 39, g.branch.age),
      yieldN: threshold,
    })
    this.effort = effort
    this.weight = approach(this.weight, this.effort, STEP * (offset ? 18 : 3))
    if (!this.loose && (h.lodged || h.kind === 'post' || h.kind === 'rail' || h.kind === 'snag')) {
      const dir = unit(offset ?? sub(a, t.point)),
        scale = (!offset && ahead > 0.32 ? -1 : 1) * this.weight
      this.flex = {
        id: h.id,
        force: { x: dir.x * scale * 0.18, y: -this.weight * 0.079, z: dir.z * scale * 0.18 },
      }
      if (g.branch.age === 27) g.cue('creak')
    }
    if (!this.loose && h.lodged) {
      dyn.stress(a, h, force, a)
      const rate = offset ? 42 : 10
      this.slip = clamp(this.slip + STEP * (yields ? (force / threshold - 0.9) * rate : -1.3))
    }
    // Time spent holding still before the stroke isn't resistance. Give
    // the roots a chance to seat before showing footing advice.
    this.resisted = offset && !yields && stroke > 0.06 ? this.resisted + 1 : 0
    if (!yields || (!this.loose && (this.weight < 0.93 || (h.lodged && this.slip < 1)))) {
      const stuck = offset ? this.resisted >= 18 : g.branch.age > 42
      this.mode = this.warning ? 'heavy' : stuck ? 'stuck' : 'strain'
      return
    }
    const first = !this.loose
    this.loose = true
    this.flex = undefined
    if (first && (h.kind === 'snag' || h.kind === 'rail' || h.kind === 'post')) this.freed = 46
    if (first) g.cue(h.stone ? 'grind' : 'creak')
    if (this.lifted && h.mass > liftLimit(a)) this.lifted = false
    if (start && offset) {
      const goal = dragGoal(a, h, start, offset, this.lifted)
      const lift = liftable && (this.lifted || goal.y > riverbed(goal.x, goal.z) + h.r * 0.9)
      if (!dyn.pull(a, h, t.u, goal, capacity, lift, first, true)) {
        g.branch.cancel('blocked')
        this.clear()
        return
      }
      this.mode = lift && (this.lifted || goal.y > start.y + 0.28) ? 'lift' : 'drag'
      return
    }
    const push = ahead > 0.29 && !this.lifted
    const dir = forward(g.view.yaw),
      side = perp(dir)
    const desired =
      g.branch.distanceGoal ?? (this.lifted ? 1.68 : push ? 4.95 : pulling || ahead < -0.25 ? 1.07 : 1.47)
    this.reel = approach(this.reel, desired, STEP * (push ? 4.6 : 3.25))
    const p = add(add(a, dir, this.reel), side, sideInput(input) * (pulling ? 1.7 : 0.21))
    const goal = {
      ...p,
      y: this.lifted
        ? a.y + 1.53 + clamp(g.view.pitch, -0.43, 0.51)
        : Math.max(t.point.y, g.contacts.ground(p.x, p.z) + h.r * 0.8),
    }
    if (!dyn.pull(a, h, t.u, goal, capacity, this.lifted, first)) {
      g.branch.cancel('blocked')
      this.clear()
      return
    }
    this.mode = this.warning ? 'heavy' : this.lifted ? 'lift' : push ? 'push' : 'drag'
  }
  private ascend(g: Adventure, t: Anchor, input: Intent) {
    const a = g.actor,
      h = t.h,
      map = g.contacts
    const ahead = forwardInput(input),
      side = sideInput(input)
    a.grip = 0
    a.extension = g.branch.extension
    a.sprinting = a.braking = false
    a.plants = undefined
    a.launchY = undefined
    a.grounded = false
    a.coyote = a.jumpBuffer = a.impact = 0
    a.jumps = a.flightTime = a.flip = 0
    a.jumpHeld = input.jump
    a.vx = a.vy = a.vz = 0
    a.growth = approach(a.growth, a.growthGoal, STEP * 0.06)
    a.strain = approach(a.strain, 0.73, STEP * 4)
    if (this.ascent) {
      const m = this.ascent,
        p = m.route[m.tick++]
      a.x = p.x
      a.z = p.z
      a.y = p.y
      // Let the follow lens see the landing. Only ease an upward-looking
      // third-person lens and yield as soon as the player looks manually.
      if (m.follow) {
        if (Math.abs(g.view.pitch - m.pitch) > 0.0001) m.follow = false
        else if (m.tick > m.route.length * 0.26)
          g.view.pitch = m.pitch = approach(m.pitch, -0.135, STEP * 1.16)
      }
      if (m.tick >= m.route.length) {
        a.grounded = true
        a.impact = 0.19
        g.branch.cancel()
        this.clear()
        g.cue('mantle')
        g.revision++
      }
      return
    }
    const gripHeight = 1.94 + (a.growth - 0.5) * 0.97 + (a.id === 'redwood' ? 0.17 : 0)
    const ground = map.ground(a.x, a.z)
    const fallBack = () => {
      g.branch.cancel('blocked')
      this.clear()
    }
    const toward = direction(a, t.point)
    a.yaw = wrap(a.yaw + clamp(wrap(toward - a.yaw), -0.115, 0.115))
    const pad =
      h.kind === 'ladder' ? 1.23 : h.kind === 'siding' ? 1.0 : h.kind === 'bough' ? 0.5 : h.stone ? 0.4 : 0.63
    const ready =
      distance(a, t.point) < pad + 0.2 && Math.abs(Math.max(ground, t.point.y - gripHeight) - a.y) < 0.21
    if (ready) {
      const previous = { ...t.point }
      if (h.top !== undefined) {
        const top = map.top(t)
        t.y = clamp(t.y + ahead * STEP * 2.14, Math.min(top, h.low! + 0.63), top)
        if (vertical(h)) {
          const angle = Math.atan2(t.normal.z, t.normal.x) - (side * STEP * 1.35) / (0.64 + h.r)
          t.normal = { x: Math.cos(angle), z: Math.sin(angle) }
        } else if (span(h) > 0.05) {
          const tangent = unit(sub(h.b, h.a))
          t.u = clamp(
            t.u + (side * STEP * 1.62 * Math.sign(dot(tangent, perp(forward(input.yaw))))) / span(h),
            0.025,
            0.975,
          )
        }
      } else if (h.kind === 'bough') {
        t.u = clamp(
          t.u + (side * STEP * 1.13 * Math.sign(dot(sub(h.b, h.a), perp(forward(input.yaw))))) / span(h),
          0.34,
          0.94,
        )
      }
      map.refresh(t)
      const travel = length3(previous, t.point)
      this.steps += travel
      if (this.steps > 0.65) {
        g.cue('climb')
        this.steps -= 0.65
      }
      this.mode = travel > 0.002 ? 'climb' : 'hang'
      if (ahead < -0.28 && a.y < ground + 0.055) {
        g.branch.cancel()
        this.clear()
        return
      }
      const rim = map.top(t) - t.point.y
      const wantsUp = (ahead > 0.33 && rim <= 0.23) || (this.boost && rim < 0.69)
      if (wantsUp) {
        this.boost = false
        const route = map.vault(a, t, g.log.offset)
        if (route) {
          this.ascent = { route, tick: 0, pitch: g.view.pitch, follow: !g.view.first && g.view.pitch > 0.1 }
          this.mode = 'mantle'
          return
        }
        this.mode = 'blocked'
      }
      if (this.boost && rim > 0.69) this.boost = false
    } else this.mode = 'reel'
    const desired = add(t.point, t.normal, pad)
    const dy = t.point.y - gripHeight - a.y
    const length = Math.hypot(a.x - desired.x, a.z - desired.z, Math.max(ground - a.y, dy))
    const speed = clamp(length * 7.6, ready ? 2.78 : 1.62, 4.6)
    const portion = Math.min(1, (STEP * speed) / Math.max(0.001, length))
    const horiz = { x: (desired.x - a.x) * portion, z: (desired.z - a.z) * portion }
    const near = bodies(g.land, a, g.log.offset, 2)
    const shapes = inReach(a) && a.y < 1.84 ? map.obstacles(a, near) : map.barriers(a, near)
    const next = slide(a, horiz, body(a).sweep, 1, shapes).position
    if (!inBounds(next.x, next.z)) return fallBack()
    if (
      distance(a, next) < 0.001 &&
      distance(a, desired) > 0.33 &&
      Math.abs(a.y - Math.max(ground, t.point.y - gripHeight)) < 0.1
    ) {
      if (++this.obstructed > 16) return fallBack()
    } else this.obstructed = 0
    a.x = next.x
    a.z = next.z
    a.y = Math.max(map.ground(a.x, a.z), a.y + dy * portion)
    if (length3(hand(a), t.point) > reach + 0.12) return fallBack()
    if (g.branch.target) {
      g.branch.target.point = t.point
      g.branch.end = t.point
    }
  }
}
