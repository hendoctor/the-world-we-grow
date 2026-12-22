import * as T from 'three'
import { Carve, finish, shade } from '../actors/carve'
import { at, v } from '../engine/geometry'
import { TAU } from '../game/math'
import type { Hero } from '../game/contracts'

// A flat patch at the centre seats the feet. Moss, leaves and curling roots
// follow its outer lip. Both mounds share the characters' lighting model.
export function rootBed(id: Hero) {
  const b = new Carve(false, id === 'cedar' ? 726 : 154)
  const rand = b.r
  const moss = [0x627e35, 0x799442, 0x687c38, 0x7f9c3f, 0x4c712f, 0x99a84a]
  const point = (a: number, r: number, y: number) => v(r * Math.cos(a), y, r * 0.76 * Math.sin(a))
  const center = v(0, -0.056, 0)
  b.tube(
    [-0.4, -0.3, -0.225, -0.09, -0.02, -0.01].map((y) => v(0, y, 0)),
    [0.06, 0.694, 0.85, 0.925, 0.842, 0.001],
    0x45362b,
    31,
    0.8,
    1,
    undefined,
    0.18,
    0.89,
  )
  b.bulb(center, 0.911, 0.068, 0.72, 0x56703d, 0, 28, 0.74)
  for (let i = 0; i < 61; i++) {
    const a = i * 2.39996,
      r = 0.58 + 0.36 * rand()
    const edge = r > 0.78
    const rad = 0.067 + rand() * 0.118
    b.bulb(
      point(a, r, -0.095 + (edge ? -0.025 : 0.017) + rand() * 0.057),
      rad,
      0.075 + 0.052 * rand(),
      rad * 0.8,
      shade(moss[i % moss.length], 0.74 + rand() * 0.34),
      0,
      7,
    )
  }
  // Branching ribs carry the warm selection light out to the edge.
  for (let i = 0; i < 11; i++) {
    const heading = (i * TAU) / 11 + 0.07 * rand(),
      arc = (i % 2 ? 1 : -1) * (0.38 + 0.21 * rand())
    const roll = rand() * TAU
    const root = Array.from({ length: 12 }, (_, k) => {
      const u = k / 11
      return point(
        heading + u * arc + 0.115 * Math.sin(u * 7 + roll),
        0.45 + 0.55 * u,
        -0.04 + 0.066 * Math.sin(u * 4) - 0.245 * u ** 3,
      )
    })
    b.tube(
      root,
      root.map((_, k) => 0.047 * (1 - k / 13) + 0.007),
      i % 3 ? 0x795133 : 0x59422b,
      6,
      0.88,
      0.81,
      undefined,
      0.15,
    )
    const trace = root.map((p, k) => v(p.x * 1.028, p.y + 0.047 * (1 - k / 13) + 0.013, p.z * 1.028))
    b.tube(
      trace,
      trace.map((_, k) => 0.003 + 0.008 * Math.sin((Math.PI * k) / 11)),
      0xd6a755,
      4,
      1,
      0,
      undefined,
      0,
      1,
      2.5,
    )
  }
  for (let i = 0; i < 95; i++) {
    const a = ((i + rand() * 0.72) * TAU) / 95
    const tip = point(a, 0.78 + 0.176 * rand(), -0.039 + rand() * 0.048)
    const high = (0.074 + 0.153 * rand()) * (Math.sin(a) < -0.55 ? 0.55 : 1)
    for (let n = -1; n <= 1; n++) {
      const c = a + n * 0.94
      const dir = point(c, high * 0.74, high * (n ? 0.81 : 1.18))
      const p = tip.clone().add(dir)
      b.leaf(
        tip,
        p,
        v(0.36, 1, 0.48),
        high * 0.24,
        moss[(i * 3 + n + 9) % moss.length],
        0.082,
        n === 0 ? 0.095 : 0,
        0.012,
      )
    }
    if (i % 4 === 0) {
      const h = at(tip, 0, high * 1.02, 0)
      b.tube([tip, h], [0.006, 0.002], 0x759148, 3)
      for (let j = 0; j < 4; j++) {
        const d = point(j * Math.PI * 0.5, 0.021, 0.008).add(h)
        b.bulb(d, 0.016, 0.009, 0.014, id === 'cedar' ? 0xf5dc9a : 0xffaf6b, 0, 5, 1, 0.26)
      }
      b.bulb(h, 0.014, 0.019, 0.014, 0xffcb65, 0, 5, 1, 0.93)
    }
    if (i % 6 === 0) {
      const strand = [
        tip,
        point(a - 0.03, 0.96, -0.045),
        point(a, 0.992, -0.121),
        point(a + 0.096, 0.942, -0.243),
        point(a + 0.124, 0.882, -0.33),
      ]
      b.tube(strand, [0.016, 0.014, 0.012, 0.009, 0.004], 0x486026, 4)
      for (let j = 1; j < strand.length; j++) {
        const from = strand[j],
          to = from.clone().add(point(a + j, 0.109, -0.086))
        b.leaf(from, to, v(0.12, 1, 0.24), 0.045, moss[(i + j) % 6], 0.076, 0.02)
      }
    }
  }
  // An interrupted line travels through real roots, behind the grasses.
  for (let i = 0; i < 6; i++) {
    const path = Array.from({ length: 15 }, (_, j) =>
      point(
        ((i + (j / 15) * 0.955) * TAU) / 6,
        0.82 + 0.048 * Math.cos(0.52 * j + i),
        0.02 + 0.015 * Math.sin(i + j * 0.56),
      ),
    )
    b.tube(
      path,
      path.map((_, k) => 0.005 + 0.009 * Math.sin((Math.PI * k) / 14)),
      0xe8b851,
      5,
      1,
      0,
      undefined,
      0,
      1,
      3.3,
    )
  }
  // Two soft layers of deep moss under the soles give each figure weight.
  b.bulb(v(0, 0.001, 0), 0.52, 0.017, 0.32, 0x44592f, 0, 21, 0.8)
  b.bulb(v(0, 0.008, 0), 0.36, 0.013, 0.24, 0x2d4224, 0, 21, 0.78)
  const mat = finish()
  const mesh = b.mesh(mat)
  mesh.name = 'Moss and roots'
  return mesh as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
}
