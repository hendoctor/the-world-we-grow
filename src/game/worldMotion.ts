import { brushAt } from '../world/understory'
import type { Adventure } from './adventure'
import { fastStride } from './body'
import type { MotionSample } from './motionSample'

/** Subscribe once for each Adventure (including Continue). This is a consumer
 * of the movement lane's MotionSample. The renderer never replays contacts. */
export function worldMotion(game: Adventure) {
  let tick = -1
  let supported = game.motion.grounded
  let inWater = supported && game.water && game.actor.y <= 0.03
  return (sample: MotionSample) => {
    if (sample.tick <= tick) return
    tick = sample.tick
    const actor = game.actor
    const contacts = game.contacts
    const trail = contacts.bodies.trail
    trail.advance(sample.tick * sample.dt)
    const walking = supported && sample.grounded
    const launch = supported && !sample.grounded && sample.velocity.y > 1
    supported = sample.grounded
    // Hanging or a controlled mantle is not a foot strike. Ignore abnormal
    // lateral jumps caused by restoring an overlapping older checkpoint.
    if (game.traverse.hanging || game.traverse.mantling) {
      inWater = false
      return
    }
    const { current, previous, velocity, grounded, landed, mass } = sample
    const speed2 = velocity.x ** 2 + velocity.z ** 2
    if (landed) contacts.landed(actor, sample, -sample.landingImpulse)
    // A landing consumes this tick's one collision impulse. Continuing to
    // run into something on the next tick will still engage the side sweep.
    else if (grounded && speed2 > 0.2 && speed2 <= 100) contacts.sweep(actor, sample)
    if (speed2 > 100 && !landed) return
    // Use measured vertical travel through water. At bed contact the
    // resolved Y travel can be tiny, so retain the approach speed instead.
    const wet = game.water && (launch ? previous.y : current.y) <= 0.03
    // Only a grounded crossing creates a shoreline accent. Jumps already
    // have a measured event at the water surface, including deep entries.
    if (walking && !landed && wet !== inWater && speed2 > 0.01) game.cue(wet ? 'water-in' : 'water-out')
    inWater = grounded && wet
    const v = landed ? { ...velocity, y: -sample.landingSpeed } : grounded ? { ...velocity, y: 0 } : velocity
    const stem = trail.track(
      current,
      v,
      mass,
      fastStride(actor.growth, Math.sqrt(speed2), wet),
      wet,
      grounded,
      launch,
      landed && sample.landingSpeed > 0.6,
    )
    if (stem && !wet) stem.brush = brushAt(stem.position)
  }
}
