import { newWaterways, recordTrace, copyPoint, endpoints, type Waterways } from './rootways'
import {
  initial,
  step,
  flowing,
  phase,
  type Effect,
  type Save,
  type Tap,
  type Command as StoryCommand,
  type Site,
} from './chapter'
import { chapter, visits, nearestGoal, channels, lead, home as planting, type Goal, type Verb } from './route'
import { STEP, type Hero, type Surface, type View, type Command } from './contracts'
import { distance, direction, clamp, type XZ, type Point } from './math'
import { spawn, stillLog, move, safe, travel, touchingLog, type Windfall, type Footfall } from './motion'
import { feet, sampleMotion, type MotionSample } from './motionSample'
import { CreekRoute } from './creekRoute'
import { worldMotion } from './worldMotion'
import { START, REGION, onPath } from '../world/basin'
import { Branch } from './grapple'
import { Contacts } from './contacts'
import { Traverse, liftLimit, rootForDrag, type MovementSound } from './traversal'
import { type Change, type Disturbance } from './dynamics'

import { footprint, type Footprint } from './steps'

export type Cue =
  | 'surprise'
  | 'water-in'
  | 'water-out'
  | Disturbance
  | MovementSound
  | Effect
  | Footfall
  | Verb
  | 'intro-done'
  | 'bloom'
  | 'throw'
export interface Snapshot {
  // An absent or unrecognized guardian keeps the original Cedar walk.
  hero?: Hero
  chapter: Save
  mask: number
  links: Waterways
  offset: number
  point: XZ
  view: View
  changes?: Change[]
  perch?: Point
  anchor?: XZ
  wildlife?: import('../wildlife/familiarity').Memory[]
}
export type Feedback = { kind: Cue; at: number; foot?: Footprint }
export class Adventure {
  story = initial
  mask = 0
  links = newWaterways()
  actor = spawn(START, 0.31)
  view: View = { yaw: 0.23, pitch: -0.21, first: false }
  log: Windfall = stillLog()
  readonly creek: CreekRoute
  readonly branch: Branch
  readonly contacts: Contacts
  readonly traverse = new Traverse()
  motion: MotionSample
  /** Runs once per fixed step after Cedar has moved, before local body simulation. */
  onMotion?: (sample: MotionSample) => void
  private consumeMotion: (sample: MotionSample) => void
  private lastSafe?: XZ
  cues: Feedback[] = []
  readonly bursts: { p: import('./math').Point; at: number; kind: Disturbance }[] = []
  ticks = 0
  revision = 0
  gesture?: { goal: Goal; left: number }
  gripPulse = 0
  reachPulse = 0
  private wasBrace = false
  private wasReach = false
  private inside = new Set<Site>()
  constructor(
    readonly land: Surface,
    saved?: Snapshot,
    hero: Hero = saved?.hero === 'redwood' ? 'redwood' : 'cedar',
  ) {
    this.actor.id = hero
    this.contacts = new Contacts(land, saved?.changes)
    this.creek = new CreekRoute(saved?.anchor)
    if (saved?.chapter.peel) this.contacts.bodies.restoreOpenReach()
    this.branch = new Branch(land)
    this.lastSafe = saved?.point
    if (saved) {
      this.actor = spawn(
        saved.point,
        saved.view.yaw,
        saved.chapter.seed === 'planted'
          ? 0.72
          : saved.chapter.seed === 'held'
            ? 0.6
            : flowing(saved.chapter)
              ? 0.56
              : 0.5,
        hero,
      )
      this.view = { ...saved.view }
      this.mask = saved.mask
      this.story = saved.chapter
      this.links = structuredClone(saved.links)
      this.log.offset = saved.offset
      this.actor.y = this.contacts.ground(this.actor.x, this.actor.z)
      const perch = this.contacts.perch(saved.perch, this.log.offset)
      if (perch) Object.assign(this.actor, perch)
      this.markVisits(true)
    }
    this.motion = sampleMotion(this.ticks, feet(this.actor), this.actor)
    this.consumeMotion = worldMotion(this)
    this.contacts.bodies.sampleBridge(this.actor)
  }
  cue(kind: Cue) {
    const event: Feedback = { kind, at: this.ticks }
    if (kind === 'step' || kind === 'land' || kind === 'water-in' || kind === 'water-out')
      event.foot = footprint(this, kind === 'step')
    this.cues.push(event)
  }
  drain() {
    return this.cues.splice(0)
  }
  get done() {
    return phase(this.story) === 'roam'
  }
  get water() {
    return this.contacts.bodies.wet(this.actor, flowing(this.story))
  }
  get near() {
    if (this.traverse.hanging || this.actor.y > this.contacts.ground(this.actor.x, this.actor.z) + 1.35)
      return
    const g = endpoints[this.links.drawing]
    const goal = g
      ? distance(g.pos, this.actor) < g.range
        ? g
        : undefined
      : nearestGoal(this.story, this.mask, this.actor, true, this.actor.id)
    return goal?.id === 'peel' ? undefined : goal
  }
  get aim() {
    return (
      endpoints[this.links.drawing] ?? nearestGoal(this.story, this.mask, this.actor, false, this.actor.id)
    )
  }
  // Keep the optional guide and compass on the same walkable lane. A
  // displaced beam may leave the opening to either side of the centre.
  waypoint(goal: Goal) {
    return lead(this.actor, goal, this.contacts.bodies.reach?.passage)
  }
  get windfall() {
    return this.log.offset < travel && touchingLog(this.actor, this.log.offset)
  }
  snapshot(): Snapshot {
    // Keep the v1-compatible checkpoint on accessible ground even when
    // pausing on the ridge, inside a wall footprint or halfway through a pull.
    const a = this.actor
    const raised = a.y > this.contacts.ground(a.x, a.z) + 0.29
    const perch =
      raised && a.grounded && !this.traverse.hanging ? this.contacts.perch(a, this.log.offset) : undefined
    let p: XZ = a
    if (raised || !safe(this.land, p, this.log.offset) || this.traverse.hanging) {
      p = this.lastSafe ?? onPath(-this.actor.z)
      if (!safe(this.land, p, this.log.offset)) p = START
    }
    const { x, z } = p
    const changes = this.contacts.bodies.save()
    return {
      ...(this.creek.anchor ? { anchor: { ...this.creek.anchor } } : {}),
      ...(changes ? { changes } : {}),
      ...(perch ? { perch } : {}),
      hero: this.actor.id,
      chapter: this.story,
      mask: this.mask,
      links: structuredClone(this.links),
      offset: this.log.offset,
      point: { x: x || 0, z: z || 0 },
      view: { ...this.view },
    }
  }
  /** Controls never survive a pause, blur, camera swap, recovery or lost context. */
  releaseControls() {
    this.wasBrace = this.wasReach = false
    this.actor.braking ||= this.actor.sprinting
    this.actor.sprinting = false
    this.actor.jumpBuffer = 0
    this.log.linked = false
    this.log.blocked = false
    this.branch.cancel()
    this.traverse.clear()
    if (!this.gesture) this.gripPulse = this.reachPulse = 0
  }
  restoreScenery() {
    this.contacts.bodies.clear()
    if (this.story.peel) this.contacts.bodies.restoreOpenReach()
    this.bursts.length = 0
    this.log = stillLog()
    this.recover()
  }
  recover(home = false) {
    const a = this.actor
    const station =
      home && this.done
        ? REGION.grove - 6
        : Math.abs(-a.z - REGION.log) < 6
          ? REGION.log - 7
          : clamp(-a.z, 0, REGION.max - 5)
    let start = onPath(station)
    for (let i = 1; i <= 24 && !safe(this.land, start, this.log.offset); i++) {
      start = onPath(station + Math.ceil(i / 2) * 0.75 * (i % 2 ? -1 : 1))
    }
    if (!safe(this.land, start, this.log.offset)) start = START
    this.contacts.bodies.trail.clear()
    this.actor = spawn(start, this.view.yaw, a.growth, a.id)
    this.motion = sampleMotion(this.ticks, feet(this.actor), this.actor)
    this.consumeMotion = worldMotion(this)
    this.contacts.bodies.sampleBridge(this.actor, true)
    this.lastSafe = start
    const aim = this.aim
    this.view.yaw = this.actor.yaw = direction(start, aim ? this.waypoint(aim) : planting.pos)
    this.view.pitch = this.view.first ? -0.1 : -0.24
    this.actor.growthGoal = a.growthGoal
    this.gesture = undefined
    this.releaseControls()
    this.branch.reset()
    this.markVisits(true)
    this.revision++
  }
  private send(command: StoryCommand) {
    const result = step(chapter, this.story, command, this.actor.id)
    if (this.story !== result.state) {
      this.story = result.state
      this.revision++
      result.effects.forEach((e) => this.cue(e))
    }
  }
  start() {
    this.send({ kind: 'start', actor: this.actor.id })
  }
  private markVisits(silent = false) {
    if (silent) this.inside.clear()
    for (let site of Object.keys(visits) as Site[]) {
      const d = distance(this.actor, visits[site])
      if (d > 13) this.inside.delete(site)
      if (d < 9 && !this.inside.has(site)) {
        this.inside.add(site)
        if (!silent) this.send({ kind: 'enter', site, actor: this.actor.id })
      }
    }
  }
  private activate(g: Goal) {
    const i = channels.indexOf(g)
    if (this.links.drawing >= 0) {
      const j = this.links.drawing
      this.mask |= 1 << j
      this.links.paths[j].push(copyPoint(g.pos))
      this.links.drawing = -1
      this.cue('bloom')
      this.revision++
    } else if (i >= 0) {
      this.links.paths[i] = [copyPoint(g.pos)]
      this.links.drawing = i
      this.revision++
      this.cue(g.id)
    } else {
      const action = g.id as Tap
      this.send({ kind: 'tap', actor: this.actor.id, action, site: chapter.actions[action].site })
    }
    this.gesture = { goal: g, left: 1.31 }
    this.actor.yaw = direction(this.actor, g.pos)
    if (g.action !== 'reach' || g.id === 'peel') this.gripPulse = 0.77
    if (g.action !== 'brace' || g.id === 'brace') this.reachPulse = 0.85
    if (this.done) this.actor.growthGoal = 0.72
  }
  tick(command: Command) {
    if (command.route !== 'solo' || command.actor !== this.actor.id)
      throw new Error('Only commands for the local player can enter this game.')
    if (!this.story.started) return
    const requested = command.intent
    // A live pointer owns the windfall. Jump may still lift a movable
    // anchor or mantle a fixed one, but must never drop a direct grip.
    const input =
      this.branch.direct && !this.branch.target?.anchor && requested.jump
        ? { ...requested, jump: false }
        : requested
    const previous = feet(this.actor)
    this.ticks++
    this.markVisits()
    this.creek.plant(this, input)
    if (this.gesture) {
      this.gesture.left -= STEP
      if (this.gesture.left <= 0) this.gesture = undefined
    }
    const active = this.near
    const newRoot = input.brace && !this.wasBrace,
      newReach = input.reachPressed || (input.reach && !this.wasReach)
    const key = active?.action === 'brace' ? newRoot : active?.action === 'reach' ? newReach : input.plant
    if (
      active &&
      this.actor.grounded &&
      (input.tap || (key && !(input.touchBrace && (this.branch.target || input.grip))))
    )
      this.activate(active)
    else {
      if (newRoot && !input.touchBrace) this.gripPulse = 0.56
    }
    const riding = !!this.branch.target?.anchor
    const dynamics = this.contacts.bodies
    const dirty = dynamics.revision
    if (input.cancelReach && input.flick) this.traverse.flick(this, input.flick)
    const prop = this.branch.target?.anchor?.h
    if (
      input.toss !== undefined &&
      !input.cancelReach &&
      !input.grip?.start &&
      prop?.mass &&
      prop.mass <= liftLimit(this.actor) &&
      this.branch.caught &&
      dynamics.throwPiece(prop, this.view.yaw, input.toss)
    ) {
      this.branch.cancel()
      this.actor.throwTime = 0.33
      this.cue('throw')
    }
    this.branch.step(this, input, newReach || input.hook !== undefined)
    this.wasBrace = input.brace
    this.wasReach = input.reach
    const intent = {
      ...input,
      brace: input.brace || this.gripPulse > 0 || rootForDrag(this, input),
      jump: input.jump && !riding && !this.branch.target?.anchor,
      reach: this.reachPulse > 0 || (!!this.gesture && input.reach),
      sprint: input.sprint && !this.gesture,
    }
    this.gripPulse = Math.max(0, this.gripPulse - STEP)
    this.reachPulse = Math.max(0, this.reachPulse - STEP)
    const before = this.log.offset
    const suspend = this.traverse.step(this, input)
    let landingSpeed = 0
    const effects = suspend
      ? []
      : move(this.actor, intent, this.land, this.log, this.water, this.branch, this.contacts, (speed) => {
          landingSpeed = speed
        })
    this.motion = sampleMotion(this.ticks, previous, this.actor, landingSpeed)
    this.consumeMotion(this.motion)
    this.onMotion?.(this.motion)
    const t = this.branch.target?.anchor
    dynamics.tick(this.actor, flowing(this.story), t?.h.id)
    if (this.creek.cleared(this))
      this.send({ kind: 'tap', actor: this.actor.id, action: 'peel', site: 'pipe' })
    if (t && t.h.mass && this.branch.target)
      this.branch.end = this.branch.target.point = this.contacts.refresh(t)
    if (dynamics.revision !== dirty) this.revision++
    if (dynamics.impacts.length) {
      const sounds = new Set<Disturbance>()
      for (const hit of dynamics.impacts) {
        if (!sounds.has(hit.kind)) this.cue(hit.kind)
        sounds.add(hit.kind)
        this.bursts.push({ p: hit.at, at: this.ticks, kind: hit.kind })
        if (this.bursts.length > 4) this.bursts.shift()
      }
      dynamics.impacts.length = 0
      this.revision++
    }
    if (
      this.actor.grounded &&
      !this.traverse.hanging &&
      this.ticks % 12 === 0 &&
      this.actor.y - this.contacts.ground(this.actor.x, this.actor.z) < 0.29 &&
      safe(this.land, this.actor, this.log.offset)
    )
      this.lastSafe = copyPoint(this.actor)
    if (this.gesture && this.gesture.left > 0.45)
      this.actor.yaw = direction(this.actor, this.gesture.goal.pos)
    if (this.links.drawing >= 0) recordTrace(this.links.paths[this.links.drawing], this.actor)
    if (before !== this.log.offset && this.log.speed === 0) this.revision++
    for (const e of effects) {
      this.cue(e)
      if (e === 'land' && landingSpeed > 9.15) this.cue('surprise')
      if (
        e === 'grip' &&
        ['boards', 'timber', 'stone'].includes(this.contacts.substrate(this.actor, this.water, this.actor.y))
      )
        this.cue('stone-grip')
    }
    this.actor.growthGoal = Math.max(
      this.actor.growthGoal,
      flowing(this.story) ? 0.56 : 0.5,
      this.story.seed === 'held' ? 0.6 : 0.5,
    )
  }
}
