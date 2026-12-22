import * as T from 'three'
import { Batch, at, radial, rgb, tint, v, xy } from '../engine/geometry'
import type { Mats } from '../engine/material'
import { crownTuck } from '../game/bridge'
import { traits } from '../game/motion'
import { beat, reachLimit, WIND } from '../game/grapple'
import { LiveWood } from '../engine/liveWood'
import { Roots } from '../engine/roots'
import { LowFork } from './bough'
import { clamp, random, smooth, TAU } from '../game/math'
import type { Adventure } from '../game/adventure'
import { groundPoint } from '../world/basin'
import { sites } from '../world/landmarks'

const trunk = rgb(0xc29e75)
const foliage = [rgb(0x84a87b), rgb(0x6d996c), rgb(0x95b45f), rgb(0x92ae51)]
const honey = rgb(0xf79d3d)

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

function crown(m: Mats) {
  const shell = new T.Group(),
    bones = new Batch(),
    leaves = new Batch(),
    cones = new Batch(),
    veins = new Batch()
  const r = random(55204)
  const profile = [0.03, 0.16, 0.39, 0.52, 0.8, 1, 1.17, 1.33, 1.57, 1.82, 2, 2.3, 2.53, 2.74, 2.93, 3.05]
  const radii = [
    0.12, 0.247, 0.275, 0.241, 0.206, 0.174, 0.163, 0.159, 0.129, 0.117, 0.104, 0.084, 0.063, 0.047, 0.029,
    0.011,
  ]
  const axis = (h: number) => v(0.064 * Math.sin(h * 3) - 0.033, h, 0.071 * Math.cos(h * 2.69))
  bones.limb(profile.map(axis), radii, trunk, 19, 238, 0, 0.77)
  // Twisting buttresses join the tapping roots to an uneven bole.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU
    const knots = profile
      .slice(1, 8 + (i % 4))
      .map((y, j) => radial(axis(y), radii[j + 1] * 0.91, a + 0.51 * y + 0.07 * Math.sin(j), 0))
    knots[0].y += 0.09
    bones.limb(
      knots,
      knots.map((_, j) => 0.061 * Math.pow(1 - j / knots.length, 1.25)),
      tint(trunk, 0.76 + r() * 0.37),
      6,
      r(),
      0,
      0.6,
    )
  }
  // Resin follows the cambium and widens around a small exposed knot.
  for (let i = 0; i < 3; i++) {
    const phi = 1.32 + i * 2.094
    const line = profile
      .slice(2, 11)
      .map((h, j) =>
        radial(
          axis(h),
          radii[j + 2] + 0.008,
          phi + 0.34 * Math.sin(h * 5 + phi) + 0.11 * Math.sin(j * 1.3),
          0,
        ),
      )
    veins.limb(line, [0.002, 0.006, 0.006, 0.013, 0.011, 0.006, 0.009, 0.006, 0.001], honey, 5, i)
  }
  const knot = radial(axis(1.075), 0.181, 1.58, 0)
  veins.rock(knot, 0.038, 0.077, 0.026, 5, honey, 8, 4)
  for (let j = 0; j < 2; j++) {
    const arc: T.Vector3[] = []
    for (let i = 0; i <= 19; i++) {
      const a = (i * TAU) / 19
      arc.push(at(knot, Math.cos(a) * (0.066 + j * 0.025), Math.sin(a) * (0.127 + j * 0.03), -0.012))
    }
    bones.limb(
      arc,
      arc.map((_, i) => 0.015 + 0.002 * Math.sin(i)),
      tint(trunk, 1.26),
      5,
    )
  }
  // Slight resin glow, separate from the brighter light on a goal.
  for (let i = 1; i < veins.aux.length; i += 4) veins.aux[i] = 1
  // Flecks of pale lichen settle in protected bark fissures at Cedar's feet.
  const fleck = random(893)
  for (let i = 0; i < 24; i++) {
    const t = 2 + Math.floor(fleck() * 6)
    const a = fleck() * TAU
    const base = radial(axis(profile[t]), radii[t] * 1.022, a, 0)
    for (let j = 0; j < 4; j++) {
      const radius = 0.007 + fleck() * 0.023
      const p = at(base, 0.04 * fleck() - 0.02, 0.08 * fleck() - 0.04, 0.04 * fleck() - 0.02)
      cones.rock(
        p,
        radius,
        radius * 0.88,
        radius * 0.59,
        i,
        rgb([0xa3a166, 0x858443, 0xb9b998, 0x7a8042][j]),
        5,
        3,
      )
    }
  }
  // Spread the lower sprays, leaving a clear view of the trunk from behind.
  const low = [
    [1.23, 3.36, 0.95, 0.18, 0.079],
    [1.41, 0.26, 0.62, 0.27, 0.068],
    [1.48, 4.36, 0.62, 0.37, 0.067],
  ]
  for (let [h, a, l, u, w] of low) bough(bones, leaves, cones, axis(h), a, l, u, w, r)
  for (let i = 0; i < 30; i++) {
    const q = i / 30,
      h = 1.82 + q * 1.15,
      a = i * 2.399 + 0.4 * r()
    const len = (0.957 - 0.67 * q) * (0.71 + 0.42 * r()) * (i % 4 === 0 ? 0.57 : 1)
    bough(bones, leaves, cones, axis(h), a, len, 0.026 + 0.23 * r(), 0.018 + 0.038 * (1 - q), r, q > 0.7)
  }
  for (let i = 0; i < 7; i++) {
    let a = (i * TAU) / 7
    leaves.card(
      axis(2.72),
      radial(axis(3.13), 0.089, a, r() * 0.084),
      v(Math.cos(a) * 0.089, 0, Math.sin(a) * 0.089),
      6,
      rgb(0xadbc64),
      0.076,
    )
  }
  const specks = cones.mesh(m.plain)
  specks.name = 'Lichen and cones'
  shell.add(bones.mesh(m.bark), leaves.mesh(m.leaf), specks, veins.mesh(m.glow))
  return shell
}

export class Cedar {
  group = new T.Group()
  trunk: T.Group
  hand = new T.Group()
  cone: T.Group
  private wood = new LiveWood()
  private shoulder = this.wood.add(
    [0.122, 0.114, 0.101, 0.093, 0.085, 0.077, 0.068, 0.061, 0.055, 0.048, 0.04, 0.033, 0.031],
    trunk,
    10,
  )
  private fingers = [-1, 1, 0].map(() =>
    this.wood.add([0.04, 0.032, 0.026, 0.019, 0.007], rgb(0xb4976b), 6, 1, 0, true),
  )
  private knots = Array.from({ length: 13 }, () => v())
  readonly roots: Roots
  private fork: LowFork
  tip = v()
  economize(low: boolean) {
    // Tiny cone scales and flecks contribute thousands of triangles for
    // subpixel details. Keep the silhouette, live limbs and resin at all tiers.
    const specks = this.trunk.getObjectByName('Lichen and cones')
    if (specks) specks.visible = !low
  }
  constructor(m: Mats, visualFloor?: (x: number, z: number) => number) {
    this.trunk = crown(m)
    this.cone = wingedSeed(m)
    this.roots = new Roots(this.wood, m.plain, visualFloor)
    this.fork = new LowFork(m)
    this.group.add(
      this.trunk,
      this.wood.make(m.bark),
      this.hand,
      this.cone,
      this.roots.litter.mesh,
      this.fork.group,
    )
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
      s = h.height / 3.1
    const speed = Math.hypot(a.vx, a.vz),
      stride = clamp(speed / 1.8)
    const move = still ? 0 : 1,
      yaw = first ? game.view.yaw : a.yaw
    const branch = game.branch,
      windup = branch.windup * move,
      load = branch.tension,
      recoil = branch.rebound * move
    const run = clamp((speed - h.speed) / 2.3)
    // Catch the body's weight on the supporting roots, then uncoil.
    // The contact stays on the ground and the camera stays level.
    const compression = move * smooth(0.24, 1, a.impact)
    const spring = move * Math.sin(Math.PI * clamp(a.impact / 0.46))
    const bank =
      a.grounded && !a.grip && !branch.busy
        ? clamp((a.vx * Math.cos(a.yaw) + a.vz * Math.sin(a.yaw)) / (h.speed * 2), -1, 1)
        : 0
    const pullingFork = branch.shapeId !== undefined && branch.shapeId !== WIND
    const climbing = game.traverse.mode === 'climb'
    const counter = move * a.extension * (game.traverse.hanging ? 0.037 : pullingFork ? 0.158 : 0.051)
    const bob =
      (0.013 * Math.sin(seconds * 2.03) + (0.037 + 0.018 * run) * stride * Math.sin(a.gait * 2 * TAU)) *
      move *
      (1 - a.grip)
    const down =
      0.125 * smooth(0, 1, a.grip) +
      0.081 * a.impact +
      0.058 * compression -
      0.028 * spring +
      move * (0.028 * Math.sin(Math.PI * a.grip) + 0.032 * load)
    const body = v(a.x, a.y + bob - down, a.z)
    // Preserve Cedar in the creek and sun cameras even when the main
    // lens is inside the trunk.
    this.trunk.traverse((node) => {
      if (first) node.layers.disable(0)
      else node.layers.enable(0)
    })
    this.trunk.position.copy(body)
    const tuck = crownTuck(a, s)
    this.trunk.scale.set(
      s * (1 - 0.52 * tuck),
      s * (1 - tuck) * (1 - 0.029 * compression),
      s * (1 - 0.52 * tuck),
    )
    this.trunk.rotation.order = 'YXZ'
    this.trunk.rotation.y = -a.yaw
    this.trunk.rotation.x =
      -0.17 * tuck +
      (game.traverse.hanging ? -0.083 : 0) +
      (game.traverse.mantling ? -0.12 : 0) -
      0.056 * stride -
      0.104 * run -
      0.045 * compression +
      0.084 * load -
      0.073 * a.strain +
      0.053 * windup -
      0.026 * recoil +
      move * 0.016 * Math.sin(seconds * 1.5) * (1 - a.grip)
    this.trunk.rotation.z =
      move * (Math.cos(a.gait * TAU) * stride * 0.042 + Math.sin(seconds * 0.92) * 0.016) * (1 - a.grip) -
      0.05 * windup -
      0.078 * bank * move +
      (climbing ? 0.051 * move * Math.sin(game.ticks * 0.192) : 0) +
      counter
    const front = v(Math.sin(yaw), 0, -Math.cos(yaw))
    const right = v(Math.cos(yaw), 0, Math.sin(yaw))

    this.roots.update(game, body, s, dt, still)
    this.fork.update(game, still)
    const f = a.extension
    const base = at(body, 0, h.height * 0.413, 0).addScaledVector(right, -0.94 * counter)
    const idle = base
      .clone()
      .addScaledVector(right, (0.982 - 0.21 * windup + 0.058 * recoil) * s)
      .addScaledVector(
        front,
        0.621 + 0.09 * move * stride * Math.sin(TAU * a.gait) - 0.46 * windup + 0.096 * recoil - run * 0.26,
      )
    idle.y +=
      0.13 +
      move * (0.043 * Math.cos(seconds * 1.81) + 0.033 * stride * Math.cos(TAU * a.gait + 0.4)) +
      0.16 * windup -
      0.081 * recoil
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
    const stretch = base.distanceTo(this.tip)
    const caught = branch.easing * smooth(beat.contact - 2, beat.load, branch.age)
    const bounce =
      move * (branch.caught ? Math.sin(Math.PI * smooth(beat.contact, beat.load + 3, branch.age)) : 0)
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
      joint.addScaledVector(right, mid * (bend + 0.044 * Math.sin(7 * u) - 0.067 * bounce))
      joint.y += mid * (0.1 + 0.078 * Math.sin(6.9 * u + 0.27) - sag + 0.097 * bounce + 0.16 * windup)
      if (t > 0 && !game.gesture && i > 0 && i < this.knots.length - 1)
        joint.y = Math.max(joint.y, game.contacts.ground(joint.x, joint.z) + 0.099)
    }
    this.shoulder(this.knots, s * (1 - 0.18 * closeGrip))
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
    const member = branch.direct && branch.target?.anchor?.h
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
        along(-0.14, 0, 0),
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
        for (let j = 0; j < points.length; j++) {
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
      this.fingers[i](points, s * (1 - 0.32 * closeGrip))
    }
    this.wood.changed()
    // Carry a spray of needles back along the flexing limb as it grows.
    // This keeps the fork visible and keeps a cedar silhouette in first person.
    this.hand.position.lerpVectors(this.tip, this.knots[7], 0.68 * t).addScaledVector(tangent, -0.12)
    this.hand.scale.setScalar((1 - 0.05 * t - 0.63 * closeGrip) * s * smooth(0.21, 0.63, stretch))
    this.hand.quaternion.setFromUnitVectors(v(0, 0, -1), tangent)
    this.hand.rotateZ(0.075 * Math.sin(seconds * 4) * move + 0.39 * caught + 0.23 * windup)
    const planting = game.gesture?.goal.id === 'sow'
    this.cone.visible = game.story.seed === 'held' || !!planting
    this.cone.position
      .copy(base)
      .addScaledVector(right, -0.54)
      .addScaledVector(front, first ? 0.79 : -0.07)
    this.cone.position.y += first ? 0.155 : 0.21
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
