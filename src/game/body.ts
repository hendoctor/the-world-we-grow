import type { Actor, Hero } from './contracts'
import { clamp, mix, smooth } from './math'
import { trunkRadius } from '../world/bridge'
import { tunnelWeight } from './bridge'

// World metres, from the soles. The crown is flexible. The moving chest
// collider, weight-bearing feet and the branch socket travel with growth.
// Both can fold into the same old passage. Strength, speed, vertical impulse
// and reach belong to the chapter, never to the chosen character.
export const builds = {
  cedar: {
    height: 2.32,
    eyes: 1.88,
    hip: 0.93,
    shoulder: 1.41,
    shoulderX: 0.227,
    stem: 0.35,
    half: 0.55,
    stance: 0.16,
    stride: 2.16,
    sprint: 3.22,
    push: 53,
    sprintTime: 0.235,
    flipTime: 0.45,
    landing: 0.218,
    elbow: 0.335,
    forearm: 0.336,
    thigh: 0.437,
    shin: 0.424,
  },
  redwood: {
    height: 2.96,
    eyes: 2.395,
    hip: 1.28,
    shoulder: 2.025,
    shoulderX: 0.348,
    stem: 0.402,
    half: 0.723,
    stance: 0.211,
    stride: 2.51,
    sprint: 3.72,
    push: 47,
    sprintTime: 0.27,
    flipTime: 0.485,
    landing: 0.265,
    elbow: 0.464,
    forearm: 0.454,
    thigh: 0.59,
    shin: 0.579,
  },
} as const
export function sizeAt(growth: number) {
  return 1 + 0.38 * (clamp(growth) - 0.5)
}
// A full stick covers more ground at a jog, with the same maximum
// sweep at each growth stage. Both guardians can clear the same gaps.
export const sprintScale = 7.35 / 4.5
export const wadingScale = 0.77
export const jogSpeed = (growth: number) => 4.5 * (1 - ((clamp(growth) - 0.5) * 0.96) / 3.5)
export const runBlend = (growth: number, speed: number) =>
  clamp((speed / jogSpeed(growth) - 1) / (sprintScale - 1))
// Wakes and footsteps follow actual travel during both parts of a
// transition, including the last long stride after Shift is released.
export function fastStride(growth: number, speed: number, wet: boolean) {
  return speed > jogSpeed(growth) * (wet ? wadingScale : 1) * 1.1
}
export function stride(id: Hero, sprint: number) {
  const b = builds[id]
  return mix(b.stride, b.sprint, clamp(sprint))
}
export function stanceTime(id: Hero, sprint: number) {
  return mix(0.5, id === 'redwood' ? 0.325 : 0.305, clamp(sprint))
}
// Use actual travel for phase. Shorten the whole cycle for a careful
// stick movement instead of shrinking only the visible leg swing.
export function gaitAt(a: Actor) {
  const speed = Math.hypot(a.vx, a.vz)
  const fast = runBlend(a.growth, speed)
  const reach = mix(0.36, 1, smooth(0, jogSpeed(a.growth), speed))
  return { speed, fast, span: stride(a.id, fast) * reach, stance: stanceTime(a.id, fast) }
}
// The foot crosses its contact marker between ticks. Account for the
// fraction of the step already travelled when placing it on the ground.
export function footContact(a: Actor) {
  const { speed, span, stance } = gaitAt(a)
  const count = Math.floor(a.gait * 2)
  const index = count % 2
  const across = (index ? 1 : -1) * builds[a.id].stance * sizeAt(a.growth)
  const lead = (span * (stance * 0.5 - (a.gait - count * 0.5))) / Math.max(speed, 0.01)
  return {
    x: a.x + across * Math.cos(a.yaw) + a.vx * lead,
    z: a.z + across * Math.sin(a.yaw) + a.vz * lead,
    index,
    stance,
  }
}
// A heel reaching over the edge of a gap is unsupported. Keep the
// leg at its normal extension instead of snapping it down the drop.
export function soleHeight(y: number, surface: number) {
  return surface < y - 0.27 ? y : Math.min(surface, y + 0.26)
}
export function body(a: Actor) {
  const b = builds[a.id],
    scale = sizeAt(a.growth)
  const fold = tunnelWeight(a, 5.1)
  const red = a.id === 'redwood'
  const radius = mix(b.stem * scale, 0.35, fold)
  const half = mix(b.half * scale, 0.55, fold)
  return {
    radius,
    half,
    centre: half + radius + 0.07,
    // A shared outer sweep protects the shoulders and preserves safe saves.
    sweep: trunkRadius + (red ? 0.032 * (1 - fold) : 0),
    top: Math.max(2, 2 * (radius + half)),
    eyes: b.eyes * scale,
    // The bent elbow draws in below the chest as the roots seat.
    socket:
      (2.2 + 1.8 * clamp(a.growth)) * 0.413 - 0.12 * a.grip + (red ? 0.16 * (1 - fold) * (1 - a.grip) : 0),
  }
}
