import * as T from 'three'
import { Batch, type RGB, v } from './geometry'
import { smooth, TAU } from '../game/math'

/** One persistent indexed skin for all the moving bark, including rootlets.
 * The rings share their original grain coordinates and transport a frame
 * down each curved limb. Nothing in the render graph owns game state. */
export class LiveWood {
  private batch = new Batch()
  private vertices!: T.BufferAttribute
  private normals!: T.BufferAttribute
  private uv!: T.BufferAttribute
  private tangent = v()
  private u = v()
  private w = v()

  add(radii: number[], color: RGB, sides = 7, flatten = 1, soil = 0, buds = false) {
    const base = this.batch.count
    const knots = radii.map((_, i) => v(0, i * 0.2, 0))
    const seed = base * 0.43
    this.batch.limb(knots, radii, color, sides, seed % 1, 0, 0.52)
    // The live arm and its fine tips carry pale, freshly exposed grain.
    // Negative Y marks spring growth for the figure's bark shader.
    for (let k = base; k < this.batch.count; k++) {
      const along = Math.floor((k - base) / (sides + 1)) / (radii.length - 1)
      this.batch.aux[k * 4] = 1
      if (soil) this.batch.aux[k * 4 + 1] = -2
      else {
        this.batch.aux[k * 4 + 1] = -1
        this.batch.aux[k * 4 + 2] = (buds ? 0.32 : 0.13) + along * 0.19
      }
    }
    // The lower root fibres remain earth-stained as they bend and lift.
    if (soil)
      for (let k = base; k < this.batch.count; k++) {
        const t = Math.floor((k - base) / (sides + 1)) / (radii.length - 1)
        const shade = 1 - soil * smooth(0.24, 0.84, t)
        for (let i = 0; i < 3; i++) this.batch.color[3 * k + i] *= shade
      }
    // Exposed spring growth on the closing fingers transitions from
    // old bark to pale sapwood. This stays part of the same indexed skin.
    if (buds)
      for (let k = base; k < this.batch.count; k++) {
        const t = smooth(0.04, 0.85, Math.floor((k - base) / (sides + 1)) / (radii.length - 1))
        const stripe = 0.86 + 0.14 * Math.cos(((k - base) * TAU * 2) / sides)
        const fresh = [1, 0.81, 0.48]
        for (let ch = 0; ch < 3; ch++)
          this.batch.color[k * 3 + ch] = (1 - t) * this.batch.color[k * 3 + ch] + t * fresh[ch] * stripe
      }
    // A fifth harmonic shifts the centre of six-vertex rings.
    const ridges = sides < 7 ? 2 : 5
    const ring = Array.from({ length: sides + 1 }, (_, j) => {
      const a = (j * TAU) / sides
      return {
        x: Math.cos(a),
        y: Math.sin(a),
        scale: 1 + 0.085 * Math.cos(3 * a + seed) + 0.042 * Math.sin(ridges * a - seed),
      }
    })
    return (path: T.Vector3[], width = 1) => {
      const { u, w, tangent: t, vertices, normals, uv } = this
      u.set(1, 0, 0)
      let arc = 0
      for (let i = 0; i < path.length; i++) {
        const p = path[i]
        t.subVectors(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]).normalize()
        if (t.lengthSq() < 1e-6) t.set(0, -1, 0)
        if (Math.abs(u.dot(t)) > 0.98) u.set(0, 0, 1)
        if (Math.abs(u.dot(t)) > 0.98) u.set(0, 1, 0)
        w.crossVectors(t, u).normalize()
        u.crossVectors(w, t).normalize()
        if (i) arc += p.distanceTo(path[i - 1])
        for (let j = 0; j <= sides; j++) {
          const s = ring[j],
            r = radii[i] * width * s.scale
          const dx = u.x * s.x + w.x * s.y,
            dy = u.y * s.x + w.y * s.y,
            dz = u.z * s.x + w.z * s.y
          const k = base + i * (sides + 1) + j
          vertices.setXYZ(k, p.x + dx * r, p.y + dy * r * flatten, p.z + dz * r)
          normals.setXYZ(k, dx, dy / flatten, dz)
          uv.setY(k, arc / 0.83 + (seed % 1))
        }
      }
    }
  }
  make(mat: T.Material) {
    const mesh = this.batch.mesh(mat)
    this.vertices = mesh.geometry.getAttribute('position') as T.BufferAttribute
    this.normals = mesh.geometry.getAttribute('normal') as T.BufferAttribute
    this.uv = mesh.geometry.getAttribute('uv') as T.BufferAttribute
    for (const attr of [this.vertices, this.normals, this.uv]) attr.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled = false
    this.batch = new Batch()
    return mesh
  }
  changed() {
    this.vertices.needsUpdate = this.normals.needsUpdate = this.uv.needsUpdate = true
  }
}
