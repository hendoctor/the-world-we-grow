/**
 * Shared contact contract. No renderer, input, save, world or rigid-body
 * imports. SI units, Y up, a monotonic clock in seconds. Direction points
 * INTO the receiving surface. Velocity comes from movement's resolved travel.
 * At touchdown, Y retains the pre-support approach speed.
 */
export type Vec = { x: number; y: number; z: number }
export type Motion = 'walk' | 'sprint' | 'launch' | 'landing' | 'debris'
export type Receiver = 'plant' | 'water' | 'wood' | 'joint' | 'stone'
export type Contact = {
  at: number
  position: Vec
  direction: Vec
  velocity: Vec
  kg: number
  motion: Motion
  material: Receiver
  /** Signed Y impulse from the movement contract. Only on touchdown. */
  impulseY?: number
}
export type Load = {
  /** Purchase on the current substrate (N) at full grip. */
  footing: number
  grip: number
  growth: number
  seed: boolean | number
  lever: number
  tension: number
  yieldN: number
}
const sat = (n: number) => Math.max(0, Math.min(n, 1))
const scale = (p: Vec, k: number): Vec => ({ x: p.x * k, y: p.y * k, z: p.z * k })
export const magnitude = (p: Vec) => Math.hypot(p.x, p.y, p.z)
export const normal = (v: Vec): Vec => scale(v, 1 / Math.max(magnitude(v), 1e-8))

/** Leverage increases the moment at a jammed end, never the weight Cedar can
 * lift. An established seed strengthens a planted root only. No seed gate. */
export function branchResponse(load: Load) {
  const grip = sat(load.grip)
  const roots = load.footing * (1 + 0.28 * sat(+load.seed))
  const capacity = Math.round((215 + (roots - 215) * grip) * (1 + (sat(load.growth) - 0.5) * 0.55))
  const force = capacity * sat(load.tension) * Math.max(0, load.lever)
  const effort = sat(force / Math.max(1, load.yieldN))
  return { capacity, force, effort, yields: force >= load.yieldN }
}

/** Relative normal impulse using reduced mass. The contact interval converts
 * N s to a comparable joint load, with a higher loss through green timber.
 * A grazing pass has no normal impulse regardless of sprint speed. */
export function impactResponse(c: Contact, kg: number, yieldN: number, loose: boolean, lodged = false) {
  const v = c.velocity,
    d = normal(c.direction)
  const incoming = Math.max(0, v.x * d.x + v.y * d.y + v.z * d.z)
  const reduced = (kg * c.kg) / Math.max(0.01, kg + c.kg)
  const stone = c.material === 'stone'
  const joint = c.material === 'joint'
  const normalImpulse =
    c.motion === 'landing' && c.impulseY !== undefined
      ? Math.max(0, -c.impulseY) / Math.max(0.01, c.kg)
      : incoming
  // A walk brushes surfaces. Even if the host uses a brisk walk speed,
  // reserve a shoulder-charge into an intact joint for running.
  const peak = reduced * normalImpulse
  const limit = loose ? kg * 0.29 : yieldN * (lodged ? 0.34 : joint ? 0.063 : stone ? 0.096 : 0.072)
  const release =
    kg > 0 &&
    incoming > (loose ? 0.45 : stone ? 1.7 : 0.74) &&
    peak > Math.max(0.67, limit) &&
    (!stone || loose || incoming > 3.6 || c.motion !== 'walk') &&
    (!joint || (incoming > 2.4 && c.motion !== 'walk'))
  const impulse = scale(d, release ? Math.min(kg * 3.9, peak * (stone ? 0.57 : 0.79)) : 0)
  return { release, peak, impulse }
}

export type Disturbance = Contact & {
  // The centre drifts. Contact position remains the original strike point.
  centre?: { x: number; z: number }
  brush?: { strength: number; dx: number; dz: number }
  radial: number
  amplitude: number
  reach: number
  lifetime: number
  spray: number
}
export function disturbance(c: Contact): Disturbance {
  const speed = magnitude(c.velocity)
  const weight = 0.79 + 0.21 * sat(c.kg / 100)
  const drop = c.motion === 'landing' || c.motion === 'debris'
  const vertical = drop ? sat(-c.velocity.y / 5.25) : 0
  const wake = c.material === 'water' && c.motion === 'sprint'
  const ripple = c.material === 'water' && c.motion === 'walk'
  const amplitude =
    weight *
    (drop
      ? 0.43 + 0.57 * vertical
      : c.motion === 'launch'
        ? 0.39
        : c.motion === 'sprint'
          ? 0.28 + 0.32 * sat(speed / 3.2)
          : 0.085 + 0.105 * sat(speed / 1.35))
  return {
    ...c,
    position: { x: c.position.x, y: c.position.y, z: c.position.z },
    direction: normal(c.direction),
    velocity: { ...c.velocity },
    // Walking leaves small round ripples. At speed most displaced water
    // trails the advancing feet. Touchdown sends it out in every direction.
    radial: drop ? 0.82 + 0.18 * vertical : c.motion === 'launch' ? 0.64 : wake ? 0.07 : ripple ? 0.51 : 0.18,
    amplitude,
    reach: 0.41 + amplitude * (drop ? 2.08 : wake ? 2.02 : 1.68),
    lifetime: 0.56 + 0.83 * amplitude,
    spray: amplitude < 0.25 ? 0 : Math.round(2 + (drop ? 62 : 32) * amplitude * amplitude),
  }
}

/** Critically localized, slightly underdamped tip response. The roots of each
 * blade stay fixed. Signed overshoot after release dies in about a second. */
export function bendEnvelope(c: Disturbance, at: number) {
  const age = at - c.at
  if (age < 0 || age >= 1.05) return 0
  return (
    (0.28 + 0.4 * c.amplitude) *
    (1 - Math.exp(-age * 41)) *
    Math.cos(age * 6.9) *
    Math.exp(-age * 4.9) *
    (1 - sat((age - 0.86) / 0.19))
  )
}
export class ContactTrail {
  readonly plants: Disturbance[] = []
  readonly water: Disturbance[] = []
  private entry?: Disturbance
  private lastWet?: Disturbance
  private lastStem?: Disturbance
  now = 0
  clear() {
    this.plants.length = this.water.length = 0
    this.lastStem = this.lastWet = this.entry = undefined
  }
  advance(now: number) {
    this.now = now
    for (const list of [this.plants, this.water]) {
      while (list.length && now - list[0].at > 1.41) list.shift()
    }
  }
  hit(c: Contact) {
    const plants = c.material === 'plant'
    const list = plants ? this.plants : this.water
    const value = disturbance(c)
    list.push(value)
    if (list.length > (plants ? 6 : 8)) list.shift()
    return value
  }
  /** Keep a touchdown audible when a step or a floating stick strikes the
   * surface in the same displayed frame. Never replay a backlog of wakes. */
  audibleWater(since: number) {
    let step: Disturbance | undefined
    for (let i = this.water.length - 1; i >= 0; i--) {
      const e = this.water[i]
      if (e.at <= since || this.now - e.at >= 0.17) break
      if (e.motion === 'debris') continue
      if (e.motion === 'landing' || e.motion === 'launch') return e
      if (!step && e.at - since >= (e.motion === 'sprint' ? 0.125 : 0.17)) step = e
    }
    return step
  }
  /** Sample in distance, so idle poses, pausing and render FPS do not emit
   * waves. A deep entry splashes at the surface, once, before the bed. */
  track(
    p: Vec,
    v: Vec,
    kg: number,
    sprint: boolean,
    wet: boolean,
    grounded: boolean,
    launch: boolean,
    landing: boolean,
  ) {
    const speed = Math.hypot(v.x, v.z)
    const at = this.now
    const entering = wet && !grounded && v.y < -1 && !this.entry
    if (launch || !wet) this.entry = undefined
    const drop = landing || entering
    const motion = drop ? 'landing' : launch ? 'launch' : sprint ? 'sprint' : 'walk'
    if (!drop && !launch && (speed < 0.1 || !grounded)) return
    const moved = (e: Disturbance | undefined, d: number) =>
      !e || at - e.at > 0.46 || Math.hypot(p.x - e.position.x, p.z - e.position.z) >= d
    const c: Contact = {
      at,
      position: p,
      velocity: v,
      kg,
      motion,
      material: 'plant',
      direction: drop ? { x: 0, y: -1, z: 0 } : v,
    }
    const stem = grounded && (drop || moved(this.lastStem, 0.24)) ? this.hit(c) : undefined
    if (stem) this.lastStem = stem
    if (
      wet &&
      (launch || entering || (landing && !this.entry) || (!drop && moved(this.lastWet, sprint ? 0.46 : 0.34)))
    ) {
      this.lastWet = this.hit({ ...c, material: 'water', position: { x: p.x, y: 0, z: p.z } })
      if (entering) this.entry = this.lastWet
    }
    if (grounded) this.entry = undefined
    return stem
  }
}
