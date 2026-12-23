import * as T from 'three'
import { Batch, at, radial, rgb, tint, v, xy } from '../engine/geometry'
import type { Mats } from '../engine/material'
import { Figure } from './figure'
import { sizeAt } from '../game/body'
import type { Hero } from '../game/contracts'
import { traits } from '../game/motion'
import { beat, reachLimit, WIND } from '../game/grapple'
import { LiveWood } from '../engine/liveWood'
import { Roots } from '../engine/roots'
import { LowFork } from './bough'
import { clamp, random, smooth } from '../game/math'
import type { Adventure } from '../game/adventure'
import { groundPoint } from '../world/basin'
import { sites } from '../world/landmarks'

const trunk = rgb(0xc29e75)
const foliage = [rgb(0x84a87b), rgb(0x6d996c), rgb(0x95b45f), rgb(0x92ae51)]

export function wingedSeed(m: Mats, other = false) {
  const b = new Batch(),
    f = new Batch(),
    group = new T.Group()
  b.rock(v(), 0.086, 0.106, 0.069, 9, rgb(0xbf6f30), 10, 6)
  for (let side of [-1, 1]) {
    const a = v(0.012 * side, 0.03, 0),
      tip = v(0.36 * side, 0.34, 0.042)
    const curve = v(0.12 * side, 0.32, -0.035)
    const c = other ? rgb(0xe9d393) : rgb(0xffce69)
    const u = v(0.42 * side, 0.28, -0.014)
    f.face(a, curve, tip, u, c)
    for (let i = 0; i < 4; i++) {
      f.pole(a, curve.clone().lerp(tip, i / 4), 0.005, 0.001, rgb(0xeb8c3c), 3)
    }
    b.pole(v(), u, 0.014, 0.004, rgb(0x914323), 4)
  }
  group.add(b.mesh(m.plain), f.mesh(m.glow))
  return group
}

function bough(
  b: Batch,
  f: Batch,
  cones: Batch,
  from: T.Vector3,
  angle: number,
  length: number,
  upward: number,
  rad: number,
  r: () => number,
  young = false,
) {
  const mid = radial(from, length * 0.55, angle + 0.12, upward * 0.15 - 0.024)
  const tip = radial(from, length, angle, upward)
  b.limb(
    [from, radial(from, length * 0.25, angle, 0.042), mid, tip],
    [rad, rad * 0.73, rad * 0.42, 0.007],
    trunk,
    6,
    r(),
    0.028,
    0.53,
  )
  let outer = tip
  for (let j = 0; j < 8; j++) {
    const u = 0.21 + j * 0.095
    const a = angle + (j % 2 ? 1 : -1) * (0.2 + 0.73 * r())
    const p = u < 0.55 ? from.clone().lerp(mid, u / 0.55) : mid.clone().lerp(tip, (u - 0.55) / 0.45)
    let h = length * (0.25 + 0.32 * (1 - u))
    const end = radial(p, h, a, (0.08 + 0.51 * r()) * h)
    const normal = v(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize()
    const col = tint(foliage[Math.floor(r() * 4)], (young ? 1.29 : 1.03) * (0.85 + 0.31 * r() + 0.11 * u))
    if (j % 2 === 0) b.pole(p, end, 0.016, 0.004, trunk, 4)
    const half = v(-Math.sin(a), r() - 0.5, Math.cos(a))
      .normalize()
      .multiplyScalar(0.44 * h)
    f.card(p, end, half, 6, col, 0.039, normal, 0.64)
    f.card(
      p,
      at(end, 0, 0.034, 0),
      half
        .clone()
        .multiplyScalar(0.72)
        .add(v(0, h * 0.36, 0)),
      5,
      tint(col, 1.11),
      0.038,
      normal,
      0.67,
    )
    if (r() < 0.14) {
      const stem = end.clone().lerp(p, 0.24)
      // A winged seed hangs by a short woody stem under the spray.
      if (j % 2) b.pole(p, stem, 0.008, 0.005, trunk, 4)
      const bud = at(stem, 0.007, -0.041, -0.005)
      b.pole(stem, bud, 0.005, 0.003, trunk, 4)
      cones.rock(bud, 0.019, 0.038, 0.018, 10, rgb(0xab7945), 6, 4)
      cones.rock(at(bud, -0.002, -0.014, 0.002), 0.017, 0.025, 0.017, 16, rgb(0x885734), 5, 3)
    }
    outer = end
  }
  return outer
}

export class Cedar {
  group = new T.Group()
  private figure: Figure
  private simple = false
  get trunk() {
    return this.figure.group
  }
  hand = new T.Group()
  cone: T.Group
  private wood = new LiveWood()
  private skin: T.Mesh
  private shoulder = this.wood.add(
    [0.122, 0.114, 0.101, 0.097, 0.093, 0.088, 0.082, 0.078, 0.073, 0.068, 0.063, 0.057, 0.046],
    trunk,
    10,
  )
  private fingers = [-1, 1, 0].map(() =>
    this.wood.add([0.052, 0.044, 0.038, 0.026, 0.009], rgb(0xb4976b), 6, 1, 0, true),
  )
  // Follow the bent centreline backwards from the grip. A straight
  // tangent misses the wood on short casts and during the recoil.
  private alongBranch(out: T.Vector3, back: number) {
    for (let i = this.knots.length - 1; i > 0; i--) {
      const a = this.knots[i],
        b = this.knots[i - 1]
      const length = a.distanceTo(b)
      if (length > back) return out.lerpVectors(a, b, back / length)
      back -= length
    }
    return out.copy(this.knots[0])
  }
  private knots = Array.from({ length: 13 }, () => v())
  readonly roots: Roots
  private fork: LowFork
  tip = v()
  economize(low: boolean) {
    this.simple = low
  }
  private fit(hero: Hero) {
    if (this.figure.id === hero && this.figure.material.userData.simple === this.simple) return
    this.group.remove(this.figure.group)
    this.figure.dispose()
    this.figure = new Figure(hero, !this.simple, this.m.bark)
    this.figure.material.userData.simple = this.simple
    this.skin.material = this.figure.material
    this.group.add(this.figure.group)
  }
  constructor(
    private m: Mats,
    private visualFloor?: (x: number, z: number) => number,
  ) {
    this.figure = new Figure('cedar', true, m.bark)
    this.figure.material.userData.simple = false
    this.cone = wingedSeed(m)
    this.roots = new Roots(this.wood, m.plain, visualFloor)
    this.fork = new LowFork(m)
    this.skin = this.wood.make(this.figure.material)
    this.group.add(this.trunk, this.skin, this.hand, this.cone, this.roots.litter.mesh, this.fork.group)
    const twig = new Batch(),
      spray = new Batch(),
      buds = new Batch()
    const rand = random(71351)
    for (let i = 0; i < 3; i++)
      bough(
        twig,
        spray,
        buds,
        v(),
        -1.78 + (i - 1) * 0.91,
        0.27 + 0.13 * rand(),
        0.11 + 0.18 * rand(),
        0.024,
        rand,
        true,
      )
    this.hand.add(twig.mesh(m.bark), spray.mesh(m.leaf), buds.mesh(m.plain))
  }
  update(game: Adventure, seconds: number, dt: number, first: boolean, still = false) {
    const a = game.actor,
      h = traits(a.growth),
      s = sizeAt(a.growth)
    const move = still ? 0 : 1,
      yaw = first ? game.view.yaw : a.yaw
    const branch = game.branch,
      windup = branch.windup * move,
      load = branch.tension
    const pullingFork = branch.shapeId !== undefined && branch.shapeId !== WIND
    // Complete the current hand’s recoil before replacing its skeleton.
    if (this.figure.id !== a.id || (!branch.busy && !a.extension && !a.throwTime)) this.fit(a.id)
    const bed = game.contacts.ground(a.x, a.z)
    const support = (x: number, z: number) => {
      const solid = game.contacts.support(x, z, a.y)
      if (a.y > bed + 0.28 && solid < a.y - 0.24) return a.y
      return Math.max(solid, this.visualFloor?.(x, z) ?? solid)
    }
    this.figure.pose(seconds, dt, still, game, support)
    // The eye pass hides the body only. Keep reflections and shadows.
    this.trunk.traverse((node) => {
      if (first) node.layers.disable(0)
      else node.layers.enable(0)
    })
    const front = v(Math.sin(yaw), 0, -Math.cos(yaw))
    const right = v(Math.cos(yaw), 0, Math.sin(yaw))
    const body = v(a.x, a.y, a.z)
    this.roots.update(game, body, s, dt, still, this.figure.soles)
    this.fork.update(game, still)
    const f = a.extension
    const base = this.figure.hand.clone()
    if (first)
      base.copy(body).addScaledVector(front, 0.46).addScaledVector(right, 0.38).y +=
        (a.id === 'cedar' ? 1.37 : 1.66) * s - 0.1 * a.grip
    const idle = base.clone().addScaledVector(front, 0.041)
    const desired = base
      .clone()
      .addScaledVector(front, h.length + 0.14)
      .addScaledVector(right, 0.37)
    desired.y += 0.28 + Math.sin(game.view.pitch) * 1.49
    if (game.gesture) {
      const { goal: g } = game.gesture
      const y = g.id === 'take' ? 1.31 : g.id === 'brace' ? 0.61 : g.id === 'sow' ? 0.17 : 0.27
      desired.copy(xy(groundPoint(g.pos, y)))
    } else if (branch.end) {
      desired.set(branch.end.x, branch.end.y, branch.end.z)
      const b = branch.target?.bough
      if (still && b) desired.set(b.rest.x, b.rest.y, b.rest.z).addScaledVector(xy(b.delta), clamp(b.load))
    }
    const t = branch.busy ? f : smooth(0, 1, f)
    this.tip.lerpVectors(idle, desired, t)
    // Keep the sweeping wrist on the near side of obstacles as the cast arcs
    // outward or is cancelled. The lever closes *around* the contact point.
    if (!game.gesture && !branch.target?.anchor && (!branch.target || t < 1)) {
      const limit = reachLimit(game, this.tip, branch.shapeId === WIND)
      if (limit < 1) this.tip.lerp(base, 1 - limit)
    }
    // Keep an unextended branch inside the palm, including mid-flip.
    const branchWidth = s * (a.id === 'redwood' ? 1.12 : 0.85) * smooth(0, 0.26, t)
    const stretch = base.distanceTo(this.tip)
    const caught = branch.easing * smooth(beat.contact - 2, beat.load, branch.age)
    const bounce =
      move * (branch.caught ? Math.sin(Math.PI * smooth(beat.contact, beat.load + 3, branch.age)) : 0)
    const arch =
      !first && branch.target?.anchor && !branch.target.anchor.h.stone
        ? 0.32 * smooth(0.83, 3.8, stretch) * t
        : 0
    const sag = clamp(stretch * 0.084, 0, 0.35) * t * (1 - 0.78 * load) * (still ? 0.55 : 1)
    const room = !first && pullingFork && reachLimit(game, this.tip, false, 0.49) === 1
    const side = desired.clone().sub(base).dot(right) / Math.max(0.01, base.distanceTo(desired))
    const closeGrip = !!branch.target?.anchor && first ? (1 - smooth(0.65, 1.68, stretch)) * t : 0
    const bend =
      0.21 * closeGrip +
      0.11 +
      0.19 * windup +
      0.17 * Math.sin(t * Math.PI) +
      (room ? 0.25 * t : 0) -
      (first && pullingFork ? 0.26 * t * smooth(0.05, 0.24, side) : 0)
    for (let i = 0; i < this.knots.length; i++) {
      const u = i / (this.knots.length - 1),
        mid = Math.sin(u * Math.PI)
      const joint = this.knots[i].lerpVectors(base, this.tip, u)
      joint.addScaledVector(
        right,
        (first ? 1 : this.figure.castingSide) * mid * (bend + 0.044 * Math.sin(7 * u) - 0.067 * bounce),
      )
      joint.y += mid * (0.1 + 0.078 * Math.sin(6.9 * u + 0.27) + arch - sag + 0.097 * bounce + 0.16 * windup)
      if (t > 0 && !game.gesture && i > 0 && i < this.knots.length - 1)
        joint.y = Math.max(joint.y, game.contacts.ground(joint.x, joint.z) + 0.099)
    }
    this.shoulder(this.knots, branchWidth * (1 - 0.18 * closeGrip))
    const tangent = v().subVectors(this.tip, this.knots[10]).normalize()
    const lateral = v()
      .crossVectors(tangent, v(0, 1, 0))
      .normalize()
    // Open the opposing twigs just before contact. Rotate the fork
    // around its own axis, then curl the ends behind the captured limb.
    // The lower finger acts as a short counterbrace.
    const closing = move * Number(pullingFork) * (0.22 * caught - 0.27 * Math.sin(Math.PI * t))
    lateral.applyAxisAngle(tangent, closing)
    const normal = v().crossVectors(lateral, tangent).normalize()
    // A log is much thicker than a stick. Seat the three existing twigs
    // around its moving cross-section, with two above and one opposing.
    // Blend out at end-on angles where that section appears edge-on.
    const member = branch.target?.anchor?.h
    let wrap
    if (member && !member.stone && t > 0.72) {
      const bodies = game.contacts.bodies
      const axis = v().subVectors(bodies.point(member, 1), bodies.point(member, 0)).normalize()
      const near = v().subVectors(base, this.tip).projectOnPlane(axis)
      const scale = smooth(0.12, 0.58, near.length()) * smooth(0.72, 1, t)
      const over = v().crossVectors(axis, near.normalize())
      const facing = over.dot(normal)
      if (facing < 0) {
        over.negate()
        axis.negate()
      }
      const weight = scale * smooth(0.12, 0.42, Math.abs(facing))
      if (weight) wrap = { axis, near, over, weight, r: Math.min(0.43, member.r) + 0.028 }
    }
    // Bring the fingers down to twig scale on a close, first-person grip.
    // Their point of contact stays fixed even on a steep climb.
    const curl = 1 - 0.47 * closeGrip
    for (let i = 0; i < 3; i++) {
      const side = i === 2 ? 0 : i ? 1 : -1
      const along = (dist: number, span: number, up: number) =>
        this.tip
          .clone()
          .addScaledVector(tangent, dist < 0 ? dist : dist * curl)
          .addScaledVector(lateral, side * span * curl)
          .addScaledVector(normal, (i === 2 ? -span : up) * curl)
      const grasp = pullingFork ? t : 0
      const width = 0.084 + 0.068 * t + 0.061 * grasp * (1 - 0.23 * caught)
      const length = 0.092 + 0.114 * t + 0.032 * grasp
      const points = [
        this.alongBranch(v(), 0.14),
        along(-0.067, width * 0.57, 0.038),
        along(0.045, width, 0.062 + grasp * 0.047),
        along(length * 0.76, width * (1.25 - 0.45 * caught), 0.049 + 0.039 * grasp),
        along(
          length - (0.077 + 0.108 * grasp) * caught,
          width * (1.43 - 1.32 * caught),
          0.013 - 0.057 * caught,
        ),
      ]
      if (wrap) {
        const { axis, near, over, weight, r } = wrap
        const arc = (i === 2 ? -1 : 1) * (1.48 + 1.01 * caught)
        const surface = v()
        // Keep the palm on the wrist when the distal twigs grip the log.
        for (let j = 1; j < points.length; j++) {
          const u = j / (points.length - 1)
          const angle = u * arc
          const spread = side * Math.min(0.16, 0.6 * r) * smooth(0, 0.72, u)
          surface
            .copy(this.tip)
            .addScaledVector(near, r * Math.cos(angle))
            .addScaledVector(over, r * Math.sin(angle))
            .addScaledVector(axis, spread)
          points[j].lerp(surface, weight)
        }
      }
      this.fingers[i](points, branchWidth * (1 - 0.32 * closeGrip))
    }
    this.wood.changed()
    // Carry a spray of needles back along the flexing limb as it grows.
    // This keeps the fork visible and keeps a cedar silhouette in first person.
    this.alongBranch(this.hand.position, 0.12 + 0.68 * t * this.tip.distanceTo(this.knots[7]))
    this.hand.scale.setScalar((1 - 0.05 * t - 0.63 * closeGrip) * branchWidth * smooth(0.21, 0.63, stretch))
    this.hand.quaternion.setFromUnitVectors(v(0, 0, -1), tangent)
    this.hand.rotateZ(0.075 * Math.sin(seconds * 4) * move + 0.39 * caught + 0.23 * windup)
    const planting = game.gesture?.goal.id === 'sow'
    this.cone.visible = game.story.seed === 'held' || !!planting
    this.cone.position
      .set(-0.26, 0.35, 0.157)
      .multiply(this.trunk.scale)
      .applyQuaternion(this.trunk.quaternion)
      .add(this.trunk.position)
    if (first) {
      this.cone.position.copy(body).addScaledVector(right, -0.36).addScaledVector(front, 0.8)
      this.cone.position.y += h.eyes - 0.32
    }
    if (game.gesture?.goal.id === 'take' || planting) {
      const h = planting ? sites.sow : sites.take
      const phase = smooth(0.2, 0.91, 1.31 - game.gesture!.left)
      this.cone.position.lerp(xy(groundPoint(h, planting ? 0.18 : 1.31)), planting ? phase : 1 - phase)
      this.cone.position.y += Math.sin(phase * Math.PI) * 0.39
      if (planting && phase === 1) this.cone.visible = false
    }
    this.cone.rotation.y = -yaw - 0.22
    this.cone.rotation.z = 0.22 + 0.13 * Math.sin(seconds * 1.42)
    this.cone.scale.setScalar(first ? 0.49 : 0.82)
  }
}
