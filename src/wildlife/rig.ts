import * as T from 'three'
import { TAU, clamp, mix, smooth } from '../game/math'
import { anatomy, limb, joint as B, mount, side, type Visitor, type Vector, type Anatomy } from './species'
import { stride, weight } from './gait'

const V = T.Vector3,
  M = T.Matrix4,
  Q = T.Quaternion
const rot = (p: T.Vector3, yaw = 0, pitch = 0, roll = 0) =>
  new M().makeRotationFromEuler(new T.Euler(roll, -yaw, pitch, 'YZX')).setPosition(p)
const at = (v: Vector, m: T.Matrix4) => new V(...v).applyMatrix4(m)
const around = (target: T.Vector3, local: T.Vector3, rotation: T.Matrix4) => {
  const t = target.clone().sub(local.clone().applyMatrix4(rotation))
  return rotation.setPosition(t)
}
const hinge = (pivot: Vector, m: T.Matrix4, bend: T.Matrix4) =>
  m.clone().multiply(around(new V(...pivot), new V(...pivot), bend))
type Height = (x: number, z: number) => number
// Align the old limb with the new endpoints. A longitudinal scale along
// the bind axis absorbs tiny solver errors without changing its girth.
function segment(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3) {
  const rest = b.clone().sub(a),
    aim = d.clone().sub(c)
  const mul = aim.length() / rest.length() - 1
  const u = rest.normalize(),
    r = new M().makeRotationFromQuaternion(new Q().setFromUnitVectors(u, aim.normalize()))
  const x = u.x,
    y = u.y,
    z = u.z
  r.multiply(
    new M().set(
      1 + mul * x * x,
      mul * x * y,
      mul * x * z,
      0,
      mul * y * x,
      1 + mul * y * y,
      mul * y * z,
      0,
      mul * z * x,
      mul * z * y,
      1 + mul * z * z,
      0,
      0,
      0,
      0,
      1,
    ),
  )
  return around(c, a, r)
}
interface Contact {
  fixed: boolean
  x: number
  z: number
  t: number
  target: T.Vector3
  ground: number
  support: boolean
}
export class Skeleton {
  readonly matrices = Array.from({ length: B.count }, () => new M())
  readonly feet: Contact[] = Array.from({ length: 4 }, () => ({
    fixed: false,
    x: 0,
    z: 0,
    t: 0,
    target: new V(),
    ground: 0,
    support: false,
  }))
  readonly centre = new V()
  private sin = 0
  private cos = 1
  private delta = 0
  private last = -1
  private age = 0
  private headPitch = 0
  private neckPitch = 0
  constructor(readonly floor: Height) {}
  private height(x: number, z: number) {
    return (
      this.floor(this.centre.x + this.sin * x + this.cos * z, this.centre.z - this.cos * x + this.sin * z) -
      this.centre.y
    )
  }
  private place(x: number, z: number) {
    return { x: this.centre.x + this.sin * x + this.cos * z, z: this.centre.z - this.cos * x + this.sin * z }
  }
  // Sample the real bank at each toe. Body pitch follows the longer
  // wheelbase, while roll and each lower joint follow much smaller relief.
  pose(a: Visitor, groundY = a.y) {
    const body = this.matrices[B.body],
      m = anatomy[a.kind]
    this.centre.set(a.x, groundY, a.z)
    this.sin = Math.sin(a.yaw)
    this.cos = Math.cos(a.yaw)
    const cold = this.last !== a.mark || this.age > a.age || a.age - this.age > 0.46
    this.delta = cold ? 1 : Math.min(0.3, a.age - this.age)
    this.age = a.age
    this.last = a.mark
    if (cold) for (const x of this.feet) x.fixed = false
    const phase = TAU * a.phase,
      cycle = Math.sin(phase)
    const bear = a.kind === 'bear',
      rabbit = a.kind === 'rabbit'
    const h = m.shoulders,
      base = h * 0.71
    const along = m.front.chain[0][0] * 1.12,
      left = m.front.sides[0] * 1.17
    const ground = [
      this.height(along, -left),
      this.height(along, left),
      this.height(-along, -left),
      this.height(-along, left),
    ]
    const grade = clamp(
      Math.atan((ground[0] + ground[1] - ground[2] - ground[3]) / (4 * along)),
      -0.475,
      0.475,
    )
    const roll = clamp(Math.atan((ground[0] + ground[2] - ground[1] - ground[3]) / (4 * left)), -0.38, 0.38)
    const elevation = clamp(ground.reduce((s, v) => s + v, 0) * 0.25, -h * 0.22, h * 0.13)
    const flight = weight(a),
      breathing = (1 - a.still) * Math.sin(a.age * (bear ? 2.1 : rabbit ? 5.36 : 3.61) + a.seed)
    const sway = a.motion * cycle * (1 - 0.77 * a.gallop)
    const spine =
      grade +
      flight.pitch -
      0.047 * a.graze -
      0.06 * a.crouch +
      (rabbit ? 0.16 : 0.022) * a.alert * (1 - a.motion)
    const down =
      h *
      (0.042 * a.graze +
        (bear ? 0.077 : rabbit ? 0.147 : 0.1) * a.crouch * (1 - a.gallop * 0.75) +
        0.014 * a.motion +
        0.26 * (grade ** 2 + roll ** 2))
    const breath = h * breathing * 0.0041
    const lift = elevation + flight.lift - down + breath
    const offset = new V(
      -h * 0.011 * a.motion * Math.cos(phase * 2),
      base + lift,
      h * (bear ? 0.053 : 0.029) * sway,
    )
    const rotation = rot(
      new V(),
      -0.02 * sway,
      spine,
      roll + (bear ? 0.066 : 0.033) * sway - clamp(a.turn * a.speed * 0.023, -0.14, 0.14),
    )
    rotation.scale(
      new V(1 + 0.013 * a.gallop * Math.cos(phase), 1 + 0.005 * breathing, 1 + 0.0151 * breathing),
    )
    body.copy(around(offset, new V(0, base, 0), rotation))
    for (let k = 0; k < 4; k++) this.limb(a, m, k, flight.lift, grade)
    this.head(a, m, grade, phase)
    this.brush(a, m, spine)
  }
  private limb(a: Visitor, m: Anatomy, k: number, bob: number, grade: number) {
    const h = m.shoulders,
      hind = k > 1,
      s = side(k)
    const rabbit = a.kind === 'rabbit',
      bear = a.kind === 'bear',
      fox = a.kind === 'fox'
    const leg = limb(m, k),
      j = B.leg + 4 * k
    const [A, E, H, D] = [0, 1, 2, 3].map((i) => new V(...mount(leg, k, i)))
    const f = this.feet[k]
    const beat = stride(a, k)
    let x = D.x + beat.ext,
      z = D.z
    const turn = clamp(a.turn, -2, 2)
    x += turn * z * 0.114 * a.motion
    z += turn * x * 0.11 * a.motion
    // During support retain a world-space anchor across yaw and root
    // translations. The swing next brings that foot under its shoulder.
    const localX = this.sin * (f.x - a.x) - this.cos * (f.z - a.z)
    const localZ = this.cos * (f.x - a.x) + this.sin * (f.z - a.z)
    const support = beat.step || a.motion < 0.03
    if (
      support &&
      f.fixed &&
      beat.t >= f.t - 0.001 &&
      Math.hypot(localX - x, localZ - z) < h * (rabbit ? 0.245 : 0.156)
    ) {
      x = localX
      z = localZ
    } else {
      const pt = this.place(x, z)
      f.x = pt.x
      f.z = pt.z
    }
    f.t = beat.t
    f.fixed = support
    f.support = support
    const front = leg.toe
    const heel = this.height(x - 0.12 * front, z)
    const toe = this.height(x + 0.84 * front, z)
    const angle = clamp(Math.atan((toe - heel) / (0.96 * front)), -0.58, 0.58)
    const lift = support ? 0 : Math.max(beat.lift, bob * 0.95 + 0.68 * beat.lift)
    const ground = this.height(x, z)
    const pl = clamp(Math.max(ground, mix(heel, toe, 0.125)) + 0.0009, ground, ground + 0.02)
    const pitch =
      angle -
      (hind && rabbit ? 0.356 : hind ? 0.83 : 0.61) *
        Math.sin(beat.swing * Math.PI) *
        (0.87 + 0.34 * Math.cos(Math.PI * beat.swing)) *
        a.motion
    const paw = rot(new V(), 0, pitch)
    const contact = new V(x, pl + lift, z)
    const foot = new V(0, D.y, 0).applyMatrix4(paw).add(contact)
    // A rotating toe never goes below a rising bank while the heel lifts.
    const drop = foot.y + Math.sin(pitch) * front * 0.79 - Math.cos(pitch) * D.y
    if (drop < toe - 0.006 && lift > 0) foot.y += toe - drop - 0.006
    f.target.copy(contact)
    f.ground = pl
    this.matrices[j + 3].copy(around(foot, D, paw))
    const hip = A.clone().applyMatrix4(this.matrices[B.body])
    hip.x += beat.ext * (hind ? 0.118 : 0.18)
    hip.y += beat.lift * (bear ? 0.233 : 0.081)
    const l1 = A.distanceTo(E),
      l2 = E.distanceTo(H),
      l3 = D.distanceTo(H)
    // A scapula glides over the rib cage during a long reach. Distribute
    // the small correction at the skin attachment instead of stretching
    // a shin when one of the planted feet is down a bank.
    const reach = hip.distanceTo(foot)
    const spare = Math.max(0, reach - (l1 + l2 + l3 - 0.0006))
    if (spare > 0) hip.lerp(foot, Math.min(spare, 0.134 * h) / reach)
    const toHip = hip.clone().sub(foot)
    const total = toHip.length()
    const pose = toHip.normalize()
    const pronate = hind ? -1 : 1
    const restAngle = Math.atan2(H.y - D.y, H.x - D.x)
    const fold = Math.sin(Math.PI * beat.swing) * a.motion
    let angleLower = restAngle + grade - (hind ? -0.492 : 0.26) * fold
    if (fox && hind) angleLower -= 0.355 * fold * a.gallop
    if (!hind) angleLower += fox ? -0.018 : 0.012
    if (rabbit && hind) angleLower = Math.PI - 0.172 - 0.166 * fold + grade
    const arc = Math.acos(
      clamp((total * total + l3 * l3 - (l1 + l2 - 0.001) ** 2) / (2 * Math.max(0.00001, total * l3)), -1, 1),
    )
    const lower = new V(Math.cos(angleLower), Math.sin(angleLower), 0)
    const cone = Math.acos(clamp(pose.dot(lower), -1, 1))
    if (cone > arc) {
      const offset = lower.clone().addScaledVector(pose, -pose.dot(lower)).normalize()
      lower.copy(pose).multiplyScalar(Math.cos(arc)).addScaledVector(offset, Math.sin(arc))
    }
    const hock = lower.multiplyScalar(l3).add(foot)
    const span = hock.clone().sub(hip)
    const len = Math.max(0.0001, span.length())
    const axis = span.normalize()
    const midpoint = clamp((l1 * l1 - l2 * l2 + len * len) / (2 * len), 0, len)
    const normal = new V(axis.y, -axis.x, 0).normalize().multiplyScalar(pronate)
    const elbow = hip
      .clone()
      .addScaledVector(axis, midpoint)
      .addScaledVector(normal, Math.sqrt(Math.max(0, l1 * l1 - midpoint * midpoint)))
    elbow.z += s * fold * h * 0.031
    this.matrices[j].copy(segment(A, E, hip, elbow))
    this.matrices[j + 1].copy(segment(E, H, elbow, hock))
    this.matrices[j + 2].copy(segment(H, D, hock, foot))
  }
  private head(a: Visitor, m: Anatomy, grade: number, phase: number) {
    const deer = a.kind === 'deer',
      fox = a.kind === 'fox',
      bear = a.kind === 'bear',
      rabbit = a.kind === 'rabbit'
    const [body, neck, head] = this.matrices
    const time = a.age,
      quiet = 1 - a.still
    const sway = Math.sin(time * 1.49 + a.seed)
    const degree = a.graze
    const nibble =
      (0.5 + 0.5 * Math.sin(time * (rabbit ? 16.3 : fox ? 9.17 : 5.07) + a.seed)) * degree * quiet
    const root = at(m.neck, body)
    const yawn = a.motion * Math.sin(phase * 2 + 0.25)
    const turn = a.gaze * 0.61
    const reach = degree * quiet
    const high =
      m.tilt + 0.263 * a.alert - 0.18 * a.crouch + 0.026 * quiet * sway + 0.047 * yawn - 0.37 * a.gallop
    const snuffling = bear ? 1.067 : fox ? 0.871 : rabbit ? 0.685 : 1.072
    const tip = -snuffling + grade * 0.36 + 0.052 * nibble + 0.025 * reach * Math.cos(time * 3.9)
    // Inverse reach to the browse surface. Move the eye and muzzle with
    // the neck. Do not lower the entire animal to reach a tuft.
    const aim =
      m.rest + 0.166 * a.alert - 0.104 * a.crouch - 0.028 * yawn + grade * 0.43 + 0.023 * sway * quiet
    const skullPitch = mix(aim, tip, degree)
    let graze = -0.96
    const reachY = Math.sin(tip) * m.head - 0.65 * m.chin + 0.008 * m.shoulders
    const sample = (angle: number) => {
      const d = m.throat * Math.cos(angle) + Math.cos(tip) * m.head
      return this.height(root.x + Math.cos(turn) * d, root.z + Math.sin(turn) * d)
    }
    for (let k = 0; degree > 0.006 && k < 3; k++) {
      const soil = sample(graze) + m.shoulders * (0.012 + 0.028 * nibble)
      graze = Math.asin(clamp((soil - reachY - root.y) / m.throat, -0.997, 0.34))
    }
    const goal = mix(high + 0.37 * grade, graze, degree)
    const follow = this.delta >= 1 ? 1 : 1 - Math.exp(-this.delta * (rabbit ? 28 : 17))
    this.neckPitch = mix(this.neckPitch, goal, follow)
    this.headPitch = mix(this.headPitch, skullPitch, follow)
    neck.copy(rot(root, turn, this.neckPitch, 0.021 * sway * quiet))
    const base = at([m.throat, 0, 0], neck)
    // The fox's continuous shoulder and ruff share torso coordinates.
    if (fox) neck.multiply(new M().makeTranslation(-m.neck[0], -m.neck[1], -m.neck[2]))
    const cant = (fox ? 0.262 : 0.085) * a.ears * Math.sin(1.94 * time + a.seed) + 0.025 * yawn
    const size = deer ? 1.074 : fox ? 1.09 : bear ? 1.063 : 1.019
    head.copy(rot(base, a.gaze, this.headPitch, cant)).scale(new V(size, size, size))
    const bite = -(rabbit ? 0.087 : 0.046) * nibble
    this.matrices[B.jaw].copy(hinge([0.17 * m.head, -0.18 * m.head, 0], head, new M().makeRotationZ(bite)))
    this.matrices[B.nose]
      .copy(head)
      .multiply(new M().makeTranslation(0.00105 * nibble, 0.0016 * Math.sin(time * 23) * quiet, 0))
    const blinkTime = 3.18 + 0.61 * Math.cos(a.seed)
    const blink = 1 - smooth(0.009, rabbit ? 0.058 : 0.095, Math.abs(((time + a.seed) % blinkTime) - 0.31))
    for (let i = 0; i < 2; i++) {
      const s = side(i)
      const beat = Math.sin((time + a.seed) * 2.67 + s * 1.174)
      const twitch = smooth(0.921, 1, Math.sin(time * 4.13 + s * 1.9 + a.seed)) * quiet
      const cock = a.ears * (0.173 + 0.223 * beat) * s + 0.17 * twitch * s - 0.39 * a.gaze
      const laid = (rabbit ? 1.144 : fox ? 0.455 : deer ? 0.338 : 0.12) * a.gallop
      const tilt =
        laid +
        (rabbit ? 0.59 : 0.195) * a.crouch -
        0.196 * a.alert +
        (rabbit ? 0.174 : 0.064) * quiet * beat -
        0.12 * twitch
      const ear = rot(new V(), cock, tilt, s * (twitch * 0.27 - 0.154 * a.alert))
      this.matrices[B.ear + i].copy(hinge([m.ear[0], m.ear[1], s * m.ear[2]], head, ear))
      const eyelid = new M().makeScale(1, 1 - 0.96 * blink, 1 - 0.86 * blink)
      this.matrices[B.eye + i].copy(
        hinge([m.eye[0], m.eye[1], s * (m.eye[2] - 0.32 * m.eye[1])], head, eyelid),
      )
    }
  }
  private brush(a: Visitor, m: Anatomy, grade: number) {
    const steady = 1 - a.still
    const deer = a.kind === 'deer',
      fox = a.kind === 'fox',
      rabbit = a.kind === 'rabbit'
    const time = a.age
    const flick = smooth(0.743, 1, Math.sin(time * 1.71 + a.seed)) * 0.65 * steady
    const wave = 0.077 * steady * Math.sin(time * 1.32 + a.seed)
    const warn = Math.max(a.gallop, a.alert * 0.32)
    const [x, y, len] = m.tail
    const up = deer
      ? mix(-1.118 + 0.49 * flick, 1.85, warn)
      : fox
        ? -0.72 + 0.54 * a.motion + 0.191 * a.ears
        : rabbit
          ? 0.54 + 0.85 * a.gallop
          : -1.056
    const lift = up - grade * 0.68 + wave + 0.16 * a.motion * Math.sin(TAU * a.phase)
    const wag =
      wave * 2.1 +
      flick * 0.53 * Math.cos(time * 13) +
      a.motion * (fox ? 0.31 : 0.153) * Math.sin(TAU * a.phase + 0.49) -
      clamp(a.turn * 0.151, -0.55, 0.55)
    const points = [0, 0.336, 0.714]
    const parent = at([x, y, 0], this.matrices[B.body])
    for (let i = 0; i < 3; i++) {
      const fork = new V(points[i] * len, 0, 0)
      const start = i === 0 ? parent : fork.clone().applyMatrix4(this.matrices[B.tail + i - 1])
      const bend =
        lift + i * (fox ? 0.31 : deer ? -0.102 : 0.13) - 0.11 * i * a.motion * Math.sin(TAU * a.phase)
      const tail = rot(new V(), Math.PI + wag * (1 + i * 0.51), bend)
      this.matrices[B.tail + i].copy(around(start, fork, tail))
    }
  }
}
