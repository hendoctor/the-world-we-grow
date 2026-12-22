import type { Adventure } from '../game/adventure'
import type { Intent } from '../game/contracts'
import type { Drag } from './grip'

/** CSS pixels and event milliseconds. Keep stroke decisions independent of
 * frame rate, including when down, move and up all precede one game tick. */
export const touchRules = {
  slop: 10,
  doubleMs: 265,
  doubleRadius: 38,
  braceMs: 350,
  release: 44,
  releaseMs: 290,
  flick: 52,
  flickSpeed: 0.62,
  tailMs: 115,
  stopMs: 68,
} as const
const r = touchRules
type Point = { x: number; y: number; t: number }
type Pick = { drag?: Drag; mark?: string | number }
type Tap = Point & Pick
type Stroke = Point &
  Pick & {
    id: number
    previous?: Tap
    mode: 'still' | 'brace' | 'move' | 'look' | 'drop' | 'spent'
    last: Point
    trail: Point[]
    fromX: number
    fromY: number
  }
type Load = { drag: Drag; x: number; y: number; latched: boolean; sampled: boolean; toss?: number }

function finish(s: Stroke, p: Point) {
  // Only the final sweep counts. A long, careful placement followed by
  // a pause must never throw, even if the start of the drag was quick.
  const a = s.trail.find((q) => p.t - q.t <= r.tailMs * 1.5)
  if (!a || p.t <= a.t || p.t - s.last.t > r.stopMs) return
  const dx = p.x - a.x,
    rise = a.y - p.y,
    dt = p.t - a.t
  if (rise >= r.release && rise > 1.5 * Math.abs(dx) && rise / dt >= r.flickSpeed) return 'drop'
  if (Math.abs(dx) < r.flick || Math.abs(dx) < 1.8 * Math.abs(rise) || Math.abs(dx) / dt < r.flickSpeed)
    return
  return Math.sign(dx) * Math.min(1, Math.abs(dx) / dt / 1.45)
}

/** The stick has its own pointer. This recognizer owns exactly one other
 * finger and emits simulation commands only from sample(). */
export class Gestures {
  private stroke?: Stroke
  private tap?: Tap
  private load?: Load
  private marked?: string | number
  private release = false
  private jump = false
  private brace = false
  private attached = false

  get owner() {
    return this.stroke?.id
  }
  get holding() {
    return !!this.load || this.marked !== undefined
  }
  get latched() {
    return !!this.load?.latched || this.marked !== undefined
  }
  get bracing() {
    return this.stroke?.mode === 'brace'
  }
  get preview() {
    if (!this.holding) return (this.stroke?.mode === 'still' ? this.stroke : this.tap)?.drag?.target
  }
  get active() {
    return !!this.stroke || !!this.tap || this.holding || this.release || this.jump || this.brace
  }

  clear() {
    this.stroke = this.tap = this.load = this.marked = undefined
    this.attached = this.brace = this.release = this.jump = false
  }
  private commit(tap?: Tap) {
    if (!tap || this.holding) return
    if (tap.drag) this.load = { drag: tap.drag, x: tap.x, y: tap.y, latched: true, sampled: false }
    else if (tap.mark !== undefined) this.marked = tap.mark
  }
  private continueTap(s: Stroke) {
    // Holding or moving the second press rules out a jump. Preserve a
    // deliberate tap followed immediately by a brace, drag or release.
    if (!s.previous) return
    this.commit(s.previous)
    s.previous = undefined
    if (this.load) {
      s.fromX = this.load.x
      s.fromY = this.load.y
    }
  }
  private catchUp(t: number) {
    if (this.tap && t - this.tap.t > r.doubleMs) {
      this.commit(this.tap)
      this.tap = undefined
    }
    const s = this.stroke
    if (s?.mode === 'still' && t - s.t >= r.braceMs) {
      this.continueTap(s)
      s.mode = 'brace'
      this.brace = true
    }
    // A small upward adjustment that stops short of a swipe still moves
    // the held piece once the player has had time to finish the stroke.
    if (
      s &&
      (s.mode === 'move' || s.mode === 'brace') &&
      s.trail.length === 1 &&
      s.last !== s.trail[0] &&
      t - s.trail[0].t > r.releaseMs
    )
      this.steer(s, s.last)
  }
  down(id: number, x: number, y: number, t: number, pick: () => Pick) {
    if (this.stroke || this.load?.toss) return false
    this.catchUp(t)
    const tap = this.tap
    const second = !!tap && t >= tap.t && Math.hypot(tap.x - x, tap.y - y) <= r.doubleRadius
    // A second press reserves the first until it is clear whether the
    // player is jumping, holding or beginning a deliberate stroke.
    if (!second) this.commit(tap)
    this.tap = undefined
    const candidate = this.holding ? {} : pick()
    const p = { x, y, t }
    this.stroke = {
      ...p,
      ...candidate,
      id,
      previous: second ? tap : undefined,
      mode: 'still',
      last: p,
      trail: [p],
      fromX: this.load?.x ?? x,
      fromY: this.load?.y ?? y,
    }
    return true
  }

  move(id: number, x: number, y: number, t: number) {
    const s = this.stroke
    if (!s || id !== s.id || s.mode === 'spent' || s.mode === 'drop') return
    this.catchUp(t)
    const dx = x - s.x,
      dy = y - s.y
    const p = { x, y, t }
    if (s.mode === 'still' || s.mode === 'brace') {
      if (s.last.t === s.t && Math.hypot(dx, dy) <= r.slop) return
      this.continueTap(s)
      // A hold roots Cedar until the finger lifts. After bracing, only a
      // gripped object may follow the finger. Never turn this into a pan.
      if (!this.holding && s.drag) {
        this.load = { drag: s.drag, x: s.x, y: s.y, latched: false, sampled: false }
      }
      if (s.mode === 'brace' && !this.holding) return
      if (s.mode === 'still') s.mode = this.holding ? 'move' : 'look'
    }
    const previous = s.last
    if (x === previous.x && y === previous.y) return
    s.last = p
    if (s.mode === 'look') return { dx: x - previous.x, dy: y - previous.y }
    // A stationary brace can last seconds. Measure a finishing sweep
    // from the onset of motion, excluding the time spent standing still.
    if (s.mode === 'brace' && previous.t === s.t) s.trail[0] = { x: s.x, y: s.y, t }
    const duration = t - s.trail[0].t
    if (
      this.latched &&
      -dy > Math.abs(dx) * 1.35 &&
      s.trail.length === 1 &&
      duration <= (s.mode === 'brace' ? 150 : r.releaseMs)
    ) {
      // Reserve a short upward stroke before moving the physical body.
      // The drop itself must not lift or launch a resting piece.
      if (-dy >= r.release) s.mode = 'drop'
      return
    }
    this.steer(s, p)
  }
  private steer(s: Stroke, p: Point) {
    if (!this.load) return
    s.trail.push(p)
    while (s.trail.length > 2 && s.trail[1].t < p.t - r.tailMs) s.trail.shift()
    this.load.x = s.fromX + p.x - s.x
    this.load.y = s.fromY + p.y - s.y
  }

  up(id: number, x: number, y: number, t: number) {
    const s = this.stroke
    if (!s || id !== s.id) return
    const look = this.move(id, x, y, t)
    this.stroke = undefined
    const sweep = s.mode === 'move' || s.mode === 'brace' ? finish(s, { x, y, t }) : undefined
    if (s.mode === 'still') {
      if (s.previous) this.jump = true
      else this.tap = { x: s.x, y: s.y, t, drag: s.drag, mark: s.mark }
    } else if (s.mode === 'drop' || (this.latched && sweep === 'drop')) {
      this.load = this.marked = undefined
      this.release = true
    } else if (this.load) {
      if (typeof sweep === 'number') this.load.toss = sweep
      if (!this.load.latched && !this.load.toss) this.load = undefined
    }
    return look
  }

  sample(game: Adventure, out: Intent, now: number, width?: number) {
    this.catchUp(now)
    const b = game.branch
    const load = this.load
    if (load?.sampled && (!b.direct || b.target?.id !== load.drag.target.id)) {
      this.load = undefined
      if (this.stroke) this.stroke.mode = 'spent'
    } else if (load) {
      // A rapid flick can finish before the branch makes contact. Keep
      // the existing cast through contact, then apply exactly one impulse.
      if (load.toss && load.sampled && b.caught) {
        out.flick = load.toss
        this.release = true
        this.load = undefined
      } else {
        out.grip = load.drag.sample(load.x, load.y)
        load.sampled = true
      }
    }
    if (this.marked !== undefined) {
      if (!this.attached) {
        const hit = b.focus(game, undefined, game.actor.grip > 0, false, width)
        if (hit?.id === this.marked && !b.busy) {
          out.reachPressed = true
          out.reachRelease = 'tap'
          this.attached = true
        } else this.marked = undefined
      } else if (b.target?.id !== this.marked) this.marked = undefined
      if (typeof this.marked === 'number') out.reach = true
    }
    if (this.marked === undefined) this.attached = false
    if (this.release) out.cancelReach = true
    if (this.bracing || this.brace) out.brace = out.touchBrace = true
    if (this.jump) out.jump = true
    this.brace = this.release = this.jump = false
  }
}
