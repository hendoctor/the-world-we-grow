import { mix, smooth } from '../game/math'
import { joint as B, type Species, type Vector, limb, mount, side } from './species'
import { Pelt, rgb, ink, hue, type Sample, type Ring, type Detail } from './loft'
import { colours, body } from './bodies'
import { face } from './faces'

// Each pair gives transverse and sagittal half widths. Sections follow
// the underlying bones. The first four build the moving shoulder or thigh.
type Breadth = [number, number][]
const widths: Record<Species, [Breadth, Breadth]> = {
  deer: [
    [
      [0.045, 0.067],
      [0.081, 0.109],
      [0.083, 0.117],
      [0.064, 0.081],
      [0.043, 0.052],
      [0.032, 0.035],
      [0.028, 0.032],
      [0.032, 0.04],
      [0.025, 0.029],
      [0.021, 0.024],
      [0.024, 0.024],
      [0.028, 0.033],
      [0.024, 0.029],
    ],
    [
      [0.071, 0.106],
      [0.104, 0.127],
      [0.107, 0.142],
      [0.098, 0.128],
      [0.078, 0.106],
      [0.062, 0.09],
      [0.036, 0.057],
      [0.032, 0.043],
      [0.026, 0.029],
      [0.022, 0.023],
      [0.025, 0.028],
      [0.032, 0.032],
      [0.027, 0.031],
    ],
  ],
  fox: [
    [
      [0.028, 0.048],
      [0.044, 0.055],
      [0.04, 0.049],
      [0.032, 0.035],
      [0.026, 0.029],
      [0.022, 0.021],
      [0.016, 0.019],
      [0.016, 0.016],
      [0.014, 0.014],
      [0.012, 0.014],
      [0.013, 0.015],
      [0.016, 0.018],
      [0.019, 0.023],
    ],
    [
      [0.029, 0.046],
      [0.045, 0.066],
      [0.052, 0.077],
      [0.044, 0.064],
      [0.035, 0.046],
      [0.029, 0.033],
      [0.022, 0.026],
      [0.02, 0.021],
      [0.014, 0.015],
      [0.012, 0.013],
      [0.014, 0.016],
      [0.016, 0.018],
      [0.02, 0.021],
    ],
  ],
  bear: [
    [
      [0.085, 0.146],
      [0.126, 0.17],
      [0.139, 0.193],
      [0.127, 0.164],
      [0.111, 0.124],
      [0.093, 0.114],
      [0.086, 0.101],
      [0.089, 0.1],
      [0.082, 0.099],
      [0.077, 0.091],
      [0.081, 0.093],
      [0.081, 0.092],
      [0.074, 0.079],
    ],
    [
      [0.131, 0.174],
      [0.156, 0.186],
      [0.152, 0.221],
      [0.136, 0.192],
      [0.124, 0.144],
      [0.118, 0.133],
      [0.117, 0.14],
      [0.111, 0.119],
      [0.091, 0.094],
      [0.082, 0.092],
      [0.083, 0.089],
      [0.086, 0.09],
      [0.067, 0.08],
    ],
  ],
  rabbit: [
    [
      [0.018, 0.026],
      [0.023, 0.029],
      [0.024, 0.031],
      [0.02, 0.024],
      [0.016, 0.017],
      [0.013, 0.014],
      [0.012, 0.013],
      [0.011, 0.011],
      [0.009, 0.01],
      [0.009, 0.009],
      [0.009, 0.01],
      [0.011, 0.012],
      [0.012, 0.013],
    ],
    [
      [0.023, 0.037],
      [0.037, 0.045],
      [0.046, 0.058],
      [0.043, 0.059],
      [0.037, 0.047],
      [0.031, 0.038],
      [0.027, 0.036],
      [0.022, 0.024],
      [0.019, 0.019],
      [0.017, 0.016],
      [0.015, 0.013],
      [0.015, 0.014],
      [0.014, 0.015],
    ],
  ],
}
export function skin(kind: Species, level: Detail) {
  const p = new Pelt(kind, level)
  body(p)
  face(p)
  for (let k = 0; k < 4; k++) leg(p, k)
  return p.mesh()
}
function leg(p: Pelt, k: number) {
  const { kind, shape, level } = p
  const hind = k >= 2,
    sign = side(k)
  const l = limb(shape, k)
  const deer = kind === 'deer',
    fox = kind === 'fox',
    bear = kind === 'bear',
    rabbit = kind === 'rabbit'
  const [a, b, c, d] = [0, 1, 2, 3].map((j) => mount(l, k, j))
  const B0 = B.leg + 4 * k
  const breadth = widths[kind][+hind]
  const ring = (t: number, n: Vector, m: Vector, i: number, offset = 0): Ring => {
    const [w, h] = breadth[i]
    return [mix(n[0], m[0], t) + offset, mix(n[1], m[1], t), w, h, mix(n[2], m[2], t)]
  }
  const thigh = (rabbit ? 0.012 : bear ? 0.044 : fox ? 0.022 : 0.044) * (hind ? -1 : 1)
  const sections: Ring[] = [
    [
      a[0] * 0.938,
      a[1] + shape.shoulders * (rabbit ? 0.166 : 0.131),
      breadth[0][0] * 0.46,
      breadth[0][1] * 0.58,
      a[2] * 0.49,
    ],
    [
      a[0] + thigh * 0.29,
      a[1] + shape.shoulders * (rabbit ? 0.092 : 0.05),
      breadth[1][0],
      breadth[1][1],
      a[2] * 0.79,
    ],
    ring(0.314, a, b, 2, thigh * 0.61),
    ring(0.721, a, b, 3, thigh * 0.34),
    ring(0, b, c, 4),
    ring(0.29, b, c, 5),
    ring(0.73, b, c, 6),
    ring(0, c, d, 7),
    ring(0.19, c, d, 8),
    ring(0.57, c, d, 9),
    ring(0.84, c, d, 10),
    ring(1, c, d, 11),
    ring(1.11, c, d, 12),
  ]
  const palette = colours[kind]
  const [high, flank, low, pad, bib] = [
    palette.limb,
    palette.flank,
    palette.mask,
    palette.pad,
    palette.belly,
  ].map(rgb)
  const shade = ({ ring: q, u, v }: Sample) => {
    let hue0 = hue(ink(flank, bear ? 1.11 : 0.946), high, smooth(0.68, 6, q))
    const inside = smooth(0.14, 0.94, -u * sign)
    if (fox) {
      hue0 = hue(hue0, pad, smooth(hind ? 5.8 : 3.3, hind ? 9.6 : 7.2, q + 0.62 * v))
    } else if (deer) {
      hue0 = hue(hue0, low, 0.27 * smooth(3, 11, q))
      hue0 = hue(hue0, bib, inside * 0.78 * smooth(8, 2, q))
      hue0 = hue(hue0, bib, 0.46 * smooth(9.4, 11.2, q))
    } else if (rabbit) {
      hue0 = hue(hue0, bib, smooth(4, 12, q) * 0.8)
    } else hue0 = hue(hue0, pad, smooth(1, 8.6, q))
    return ink(hue0, 0.99 - 0.23 * inside - 0.086 * smooth(7, 12, q))
  }
  p.shell(
    sections,
    hind || bear ? 14 : 12,
    shade,
    ({ ring: r }) =>
      r < 3
        ? [B.body, B0, smooth(0.68, rabbit ? 3.19 : 2.64, r)]
        : r < 5.55
          ? [B0, B0 + 1, smooth(2.96, 5.1, r)]
          : r < 9
            ? [B0 + 1, B0 + 2, smooth(6.02, 8.13, r)]
            : [B0 + 2, B0 + 3, smooth(10.1, 11.89, r)],
    { axis: 'limb', steps: level === 2 ? 2 : 1, tuft: bear ? 0.039 : fox ? 0.014 : rabbit ? 0.004 : 0.008 },
  )
  // Feet rotate separately around the plantar joint, which is pinned to
  // one ground point throughout the support interval.
  const shin = B0 + 3,
    x = d[0],
    y = d[1],
    z = d[2]
  if (deer) {
    p.shell(
      [
        [x, y + 0.018, 0.024, 0.023, z],
        [x + 0.008, 0.069, 0.025, 0.024, z],
        [x + 0.023, 0.046, 0.03, 0.031, z],
      ],
      10,
      hue(high, bib, 0.33),
      shin,
      { axis: 'down', steps: 1 },
    )
    for (const j of level > 0 ? [-1, 1] : [0]) {
      const s = level > 0 ? 0.018 : 0.032
      p.shell(
        [
          [x - 0.01, 0.044, s * 0.56, 0.017, z + j * 0.014],
          [x + 0.02, 0.033, s, 0.029, z + j * 0.016],
          [x + 0.061, 0.023, s, 0.022, z + j * 0.018],
          [x + 0.094, 0.016, s * 0.69, 0.015, z + j * 0.021],
          [x + 0.104, 0.013, s * 0.34, 0.009, z + j * 0.021],
        ],
        10,
        ({ v }) => ink(pad, 0.89 + 0.3 * v),
        shin,
        { mat: 1.45, flat: true, steps: 1 },
      )
      if (level > 0) p.oval([x - 0.023, 0.075, z + j * 0.013], [0.011, 0.014, 0.009], pad, B0 + 2, 1.43, 6)
    }
  } else {
    const broad = bear ? 0.089 : rabbit ? 0.016 : 0.022
    const dy = bear ? 0.061 : rabbit ? 0.012 : 0.019
    const heel = bear && hind ? 0.081 : hind && rabbit ? 0.058 : 0.34 * y
    const foot = fox || bear ? pad : hue(pad, bib, 0.64)
    const toe = l.toe
    const paw: Ring[] = [
      [x - heel, dy * 1.08, broad * 0.43, dy * 0.5, z],
      [x - heel * 0.53, dy * 1.16, broad * 0.86, dy * 0.96, z],
      [x, y * 0.685, broad * 0.935, y * 0.677, z],
      [x + toe * 0.288, dy * 1.16, broad, dy * 1.12, z],
      [x + toe * 0.68, dy * 0.85, broad * 0.998, dy * 0.845, z],
      [x + toe * 0.87, dy * 0.7, broad * 0.736, dy * 0.66, z],
      [x + toe * 0.97, dy * 0.58, broad * 0.305, dy * 0.453, z],
    ]
    p.shell(paw, 12, foot, shin, { flat: true, steps: 1 })
    if (level === 2) {
      const n = bear ? 5 : rabbit ? 3 : 4
      for (let i = 0; i < n; i++) {
        const j = (i - (n - 1) / 2) / (n / 2),
          f = toe * (0.8 - 0.16 * j * j)
        p.oval(
          [x + f, dy * 0.731, z + j * broad],
          [toe * 0.21, dy * 0.696, (broad * 1.1) / n],
          ink(foot, 1.08 - 0.12 * j * j),
          shin,
          0.28,
          6,
        )
        if (bear)
          p.hairline(
            [x + f + 0.026, 0.052, z + j * broad],
            [x + f + 0.05, 0.027, z + j * broad],
            0.007,
            0x978171,
            shin,
            1.49,
          )
      }
    }
  }
}
