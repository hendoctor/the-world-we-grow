import * as T from 'three'
import { clamp, random, TAU } from '../game/math'
import { flowing } from '../game/chapter'
import type { Adventure } from '../game/adventure'
import type { StreamField } from '../game/streamField'
import { middle, width } from '../world/basin'
import { inReach, throat } from '../world/bridge'
import { Batch, v, rgb, tint } from './geometry'
import type { Mats } from './material'

const count = 30
// A few dropped alder leaves give the current a scale even without sound.
// This is passive advection, independent of chapter cues and the old straw.
// Transient cosmetic positions never feed back into the world or the save.
export class DriftLeaves {
  readonly mesh: T.Mesh
  private clock = 0
  private previous?: StreamField
  private readonly rest: number[]
  private readonly leaves = Array.from({ length: count }, () => ({ x: 0, z: 0, spin: 0, age: 0, life: 0 }))
  private dice = random(5127)
  constructor(m: Mats) {
    const batch = new Batch()
    for (let i = 0; i < count; i++) {
      const colour = rgb([0xb1833d, 0x82542a, 0xa18a42, 0xa86934, 0x798d43][i % 5])
      const d = 0.048 + this.dice() * 0.041
      const k = batch.count
      const face = v(0, 1, 0)
      for (const [x, z, b] of [
        [0, -1, 1.05],
        [-0.44, -0.19, 0.82],
        [-0.35, 0.53, 0.67],
        [0, 1.32, 1.06],
        [0.38, 0.26, 1.12],
        [0.41, -0.22, 0.94],
      ])
        batch.vertex(v(x * d, Math.abs(x) * 0.017, z * d), face, x, z, tint(colour, b))
      batch.quad(k, k + 1, k + 2, k + 3)
      batch.quad(k, k + 3, k + 4, k + 5)
    }
    this.rest = batch.pos
    this.mesh = batch.mesh(m.city)
    this.mesh.visible = false
    this.mesh.layers.set(0)
    this.mesh.frustumCulled = false
  }
  update(g: Adventure, low: boolean) {
    const d = g.contacts.bodies
    const field = d.reach?.field
    this.mesh.visible = !!field && inReach(g.actor, 13)
    if (!field || !this.mesh.visible) {
      this.previous = undefined
      return
    }
    const init = field !== this.previous
    if (init) this.dice = random(5127)
    this.previous = field
    const dt = init ? 0 : clamp(d.trail.now - this.clock, 0, 0.65)
    this.clock = d.trail.now
    if (!dt && !init) return
    const pos = this.mesh.geometry.getAttribute('position') as T.BufferAttribute
    const n = low ? 18 : count
    const open = flowing(g.story)
    for (let i = 0; i < n; i++) {
      const p = this.leaves[i]
      if (init || p.age > p.life || -p.z > throat + 11) {
        const s = throat - 4.8 + this.dice() * (init ? 15.3 : 3.1)
        p.x = middle(s) + (this.dice() - 0.5) * 1.34 * width(s)
        p.z = -s
        p.spin = this.dice() * TAU
        p.age = init ? 0.6 : 0
        p.life = 10 + this.dice() * 10
      }
      // Keep travel below a few texture cells even on the software tier.
      const steps = Math.max(1, Math.ceil(dt * 12))
      for (let j = 0; j < steps; j++) {
        const f = field.current(p.x, p.z),
          t = dt / steps
        p.x += t * f.x
        p.z += t * f.z
        p.spin += t * (0.19 + f.x * 1.38 + f.foam * (i % 2 === 0 ? 2.81 : -2.22))
        p.age += t * (f.z > -0.06 ? 4 : 1)
      }
      const size = d.wet(p, open) ? clamp(Math.min(p.age * 2, (p.life - p.age) * 1.5, throat + 11 + p.z)) : 0
      const a = Math.cos(p.spin) * size,
        b = Math.sin(p.spin) * size
      for (let k = i * 6; k < (i + 1) * 6; k++) {
        const q = k * 3
        pos.setXYZ(
          k,
          p.x + this.rest[q] * a + this.rest[q + 2] * b,
          0.015 + this.rest[q + 1],
          p.z - this.rest[q] * b + this.rest[q + 2] * a,
        )
      }
    }
    this.mesh.geometry.setDrawRange(0, n * 12)
    pos.needsUpdate = true
  }
}
