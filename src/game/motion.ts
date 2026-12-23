import { body, builds, gaitAt, jogSpeed, placeFeet, sprintScale, wadingScale } from './body'
import type { Hero } from './contracts'
import { belowDeck, nearBridge, soffit, trunkHeight, vaultNormal } from './bridge'
import type { Actor, Intent, Surface } from './contracts'
import { STEP } from './contracts'
import type { Contacts } from './contacts'
import type { Branch } from './grapple'
import { add, dot, gap, length, mul, nearest, perp, slide, sub, unit, type Capsule } from './collision'
import { type XZ, clamp, distance, direction, wrap } from './math'
import { clampToBasin, groundPoint } from '../world/basin'
import { fallen } from '../world/landmarks'

import { trunkRadius } from '../world/bridge'
export const radius = trunkRadius
export const travel = 6.35
export { sprintScale }
const axis = unit(sub(fallen.b, fallen.a))
export const approach = (from: number, to: number, max: number) =>
  Math.abs(to - from) <= max + 1e-10 ? to : from + Math.sign(to - from) * max
export function traits(growth: number) {
  const g = clamp(growth)
  return {
    height: 2.2 + 1.8 * g,
    mass: 60 + 160 * g * g,
    // Full stick is an athletic jog. Short deflections still allow fine footwork.
    speed: jogSpeed(g),
    length: 1.9 + 1.1 * g,
    eyes: 1.38 + g,
  }
}
export function spawn(p: XZ, yaw = 0, growth = 0.5, id: Hero = 'cedar'): Actor {
  return {
    ...groundPoint(p),
    id,
    yaw,
    vx: 0,
    vy: 0,
    vz: 0,
    gait: 0,
    sprinting: false,
    braking: false,
    grounded: true,
    grip: 0,
    extension: 0,
    strain: 0,
    coyote: 0.1,
    jumpBuffer: 0,
    jumps: 0,
    jumpHeld: false,
    flip: 0,
    flightTime: 0,
    throwTime: 0,
    impact: 0,
    growth,
    growthGoal: growth,
  }
}
export function logBody(offset: number): Capsule {
  return { id: 'windfall', a: add(fallen.a, axis, offset), b: add(fallen.b, axis, offset), radius: fallen.r }
}
export function bodies(world: Surface, point: XZ, offset: number, margin = 9) {
  const shapes: Capsule[] = []
  for (const c of world.cylinders(point.x, point.z)) {
    if (distance(point, c) < margin + c.r) shapes.push({ a: c, b: c, radius: c.r, id: 'trunk', source: c })
  }
  for (const b of world.barriers) {
    if (
      b.tag !== 'fallen' &&
      point.z > Math.min(b.a.z, b.b.z) - margin - b.r &&
      point.z < Math.max(b.a.z, b.b.z) + margin + b.r
    )
      shapes.push({ id: b.tag, a: b.a, b: b.b, radius: b.r, source: b })
  }
  if (Math.abs(fallen.a.z - point.z) < margin + 3) shapes.push(logBody(offset))
  return shapes
}
export function safe(world: Surface, p: XZ, offset: number) {
  return !bodies(world, p, offset).some((c) => gap(p, c) < radius - 0.002)
}
export function touchingLog(p: XZ, offset: number) {
  return gap(p, logBody(offset)) < 2.6
}
export interface Windfall {
  offset: number
  speed: number
  linked: boolean
  blocked: boolean
  manual?: boolean
}
export const stillLog = (): Windfall => ({ offset: 0, speed: 0, linked: false, blocked: false })

/** The branch supplies a pull only once the roots and branch have settled.
 * Swept leading cap prevents the windfall pushing through its operator. */
function roll(log: Windfall, a: Actor, branch: Branch, radius: number) {
  const body = logBody(log.offset)
  const goal = branch.direct?.roll
  log.linked = branch.driving && a.grounded && (goal !== undefined || log.offset < travel)
  const driving = log.linked && a.grip === 1
  if (driving) log.manual = goal !== undefined
  const remaining = goal === undefined ? travel - log.offset : goal - log.offset
  const speed =
    goal === undefined
      ? 1.26 + traits(a.growth).mass * 0.004
      : Math.abs(remaining) < 0.002
        ? 0
        : clamp(remaining * 9, -3.9, 3.9)
  const rate = log.manual ? (driving ? 14 : 22) : driving ? 3.2 : 5.6
  log.speed = approach(log.speed, driving ? speed : 0, STEP * rate)
  log.blocked = false
  if (log.speed !== 0) {
    // Either end can lead when reversing a drag. Sweep that end along the
    // track, taking up slack without crossing Cedar or snapping to a cursor.
    const sign = Math.sign(log.speed)
    const delta = sub(a, sign > 0 ? body.b : body.a),
      ahead = sign * dot(delta, axis),
      across = dot(delta, perp(axis))
    const pad = radius + body.radius
    const free =
      ahead > 0 && Math.abs(across) < pad
        ? Math.max(0, ahead - Math.sqrt(pad * pad - across * across) - 1e-5)
        : Infinity
    const edge = sign > 0 ? travel - log.offset : log.offset
    const room =
      driving && goal !== undefined && sign * remaining > 0 ? Math.min(edge, Math.abs(remaining)) : edge
    const wanted = Math.min(room, Math.abs(log.speed) * STEP)
    log.offset = clamp(log.offset + sign * Math.min(wanted, free), 0, travel)
    log.blocked = free < wanted
    if (log.blocked || wanted >= room) log.speed = 0
  }
  a.strain = approach(a.strain, driving ? 0.95 : Math.max(a.grip * 0.42, branch.tension * 0.69), STEP * 5.4)
}

export type Footfall =
  | 'jump'
  | 'flip'
  | 'land'
  | 'step'
  | 'grip'
  | 'unroot'
  | 'tug'
  | 'rolled'
  | 'coil'
  | 'reach-out'
  | 'catch'
  | 'miss'
// Heading and speed have different jobs. The stick can pivot immediately,
// while the push to a sprint builds over a load and release of each leg.
// Evaluate the curve from achieved speed so a collision, wet bank or
// mid-ramp reversal cannot bank an extra burst for the next step.
function drive(a: Actor, speed: number, jog: number, wet: boolean) {
  const b = builds[a.id]
  const extra = jog * (sprintScale - 1)
  const t = clamp((speed - jog) / extra)
  const push = (extra / b.sprintTime) * (0.68 + 0.54 * Math.sin(t * Math.PI))
  const start = b.push * (wet ? 0.9 : 1)
  return start + (push - start) * clamp((speed / jog - 0.58) / 0.42)
}

export function move(
  a: Actor,
  cmd: Intent,
  world: Surface,
  log: Windfall,
  water: boolean,
  branch: Branch,
  contacts?: Contacts,
  onLanding?: (downwardSpeed: number) => void,
): Footfall[] {
  const effects: Footfall[] = []
  const dt = STEP
  const m = traits(a.growth)
  const radius = body(a).sweep
  const oldGrip = a.grip,
    oldGait = a.gait,
    wasDown = a.grounded
  a.growth = approach(a.growth, a.growthGoal, dt * 0.06)
  a.impact = approach(a.impact, 0, dt / builds[a.id].landing)
  a.throwTime = approach(a.throwTime, 0, dt)
  const plant = cmd.grip ? 1 / 8 : 1 / 16
  a.grip = approach(a.grip, cmd.brace && a.grounded ? 1 : 0, cmd.brace ? plant : 1 / 10)
  a.extension = branch.busy
    ? branch.extension
    : approach(a.extension, cmd.reach ? 1 : 0, cmd.reach ? 1 / 14 : 1 / 12)
  if (oldGrip < 1 && a.grip === 1) effects.push('grip')
  if (oldGrip === 1 && a.grip < 1) effects.push('unroot')
  const press = cmd.jump && (!a.jumpHeld || cmd.jumpPressed)
  a.jumpHeld = cmd.jump
  const free = !cmd.brace && a.grip < 0.3 && !branch.target && !branch.direct
  a.coyote = wasDown ? 0.11 : Math.max(0, a.coyote - dt)
  a.jumpBuffer = free ? Math.max(0, a.jumpBuffer - dt) : 0
  const insideVault = !!contacts && belowDeck(a) && nearBridge(a, 0.65)
  if (press && free && !wasDown && a.jumps === 1 && !insideVault) {
    // A new vertical kick leaves the swept horizontal velocity and ordinary
    // air steering intact. Shallow water uses the same real bed contact.
    a.jumps = 2
    a.vy = 8.55 + 0.1 * Math.max(0, a.vy)
    a.jumpBuffer = a.coyote = a.flightTime = 0
    effects.push('flip')
  } else if (press && free && a.jumps === 0) a.jumpBuffer = 0.15
  if (a.jumpBuffer > 0 && a.coyote > 0 && free) {
    a.jumpBuffer = a.coyote = a.flightTime = 0
    a.jumps = 1
    a.launchY = a.y
    a.vy = 9.6
    a.grounded = false
    effects.push('jump')
  }
  const onWet = water && a.y < 0.03
  // Tension wins over running. Never multiply an analog diagonal by its length.
  const jog = m.speed * (onWet ? wadingScale : 1)
  const wasRunning = a.sprinting
  a.sprinting =
    cmd.sprint &&
    !cmd.brace &&
    !cmd.reach &&
    !branch.busy &&
    a.grip === 0 &&
    a.extension === 0 &&
    length(cmd.move) > 0.05
  const target = mul(
    cmd.move,
    ((a.sprinting ? sprintScale : 1) * jog * (1 - a.grip) * (cmd.brace ? 0 : 1)) /
      Math.max(1, length(cmd.move)),
  )
  const vel = { x: a.vx, z: a.vz }
  // Turn the heading on the input tick. Ramp only the speed, so a reversal
  // never spends a quarter second pushing the old way. In flight the vector
  // itself is rate-limited, including when releasing the stick mid-jump.
  const speedIn = length(vel)
  const wanted = length(target)
  const acceleration = drive(a, speedIn, jog, onWet)
  let next: XZ
  if (wasDown) {
    // Ease back into a jog on Shift release. A released stick, a grip or
    // a brace still brakes within the original stopping distance.
    const easing = !cmd.brace && !branch.busy && speedIn > jog && wanted >= jog - 0.001
    const brake = cmd.brace ? 132 : easing ? (jog * (sprintScale - 1)) / 0.15 : speedIn > jog ? 112 : 88
    const rate = wanted < speedIn ? brake : acceleration
    const pace = approach(speedIn, wanted, dt * rate)
    next = mul(unit(wanted > 0 ? target : vel), pace)
  } else {
    const diff = sub(target, vel)
    const change = dt * (wanted > 0 ? 26 : 17)
    next = length(diff) <= change ? target : add(vel, unit(diff), change)
    const limit = speedIn + acceleration * dt
    if (length(next) > limit) next = mul(unit(next), limit)
  }
  a.braking = (wasRunning || a.braking) && wanted < 0.001 && length(next) > 0.001
  const baseShapes = bodies(world, a, log.offset, 2.2)
  const nearby = contacts?.obstacles(a, baseShapes) ?? baseShapes
  // A valid Cedar checkpoint can be 32 mm inside Redwood’s wider sweep.
  // A cast starting inside a cylinder misses its entry, even at walking speed.
  const projected =
    contacts && nearby.length && (!a.grounded || nearby.length > baseShapes.length || radius > trunkRadius)
      ? contacts.separate(a, nearby, radius)
      : nearby
  const logShape = logBody(log.offset)
  const ground = (x: number, z: number) => contacts?.ground(x, z) ?? world.floor(x, z)
  const foot = ground(a.x, a.z)
  const above = a.y - foot > fallen.height - 0.055 || gap(a, logShape) < radius - 0.008
  const solid = above ? projected.filter((b) => b.id !== 'windfall') : projected
  let step = slide(a, next, radius, dt, solid)
  const qp = { x: step.position.x, z: step.position.z }
  clampToBasin(qp)
  let surface = contacts?.support(qp.x, qp.z, a.y) ?? world.floor(qp.x, qp.z)
  // Test the actual rise after the sweep. A short step has a walkable
  // landing beyond its riser. A steep continuous slope or a high face does
  // not. Project the latter onto the local contour and sweep that move too.
  const run = distance(a, qp)
  // The shallow lip just outside the arch is steeper than the open
  // bank. A planted wading step can climb it. Never grant extra reach
  // to an airborne approach, a vertical step or a solid obstacle.
  const wading = wasDown && a.grounded && onWet && nearBridge(a, 2.6) && a.y <= foot + 0.02
  const grade = wading && surface <= ground(qp.x, qp.z) + 0.02 ? 1.28 : 1.06
  const tooSteep = (rise: number, d: number) => rise > grade * d + 0.0001
  const under = !!contacts && belowDeck(a) && nearBridge(a, 1)
  const ceiling = (p: XZ) => (under ? soffit(p.x, p.z, radius) - trunkHeight : Infinity)
  const fits = (p: XZ, y: number) => Math.max(a.y, y) <= ceiling(p) + 1e-6
  if (run > 1e-7 && (tooSteep(surface - a.y, run) || !fits(qp, surface))) {
    const dir = unit(sub(qp, a))
    const ahead = add(qp, dir, 0.18)
    const maxRise = !a.grounded ? 0 : contacts && surface > ground(qp.x, qp.z) + 0.001 ? 0.32 : 0.22
    if (surface - a.y > maxRise || ground(ahead.x, ahead.z) > surface + 0.18 || !fits(qp, surface)) {
      const n = !fits(qp, surface)
        ? vaultNormal(a, qp, radius, ground)
        : unit({
            x: ground(qp.x + 0.046, qp.z) - ground(qp.x - 0.046, qp.z),
            z: ground(qp.x, qp.z + 0.046) - ground(qp.x, qp.z - 0.046),
          })
      // Accelerate along the contour. Re-projecting an already clipped
      // velocity every tick otherwise bleeds speed against a steep bank.
      let tangent = add(step.velocity, n, -dot(step.velocity, n))
      if (a.grounded && wanted > 0 && length(n) > 0) {
        const along = add(target, n, -dot(target, n))
        const axis = unit(along)
        const pace = Math.max(0, dot(vel, axis)) + acceleration * dt
        tangent = mul(axis, Math.min(length(along), pace))
      }
      step = slide(a, tangent, radius, dt, solid)
      qp.x = step.position.x
      qp.z = step.position.z
      clampToBasin(qp)
      surface = contacts?.support(qp.x, qp.z, a.y) ?? world.floor(qp.x, qp.z)
      if (tooSteep(surface - a.y, distance(qp, a)) || !fits(qp, surface)) {
        qp.x = a.x
        qp.z = a.z
        step.velocity = { x: 0, z: 0 }
        surface = contacts?.support(a.x, a.z, a.y) ?? foot
      }
    }
  }
  const cross = gap(qp, logShape)
  if (cross < radius - 0.015 && above) surface += fallen.height * (1 - 0.16 * clamp(cross / radius))
  const arrived = surface - a.y
  // Follow the bank downhill. Leaving the top of a log gives a short fall.
  const travelOnFoot = distance(a, qp)
  a.x = qp.x
  a.z = qp.z
  a.vx = step.velocity.x
  a.vz = step.velocity.z
  // A firm launch followed by a slightly longer descent. Keep short
  // step-downs and uncontrolled falls on their existing gravity curve.
  const gravity = a.jumps ? (a.vy > 0 ? 24.5 : 21.2) : 14.5
  a.vy = Math.max(-9.5, a.vy - gravity * dt)
  a.y += a.vy * dt
  // Upward motion can hit the vault, never the upper walking surface.
  const cap = ceiling(a)
  if (a.y > cap && cap >= surface) {
    a.y = cap
    a.vy = Math.min(0, a.vy)
  }
  if (a.y <= surface || (a.grounded && arrived > -0.27)) {
    if (!wasDown && a.vy < 0) onLanding?.(-a.vy)
    if (!wasDown && a.vy < -0.6) {
      a.impact = clamp(-a.vy / 7)
      effects.push('land')
    }
    a.y = surface
    a.grounded = true
    a.vy = 0
  } else a.grounded = false
  const speed = Math.hypot(a.vx, a.vz)
  if (a.grounded) {
    a.jumps = a.flightTime = a.flip = 0
    a.launchY = undefined
    // Land into a fresh stance. The impact is the only footfall on
    // that tick, including when a long jump passes a stride boundary.
    if (!wasDown) a.gait = Math.ceil(oldGait * 2) * 0.5
    else {
      // Start with the supporting foot below the hip. A stop can leave
      // either side mid-step. Don't play an extra step sound on restart.
      if (speedIn < 0.06 && speed >= 0.06) a.gait = Math.floor(oldGait * 2) * 0.5 + 0.25
      a.gait += travelOnFoot / gaitAt(a).span
    }
  } else {
    a.flightTime += dt
    a.flip = a.jumps === 2 ? clamp(a.flightTime / builds[a.id].flipTime) : 0
  }
  const stepDown = Math.floor(a.gait * 2) > Math.floor(oldGait * 2)
  if (wasDown && stepDown) effects.push('step')
  const prior = log.offset,
    linked = log.linked
  roll(log, a, branch, radius)
  if (!linked && log.linked) effects.push('tug')
  if (prior < travel && log.offset === travel) effects.push('rolled')
  const yaw = branch.target
    ? direction(a, branch.target.point)
    : log.linked
      ? direction(a, nearest(a, logBody(log.offset)))
      : a.extension > 0.1
        ? cmd.yaw
        : speed > 0.12
          ? Math.atan2(a.vx, -a.vz)
          : a.yaw
  const turn = branch.direct ? 0.21 : branch.target || a.grip ? 0.098 : a.grounded ? 0.46 : 0.31
  a.yaw = wrap(a.yaw + clamp(wrap(yaw - a.yaw), -turn, turn))
  if (!a.grounded || a.grip > 0) a.plants = undefined
  else placeFeet(a, stepDown)
  return effects
}
