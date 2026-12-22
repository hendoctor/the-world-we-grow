import * as T from 'three'
import { at, v, xy } from '../engine/geometry'
import { builds, gaitAt, sizeAt, soleHeight } from '../game/body'
import type { Hero } from '../game/contracts'
import type { Adventure } from '../game/adventure'
import { tunnelWeight } from '../game/bridge'
import { clamp, damp, mix, smooth, TAU } from '../game/math'
import { Carve, finish } from './carve'
import * as shape from './sculpt'

type Vec = T.Vector3
const down = v(0, -1)
const quat = (x = 0, y = 0, z = 0) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z, 'YXZ'))
const angle = (phase: number) => Math.sin(phase * Math.PI)

// Two-segment inverse kinematics with an explicit pole. The wrist can face
// independently from the forearm. The same solver seats the soles on banks.
function chain(proximal: T.Mesh, distal: T.Mesh, base: Vec, tip: Vec, pole: Vec, a: number, b: number) {
  const line = v().subVectors(tip, base),
    length = line.length()
  line.normalize()
  const along = clamp((length * length + a * a - b * b) / (2 * Math.max(length, 0.001)), 0, a)
  const bend = Math.sqrt(Math.max(0.00004, a * a - along * along))
  const mid = base
    .clone()
    .addScaledVector(line, Math.min(0.495 * length + 0.018, along))
    .addScaledVector(pole.projectOnPlane(line).normalize(), bend)
  const point = (joint: T.Mesh, from: Vec, to: Vec, span: number) => {
    const d = v().subVectors(to, from)
    joint.position.copy(from)
    joint.scale.y = d.length() / span
    joint.quaternion.setFromUnitVectors(down, d.normalize())
  }
  point(proximal, base, mid, a)
  point(distal, mid, tip, b)
}

// The skeleton is flat in the scene graph. Limbs are batched per rigid
// section so reflections and shadows use the actual bent silhouette.
export class Figure {
  readonly group = new T.Group()
  readonly hand = v()
  readonly soles = [v(), v()]
  readonly material: T.ShaderMaterial
  private readonly chest: T.Mesh
  private readonly head: T.Mesh
  private readonly eyes: T.Mesh
  private readonly canopy: T.Mesh
  private readonly sides
  private pace = 0
  private air = 0
  private sprint = 0
  private reach = 0
  private target?: Adventure['branch']['target']
  castingSide = 1
  private lean = 0
  private owner?: Adventure['actor']
  private readonly red: boolean
  constructor(
    readonly id: Hero,
    detail: boolean,
    scene?: T.ShaderMaterial,
  ) {
    this.material = finish(scene)
    this.material.uniforms.russet.value = id === 'redwood' ? 1 : 0
    const red = (this.red = id === 'redwood'),
      size = builds[id]
    const part = (name: string, fn: (b: Carve) => void) => {
      const b = new Carve(detail, this.group.children.length * 56 + 271)
      fn(b)
      const mesh = b.mesh(this.material)
      mesh.name = name
      this.group.add(mesh)
      return mesh
    }
    this.chest = part('Heartwood', (b) => shape.torso(b, red, size.shoulder - size.hip))
    this.head = part('Face', (b) => shape.head(b, red))
    this.canopy = part('Crown', (b) => shape.crown(b, red))
    this.eyes = part('Eyes', (b) => shape.face(b, red))
    this.sides = [-1, 1].map((sign) => {
      const side = sign < 0 ? 'Left ' : 'Right '
      return {
        sign,
        arm: part(side + 'arm', (b) => shape.limb(b, red, sign, 'arm', size.elbow)),
        sleeve: part(side + 'forearm', (b) => shape.limb(b, red, sign, 'sleeve', size.forearm)),
        palm: part(side + 'palm', (b) => shape.palm(b, red, sign)),
        fingers: part(side + 'knuckles', (b) => shape.digits(b, red, false)),
        tips: part(side + 'fingertips', (b) => shape.digits(b, red, true)),
        leg: part(side + 'thigh', (b) => shape.limb(b, red, sign, 'leg', size.thigh)),
        shin: part(side + 'shin', (b) => shape.limb(b, red, sign, 'shin', size.shin)),
        boot: part(side + 'foot', (b) => shape.boot(b, red, sign)),
      }
    })
  }
  dispose() {
    for (const mesh of this.group.children as T.Mesh[]) mesh.geometry.dispose()
    this.material.dispose()
  }
  pose(
    seconds: number,
    dt: number,
    still: boolean,
    g?: Adventure,
    ground?: (x: number, z: number) => number,
    chosen = true,
    greeting = 0,
  ) {
    const a = g?.actor,
      red = this.red,
      b = builds[this.id],
      root = this.group
    const s = a ? sizeAt(a.growth) : 1
    const t = still ? 0.47 : seconds
    const scale = red ? 1.25 : 1
    const cycle = a ? gaitAt(a) : undefined
    const pace = cycle?.speed ?? 0
    const fast = cycle?.fast ?? 0
    const gait = a?.gait ?? 0,
      ang = gait * TAU
    const brace = a?.grip ?? 0
    const air = !!a && !a.grounded
    const hanging = !!g?.traverse.hanging
    const turn = a?.flip ?? 0
    const reset = this.owner !== a
    this.owner = a
    const blend = (past: number, goal: number, k: number) =>
      reset ? goal : damp(past, goal, k, Math.min(dt, 0.18))
    // Reach for the bed on descent, before impact compresses the knees.
    // Use the actual support, including a bridge deck or the top of a log.
    const landing =
      a && air && !hanging && a.vy < 0
        ? (g?.contacts?.support(a.x, a.z, a.y) ?? ground?.(a.x, a.z))
        : undefined
    const clearance = a && landing !== undefined ? smooth(0.02, 0.64, a.y - landing) : 1
    this.air = air ? Math.min(clearance, blend(this.air, 1, 24)) : 0
    this.pace = blend(this.pace, smooth(0.03, 1.75, pace), 23)
    this.sprint = blend(this.sprint, fast, 15)
    const contact = a?.impact ?? 0
    const vault = a ? tunnelWeight(a, 5.08) : 0
    const dip = (1 - vault) * (red ? 0.233 : 0.191) * Math.sin(Math.PI * Math.pow(contact, 0.69))
    const time = a?.flightTime ?? 0
    const lift = this.air * (1 - smooth(0.71, 0.98, turn))
    const run = this.sprint
    const travel = this.pace * (1 - this.air) * (1 - brace)
    // Lead with the nearer hand. Keep that choice for the whole catch,
    // even when the held piece swings across the body or the view pans.
    const selection = g?.branch.target
    if (a && g && selection && this.target !== selection) {
      this.target = selection
      const dx = selection.point.x - a.x,
        dz = selection.point.z - a.z
      const side = dx * Math.cos(g.view.yaw) + dz * Math.sin(g.view.yaw)
      this.castingSide = !g.view.first && selection.anchor?.h.mass && side < -0.16 ? -1 : 1
    } else if (!selection && !g?.branch.busy && !a?.throwTime) {
      this.target = undefined
      this.castingSide = 1
    }
    const hand = this.castingSide
    const grip = a?.extension ?? 0
    const load = g?.branch.tension ?? 0
    const toss = a?.throwTime ? angle(1 - a.throwTime / 0.33) : 0
    const aiming = clamp(Math.max(grip, g?.branch.windup ?? 0, toss))
    this.reach = blend(this.reach, aiming, 26)
    const reach = this.reach
    const phase = t * (red ? 1.84 : 2.66) + (red ? 0.22 : 0)
    const breath = (still ? 0 : Math.sin(phase)) * (1 - brace) * (1 - travel)
    const compression = brace * (red ? 0.198 : 0.157) + dip + contact * 0.055
    const bob =
      (0.014 * breath +
        (-Math.cos(ang * 2 - 0.57) * (0.027 + 0.026 * run) + (red ? -0.026 : 0.003)) * travel) *
      (1 - vault)
    const tuck = vault * (red ? 0.682 : 0.327)
    const hip = b.hip - tuck - compression + bob
    const width = 1 - vault * (red ? 0.21 : 0.08)
    root.scale.set(s * width, s * (1 - vault * (red ? 0.112 : 0.043)), s)
    const yaw = a?.yaw ?? (red ? 0.151 : -0.217)
    const flip = turn - Math.sin(turn * TAU) * (red ? 0.045 : 0.055)
    const fold = angle(smooth(0, 1, turn)) ** 0.62
    const centred = red ? 0.21 : 0.194
    // Rotate around the hips and bring the mass toward the chest while
    // curled. The view and the upright collision capsule never inherit roll.
    const lateral = a && pace > 0.02 ? (a.vx * Math.cos(yaw) + a.vz * Math.sin(yaw)) / pace : 0
    this.lean = blend(this.lean, lateral * travel * 0.128, 12)
    root.rotation.set(-TAU * flip, -yaw, -this.lean * (1 - fold), 'YXZ')
    root.position.set(
      a?.x ?? 0,
      (a?.y ?? 0) + hip * root.scale.y + (1 - Math.cos(flip * TAU)) * centred * s,
      a?.z ?? 0,
    )
    // The tucked knees and crown shift the centre of mass ahead of the
    // pelvis. Counter that shift in body space while turning through it.
    if (fold > 0) root.position.add(v(0, 0, fold * 0.212 * scale * s).applyQuaternion(root.quaternion))
    const exert = red ? 0.71 : 1
    const free = 1 - brace
    const forward =
      -(0.103 + 0.169 * run + 0.19 * Math.max(0, fast - run)) * travel -
      0.239 * brace -
      0.093 * contact +
      0.13 * load -
      0.33 * vault
    const crouch = air ? -0.18 * clamp(1 - time / 0.132) : 0
    const tip = reach * 0.041 * hand
    const chestTwist =
      (0.117 + 0.188 * run) * travel * Math.cos(ang + 0.18) +
      reach * 0.24 * hand +
      (0.19 * fold + 0.123 * toss) * exert
    this.chest.position.set((0.028 * travel * Math.cos(ang) + 0.07 * brace) * width, 0, 0)
    this.chest.rotation.set(
      forward + crouch - (red ? 0.67 : 0.766) * fold + (hanging ? -0.155 : 0) + breath * 0.013,
      -chestTwist,
      -0.048 * Math.cos(ang) * travel + breath * 0.015 + tip,
      'YXZ',
    )
    const chest = this.chest.quaternion
    const base = (x: number, y: number, z: number) =>
      v(x, y, z).applyQuaternion(chest).add(this.chest.position)
    const neck = base(0, b.eyes - b.hip - 0.197, 0)
    const serene = still ? 0 : Math.cos(t * 1.27) * free * (1 - travel)
    const hello = a || still ? 0 : clamp(greeting)
    const rest = !a && !red ? -0.122 : 0
    const nod =
      (0.06 * breath + 0.044 * travel * Math.cos(ang * 2 - 0.88)) * exert + fold * (red ? -0.76 : -0.83)
    this.head.rotation.set(
      forward * 0.51 + nod + crouch + (a ? 0 : 0.037) - hello * (red ? 0.21 : 0.074),
      0.109 * serene - 0.36 * chestTwist + (a ? 0 : yaw * 0.68),
      rest + 0.042 * serene - 0.03 * Math.sin(ang) * travel + hello * (red ? 0.025 : 0.126),
      'YXZ',
    )
    this.head.position.copy(neck).add(v(0, 0.197, -0.012).applyQuaternion(this.head.quaternion))
    // A weighted delay in the crown and leaf tips keeps a sharp takeoff and
    // cushioned landing readable, even with the camera locked to the horizon.
    this.canopy.position.copy(this.head.position)
    this.canopy.quaternion.copy(this.head.quaternion)
    this.canopy.rotateX(0.117 * run + 0.063 * Math.sin(2 * ang - 1.37) * travel + 0.17 * dip - 0.21 * fold)
    this.canopy.rotateZ((0.048 * Math.sin(phase - 0.56) + 0.069 * travel * Math.cos(ang - 0.23)) * exert)
    this.canopy.scale.set(1 - vault * 0.17, 1 - 0.47 * vault - 0.083 * fold, 1)
    const blink = still ? 1 : 1 - 0.956 * clamp((Math.cos(t * (red ? 1.42 : 1.81) + 2) - 0.988) / 0.012)
    this.eyes.position
      .copy(this.head.position)
      .add(v(0, red ? 0.013 : 0.014, red ? -0.314 : -0.305).applyQuaternion(this.head.quaternion))
    this.eyes.quaternion.copy(this.head.quaternion)
    this.eyes.scale.y = blink * (1 - 0.345 * brace - 0.31 * fold)
    const u = this.material.uniforms
    u.time.value = t
    u.life.value = 1 + breath * 0.048 + brace * 0.2 + fold * 0.29
    u.breeze.value = still ? 0 : 0.54 + run + fold + 6 * dip
    const target = g?.branch.end
    const inverse = root.quaternion.clone().invert()
    const goal = target
      ? xy(target).sub(root.position).applyQuaternion(inverse).divide(root.scale)
      : undefined
    const moveAngle = a ? Math.atan2(a.vx, -a.vz) - yaw : 0
    const stepLength = (cycle?.span ?? b.stride) / s
    const contactTime = cycle?.stance ?? 0.5
    const reachStep = smooth(0.01, 0.26, pace) * (1 - this.air) * (1 - brace)
    const feetY = red ? 0.149 : 0.115
    const rise = clamp(time / 0.38)
    const flying = hanging ? 0 : lift
    const climb = hanging ? Math.sin((g?.ticks ?? 0) * 0.192) : 0
    for (const [i, side] of this.sides.entries()) {
      const { sign, leg, shin, boot, arm, sleeve, palm, fingers, tips } = side
      const swing = (gait + i * 0.5) % 1
      // Slowing down must not replant a foot already lifting from a
      // shorter sprint stance. Its next step can use the longer contact.
      const plant = a?.plants?.[i]
      const stance = Math.min(contactTime, plant?.stance ?? contactTime)
      const up = clamp((swing - stance) / (1 - stance))
      const arc = angle(up + (red ? 0.038 : 0.062) * angle(up))
      // During stance, ground speed times the phase interval is exactly
      // the sole's reverse travel. No treadmill motion at constant speed.
      const along = (swing <= stance ? swing / stance : 1 - smooth(0, 1, up)) - 0.5
      const pad = sign * (b.stance + 0.063 * brace)
      const strideZ = along * stepLength * mix(stance, contactTime, smooth(0.2, 0.85, up)) * reachStep
      const hipSide = v(sign * b.stance * 0.733, 0, 0.015)
      const foot = v(pad - Math.sin(moveAngle) * strideZ, feetY - hip, Math.cos(moveAngle) * strideZ)
      foot.z += sign * brace * 0.114
      if (a && !air && ground) {
        let x = a.x + s * (foot.x * width * Math.cos(yaw) - foot.z * Math.sin(yaw))
        let z = a.z + s * (foot.z * Math.cos(yaw) + foot.x * width * Math.sin(yaw))
        // Lock the planted sole through a change in stride length. Let
        // it peel away at toe-off or on a sharp pivot out of reach.
        if (plant && up < 0.24) {
          const separation = Math.hypot(plant.x - x, plant.z - z)
          const weight = (1 - smooth(0, 0.24, up)) * (1 - smooth(0.38, 0.73, separation))
          x = mix(x, plant.x, weight)
          z = mix(z, plant.z, weight)
        }
        const y = soleHeight(a.y, ground(x, z))
        foot
          .set(x - a.x, y - root.position.y, z - a.z)
          .applyQuaternion(inverse)
          .divide(root.scale)
        foot.y += feetY
      }
      foot.y += arc * travel * (0.138 + run * (red ? 0.268 : 0.302))
      foot.z += travel * arc * run * (1 - up) * 0.23
      // Cedar kicks one heel up. Redwood drives a high knee and trails
      // the opposite shin, then draws both legs up tightly into the roll.
      const leading = red ? sign < 0 : sign > 0
      const high = (leading ? 0.64 : 0.31) * scale
      const kneeUp = clamp(0.32 + 0.71 * angle(0.15 + rise * 0.82))
      foot.y += flying * (high * kneeUp + 0.14) * (0.79 + 0.21 * run)
      foot.z += flying * (leading ? -0.265 + 0.18 * rise : 0.464 - 0.251 * rise)
      foot.lerp(
        v(
          pad * (red ? 1.12 : 0.96),
          -0.108 * scale + sign * 0.043,
          -0.253 * scale + sign * (red ? 0.035 : 0.075),
        ),
        fold,
      )
      if (hanging) foot.set(pad * 1.04, -hip + 0.3 + 0.18 * sign * climb, -0.311 - 0.092 * sign * climb)
      chain(leg, shin, hipSide, foot, v(sign * 0.24, 0.21 + 0.82 * fold, -1), b.thigh, b.shin)
      boot.position.copy(foot)
      boot.rotation.set(
        -arc * travel * (0.24 + 0.78 * run) * (1 - up) - 0.42 * flying - 0.77 * fold,
        -sign * (0.134 + 0.117 * brace),
        0.028 * sign,
        'YXZ',
      )
      this.soles[i].copy(foot).add(v(0, -feetY, 0))
      this.soles[i].multiply(root.scale).applyQuaternion(root.quaternion).add(root.position)
      const shoulder = base(sign * b.shoulderX, b.shoulder - b.hip, 0)
      const span = b.elbow + b.forearm
      const swingArm = sign * Math.cos(ang + 0.069) * travel
      const coiled = 0.46 * run + 0.184 * brace
      const wrist = at(
        shoulder,
        sign * (red ? 0.234 : 0.181),
        -span * (0.877 - coiled),
        -0.115 - 0.042 * breath,
      )
      wrist.z -= swingArm * (0.385 + 0.071 * run) * scale
      wrist.y += travel * (0.063 + 0.15 * run) * swingArm + 0.112 * brace
      wrist.z -= brace * (sign < 0 ? 0.16 : 0.365)
      const pole = v(0.37 * sign, -0.26, 1)
      let curl = 0.54 + 0.48 * travel + 0.43 * brace
      let palmRot = quat(0.08 + 0.58 * run, sign * 1.28, 0.084 * sign)
      if (!a && sign === 1 && !red) {
        // A loose, open greeting. The elbow stays low and the wrist
        // leads the wave by a fraction of the hand's arc.
        wrist.copy(shoulder).add(v(0.489, 0.096 + 0.047 * Number(chosen) * breath, -0.173))
        pole.set(-0.18, -1, 0.235)
        palmRot = quat(-0.097, 0.046, Math.PI - 0.209 + 0.218 * Math.sin(t * 4.16) * (chosen ? 1 : 0.27))
        curl = 0.032
      } else if (!a && red) {
        wrist.z -= 0.056 * sign
        palmRot = quat(-0.04, sign * 0.931, 0.034 * sign)
        wrist.x += sign * 0.047
        curl = 1.21
      }
      if (hello && sign === 1) {
        if (red) {
          // The knuckles rest over the heartwood as Redwood nods.
          wrist.lerp(at(shoulder, -0.29, -0.12, -0.374), hello)
          palmRot.slerp(quat(0.16, 0.84, -1.12), hello)
          pole.lerp(v(0.75, -0.61, 0.028), hello)
          curl = mix(curl, 0.74, hello)
        } else {
          wrist.y += 0.122 * hello
          wrist.z -= 0.129 * hello
          palmRot.multiply(quat(0, 0, hello * 0.275 * Math.sin(t * 15)))
        }
      }
      if (flying) {
        const jump = red
          ? leading
            ? v(0.445 * sign, -0.54, 0.154)
            : v(0.112 * sign, 0.29, -0.604)
          : leading
            ? v(0.473 * sign, 0.268, -0.268)
            : v(0.552 * sign, -0.145, 0.11)
        wrist.lerp(shoulder.clone().add(jump), flying)
        palmRot.slerp(quat(0.41, 1.04 * sign, sign * (leading !== red ? 1.74 : 0.745)), flying)
        curl = mix(curl, red ? 1.23 : 0.11, flying)
      }
      if (hanging && sign < 0) wrist.lerp(at(shoulder, -0.046, 0.13 + climb * 0.24, -0.364), this.air)
      if (sign === hand) {
        if (reach > 0.001) {
          const dir = (goal ?? at(shoulder, 0.053, 0.02, -1)).clone().sub(shoulder)
          const stretch = Math.min(span * 0.966, Math.max(0.178, dir.length() - 0.22))
          const fan =
            selection?.anchor?.h.mass && !g?.view.first ? 0.39 * smooth(0.84, 2.62, dir.length()) : 0
          dir.normalize()
          dir.x += hand * fan
          dir.normalize()
          wrist.lerp(shoulder.clone().addScaledVector(dir, stretch), reach)
          palmRot.slerp(new T.Quaternion().setFromUnitVectors(down, dir), reach)
          curl = mix(curl, 0.22 + load * 0.18, reach)
        }
      } else if (reach > 0.001) {
        wrist.lerp(
          at(shoulder, sign * span * 0.458, -span * 0.52, span * 0.446),
          reach * (1 - 0.81 * Number(hanging)),
        )
      }
      if (fold) {
        wrist.lerp(v(sign * b.stance * 1.47, 0.138 * scale, -(red ? 0.422 : 0.392) * scale), fold)
        palmRot.slerp(quat(-0.24, sign * 0.779, -sign * 0.361), fold)
        pole.lerp(v(sign, 0.231, 0.28), fold)
        curl = mix(curl, 1.1, fold)
      }
      const delta = wrist.clone().sub(shoulder)
      if (delta.length() > span) wrist.copy(shoulder).addScaledVector(delta.normalize(), span * 0.995)
      chain(arm, sleeve, shoulder, wrist, pole, b.elbow, b.forearm)
      palm.position.copy(wrist)
      palm.quaternion.copy(palmRot)
      fingers.position.copy(wrist).add(v(0, -0.121 * scale, 0).applyQuaternion(palmRot))
      fingers.quaternion.copy(palmRot)
      fingers.rotateX(curl * 0.83)
      tips.position.copy(fingers.position).add(v(0, -0.066 * scale, 0).applyQuaternion(fingers.quaternion))
      tips.quaternion.copy(fingers.quaternion)
      tips.rotateX(curl * 0.94)
      if (sign === hand)
        this.hand
          .copy(wrist)
          .add(v(0, -0.118 * scale, 0).applyQuaternion(palmRot))
          .multiply(root.scale)
          .applyQuaternion(root.quaternion)
          .add(root.position)
    }
  }
}
