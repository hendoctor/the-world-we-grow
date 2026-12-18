import { clamp, damp, mix, smooth, TAU } from '../game/math'
import type { Visitor } from './species'

const fraction = (x: number) => x - Math.floor(x)
const shift = (a: number, b: number, t: number) => a + t * (fraction(b - a + 0.5) - 0.5)
const inAir = (a: number, b: number, t: number) => Math.sin(Math.PI * clamp((t - a) / (b - a))) ** 2

// Author the four support schedules in cycles, not frames. Front L/R,
// rear L/R. Contacts pair diagonally for a trot. The hind pair bunches
// together as a cottontail leaves the ground.
const walk = {
  deer: [0, 0.5, 0.736, 0.236],
  fox: [0, 0.5, 0.725, 0.225],
  bear: [0, 0.5, 0.823, 0.323],
  rabbit: [0, 0.036, 0.245, 0.267],
}
const run = {
  deer: [0, 0.052, 0.334, 0.399],
  fox: [0, 0.071, 0.333, 0.391],
  bear: [0, 0.5, 0.798, 0.298],
  rabbit: [0, 0.032, 0.212, 0.223],
}
const trot = [0, 0.5, 0.5, 0]
export function frequency(a: Visitor) {
  const v = a.speed
  switch (a.kind) {
    case 'deer':
      return mix(0.79 + v * 0.46, 1.48 + 0.102 * v, a.gallop)
    case 'fox':
      return mix(1.25 + v * 0.75, 2.13 + 0.18 * v, a.gallop)
    case 'bear':
      return 0.581 + 0.376 * v
    case 'rabbit':
      return 1.48 + 0.58 * v
  }
}
export function rhythm(a: Visitor, dt: number) {
  const v = a.speed
  a.motion = damp(
    a.motion,
    Math.max(
      smooth(0.015, a.kind === 'rabbit' ? 0.171 : 0.34, v),
      smooth(0.19, 0.95, Math.abs(a.turn)) * 0.76,
    ),
    16,
    dt,
  )
  const quick =
    a.kind === 'rabbit'
      ? smooth(0.03, 0.48, v)
      : a.kind === 'fox'
        ? smooth(1.83, 3.08, v)
        : smooth(1.56, 3.46, v)
  a.gallop = damp(a.gallop, quick, 12, dt)
  const f = frequency(a)
  a.phase = fraction(a.phase + dt * f * smooth(0.025, 0.63, a.motion))
}
export function weight(a: Visitor) {
  const p = a.phase,
    r = a.kind === 'rabbit',
    bear = a.kind === 'bear',
    fox = a.kind === 'fox'
  const high = r ? 0.079 : fox ? 0.071 : 0.188,
    leg = a.motion
  const flight = bear ? 0 : r ? mix(0.28, 1, smooth(0.0, 2.12, a.speed)) : a.gallop
  const suspension = leg * flight * (inAir(r ? 0.46 : 0.595, 1, p) + 0.13 * inAir(0.242, 0.336, p))
  const bounce = high * suspension
  const pitch = flight * leg * (r ? 0.223 : fox ? 0.108 : 0.135) * Math.cos(TAU * (p - 0.585))
  const lift =
    leg * (0.5 - 0.5 * Math.cos(2 * TAU * (p - 0.06))) * (r ? 0.008 : bear ? 0.034 : fox ? 0.022 : 0.041)
  return { lift: lift * (1 - 0.74 * flight) + bounce, pitch, flight: suspension }
}
export function stride(a: Visitor, k: number) {
  const bear = a.kind === 'bear',
    rabbit = a.kind === 'rabbit',
    fox = a.kind === 'fox'
  let start = walk[a.kind][k]
  if (fox) start = shift(start, trot[k], smooth(0.48, 1.11, a.speed))
  start = shift(start, run[a.kind][k], a.gallop)
  const t = fraction(a.phase - start)
  const duty = bear
    ? mix(0.72, 0.54, smooth(0.17, 1.81, a.speed))
    : rabbit
      ? mix(0.246, 0.125, smooth(0.26, 2.64, a.speed))
      : mix(fox ? mix(0.634, 0.482, smooth(0.5, 1.5, a.speed)) : 0.626, fox ? 0.204 : 0.184, a.gallop)
  const swing = clamp((t - duty) / (1 - duty))
  const step = t < duty
  const stride = a.speed / Math.max(0.05, frequency(a) * smooth(0.025, 0.63, a.motion))
  const reach = Math.min(rabbit ? 0.094 : fox ? 0.165 : bear ? 0.453 : 0.382, stride * duty * 0.5)
  const ext = (step ? 1 - (2 * t) / duty : 2 * smooth(0, 1, swing) - 1) * reach
  const hind = k > 1
  const drive = a.gallop * a.motion
  // Reach back as the hind feet push off, then fold the heel under the
  // pelvis. Front legs unfold late and start sweeping back before landing.
  const back = rabbit
    ? hind
      ? 0.131
      : 0.022
    : fox
      ? hind
        ? 0.165
        : 0.063
      : bear
        ? 0.036
        : hind
          ? 0.291
          : 0.124
  const ahead = rabbit
    ? hind
      ? 0.034
      : 0.045
    : fox
      ? hind
        ? 0.068
        : 0.151
      : bear
        ? 0.018
        : hind
          ? 0.088
          : 0.265
  const arc = (centre: number, width: number) =>
    Math.cos(Math.PI * 0.5 * clamp((swing - centre) / width, -1, 1)) ** 2
  const swingTuck = Math.sin(Math.PI * swing)
  const extra =
    drive *
    (ahead * arc(hind ? 0.696 : 0.814, hind ? 0.303 : 0.186) -
      back * arc(hind ? 0.245 : 0.202, hind ? 0.245 : 0.202))
  const amplitude = rabbit ? 0.032 : fox ? 0.042 : bear ? 0.088 : 0.091
  const fold = rabbit ? 0.005 : fox ? 0.047 : bear ? 0.012 : 0.104
  const h = (amplitude + fold * drive) * swingTuck ** 1.25 * a.motion
  return { t, duty, step, swing, ext: ext + extra, lift: h }
}
