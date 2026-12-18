import type { Adventure } from '../game/adventure'
import { flowing } from '../game/chapter'
import { clamp, damp, direction, distance, mix, random, smooth, wrap, type XZ } from '../game/math'
import type { Basin, Plant } from '../world/landmarks'
import { anatomy, restAnimal, type Activity, type Presence, type Visitor } from './species'
import { type Range, ranges, listenAt, personal, sprint, stroll, fadedAt } from './habitat'
import { rhythm, stride } from './gait'
import { Tracks, projection, rayDist } from './tracks'
import { Familiarity, type Memory, type Noise } from './familiarity'

function crosses(a: XZ, b: XZ, c: XZ, d: XZ, r: number) {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    x = d.x - c.x,
    z = d.z - c.z
  const denom = dx * z - dz * x
  if (Math.abs(denom) > 1e-7) {
    const s = ((c.x - a.x) * z - (c.z - a.z) * x) / denom
    const t = ((c.x - a.x) * dz - (c.z - a.z) * dx) / denom
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) return s
  }
  for (const p of [c, d]) {
    const t = projection(p.x, p.z, a, b)
    if (rayDist(p, a, b, t) < r) return t
  }
  return -1
}
// Perception is in world coordinates, with no input from either camera.
// Sound carries round a bole, but sight does not. A moving subject is
// easier to notice than a still one at the same distance.
export function exposure(land: Basin, trees: Plant[], a: Visitor, observer: Presence) {
  const range = distance(a, observer)
  const eye = a.y + anatomy[a.kind].shoulders * (1.22 - a.graze * 0.93)
  const crown = observer.y + 1.83
  let sight = 1,
    ear = 1,
    brush = 0
  for (const b of land.barriers) {
    if (
      a.x < Math.min(b.a.x, b.b.x) - range - b.r ||
      a.x > Math.max(b.a.x, b.b.x) + range + b.r ||
      a.z < Math.min(b.a.z, b.b.z) - range - b.r ||
      a.z > Math.max(b.a.z, b.b.z) + range + b.r
    )
      continue
    const t = crosses(a, observer, b.a, b.b, b.r)
    if (t < 0) continue
    if (land.floor(mix(b.a.x, b.b.x, 0.5), mix(b.a.z, b.b.z, 0.5)) + b.height > mix(eye, crown, t)) {
      sight = 0
      ear *= 0.54
      break
    }
  }
  for (const p of trees) {
    const reach = p.species === 'shrub' ? p.height * 0.52 : p.r * 1.09
    if (Math.abs(p.x - a.x) > range + reach || Math.abs(p.z - a.z) > range + reach) continue
    // Moving through a shrub rustles its crown, even where it hides Cedar.
    if (p.species === 'shrub' && observer.y < p.base + p.height)
      brush = Math.max(brush, smooth(reach + 0.44, 0.16, distance(p, observer)))
    const u = projection(p.x, p.z, a, observer)
    const margin = rayDist(p, a, observer, u)
    if (margin > reach || mix(eye, crown, u) > p.base + p.height) continue
    if (p.species === 'shrub') {
      sight *= mix(0.34, 1, smooth(0.24, 1, margin / reach))
      ear *= 0.94
    } else {
      sight = 0
      ear *= 0.83
    }
  }
  if (sight > 0.02) {
    const count = Math.ceil(range / 0.92)
    for (let i = 1; i < count; i++) {
      const t = i / count
      const dirt = land.floor(mix(a.x, observer.x, t), mix(a.z, observer.z, t))
      if (dirt > mix(eye, crown, t) + 0.06) {
        sight = 0
        ear *= 0.62
        break
      }
    }
  }
  const heading = direction(a, observer)
  const view = Math.cos(wrap(heading - a.yaw - a.gaze))
  const field = a.kind === 'rabbit' || a.kind === 'deer' ? smooth(-1, -0.71, view) : smooth(-0.75, 0.23, view)
  const speed = Math.hypot(observer.vx, observer.vz)
  const approach = clamp((-observer.vx * Math.sin(heading) + observer.vz * Math.cos(heading)) / 2)
  const sound = clamp(speed * (0.31 + 0.27 * brush) + 0.62 * observer.impact + (observer.grounded ? 0 : 0.21))
  const notice = listenAt[a.kind]
  const visual =
    sight * (0.11 + 0.89 * field) * smooth(notice * 1.17, notice * 0.48, range) * (0.63 + 0.37 * sound)
  const heard = ear * sound * smooth(notice, notice * 0.17, range)
  const near = smooth(personal[a.kind] * 0.81, personal[a.kind] * 0.39, range)
  const intensity = clamp(Math.max(visual, heard, near) + 0.21 * heard * sight)
  const safe = personal[a.kind] * (0.618 + 0.43 * sound + 0.33 * approach)
  return {
    sight,
    ear,
    heard,
    intensity,
    range,
    safe: a.kind === 'bear' ? Math.max(safe, personal.bear) : safe,
    approach,
  }
}
type Perception = ReturnType<typeof exposure>
export class Resident {
  readonly map: Tracks
  readonly animal: Visitor
  readonly trees: Plant[]
  private dice: () => number
  private dwell = 0
  private nextLook = 0
  private nextSense = 0
  private clock = 0
  private pivot = false
  private planted = 15
  lastTouch = -1
  private lastFlight = -100
  private alarm = 0
  readonly familiarity: Familiarity
  private tolerance = 0
  private gaze = 0
  private path: XZ[] = []
  private alertTime = 0
  private reroute = 0
  perceived: Perception = { sight: 0, ear: 1, heard: 0, intensity: 0, range: 1e3, safe: 0, approach: 0 }
  constructor(
    readonly land: Basin,
    readonly site: Range,
  ) {
    this.map = new Tracks(site)
    this.familiarity = new Familiarity(site)
    this.dice = random(81173 + site.mark * 443)
    const a = (this.animal = restAnimal(site.kind, site.home, site.heading, site.mark, this.dice() * 23))
    a.y = land.floor(a.x, a.z)
    const range = site.cell * site.span * Math.SQRT2 + listenAt[site.kind] * 1.23 + 4
    this.trees = land.trees.filter((p) => distance(p, a) < range)
    const listening = site.kind === 'fox' || site.mark === 22
    a.mode = listening ? 'listen' : 'browse'
    a.graze = listening ? 0 : site.kind === 'bear' ? 0.78 : 0.51
    a.ears = listening ? 1 : 0
    this.dwell = (listening ? 3.56 : 5.57) + this.dice() * 2.26
    this.nextLook = this.dice()
    this.nextSense = this.dice() * 0.093
  }
  private set(mode: Activity, time: number) {
    this.animal.mode = mode
    this.clock = 0
    this.dwell = time
    this.path.length = 0
    this.pivot = false
  }
  private retreat(o: XZ, other: Visitor | undefined) {
    const a = this.animal
    const path = this.map.path(a, o, true, false, this.dice, other)
    this.lastFlight = a.age
    if (path.length) {
      this.set('withdraw', 16.5)
      this.path = path
      this.reroute = 1.47
    } else this.set('shelter', 2.76)
  }
  private quiet(o: Presence, other: Visitor | undefined) {
    const a = this.animal,
      k = a.kind,
      r = this.dice()
    const back = distance(a, this.site.home) > this.site.cell * this.site.span * 0.42
    if (back || r < 0.31 || (a.mode === 'listen' && r < 0.55) || (a.mode === 'browse' && k === 'bear')) {
      const path = this.map.path(a, o, false, back, this.dice, other)
      if (path.length) {
        this.set('wander', back ? 46 : 18)
        this.path = path
        return
      }
    }
    if (
      (k === 'fox' && a.mode === 'wander') ||
      (a.mode === 'browse' && r < 0.85) ||
      (k === 'rabbit' && r < 0.44)
    )
      this.set('listen', 1.64 + 3.16 * this.dice())
    else if (r > 0.84 && k !== 'bear') this.set('rest', 3.82 + 6.42 * this.dice())
    else this.set('browse', (k === 'bear' ? 4.79 : 2.53) + 4.7 * this.dice())
  }
  private sense(o: Presence, other: Visitor | undefined) {
    const a = this.animal,
      k = a.kind
    const d = distance(a, o)
    if (d > listenAt[k] * 1.285) {
      this.perceived = { sight: 0, ear: 1, heard: 0, intensity: 0, range: d, safe: 0, approach: 0 }
      return
    }
    this.perceived = exposure(this.land, this.trees, a, o)
    if (other && other.mode === 'withdraw' && distance(other, a) < 3.6) {
      this.perceived.intensity = Math.max(0.71, this.perceived.intensity)
      this.perceived.safe *= 1.2
    }
  }
  private behave(o: Presence, other: Visitor | undefined, dt: number) {
    const a = this.animal,
      k = a.kind
    const rabbit = k === 'rabbit',
      bear = k === 'bear',
      fox = k === 'fox'
    const { range, safe, intensity, approach } = this.perceived
    const urgent = range < personal[k] * (bear ? 0.78 : 0.485)
    const startled = this.familiarity.signal > 0.45
    const focus = !urgent && this.familiarity.signal > 0.21 ? this.familiarity.origin : o
    // Hold a look through brief occlusions. Demand a stronger signal to
    // interrupt it again than to stay alert in the first place.
    const looking = a.mode === 'watch' || a.mode === 'freeze'
    const noticed = this.alarm > (looking ? 0.097 : 0.196)
    const hidden = a.mode === 'shelter' && this.map.shelter(a.x, a.z) > 0.45
    const pressed = urgent || startled || (range < safe && intensity > 0.214)
    const settled =
      a.mode === 'shelter' &&
      this.clock < (hidden ? 4.3 : 2.97) &&
      !(urgent || (approach > 0.52 && range < personal[k] * 0.67))
    const pressured = pressed && !settled
    this.alertTime = noticed ? this.alertTime + dt : Math.max(0, this.alertTime - dt * 1.67)
    if (a.mode === 'withdraw') {
      if (
        this.reroute <= 0 &&
        pressured &&
        approach > 0.45 &&
        this.path.length > 0 &&
        distance(this.path[0], o) < range - 0.09
      )
        this.retreat(o, other)
      else if (!this.path.length || this.dwell < 0) this.set('shelter', 5.6 + this.dice() * 8.1)
    } else if (
      pressured &&
      a.age - this.lastFlight > 0.57 &&
      this.alertTime > (urgent ? 0.071 : rabbit ? 0.316 : bear ? 0.663 : fox ? 0.414 : 0.53)
    ) {
      this.retreat(focus, other)
    } else if (a.mode === 'shelter') {
      if (this.dwell <= 0 && !noticed && range > personal[k] * 1.8) this.quiet(o, other)
    } else if (noticed) {
      if (a.mode !== 'watch' && a.mode !== 'freeze')
        this.set(rabbit ? 'freeze' : 'watch', (bear ? 3.5 : 1.77) + this.dice() * 1.93)
      if (this.dwell < 0 && intensity < 0.27 && range > personal[k] * 1.48) {
        this.tolerance = 3.71
        this.set('listen', 2.4)
        this.alarm *= 0.31
      }
    } else if (this.dwell < 0 || (a.mode === 'wander' && !this.path.length)) this.quiet(o, other)
    const fleeing = a.mode === 'withdraw',
      watching = a.mode === 'freeze' || a.mode === 'watch',
      busy = a.mode === 'wander' || fleeing
    if (this.nextLook <= 0) {
      this.nextLook = (bear ? 2.08 : 0.84) + this.dice() * 1.93
      this.gaze = (this.dice() - 0.5) * (a.mode === 'listen' ? 1.24 : 0.53)
    }
    const look =
      watching || (a.mode === 'shelter' && noticed)
        ? clamp(wrap(direction(a, focus) - a.yaw), -1.16, 1.16)
        : busy
          ? clamp(a.turn * 0.36, -0.55, 0.55)
          : this.gaze
    a.gaze = damp(a.gaze, look, watching ? 6.7 : 3.04, dt)
    const feed =
      a.mode === 'browse'
        ? 1
        : bear && busy && !fleeing
          ? 0.57
          : fox && busy && !fleeing
            ? 0.35
            : a.mode === 'rest'
              ? 0.35
              : 0
    a.alert = damp(
      a.alert,
      watching || fleeing ? 1 : a.mode === 'listen' ? 0.53 : a.mode === 'shelter' ? 0.32 : 0,
      watching ? 8.1 : 3.6,
      dt,
    )
    a.crouch = damp(
      a.crouch,
      a.mode === 'rest'
        ? 0.91
        : a.mode === 'shelter' && !bear
          ? 0.76
          : rabbit && watching
            ? 0.88
            : fox && fleeing
              ? 0.56
              : 0,
      4.7,
      dt,
    )
    a.graze = damp(a.graze, feed, feed > a.graze ? 2.26 : watching ? 8.21 : 4.67, dt)
    a.ears = damp(a.ears, a.mode === 'listen' || watching ? 1 : 0, 5.3, dt)
    a.still = damp(a.still, a.mode === 'freeze' ? 1 : 0, 15, dt)
  }
  private move(other: Visitor | undefined, dt: number) {
    const a = this.animal,
      k = a.kind
    const rabbit = k === 'rabbit',
      bear = k === 'bear'
    const bolting = a.mode === 'withdraw'
    let target = 0,
      turn = 0
    let point = this.path[0]
    if (
      point &&
      this.path.length > 1 &&
      distance(a, point) < this.site.cell * 0.66 &&
      this.map.open(a, this.path[1])
    ) {
      this.path.shift()
      point = this.path[0]
    }
    if (point) {
      const range = distance(a, point)
      const angle = wrap(direction(a, point) - a.yaw)
      const speed = bolting ? sprint[k] : stroll[k]
      const max = rabbit ? 10.6 : bear ? 2.06 : k === 'fox' ? 6.21 : 4.44
      const desired = clamp(angle * 6.71, -max, max)
      turn = clamp(damp(a.turn, desired, bear ? 9.4 : 15.7, dt), -Math.abs(angle) / dt, Math.abs(angle) / dt)
      // Look and plant through a tight change of course before pushing off.
      const brake = Math.sqrt(Math.max(0, range * (bear ? 5.8 : 15)))
      if (this.pivot && Math.abs(angle) < 0.039) this.pivot = false
      target = this.pivot ? 0 : Math.min(speed, brake) * smooth(1.49, 0.22, Math.abs(angle))
      const finish = anatomy[k].shoulders * 0.096 + 0.037
      if (this.path.length === 1 && range < finish) {
        this.path.shift()
        target = 0
      } else if (
        this.path.length > 1 &&
        range < Math.max(0.026, a.speed * dt * 1.04) &&
        this.map.open(a, this.path[1])
      )
        this.path.shift()
    }
    a.turn = turn
    a.yaw = wrap(a.yaw + dt * turn)
    let top = target
    const f = anatomy[k].radius
    if (other && distance(other, a) < f * 2.66 && Math.cos(direction(a, other) - a.yaw) > 0.07) {
      top *= 0.37
      if (a.mark > other.mark && distance(other, a) < f * 1.996) top = 0
    }
    const force = rabbit ? 14 : bear ? 2.1 : k === 'fox' ? 7.5 : 8.3
    a.speed = clamp(
      top > a.speed ? Math.min(top, a.speed + force * dt) : Math.max(top, a.speed - force * 1.26 * dt),
      0,
      sprint[k],
    )
    if (a.mode === 'freeze') a.speed = 0
    if (a.speed > 0) {
      const x = a.x + Math.sin(a.yaw) * a.speed * dt,
        z = a.z - Math.cos(a.yaw) * a.speed * dt
      if (this.map.shelter(x, z) >= 0 && this.map.open(a, { x, z })) {
        a.x = x
        a.z = z
        a.y = this.land.floor(x, z)
      } else {
        // A cornering step reached the margin of a dry cell. Keep the
        // route while the animal pivots instead of restarting its escape.
        a.speed = 0
        this.pivot = true
        if (point && this.path[0] === point && !this.map.open(a, point)) {
          const cell = this.site.cell,
            h = this.site.home
          const centre = {
            x: h.x + Math.round((a.x - h.x) / cell) * cell,
            z: h.z + Math.round((a.z - h.z) / cell) * cell,
          }
          if (distance(centre, a) > 0.002) this.path.unshift(centre)
        }
      }
    }
    rhythm(a, dt)
    if (a.speed < 0.21) this.planted = 15
    else {
      let held = 0
      for (let i = 0; i < 4; i++) if (stride(a, i).step) held |= 1 << i
      if (held & ~this.planted && a.age - this.lastTouch > 0.082) this.lastTouch = a.age
      this.planted = held
    }
  }
  tick(observer: Presence, dt: number, other?: Visitor, noise: Noise = 0, restoration = 0) {
    const a = this.animal
    if (Math.abs(a.z - observer.z) > fadedAt[a.kind] + 6 || distance(a, observer) > fadedAt[a.kind] + 6) {
      this.familiarity.asleep(dt)
      return
    }
    this.tolerance = Math.max(0, this.tolerance - dt)
    this.dwell -= dt
    this.clock += dt
    this.nextSense -= dt
    this.nextLook -= dt
    this.reroute -= dt
    a.age += dt
    if (this.nextSense <= 0) {
      this.nextSense = 0.104
      this.sense(observer, other)
    }
    const quiet = this.familiarity.observe(a, observer, this.perceived, dt, noise, restoration)
    const wary = smooth(0.35, 0.16, this.perceived.intensity) * smooth(0, 1.16, this.tolerance)
    const stimulus = Math.max(
      this.familiarity.signal,
      this.perceived.intensity * (1 - 0.941 * Math.max(quiet, wary)),
    )
    this.alarm = damp(this.alarm, stimulus, stimulus > this.alarm ? 7.4 : 1.26, dt)
    const retreating = a.mode === 'withdraw'
    this.behave(observer, other, dt)
    // Count the actual flight once. A sleeping animal may resume its old
    // escape on the next encounter, which should never cost another visit.
    if (!retreating && a.mode === 'withdraw' && this.perceived.range < listenAt[a.kind])
      this.familiarity.startle(restoration)
    this.move(other, dt)
  }
}
export class Wildlife {
  readonly residents: Resident[]
  constructor(land: Basin) {
    this.residents = ranges.map((site) => new Resident(land, site))
  }
  memory(): Memory[] | undefined {
    const entries: Memory[] = []
    for (const row of this.residents) {
      const entry = row.familiarity.memory()
      if (entry) entries.push(entry)
    }
    return entries.length ? entries : undefined
  }
  remember(data: unknown) {
    if (!Array.isArray(data) || data.length > this.residents.length) return
    for (const entry of data) {
      if (!Array.isArray(entry)) continue
      this.residents.find((r) => r.site.mark === entry[0])?.familiarity.remember(entry)
    }
  }
  listen(g: Adventure, dt: number) {
    // A stone hitting the river and a breaking limb have an audible origin,
    // even if Cedar is standing still several metres from the contact.
    const hit = g.bursts.at(-1)
    const trail = g.contacts.bodies.trail,
      stem = trail.plants.at(-1)
    const tuft = stem?.at === trail.now ? stem.brush : undefined
    const noise =
      hit?.at === g.ticks
        ? {
            x: hit.p.x,
            z: hit.p.z,
            strength: hit.kind === 'splinter' ? 1 : hit.kind === 'splash' ? 0.8 : 0.62,
          }
        : stem && tuft
          ? {
              x: stem.position.x + tuft.dx,
              z: stem.position.z + tuft.dz,
              strength: tuft.strength * stem.amplitude * 0.66,
            }
          : 0
    const wet = (g.mask & 1) + ((g.mask >> 1) & 1) + ((g.mask >> 2) & 1)
    const restoration = (Number(flowing(g.story)) + wet + Number(g.done)) / 5
    this.tick(g.actor, dt, noise, restoration)
  }
  tick(observer: Presence, dt: number, noise: Noise = 0, restoration = 0) {
    for (let i = 0; i < this.residents.length; i++) {
      const row = this.residents[i]
      const companion =
        row.site.kind === 'rabbit' ? this.residents[i + (row.site.mark % 2 ? 1 : -1)].animal : undefined
      row.tick(observer, dt, companion, noise, restoration)
    }
  }
}
