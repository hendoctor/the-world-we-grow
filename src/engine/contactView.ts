import * as T from 'three'
import { lanes, sections, type StreamField } from '../game/streamField'
import { bendEnvelope } from '../game/response'
import { clamp, TAU } from '../game/math'
import { reachStart, reachEnd } from '../world/bridge'
import type { Adventure } from '../game/adventure'
import type { Mats } from './material'
import type { Lighting, Tier } from './lighting'
import { DriftLeaves } from './driftLeaves'
import { Batch, rgb, v } from './geometry'

const taps = 6
const vectors = () => ({ value: Array.from({ length: taps }, () => new T.Vector4()) })
export function contactUniforms() {
  const map = new T.DataTexture(new Uint8Array(lanes * sections * 4), lanes, sections, T.RGBAFormat)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return {
    bendOrigins: vectors(),
    bendForces: vectors(),
    rings: vectors(),
    strokes: vectors(),
    reachFlow: { value: map },
    reachRange: { value: new T.Vector4(reachStart, reachEnd, 0, 0) },
    pulse: { value: new T.Vector2() },
    rippleCount: { value: 0 },
  }
}

const capacity = 76,
  vertices = 28,
  indices = 108

/** One optional draw call, no particle scene nodes. Age in simulation time
 * keeps droplets, water rings and plant tips synchronized across pause/FPS. */
export class ContactView {
  readonly spray: T.Mesh
  readonly leaves: DriftLeaves
  private readonly points: number[]
  private previous?: StreamField
  private generation = -1
  constructor(
    m: Mats,
    private l: Lighting,
  ) {
    this.leaves = new DriftLeaves(m)
    const b = new Batch()
    for (let i = 0; i < capacity; i++)
      b.rock(v(), 1, 1.65, 1, i, rgb(i % 3 === 1 ? 0x72939d : i % 3 === 2 ? 0x98b4bf : 0xc8d9df), 6, 3)
    this.points = b.pos
    this.spray = b.mesh(m.city)
    this.spray.layers.set(0)
    this.spray.frustumCulled = false
    this.spray.visible = false
  }
  update(g: Adventure, tier: Tier, still: boolean) {
    const l = this.l
    const { trail, reach } = g.contacts.bodies
    const field = reach?.field
    if (field && (this.previous !== field || field.revision !== this.generation)) {
      l.reachFlow.value.image.data.set(field.pixels)
      l.reachFlow.value.needsUpdate = true
      this.generation = field.revision
    }
    this.previous = field
    l.pulse.value.set(field?.crest ?? 0, field?.pulse ?? 0)
    l.reachRange.value.z = field?.flux ?? 0
    l.reachRange.value.w = field ? 1 : 0
    const light = tier === 'software' || tier === 'light'
    this.leaves.update(g, light)
    for (let i = 0; i < taps; i++) {
      const e = trail.plants.at(-i - 1)
      const force = l.bendForces.value[i],
        origin = l.bendOrigins.value[i]
      if (!e) {
        force.set(0, 0, 0, 0)
        continue
      }
      const amount = bendEnvelope(e, trail.now) * (still ? 0.35 : 1)
      origin.set(e.position.x, e.position.y, e.position.z, 0.8 + e.amplitude * 0.55)
      force.set(e.direction.x, e.direction.z, amount, e.radial)
    }
    const pos = this.spray.geometry.getAttribute('position') as T.BufferAttribute
    let count = 0,
      rings = 0
    for (let n = trail.water.length - 1; n >= 0 && rings < (light ? 5 : taps); n--) {
      const e = trail.water[n],
        t = trail.now - e.at
      if (t < 0 || t >= e.lifetime) continue
      const dir = e.direction
      const energy = e.amplitude * (still ? 0.64 : 1)
      const centre = e.centre ?? e.position
      const { x, z } = centre
      const age = t / e.lifetime
      l.rings.value[rings].set(centre.x, centre.z, age, energy)
      l.strokes.value[rings++].set(dir.x, dir.z, e.reach, e.radial)
      if (still || !e.spray || t > 0.92) continue
      const drops = light ? Math.ceil(e.spray * 0.84) : e.spray
      const seed = e.at * 1.59
      for (let i = 0; i < drops && count < (light ? 50 : capacity); i++) {
        const angle = i * 2.39996 + seed
        const random = 0.5 + 0.5 * Math.sin(i * 11.73 + seed * 1.34)
        const falloff = 0.5 + 0.5 * Math.cos(i * TAU * 0.39 + seed)
        // The first crest throws a thin, broken sheet up and out. It
        // pinches into free ballistic drops, then falls back into the wake.
        const sheet = i % 3 === 1 && e.radial > 0.8
        const rise =
          (0.56 + 0.44 * falloff) *
          (1.43 + 3.63 * energy) *
          Math.min(1, 0.54 + 0.66 * e.radial) *
          (sheet ? 0.78 : 1)
        const y = 0.035 + rise * t - 4.905 * t * t
        if (y <= 0.027) continue
        const d = 0.29 + 0.18 * energy + t * (1.14 + random * 2.03) * energy
        const carry = e.motion === 'sprint' ? -0.095 : 0.24
        const dx = Math.cos(angle) * d + e.velocity.x * t * carry
        const dz = Math.sin(angle) * d + e.velocity.z * t * carry
        const size = (0.011 + 0.024 * random) * clamp(1.34 - age * 1.7) * Math.min(1, 1.54 * energy)
        const crest = sheet ? clamp((0.43 - t) * 8) : 0
        for (let k = count * vertices; k < (count + 1) * vertices; k++) {
          const l = 3 * k
          const base = crest * clamp(0.5 - this.points[l + 1] * 0.31)
          const scale = size * (1 + base * 1.23)
          pos.setXYZ(
            k,
            x + dx * (1 - base * 0.35) + this.points[l] * scale,
            y * (1 - base * 0.94) + this.points[l + 1] * size,
            z + dz * (1 - base * 0.35) + this.points[l + 2] * scale,
          )
        }
        count++
      }
    }
    l.rippleCount.value = rings
    this.spray.visible = count > 0
    if (count) {
      this.spray.geometry.setDrawRange(0, count * indices)
      pos.addUpdateRange(0, count * vertices * 3)
      pos.needsUpdate = true
    }
  }
}
