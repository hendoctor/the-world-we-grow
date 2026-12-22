import { runBlend, sizeAt } from '../game/body'
import { bridgeObstacles } from '../game/bridge'
import * as T from 'three'
import type { Adventure } from '../game/adventure'
import { cast, gap, type Capsule } from '../game/collision'
import { clamp, distance, mix, random, smooth, wrap, TAU, type XZ } from '../game/math'
import { bodies, logBody, radius } from '../game/motion'
import { riverbed } from '../world/basin'
import { houseBounds } from '../world/housePlan'
import { Batch, at, radial, rgb, tint, v } from './geometry'
import type { LiveWood } from './liveWood'

export function substrate(g: Adventure, p: XZ) {
  return g.contacts.substrate(p, g.water, p === g.actor ? g.actor.y : undefined)
}

/** Disturb actual contact points with compact pieces of earth or folded
 * leaf litter. A few more bend in the direction of the old trail cue.
 * One dormant mesh, no additive pass, sprites, circles or per-frame spawn. */
class Litter {
  readonly mesh: T.Mesh
  private positions: T.BufferAttribute
  private colors: T.BufferAttribute
  private source: number[]
  private bits = Array.from({ length: 38 }, (_, i) => ({
    start: 0,
    end: 0,
    index: i,
    from: v(),
    to: v(),
    born: -100,
    height: 0,
    size: 0,
    leaf: false,
  }))
  private began = -100
  private clock = -1
  constructor(material: T.Material) {
    const b = new Batch(),
      r = random(88185)
    for (const bit of this.bits) {
      bit.start = b.count
      if (bit.index % 3 === 0) {
        // Folded, asymmetric pieces of moss, turned on their long axis.
        const a = r() * TAU
        const root = v(),
          tip = radial(root, 1.8, a, 0.89)
        for (const side of [-1, 1]) {
          const edge = radial(root, 0.81, a + side * 0.83, 0.19)
          b.face(root, edge, radial(edge, 0.77, a, 0.54), tip, rgb(0xffffff))
        }
        bit.leaf = true
      } else b.rock(v(), 0.94, 0.54, 0.79, r() * 9, rgb(0xffffff), 5, 3)
      bit.end = b.count
    }
    this.source = b.pos
    this.mesh = b.mesh(material)
    this.mesh.layers.set(0)
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.positions = this.mesh.geometry.getAttribute('position') as T.BufferAttribute
    this.colors = this.mesh.geometry.getAttribute('color') as T.BufferAttribute
    this.positions.setUsage(T.DynamicDrawUsage)
    this.colors.setUsage(T.DynamicDrawUsage)
  }
  private disturb(
    g: Adventure,
    contacts: T.Vector3[],
    time: number,
    obstacles: Capsule[],
    floor: (p: XZ) => number,
  ) {
    const a = g.actor,
      r = random((Math.floor(a.x * 78 + a.z * 37) ^ 3782) >>> 0)
    this.began = time
    const goal = g.aim && !g.gesture && !g.windfall && !g.near ? g.waypoint(g.aim) : undefined
    const angle = goal ? Math.atan2(goal.z - a.z, goal.x - a.x) : 0
    const ray = { x: Math.cos(angle), z: Math.sin(angle) }
    const span = goal ? Math.min(6.7, distance(a, goal), cast(a, ray, 0.1, obstacles)?.distance ?? 7) : 0
    for (const bit of this.bits) {
      const i = bit.index,
        foot = i % 6
      const forward = i >= 24
      const u = (i - 24) / 14
      const start = forward
        ? radial(a, 1 + u * (span - 1), angle + 0.043 * Math.sin(i * 4.2), 0)
        : contacts[foot]
      const dir = forward ? angle : Math.atan2(start.z - a.z, start.x - a.x) + (r() - 0.5) * 1.86
      const edge = radial(start, 0.02 + r() * 0.104, dir, 0)
      bit.from.copy(edge)
      bit.from.y = floor(edge) - 0.016
      bit.to.copy(radial(edge, (0.044 + r() * 0.13) * (forward ? 0.25 : 1), dir, 0))
      bit.to.y = floor(bit.to) - 0.012
      const soil = substrate(g, bit.from)
      const moss = soil === 'moss'
      bit.size = (0.032 + 0.045 * r()) * (forward ? 0.74 : 1)
      if (
        (forward && span < 1.68) ||
        soil === 'water' ||
        soil === 'stone' ||
        soil === 'boards' ||
        soil === 'timber' ||
        (!forward && Math.abs(start.y - bit.from.y) > 0.34)
      )
        bit.size = 0
      bit.height = (0.046 + 0.137 * r()) * (forward ? 0.58 : i < 12 ? 0.29 : moss ? 1 : 0.75)
      bit.born = forward ? 0.11 + u * 0.62 : (foot % 3) * 0.026 + r() * 0.055
      const color = tint(
        rgb(moss ? (bit.leaf ? 0x95ad53 : 0x5f6d31) : bit.leaf ? 0xae7b4c : 0x76482c),
        0.69 + 0.53 * r(),
      )
      for (let j = bit.start; j < bit.end; j++) this.colors.setXYZ(j, ...color)
    }
    this.colors.needsUpdate = true
  }
  update(
    g: Adventure,
    contacts: T.Vector3[],
    steady: boolean,
    obstacles: Capsule[],
    plant: boolean,
    floor: (p: XZ) => number,
  ) {
    const t = g.ticks / 60
    if (steady || this.clock > t) this.began = -100
    this.clock = t
    if (plant && !steady) this.disturb(g, contacts, t, obstacles, floor)
    const age = t - this.began
    this.mesh.visible = age >= 0 && (age < 1.36 || (g.actor.grip > 0 && this.began >= 0)) && !steady
    if (!this.mesh.visible) return
    for (const bit of this.bits) {
      const t = clamp((age - bit.born) / 0.37)
      const rise = t < 1 ? 4 * t * (1 - t) * bit.height : 0
      const clod = bit.index < 12 ? g.actor.grip * 1.26 : 0
      const size = bit.size * smooth(0, 0.22, t) * mix(1, clod, smooth(0.37, 0.59, age - bit.born))
      const x = mix(bit.from.x, bit.to.x, t),
        z = mix(bit.from.z, bit.to.z, t)
      const y = mix(bit.from.y, bit.to.y, t) + rise
      for (let j = bit.start; j < bit.end; j++) {
        const k = j * 3
        this.positions.setXYZ(
          j,
          x + this.source[k] * size,
          y + this.source[k + 1] * size,
          z + this.source[k + 2] * size,
        )
      }
    }
    this.positions.needsUpdate = true
  }
}

const toes = [-0.28, 0.68, 1.81, 2.72, 3.74, 4.79]
const spans = [0.68, 0.57, 0.63, 0.71, 0.59, 0.67]
const spread = [0.44, 0.31, 0.55, 0.34, 0.46, 0.53]

const growth = (i: number, grip: number) => smooth(0.03 + (i % 3) * 0.095, 0.9, grip)
const trunkTop = (p: XZ, timber: Capsule) => 0.685 * (1 - smooth(-0.1, radius, gap(p, timber)))
function limit(a: XZ, p: T.Vector3, obstacles: Capsule[]) {
  const dx = p.x - a.x,
    dz = p.z - a.z,
    d = Math.hypot(dx, dz)
  if (d > 0.32) {
    const hit = cast(a, { x: dx / d, z: dz / d }, 0.066, obstacles)
    if (hit && hit.distance < d) {
      const k = Math.max(0, hit.distance - 0.012) / d
      p.x = a.x + dx * k
      p.z = a.z + dz * k
    }
  }
  return p
}

export class Roots {
  readonly litter: Litter
  private anchored = false
  private yaw = 0
  private tick = -1
  private down = false
  private set = false
  private contacts = toes.map(() => v())
  // xz endpoints along each loaded root, for the terrain's contact shade.
  readonly heels = toes.map(() => new T.Vector4())
  private owner?: Adventure['actor']
  private planted = false
  private feet
  constructor(
    wood: LiveWood,
    material: T.Material,
    private visualFloor?: (x: number, z: number) => number,
  ) {
    this.litter = new Litter(material)
    this.feet = toes.map((_, i) => {
      const shade = tint(rgb(0xac8e6f), 0.92 + Math.sin(i * 4) * 0.09)
      return {
        main: wood.add([0.148, 0.151, 0.137, 0.11, 0.087, 0.068, 0.048, 0.028, 0.005], shade, 9, 0.84, 0.39),
        sides: [-1, 1].map(() =>
          wood.add([0.052, 0.041, 0.028, 0.014, 0.003], tint(shade, 0.78), 5, 0.78, 0.38),
        ),
        anchor: v(),
        goal: v(),
        from: v(),
        next: v(),
        priority: 0,
        bearing: 0,
        startAngle: 0,
        turn: 0,
        swing: 1,
        rate: 0,
        lift: 0,
      }
    })
  }

  private support(g: Adventure, p: XZ, perched: boolean) {
    const { x, z } = p
    const a = g.actor
    const bed = this.visualFloor?.(x, z)
    if (perched) {
      // Rootlets curl around the supporting edge instead of stretching
      // from a narrow perch all the way down to the valley floor.
      return Math.max(a.y - 0.22, g.contacts.support(x, z, a.y + 0.3, bed))
    }
    return g.contacts.ground(x, z, bed)
  }

  // Integrate foot placement on the simulation clock, including every
  // tick between slow frames. This is pose state only and never moves
  // the actor. A planted heel and its bearing stay fixed in world space.
  step(g: Adventure) {
    const a = g.actor
    const reset = this.owner !== a || g.ticks < this.tick
    if (!reset && this.tick === g.ticks) return
    this.owner = a
    this.tick = g.ticks
    const landing = !this.down && a.grounded
    this.down = a.grounded
    if (!reset && this.set && a.grip === 1 && a.grounded) return
    this.set = a.grip === 1 && a.grounded
    const holding = a.grounded && a.grip > 0
    const pivot = Math.abs(wrap(a.yaw - this.yaw)) > 0.34
    if (!this.anchored || reset) this.yaw = a.yaw
    this.anchored = holding
    const scale = sizeAt(a.growth)
    const speed = Math.hypot(a.vx, a.vz),
      run = runBlend(a.growth, speed)
    // Predict a landing ahead by half the stance and the full transfer.
    // Two transfers per gait cycle keep a short woody leg within reach.
    const transfer = clamp((speed - 3.15) / 3.7)
    const swingTicks = Math.round(mix(6, pivot ? 3 : 4, transfer))
    const stride =
      holding || !a.grounded
        ? 0
        : Math.min(0.31, swingTicks / 120 + (0.2 + 0.04 * run) / Math.max(0.1, speed))
    let slots = 3
    let obstacles: Capsule[] | undefined
    const raised = a.grounded && a.y - g.contacts.ground(a.x, a.z) > 0.24
    const onLog = raised && gap(a, logBody(g.log.offset)) < radius
    const land = (p: T.Vector3) => {
      obstacles ??= bridgeObstacles(a, bodies(g.land, a, g.log.offset, 2.4)).filter(
        (c) => !onLog || c.id !== 'windfall',
      )
      limit(a, p, obstacles)
      p.y = this.support(g, p, raised && !onLog) + 0.034
      if (onLog) p.y += trunkTop(p, logBody(g.log.offset))
    }
    for (let i = 0; i < this.feet.length; i++) {
      const f = this.feet[i],
        angle = toes[i] - this.yaw
      f.priority = 0
      const grow = growth(i, a.grip)
      const span = (spans[i] + grow * spread[i]) * scale
      f.goal.set(
        a.x + span * Math.cos(angle) + a.vx * stride,
        a.y,
        a.z + span * Math.sin(angle) + a.vz * stride,
      )
      // A fast reversal can move the next landing far across the body.
      // Reset only for an actual displacement, never a change of heading.
      if (reset || landing || !a.grounded || holding || distance(f.anchor, a) > 2.35) {
        if (!a.grounded) {
          f.goal.x = mix(f.goal.x, a.x, 0.21)
          f.goal.z = mix(f.goal.z, a.z, 0.21)
          f.goal.y = a.y + 0.11
          const hold = g.branch.target?.anchor
          if (hold && g.traverse.hanging) {
            const n = hold.normal
            const climb = g.traverse.mode === 'climb'
            const stroke = climb ? Math.sin(g.ticks * 0.192 + i * Math.PI) : 0
            const spread = (i - 2.5) * 0.12
            const stretch = i < 4 ? 0.47 + 0.075 * stroke : 0.14
            f.goal.set(
              a.x - n.x * stretch - n.z * spread,
              a.y + 0.17 + (i % 3) * 0.135 + 0.125 * stroke,
              a.z - n.z * stretch + n.x * spread,
            )
          }
        } else land(f.goal)
        const t = holding && !reset && !landing ? clamp(0.4 + grow * 0.68) : 1
        f.anchor.lerp(f.goal, t)
        f.bearing += wrap(angle - f.bearing) * t
        f.swing = 1
        continue
      }
      if (f.swing < 1) {
        // Redirect a root while unloaded if a reversal moved its old target
        // beyond reach. Never reposition a planted heel.
        if (distance(f.next, a) > 0.96 && distance(f.next, f.goal) > 0.37) {
          f.next.lerp(f.goal, 0.63)
          land(f.next)
        }
        f.swing = Math.min(1, f.swing + f.rate + 1e-8)
        const t = smooth(0, 1, f.swing)
        f.anchor.lerpVectors(f.from, f.next, t)
        f.bearing = f.startAngle + t * f.turn
        if (f.swing < 1) slots--
        continue
      }
      const err = distance(f.goal, f.anchor)
      const phase = (2 * a.gait + (i % 2) * 0.5 + 0.023 * i) % 1
      // Opposite tripods take turns. Extra reach and a sharp change in
      // direction can bring the next transfer forward. Reserve three
      // points of support even at full speed or while braking.
      const due = phase < 0.21
      const threshold = speed < 0.25 ? 0.12 : 0.56 + run * 0.2 - (due ? 0.16 : 0)
      if (err > threshold || distance(a, f.anchor) > 0.92)
        f.priority = err + 2.4 * distance(a, f.anchor) + (due ? 0.25 : 0)
    }
    while (slots-- > 0) {
      let i = -1
      for (let j = 0; j < this.feet.length; j++) {
        const f = this.feet[j]
        if (f.priority > 0 && (i === -1 || f.priority > this.feet[i].priority)) i = j
      }
      if (i === -1) break
      const f = this.feet[i]
      f.priority = 0
      f.from.copy(f.anchor)
      f.next.copy(f.goal)
      land(f.next)
      if (distance(f.next, f.from) < 0.07) continue
      f.startAngle = f.bearing
      f.turn = wrap(toes[i] - this.yaw - f.bearing)
      f.swing = 0
      f.rate = 1 / swingTicks
      f.lift = 0.112 + 0.018 * speed
    }
  }
  update(g: Adventure, body: T.Vector3, scale: number, _dt: number, steady: boolean, soles?: T.Vector3[]) {
    const a = g.actor,
      reset = this.owner !== a
    this.step(g)
    const grounded = a.grounded,
      holding = grounded && a.grip > 0
    const width = soles ? smooth(0.02, 0.71, a.grip) * (a.id === 'redwood' ? 1.11 : 0.9) : 1
    const timber = logBody(g.log.offset)
    const raised = grounded && a.y - g.contacts.ground(a.x, a.z) > 0.34
    const onLog = raised && gap(a, timber) < radius
    const obstacles = bridgeObstacles(a, bodies(g.land, a, g.log.offset, holding ? 7 : 2.4)).filter(
      (c) => !onLog || c.id !== 'windfall',
    )
    const floor = (p: XZ) => this.support(g, p, raised && !onLog) + (onLog ? trunkTop(p, timber) : 0)
    // Each tip samples its own support. A root spanning mud and a
    // crossing stone dives into the mud but curls against the stone.
    const hard = (p: XZ, top: number) =>
      raised || houseBounds(p, 0.13) || top > (this.visualFloor?.(p.x, p.z) ?? riverbed(p.x, p.z)) + 0.015
    const contact = (p: T.Vector3) => limit(a, p, obstacles)
    for (let i = 0; i < this.feet.length; i++) {
      const foot = this.feet[i],
        angle = foot.bearing
      const grow = growth(i, a.grip)
      const set = smooth(0.64, 1, a.grip)
      const flex = steady ? 0 : Math.sin(grow * Math.PI)
      const planted = grounded && (foot.swing === 1 || foot.swing === 0)
      const heel = foot.anchor.clone()
      if (grounded && !planted)
        heel.y =
          Math.max(heel.y, floor(heel) + 0.034) +
          Math.sin(Math.PI * foot.swing) * (steady ? 0.065 : foot.lift)
      const source = soles?.[Math.cos(toes[i]) > 0 ? 1 : 0]
      const flank = source
        ? radial(source, 0.104 * scale, angle, 0.116 * scale)
        : radial(body, 0.253 * scale, angle + 0.085, 0.305 * scale)
      const arch = radial(
        flank.clone().lerp(heel, 0.41),
        0.061 * grow * Math.sin(i * 2.13 + 0.43),
        angle + Math.PI / 2,
        0,
      )
      arch.y += 0.042 + 0.104 * flex - 0.035 * set
      const shank = radial(
        flank.clone().lerp(heel, 0.72),
        -0.072 * grow * Math.sin(i * 2.13 + 0.43),
        angle + Math.PI / 2,
        0,
      )
      shank.y += 0.125 * flex
      const knee = radial(heel, 0.126, -Math.PI + angle - 0.09, 0.044 + 0.055 * flex)
      const toe = contact(radial(heel, 0.134 + grow * 0.148, angle + 0.064 * Math.sin(i), 0.013))
      const tip = contact(radial(toe, 0.087 + grow * 0.06, angle + 0.29, -0.062))
      if (planted) {
        flank.y = Math.max(flank.y, floor(flank) + 0.086)
        arch.y = Math.max(floor(arch) + 0.065, arch.y)
        const shankY = floor(shank)
        shank.y = mix(Math.max(shank.y, shankY + 0.052), shankY + 0.066, 0.56 * set)
        knee.y = floor(knee) + 0.067 + 0.052 * flex - 0.026 * set
        const heelY = floor(heel),
          toeY = floor(toe),
          tipY = floor(tip)
        heel.y = heelY + 0.034 - (set > 0 && hard(heel, heelY) ? 0.003 : 0.038) * set
        toe.y = toeY + 0.008 + 0.056 * flex + (set > 0 && hard(toe, toeY) ? 0.015 : -0.065) * set
        tip.y = tipY - 0.036 + (set > 0 && hard(tip, tipY) ? 0.048 : -0.072) * set
      }
      this.contacts[i].copy(heel)
      const pad = this.heels[i]
      if (grounded && !raised) {
        const weight = planted ? 1 : 1 - smooth(0, 0.18, Math.abs(heel.y - floor(heel) - 0.034))
        const u = weight * 0.51
        pad.set(heel.x, heel.z, u * (toe.x - shank.x), u * (toe.z - shank.z))
      } else pad.set(0, 0, 0, 0)
      foot.main(
        [
          source ? at(source, 0, 0.178 * scale, 0) : at(body, 0, 0.54 * scale, 0),
          source
            ? radial(source, 0.044 * scale, angle, 0.154 * scale)
            : radial(body, 0.148 * scale, angle, 0.411 * scale),
          flank,
          arch,
          shank,
          knee,
          heel,
          toe,
          tip,
        ],
        width * scale * (1 + 0.08 * set),
      )
      for (let j = 0; j < 2; j++) {
        // Stagger secondary forks along the root instead of repeating a
        // three-pronged end on every foot.
        const skew = Math.sin(i * 7.89 + j * 4.48)
        const dir = angle + (j ? 1 : -1) * (0.55 + 0.27 * skew)
        const start = j
          ? shank.clone().lerp(arch, 0.21 + 0.2 * skew)
          : knee.clone().lerp(shank, 0.45 + 0.4 * skew)
        const line = [start]
        for (let k = 1; k <= 4; k++) {
          const f = k / 4
          const p = contact(
            radial(start, (0.233 + grow * (j ? 0.425 : 0.225) + 0.084 * skew) * f, dir + 0.22 * f * skew, 0),
          )
          if (planted) {
            const base = floor(p)
            const edge = base + 0.035 - 0.093 * smooth(0.42, 1, f) - set * 0.046
            const y = set > 0 && hard(p, base) ? mix(edge, base + 0.011 + 0.024 * (1 - f), set) : edge
            p.y = mix(start.y, y, smooth(0, 0.66, f)) + 0.066 * flex * Math.sin(f * Math.PI)
          } else p.y = start.y - 0.054 * f
          line.push(p)
        }
        foot.sides[j](line, width * scale * (0.74 + grow * 0.32))
      }
    }
    if (soles && width < 0.32) {
      for (const pad of this.heels) pad.set(0, 0, 0, 0)
      if (grounded)
        soles.forEach((p, i) => {
          const weight = 1 - smooth(0.05, 0.26, p.y - a.y)
          this.heels[i].set(p.x, p.z, Math.sin(a.yaw) * 0.2 * weight, -Math.cos(a.yaw) * 0.2 * weight)
        })
    }
    const pressed = holding && a.grip >= 0.7
    this.litter.update(
      g,
      this.contacts,
      steady || raised,
      obstacles,
      pressed && (!this.planted || reset),
      floor,
    )
    this.planted = pressed
  }
}
