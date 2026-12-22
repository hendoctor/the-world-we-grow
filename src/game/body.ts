import type { Actor, Hero } from './contracts'
import { clamp, mix } from './math'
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
    stride: 1.85,
    sprint: 2.98,
    strideTime: 0.49,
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
    stride: 2.22,
    sprint: 3.56,
    strideTime: 0.535,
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
export function stride(id: Hero, sprint: number) {
  const b = builds[id]
  return mix(b.stride, b.sprint, clamp(sprint))
}
export function stanceTime(id: Hero, sprint: number) {
  return mix(0.5, id === 'redwood' ? 0.325 : 0.305, clamp(sprint))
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
