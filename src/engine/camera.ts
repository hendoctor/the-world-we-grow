import { axisX, throat } from '../world/bridge'
import { bridgeArm, nearBridge, soffit, tunnelWeight } from '../game/bridge'
import * as T from 'three'
import type { Adventure } from '../game/adventure'
import { body } from '../game/body'
import { stemCentre, trunkRadius } from '../game/contacts'
import type { Plant } from '../world/landmarks'
import { traits, logBody } from '../game/motion'
import { cast, gap, type Capsule } from '../game/collision'
import { clamp, mix, smooth, direction, wrap, distance as separation, TAU } from '../game/math'
import { v } from './geometry'
import { home } from '../game/route'
import { floor, START, groundPoint, FARM, REGION } from '../world/basin'
import { roofHeight, onRoof } from '../world/inventory'
import { houseBounds } from '../world/housePlan'

// Closed-form critically damped spring. Velocity remains continuous on
// direction changes, including a view toggle half-way through a previous one.
class Spring {
  private rate = 0
  constructor(public value = 0) {}
  set(x: number) {
    this.value = x
    this.rate = 0
    return x
  }
  follow(x: number, frequency: number, dt: number, cut = false) {
    if (cut) return this.set(x)
    const error = this.value - x,
      weight = this.rate + error * frequency,
      decay = Math.exp(-frequency * dt)
    this.rate = (this.rate - weight * frequency * dt) * decay
    const next = x + (error + weight * dt) * decay
    return Math.abs(error) < 0.000005 && Math.abs(this.rate) < 0.00002 ? this.set(x) : (this.value = next)
  }
}

// Continuous swept lens against a vertical capsule, stopping at the
// nearest section inside its finite height interval. A low object below
// the boom should not collapse a camera at shoulder height.
function allowed(
  o: T.Vector3,
  arm: T.Vector3,
  limit: number,
  r: number,
  b: Capsule,
  low: number,
  high: number,
) {
  let near = 0,
    far = limit
  if (Math.abs(arm.y) < 1e-6) {
    if (o.y < low - r || o.y > high + r) return limit
  } else {
    const a = (low - r - o.y) / arm.y,
      c = (high + r - o.y) / arm.y
    near = Math.max(near, Math.min(a, c))
    far = Math.min(far, Math.max(a, c))
    if (near > far) return limit
  }
  const p = { x: o.x + arm.x * near, z: o.z + arm.z * near }
  const stride = Math.hypot(arm.x, arm.z)
  if (gap(p, b) < r) return near
  if (stride < 1e-7) return limit
  const h = cast(p, { x: arm.x / stride, z: arm.z / stride }, r, [b])
  if (h && near + h.distance / stride < far) return near + h.distance / stride
  return limit
}

export function clearArm(g: Adventure, o: T.Vector3, arm: T.Vector3, r = 0.186, anticipate = false) {
  let limit = 1
  const span = arm.length()
  if (span < 1e-6) return 1
  const off = span + 0.8
  const a = g.actor
  const raised = smooth(1.25, 2.94, a.y - g.contacts.ground(a.x, a.z))
  const stride = Math.hypot(arm.x, arm.z)
  for (const c of g.land.cylinders(o.x, o.z)) {
    if (Math.hypot(c.x - o.x, c.z - o.z) > off + c.r + raised * 2.72) continue
    let x = c.x,
      z = c.z,
      body = c.r * 1.18 + 0.066
    if (raised > 0) {
      const h = g.contacts.plan.byTree.get(c as Plant)
      if (h) {
        // On the way up, sweep against the bent, tapering section nearest
        // the boom. The base of a mature redwood can be metres away.
        const t = clamp(((x - o.x) * arm.x + (z - o.z) * arm.z) / Math.max(0.001, stride * stride))
        const y = o.y + arm.y * t
        const p = stemCentre(h, y)
        x = mix(x, p.x, raised)
        z = mix(z, p.z, raised)
        body = mix(body, trunkRadius(h, y) * 1.07 + 0.035, raised)
      }
    }
    if (anticipate && stride > 0.32) {
      // A swing round the far side of a tree can introduce a whole
      // obstruction at once. Shorten progressively before first contact.
      // Retain the hard sweep below as the final non-penetration limit.
      const d = ((x - o.x) * arm.x + (z - o.z) * arm.z) / stride
      const u = clamp(d / stride)
      const y = o.y + arm.y * u
      const near = Math.hypot(
        x - o.x - arm.x * u,
        z - o.z - arm.z * u,
        y - clamp(y, c.base - 0.7, c.base + c.height),
      )
      const weight = (1 - smooth(0, mix(1.15, 1.66, raised), near - body - r)) * smooth(-1.3, 0.56, d)
      limit = Math.min(limit, mix(1, clamp((d - body - r) / stride), weight))
    }
    const p = { x, z }
    const b = { a: p, b: p, radius: body, id: 'trunk' }
    limit = allowed(o, arm, limit, r, b, c.base - 0.7, c.base + c.height)
  }
  if (nearBridge(o, span + r)) {
    limit = bridgeArm(o, arm, r, limit)
    for (const h of g.contacts.bodies.nearby(o, span + r)) {
      if ((h.kind !== 'rail' && h.kind !== 'post') || g.contacts.bodies.changed.has(h.id)) continue
      limit = allowed(
        o,
        arm,
        limit,
        r,
        { id: h.id, a: h.a, b: h.b, radius: h.r },
        Math.min(h.a.y, h.b.y) - h.r,
        Math.max(h.a.y, h.b.y) + h.r,
      )
    }
  }
  for (const w of g.land.barriers) {
    if (w.tag === 'wall' && Math.abs(w.a.z + REGION.dam) < 4) continue
    if (
      w.tag !== 'fallen' &&
      (o.x < Math.min(w.a.x, w.b.x) - w.r - off ||
        o.x > Math.max(w.a.x, w.b.x) + w.r + off ||
        o.z < Math.min(w.a.z, w.b.z) - w.r - off ||
        o.z > Math.max(w.a.z, w.b.z) + w.r + off)
    )
      continue
    const b = w.tag === 'fallen' ? logBody(g.log.offset) : { id: w.tag, a: w.a, b: w.b, radius: w.r }
    const isHouse = w.tag === 'farm' && houseBounds(w.a, 1)
    const high = isHouse
      ? 5.6 + w.height + 0.21
      : Math.max(floor(b.a.x, b.a.z), floor(b.b.x, b.b.z)) + w.height + 0.29
    limit = allowed(o, arm, limit, r, b, -5, high)
  }
  // A lens can look along an opening, but its supporting arm must stay
  // under the rafters and lintels while entering or backing out.
  if (houseBounds(o, span + 0.97)) {
    // A sweep across a gable can enter from outside above the eaves.
    // Clip the whole segment to the conservative roof envelope.
    let enter = 0,
      leave = limit
    const clip = (origin: number, d: number, min: number, max: number) => {
      if (Math.abs(d) < 1e-7) {
        if (origin < min || origin > max) leave = -1
        return
      }
      const a = (min - origin) / d,
        b = (max - origin) / d
      enter = Math.max(enter, Math.min(a, b))
      leave = Math.min(leave, Math.max(a, b))
    }
    clip(o.x - FARM.x, arm.x, -4.94 - r, 4.94 + r)
    clip(o.z - FARM.z, arm.z, -3.67 - r, 3.67 + r)
    clip(o.y - 5.6, arm.y, 3.545 - r, 6.04 + r)
    if (enter <= leave) {
      // A player above the ridge must keep the lens above its local slope.
      if (o.y > roofHeight(o.z) + 0.15 && onRoof(o.x, o.z, 1.36)) {
        for (let u = 0; u <= 1; u += 0.025) {
          const k = mix(enter, leave, u)
          if (o.y + arm.y * k < roofHeight(o.z + arm.z * k) + r + 0.08) {
            limit = Math.min(limit, k)
            break
          }
        }
      } else limit = Math.min(limit, enter)
    }
    // Narrow door lintels remain solid from above as well.
    for (const body of [
      {
        id: 'door',
        a: { x: FARM.x + 4.4, z: FARM.z - 1.43 },
        b: { x: FARM.x + 4.4, z: FARM.z + 1.43 },
        radius: 0.21,
      },
      {
        id: 'door',
        a: { x: FARM.x - 1.4, z: FARM.z + 3 },
        b: { x: FARM.x + 1.4, z: FARM.z + 3 },
        radius: 0.21,
      },
    ])
      limit = allowed(o, arm, limit, r, body, 5.6 + 3.69, 5.6 + 5.99)
  }
  const stepCount = Math.max(1, Math.ceil((limit * span) / 0.178))
  const clear = (k: number) => {
    const x = o.x + k * arm.x,
      z = o.z + k * arm.z,
      y = o.y + k * arm.y
    return y > Math.max(0.0, g.contacts.ground(x, z)) + r + 0.095
  }
  let prev = 0
  for (let i = 1; i <= stepCount; i++) {
    let t = (limit * i) / stepCount
    if (!clear(t)) {
      for (let j = 0; j < 7; j++) {
        const m = (t + prev) / 2
        if (clear(m)) prev = m
        else t = m
      }
      limit = prev
      break
    }
    prev = t
  }
  return limit < 1 ? Math.max(0, limit - 0.032 / span) : 1
}

export class Rig {
  private previous = v(0, 0, 1e5)
  private intro = 1
  private titlePosition = v()
  private titleAim = v()
  private follow = new Spring(1)
  private floorY = new Spring(0)
  private loadX = new Spring()
  private loadZ = new Spring()
  private stride = new Spring()
  private lean = new Spring()
  private framing = new Spring()
  private arm = new Spring(1)
  private sideStep = new Spring(0)
  private channel = new Spring(0)
  private priorYaw = 0
  private lastView = false
  readonly contact = { requested: 0, actual: 0, blocked: false, roll: 0 }
  zoom = 1
  constructor(private camera: T.PerspectiveCamera) {}
  cut() {
    this.intro = 0
    this.previous.set(0, 0, 1e5)
  }
  update(game: Adventure, elapsed: number, seconds: number, menu: boolean, still: boolean) {
    const a = game.actor,
      { first } = game.view,
      cam = this.camera
    const dt = clamp(elapsed, 0, 0.245)
    const { height } = traits(a.growth)
    const { eyes } = body(a)
    const portrait = cam.aspect < 0.86
    const distance = Math.hypot(this.previous.x - a.x, this.previous.z - a.z)
    const cut = distance > 2.15 || Math.abs(this.previous.y - a.y) > 1.8
    const stable = still || cut
    const switchNow = first !== this.lastView
    this.lastView = first
    const third = this.follow.follow(+!first, 22, switchNow ? Math.min(dt, 0.068) : dt, stable)
    const speed = Math.hypot(a.vx, a.vz)
    const sway = stable ? 0 : clamp(speed / 1.86) * (1 - a.grip) * +a.grounded
    const yaw = game.view.yaw,
      pitch = game.view.pitch
    const target = game.gesture?.goal ?? game.near ?? (game.done ? home : game.aim)
    let compose = 0
    if (target && !first && !menu) {
      const d = separation(a, target.pos),
        angle = wrap(direction(a, target.pos) - yaw)
      compose =
        (game.gesture ? 1 : 1 - smooth(0.15, 1.16, speed)) *
        (1 - smooth(2.8, 5.72, d)) *
        (1 - smooth(0.36, 1.22, Math.abs(angle)))
    }
    const frame = this.framing.follow(compose, 9, dt, stable)
    const turn = wrap(yaw - this.priorYaw)
    this.priorYaw = yaw
    // Weight transfer belongs to the mount, never to the aiming axis.
    const orientation = yaw
    const right = v(Math.cos(orientation), 0, Math.sin(orientation))
    const forward = v(Math.sin(orientation), 0, -Math.cos(orientation))
    const framingPitch = mix(pitch, clamp(pitch, -0.95, 0.72), third)
    const p = mix(framingPitch, Math.min(-0.26, framingPitch), frame * 0.56)
    const f = forward.clone().multiplyScalar(Math.cos(p))
    f.y = Math.sin(p)
    const cross = a.vx * right.x + a.vz * right.z
    const vx = this.loadX.follow(a.vx, 10.4, dt, stable)
    const vz = this.loadZ.follow(a.vz, 10.4, dt, stable)
    const angle = TAU * a.gait
    // Root placement drives both the asymmetry and double contact pulse.
    // No idle oscillator continues to move the lens after Cedar comes to rest.
    const step = sway * (0.016 * Math.sin(angle * 2 - 0.4) - 0.006 * Math.cos(angle))
    const foot = this.stride.follow(step - 0.038 * a.impact - 0.041 * a.grip, 32, dt, stable)
    const angularRate = !stable && dt > 0 ? clamp(turn / dt, -5.5, 5.5) : 0
    const roll = this.lean.follow(
      clamp(-0.0035 * Math.tanh(4 * cross) - 0.0016 * cross - 0.0012 * angularRate, -0.012, 0.012),
      18,
      dt,
      stable,
    )
    // Let the guardian rise within the frame while the horizon stays
    // level. Keep close quarters and the first-person sight line tight.
    const jumping = !first && !still && a.jumps > 0 && !nearBridge(a, 4) && !houseBounds(a, 3)
    const floorY = this.floorY.follow(a.y, a.grounded ? 23 : jumping ? 18 : 39, dt, stable)
    let h = mix(eyes, height * 0.572, third)
    h +=
      clamp(floorY - a.y, jumping ? -0.57 : -0.16, jumping ? 0.26 : 0.16) +
      (still ? 0 : foot * (1 - 0.69 * third))
    const tunnel = tunnelWeight(a)
    h = mix(h, Math.min(h, mix(1.79, 1.52, third)), tunnel)
    const pivot = v(a.x, a.y + h, a.z)
    if (a.y < 2.11 && nearBridge(a, 1)) {
      const headroom = soffit(a.x, a.z, 0.25)
      if (Number.isFinite(headroom) && headroom > a.y + 1.3) pivot.y = Math.min(pivot.y, headroom - 0.24)
    }
    if (houseBounds(pivot, 1) && a.y < 8.7 && !game.traverse.hanging) pivot.y = Math.min(pivot.y, 8.86)
    // Allow room for Redwood’s long elbows and crown on the narrowest
    // phone views. The normal clearance sweep still owns the final boom.
    const shoulderRoom = a.id === 'redwood' ? 0.86 * (1 - smooth(0.48, 0.83, cam.aspect)) : 0
    const boom = (portrait ? 7.06 + shoulderRoom : 5.96) * this.zoom * (height / 3.1) ** 0.48
    const normalShoulder =
      (portrait ? 0.49 : 0.94) +
      frame * (portrait ? 0.33 : 0.66) +
      (game.traverse.hanging ? (portrait ? 0.09 : 0.22) : 0)
    // Keep the channel visible over the appropriate shoulder on the bank.
    // When the right bank is between the lens and the water, viewing from
    // Cedar’s left brings the snag back into the gap beside the trunk.
    // This depends on where we stand and look, never on quest progress.
    const toThroat = throat + a.z
    const nearWater = smooth(0.72, 3.1, toThroat) * (1 - smooth(5.7, 11, toThroat))
    // Wading down the middle, keep the free end on the opposite side
    // of Cedar's trunk. Blend shoulders on the approach to the east bank
    // with a spring, so turning in place never snaps the aiming axis.
    const lateral = a.x - axisX
    const east = 2 * smooth(0.1, 0.88, lateral) - 1
    const watch =
      nearWater *
      (1 - smooth(3.3, 5.7, Math.abs(lateral))) *
      smooth(0.21, 0.8, -forward.z) *
      (1 - smooth(1.1, 2.23, a.y))
    const channelSide = this.channel.follow(watch * east, 9.2, dt, stable)
    const sideWeight = Math.max(0, channelSide)
    const shoulder = mix(
      mix(normalShoulder, portrait ? Math.min(1.47, cam.aspect * 3.2) : 1.52, Math.max(0, -channelSide)),
      portrait ? -1.115 - 0.114 * smooth(4, 4.8, toThroat) + 0.31 * shoulderRoom : -1.72,
      sideWeight,
    )
    // Tuck the chase lens below the vault while preserving exact view yaw
    // and pitch. Only the boom changes angle in the narrow passage.
    const back = f.clone().multiplyScalar(-mix(boom, portrait ? 3.78 : 3.22, tunnel) * third)
    back.y = mix(back.y, clamp(back.y, -0.36, 0.055), tunnel)
    back.addScaledVector(
      right,
      mix(shoulder, portrait ? 0.37 : 0.46, tunnel * (1 - sideWeight)) * third +
        0.014 * sway * Math.sin(angle - 0.38) * (1 - third),
    )
    back.addScaledVector(forward, 0.178 * (1 - third))
    // Velocity lag acts on the mount in world axes. Looking around while
    // stationary cannot produce a sideways jolt.
    if (!still) {
      back.x += clamp((vx - a.vx) * 0.024, -0.032, 0.032) * (1 + 1.43 * third)
      back.z += clamp((vz - a.vz) * 0.024, -0.032, 0.032) * (1 + 1.43 * third)
    }
    const request = back.length(),
      cap = clearArm(game, pivot, back, portrait ? 0.183 : 0.201, true) * request
    const limit = cap < request - 0.001
    // Shorten immediately and remember the last safe length. A gradual
    // release prevents a spring-through after walking out past a doorway.
    // A V press while leaving cover must retract a short arm first, never
    // start by extending toward the now unobstructed chase position.
    const old = this.arm.value
    const arm = stable
      ? this.arm.set(cap)
      : Math.min(cap, this.arm.follow(request, 15, dt), first && third > 0.04 ? old : Infinity)
    if (arm + 1e-5 < this.arm.value) this.arm.set(arm)
    // A shortening boom used to collapse the shoulder offset with it,
    // putting Cedar's trunk over the entire path. Hold a safe lateral
    // offset in tight spaces. Sweep the *new* vector as well, so a door
    // jamb cannot get between the actor and an offset lens.
    const offset = back.clone().multiplyScalar(request > 0.00001 ? arm / request : 0)
    const available = (portrait ? 0.32 : 0.8) * Math.min(1, cam.aspect / (portrait ? 0.52 : 1.42))
    const tight = (1 - tunnel) * smooth(0.3, 1.85, arm) * (1 - smooth(2.12, 4.89, arm))
    const shift = this.sideStep.follow(tight * available * smooth(0.52, 0.99, third), 22, dt, stable)
    let safeLength = arm
    if (shift > 0.001 && third > 0.2) {
      const amount = Math.min(shift, arm * (portrait ? 0.14 : 0.33)) * smooth(0.2, 0.69, third)
      const side = offset
        .clone()
        .addScaledVector(right, amount * (1 - 2 * sideWeight))
        .setLength(arm)
      const safe = clearArm(game, pivot, side, portrait ? 0.183 : 0.201)
      // Keep the already swept centre arm if the shoulder crosses a trunk.
      // Clipping that optional offset used to retract a full boom in one tick.
      if (safe >= 1) offset.copy(side)
      else this.sideStep.set(0)
      safeLength = offset.length()
    }
    const eye = pivot.clone().add(offset)
    this.previous.set(a.x, a.y, a.z)
    const aim = eye.clone().addScaledVector(f, 6)
    if (menu) {
      this.intro = 1
      const origin = groundPoint(START)
      const slide = still ? 0 : Math.sin(seconds * 0.065) * 0.27
      this.titlePosition.set(
        origin.x + (portrait ? 2.71 : 1.95) + slide,
        origin.y + (portrait ? 2.44 : 2.88),
        origin.z + 6.5,
      )
      this.titleAim.set(
        origin.x + (portrait ? -0.32 : -2.6),
        origin.y + (portrait ? 2.61 : 1.65),
        origin.z + (portrait ? -0.4 : 0.8),
      )
    } else this.intro = still ? 0 : Math.max(0, this.intro - dt * 1.08)
    const blend = smooth(0, 1, this.intro)
    cam.position.copy(eye).lerp(this.titlePosition, blend)
    cam.position.y = Math.max(
      cam.position.y,
      0.274,
      game.contacts.ground(cam.position.x, cam.position.z) + 0.265,
    )
    cam.lookAt(aim.lerp(this.titleAim, blend))
    const rollAngle = still ? 0 : roll * (1 - 0.86 * third) * (1 - blend)
    cam.rotateZ(rollAngle)
    const vFov = (portrait ? mix(71, 60, third) : mix(61, 53.6, third)) + 4.5 * shift
    const horCap = (360 / Math.PI) * Math.atan(Math.tan(0.925) / cam.aspect)
    const fov = mix(Math.min(vFov, Math.max(42, horCap)), portrait ? 62 : 52, blend)
    if (Math.abs(cam.fov - fov) > 0.001) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    Object.assign(this.contact, { requested: request, actual: safeLength, blocked: limit, roll: rollAngle })
    return (third < 0.19 || safeLength < 1.17) && blend < 0.15
  }
}
