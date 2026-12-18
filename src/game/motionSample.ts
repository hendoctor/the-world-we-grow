import { STEP, type Actor } from './contracts'
import type { Point } from './math'
import { traits } from './motion'

/** Feet in world metres, +Y up. One independent value per simulation tick. */
export interface MotionSample {
  readonly tick: number
  readonly dt: number
  readonly previous: Readonly<Point>
  readonly current: Readonly<Point>
  /** Actual travel / dt, including support, sliding, climbing and mantle motion. */
  readonly velocity: Readonly<Point>
  readonly grounded: boolean
  readonly landed: boolean
  readonly mass: number
  /** Positive, downward speed just before support arrested the fall, m/s. */
  readonly landingSpeed: number
  /** Positive impulse magnitude delivered to the support in -Y, N s. Apply once. */
  readonly landingImpulse: number
}
export const feet = ({ x, y, z }: Point): Readonly<Point> => Object.freeze({ x, y, z })
export function sampleMotion(
  tick: number,
  previous: Readonly<Point>,
  a: Actor,
  landingSpeed = 0,
): MotionSample {
  const current = feet(a)
  const mass = traits(a.growth).mass
  const velocity = Object.freeze({
    x: (current.x - previous.x) / STEP,
    y: (current.y - previous.y) / STEP,
    z: (current.z - previous.z) / STEP,
  })
  return Object.freeze({
    tick,
    dt: STEP,
    previous,
    current,
    velocity,
    grounded: a.grounded,
    landed: landingSpeed > 0,
    mass,
    landingSpeed,
    landingImpulse: mass * landingSpeed,
  })
}
