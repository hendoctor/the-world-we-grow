import * as T from 'three'
import type { Adventure } from '../game/adventure'
import type { Bough } from '../game/grapple'
import { random, TAU, smooth, distance } from '../game/math'
import { Batch, at, rgb, radial, tint, v } from '../engine/geometry'
import type { Mats } from '../engine/material'

/** Authored low forks share one rig. The root of the fork never translates.
 * Endpoints in the simulation and the rendering use the same world units. */
export class LowFork {
  readonly group = new T.Group()
  private parts: { points: T.BufferAttribute; rest: Float32Array; weights: number[] }[] = []
  private previous?: Bough
  private load = NaN
  private swing = NaN
  constructor(m: Mats) {
    const wood = new Batch(),
      leaves = new Batch(),
      buds = new Batch(),
      r = random(1479)
    // Local -X is out along the host branch. The twig under the hanging
    // cones is the handhold and its origin is fixed at (-3.74,-1,0.24).
    const path = [
      v(),
      v(-0.47, 0.19, 0.12),
      v(-1.14, 0.18, 0.24),
      v(-1.84, 0.026, 0.195),
      v(-2.48, -0.17, 0.38),
      v(-2.98, -0.51, 0.34),
      v(-3.56, -0.73, 0.19),
      v(-3.74, -1, 0.24),
    ]
    wood.limb(path, [0.126, 0.116, 0.089, 0.07, 0.065, 0.051, 0.037, 0.027], rgb(0xa77b50), 8, 0.34)
    for (let i = 1; i <= 6; i++)
      for (const sign of [-1, 1]) {
        const pt = path[i],
          a = Math.PI + sign * (0.57 + r() * 0.41)
        const end = radial(pt, (0.77 + r() * 0.32) * (1 - i * 0.07), a, 0.2 + r() * 0.25)
        const mid = pt.clone().lerp(end, 0.52)
        mid.y -= 0.11
        wood.limb([pt, mid, end], [0.031, 0.016, 0.005], rgb(0xbe8c57), 5)
        for (let j = 0; j < 6; j++) {
          const start = pt.clone().lerp(end, j / 6)
          const aa = a + (j % 2 ? 1 : -1) * (0.35 + r() * 0.7)
          const tip = radial(start, 0.29 + r() * 0.22, aa, 0.12 + r() * 0.09)
          const half = v(-Math.sin(aa), r() - 0.55, Math.cos(aa)).multiplyScalar(0.167)
          leaves.card(start, tip, half, 6, tint(rgb(0x709960), 0.71 + 0.49 * r()), 0.042)
        }
      }
    const joint = path[7]
    for (const sign of [-1, 1]) {
      const end = at(joint, -0.19, 0.14, sign * 0.21)
      wood.limb([joint, at(joint, -0.134, 0.03, sign * 0.12), end], [0.04, 0.028, 0.008], rgb(0xc58f54))
      // Hang the cones below the handhold. The stem hinges at the
      // fork so the heavier seed cases trail the twig through a pull.
      const cone = at(end, -0.028, -0.34, 0)
      buds.pole(end, cone, 0.013, 0.008, rgb(0x986638), 5)
      buds.rock(cone, 0.079, 0.167, 0.081, sign, rgb(0x996035), 7, 5)
      for (let j = 0; j < 13; j++) {
        const p = radial(cone, 0.069, TAU * j * 0.38, 0.103 - j * 0.017)
        buds.rock(p, 0.042, 0.061, 0.044, j, rgb(j % 3 ? 0xc48a3e : 0xe4ae5f), 5, 3)
      }
      for (let i = 0; i < 3; i++) {
        const a = Math.PI + sign * (0.61 + i * 0.51)
        const q = radial(end, 0.28 + i * 0.045, a, 0.134)
        leaves.card(
          end,
          q,
          v(-Math.sin(a) * 0.124, 0.076, Math.cos(a) * 0.124),
          6,
          rgb(i ? 0xe6bc5a : 0xd28b39),
          0.014,
        )
      }
    }
    for (const mesh of [wood.mesh(m.bark), leaves.mesh(m.leaf), buds.mesh(m.plain)]) {
      const points = mesh.geometry.getAttribute('position') as T.BufferAttribute
      points.setUsage(T.DynamicDrawUsage)
      this.parts.push({
        points,
        rest: new Float32Array(points.array),
        weights: Array.from({ length: points.count }, (_, j) => smooth(0, 3.65, -points.getX(j))),
      })
      mesh.frustumCulled = false
      this.group.add(mesh)
    }
    this.group.visible = false
  }
  update(g: Adventure, steady: boolean) {
    let b: Bough | undefined,
      closest = 33
    for (const fork of g.branch.boughs) {
      const d = distance(g.actor, fork.rest)
      if (d < closest) {
        closest = d
        b = fork
      }
    }
    this.group.visible = !!b
    if (!b) return
    const load = steady ? Math.max(0, Math.min(1, b.load)) : b.load
    const swing = steady ? 0 : Math.max(-0.54, Math.min(0.54, 3.56 * b.speed))
    if (b === this.previous && load === this.load && swing === this.swing) return
    this.swing = swing
    this.previous = b
    this.load = load
    this.group.position.set(b.base.x, b.base.y, b.base.z)
    const x = b.rest.x - b.base.x + 3.74 + b.delta.x * load
    const y = b.rest.y - b.base.y + 1 + b.delta.y * load
    const z = b.rest.z - b.base.z - 0.24 + b.delta.z * load
    const lag = -Math.sin(swing) / Math.max(0.1, Math.hypot(b.delta.x, b.delta.z))
    const lift = 1 - Math.cos(swing)
    for (const part of this.parts) {
      const { points, rest, weights } = part
      const hangs = part === this.parts[2]
      for (let i = 0; i < points.count; i++) {
        const w = weights[i]
        const drop = hangs ? Math.max(0, -0.86 - rest[i * 3 + 1]) : 0
        points.setXYZ(
          i,
          rest[i * 3] + w * x + drop * lag * b.delta.x,
          rest[i * 3 + 1] + w * y - 0.16 * w * (1 - w) * load + drop * lift,
          rest[i * 3 + 2] + w * z + drop * lag * b.delta.z,
        )
      }
      points.needsUpdate = true
    }
  }
}
