import { clamp, smooth, bell } from '../game/math'
import { joint as B, type Species, type Vector } from './species'
import { colours } from './bodies'
import { Pelt, hue, ink, rgb, type Ring, type Sample } from './loft'

// The black bear has a blunt, warm muzzle. The fox narrows much
// earlier. Keep the brow, bridge, whisker pads and lower jaw distinct.
const skulls: Record<Species, Ring[]> = {
  deer: [
    [-0.098, 0, 0.024, 0.039],
    [-0.075, -0.002, 0.071, 0.085],
    [-0.038, 0.001, 0.085, 0.109],
    [0.004, 0.001, 0.092, 0.113],
    [0.048, -0.012, 0.09, 0.11],
    [0.086, -0.017, 0.085, 0.099],
    [0.126, -0.013, 0.078, 0.086],
    [0.159, -0.013, 0.062, 0.071],
    [0.2, -0.016, 0.054, 0.062],
    [0.248, -0.019, 0.053, 0.056],
    [0.274, -0.02, 0.048, 0.047],
    [0.289, -0.013, 0.032, 0.032],
  ],
  fox: [
    [-0.077, -0.003, 0.026, 0.021],
    [-0.054, 0.002, 0.056, 0.055],
    [-0.026, -0.002, 0.068, 0.066],
    [0.003, 0.001, 0.072, 0.071],
    [0.032, -0.001, 0.065, 0.062],
    [0.061, -0.005, 0.055, 0.054],
    [0.078, -0.008, 0.044, 0.044],
    [0.097, -0.013, 0.032, 0.033],
    [0.126, -0.012, 0.026, 0.024],
    [0.154, -0.01, 0.023, 0.021],
    [0.173, -0.006, 0.015, 0.011],
  ],
  bear: [
    [-0.186, 0, 0.057, 0.061],
    [-0.152, 0.006, 0.129, 0.111],
    [-0.094, 0.002, 0.163, 0.154],
    [-0.041, 0, 0.168, 0.169],
    [0.012, -0.003, 0.165, 0.169],
    [0.075, -0.004, 0.152, 0.152],
    [0.125, -0.021, 0.136, 0.136],
    [0.155, -0.035, 0.112, 0.108],
    [0.187, -0.041, 0.093, 0.092],
    [0.224, -0.043, 0.091, 0.085],
    [0.286, -0.041, 0.086, 0.074],
    [0.326, -0.029, 0.077, 0.065],
    [0.339, -0.021, 0.056, 0.044],
  ],
  rabbit: [
    [-0.063, -0.003, 0.012, 0.023],
    [-0.047, -0.002, 0.032, 0.046],
    [-0.014, -0.005, 0.044, 0.056],
    [0.011, -0.003, 0.046, 0.058],
    [0.033, -0.004, 0.045, 0.053],
    [0.051, -0.007, 0.036, 0.045],
    [0.073, -0.012, 0.03, 0.032],
    [0.086, -0.012, 0.023, 0.024],
    [0.093, -0.008, 0.016, 0.014],
  ],
}
const snouts: Record<Species, [Vector, Vector]> = {
  deer: [
    [0.284, -0.001, 0],
    [0.026, 0.033, 0.044],
  ],
  fox: [
    [0.169, 0.002, 0],
    [0.014, 0.012, 0.0155],
  ],
  bear: [
    [0.337, -0.003, 0],
    [0.044, 0.044, 0.064],
  ],
  rabbit: [
    [0.093, -0.004, 0],
    [0.0066, 0.006, 0.0085],
  ],
}
const mouths: Record<Species, Ring[]> = {
  deer: [
    [0.063, -0.079, 0.066, 0.032],
    [0.109, -0.081, 0.058, 0.031],
    [0.19, -0.076, 0.045, 0.024],
    [0.245, -0.065, 0.04, 0.02],
    [0.281, -0.055, 0.026, 0.012],
  ],
  fox: [
    [0.018, -0.04, 0.048, 0.026],
    [0.069, -0.043, 0.034, 0.018],
    [0.098, -0.038, 0.022, 0.014],
    [0.146, -0.031, 0.016, 0.009],
    [0.161, -0.025, 0.01, 0.005],
  ],
  bear: [
    [0.082, -0.12, 0.111, 0.049],
    [0.146, -0.113, 0.085, 0.053],
    [0.213, -0.116, 0.067, 0.039],
    [0.278, -0.102, 0.065, 0.033],
    [0.309, -0.089, 0.043, 0.018],
  ],
  rabbit: [
    [0.009, -0.043, 0.032, 0.019],
    [0.039, -0.039, 0.03, 0.016],
    [0.065, -0.035, 0.021, 0.011],
    [0.083, -0.028, 0.012, 0.008],
  ],
}
const ears: Record<Species, Ring[]> = {
  deer: [
    [0, -0.027, 0.018, 0.018],
    [-0.005, 0.004, 0.025, 0.026, 0.006],
    [-0.019, 0.045, 0.041, 0.026, 0.035],
    [-0.041, 0.094, 0.047, 0.021, 0.067],
    [-0.062, 0.126, 0.038, 0.018, 0.085],
    [-0.078, 0.154, 0.022, 0.01, 0.103],
    [-0.09, 0.174, 0.004, 0.003, 0.109],
  ],
  fox: [
    [0.005, -0.018, 0.019, 0.018],
    [0.003, 0.001, 0.029, 0.022, 0.004],
    [-0.002, 0.033, 0.027, 0.014, 0.009],
    [-0.006, 0.057, 0.018, 0.009, 0.012],
    [-0.009, 0.077, 0.009, 0.005, 0.013],
    [-0.01, 0.084, 0.002, 0.002, 0.013],
  ],
  bear: [
    [0, -0.023, 0.029, 0.02],
    [0.004, 0.012, 0.049, 0.03, 0.018],
    [0.001, 0.047, 0.056, 0.026, 0.032],
    [-0.008, 0.076, 0.048, 0.018, 0.043],
    [-0.012, 0.09, 0.03, 0.013, 0.047],
    [-0.014, 0.096, 0.009, 0.005, 0.049],
  ],
  rabbit: [
    [0, -0.011, 0.009, 0.008],
    [0.003, 0.008, 0.011, 0.009, 0.002],
    [-0.001, 0.029, 0.017, 0.009, 0.006],
    [-0.01, 0.059, 0.019, 0.008, 0.013],
    [-0.018, 0.086, 0.016, 0.007, 0.018],
    [-0.025, 0.106, 0.01, 0.004, 0.022],
    [-0.029, 0.112, 0.002, 0.001, 0.024],
  ],
}
const S = [-1, 1]
export function face(p: Pelt) {
  const { kind, shape, level } = p
  const fox = kind === 'fox',
    deer = kind === 'deer',
    rabbit = kind === 'rabbit',
    bear = kind === 'bear'
  const dye = colours[kind]
  const [back, cheek, white, mask, muzzle, inner, outer] = [
    dye.back,
    dye.flank,
    dye.chin,
    dye.mask,
    dye.ruff,
    dye.lining,
    dye.ear,
  ].map(rgb)
  const [ex, ey, ez] = shape.eye
  const er = { fox: 0.012, deer: 0.019, rabbit: 0.0098, bear: 0.016 }[kind]
  const [nx, nr] = snouts[kind]
  const chin = mouths[kind]
  const whiskerScale = { fox: 0.07, deer: 0.067, bear: 0.054, rabbit: 0.074 }[kind]
  const cheekTone = ({ u, v, x, y }: Sample) => {
    const snout = x / shape.head
    let a = hue(cheek, back, smooth(0.21, 1, v) * 0.76)
    const ring = Math.hypot((x - ex) / er, ((y - ey) * 1.2) / er)
    if (fox) {
      a = hue(a, muzzle, 0.38 * bell(snout, 0.39, 0.4))
      const dark = bell(y, ey - 0.55 * (x - ex), 0.01) * smooth(0.33, 0.45, snout) * smooth(0.98, 0.54, snout)
      a = hue(a, mask, 0.92 * dark)
      a = hue(a, white, smooth(-0.03 + 0.19 * bell(snout, 0.08, 0.23), -0.49, v))
      a = hue(a, mask, 0.52 * bell(x, 0.034, 0.037) * smooth(0.32, 1, v))
    } else if (deer) {
      a = hue(a, mask, 0.82 * bell(x, 0.103, 0.091) * smooth(0.06, 0.78, v))
      a = hue(a, white, smooth(-0.38, -0.76, v) * 0.85)
      a = hue(a, white, 0.64 * bell(x, 0.24, 0.036) * smooth(0.31, -0.18, v))
      a = hue(a, mask, 0.66 * bell(x, 0.269, 0.035) * smooth(-0.03, 0.71, v))
    } else if (rabbit) {
      a = hue(a, white, smooth(-0.25, -0.67, v))
      a = hue(a, mask, 0.35 * smooth(0.31, 1, v))
    } else {
      a = hue(a, muzzle, 0.96 * smooth(0.06, 0.92, v))
      a = hue(a, white, smooth(0.38 + 0.18 * v, 0.65 + 0.065 * v, snout) * 0.96)
      a = hue(a, mask, 0.23 * bell(x, 0.18, 0.043))
    }
    if (deer || rabbit) {
      a = hue(a, white, 0.86 * smooth(3.1, 1.67, ring) * smooth(0.44, 0.88, Math.abs(u)))
      a = hue(a, mask, smooth(1.62, 1.06, ring))
    }
    return ink(a, 0.935 + 0.095 * v)
  }
  p.shell(skulls[kind], 24, cheekTone, B.skull, { tuft: er * (fox || bear ? 0.91 : 0.29) })
  p.shell(chin, 12, ({ t, v }) => hue(white, mask, smooth(0.1, 0.8, v) * smooth(0.06, 0.48, t)), B.jaw, {
    tuft: er * 0.26,
  })
  const noseJoint = rabbit ? B.nose : B.skull
  p.oval(nx, nr, dye.nose, noseJoint, 2, 12)
  for (let k = 0; k < 2; k++) {
    const z = S[k]
    const ear: Ring[] = ears[kind].map(([x, y, w, h, off]) => [
      shape.ear[0] + x,
      shape.ear[1] + y,
      w,
      h,
      (shape.ear[2] + (off ?? 0)) * z,
    ])
    p.shell(
      ear,
      16,
      ({ u, v, t }) => {
        const spoon = smooth(0.24, 0.67, v + 0.22 * z * u) * smooth(0.11, 0.44, t) * smooth(0.98, 0.79, t)
        let skin = hue(outer, inner, spoon)
        const rim = bell(v, 0.29, 0.32) * smooth(0.23, 0.48, t)
        skin = hue(skin, rabbit || deer ? white : cheek, rim * (bear ? 0.12 : 0.72))
        return ink(skin, 1 - 0.25 * bell(t, 0.42, 0.16) * spoon)
      },
      B.ear + k,
      { axis: 'down', tuft: er * 0.27, flat: rabbit },
    )
    const eye: Vector = [ex, ey, ez * z]
    if (level > 0) {
      // The low rim stays fixed during a blink, the bulb and the tear
      // highlight fold around the horizontal lid hinge.
      const liner = deer ? 0.89 : rabbit ? 1.07 : 0.87
      p.oval(
        [ex, ey + 0.14 * er, (ez - er * 0.087) * z],
        [1.55 * er, er * liner, er * 0.45],
        hue(mask, white, bear ? 0.025 : 0.16),
        B.skull,
        0.1,
        10,
      )
    }
    const b = B.eye + k
    p.oval(
      eye,
      [er * (rabbit ? 1.01 : 1.154), er * (rabbit ? 0.97 : 0.78), er * 0.68],
      ({ u, x, y }) =>
        hue(
          rgb(0x120f10),
          rgb(dye.iris),
          0.83 * smooth(1, 0.45, Math.abs(u)) * clamp(1.1 + ((x - ex) / er) * 0.4 - ((y - ey) / er) * 0.5),
        ),
      b,
      2.2,
      12,
    )
    if (level > 0) {
      p.oval(
        [ex + 0.34 * er, ey + 0.23 * er, (ez + 0.618 * er) * z],
        [0.18 * er, 0.132 * er, 0.071 * er],
        0xfff6dc,
        b,
        3,
        6,
      )
      p.oval(
        [nx[0] + nr[0] * 0.74, nx[1] + nr[1] * 0.192, nr[2] * 0.597 * z],
        [nr[0] * 0.22, nr[1] * 0.25, nr[2] * 0.23],
        0x131113,
        noseJoint,
        1.6,
        8,
      )
      // Draw the short dark lip over the lighter muzzle.
      const lip: Ring[] = chin
        .slice(1)
        .map(([x, y, w, h]) => [x, y + h * 0.38, w * 0.15, er * 0.119, w * 0.89 * z])
      p.shell(lip, 6, 0x281c19, B.jaw, { mat: 1.15 })
    }
    if (level === 2) {
      if (fox || rabbit) {
        const x = shape.head
        p.oval(
          [nx[0] - 0.12 * x, nx[1] - 0.083 * x, 0.097 * x * z],
          [0.126 * x, 0.076 * x, 0.094 * x],
          ink(white, 0.94),
          noseJoint,
          0.29,
          12,
        )
      }
      for (let j = 0; j < (fox || rabbit ? 8 : 4); j++) {
        const a: Vector = [
          nx[0] - shape.head * (0.147 + 0.023 * (j % 3)),
          nx[1] - 0.045 * shape.head - er * (j % 4) * 0.214,
          nr[2] * (1.21 + 0.091 * (j % 3)) * z,
        ]
        const b: Vector = [
          a[0] + whiskerScale * (-0.7 + j * 0.13),
          a[1] + whiskerScale * (0.121 - 0.044 * j),
          a[2] + whiskerScale * z * (0.95 - 0.15 * (j % 2)),
        ]
        p.hairline(a, b, er * (rabbit ? 0.032 : 0.021), j % 3 === 1 ? 0x503626 : 0xead5b4, noseJoint)
      }
    }
  }
  if (deer) antlers(p)
}
function antlers(p: Pelt) {
  for (const sign of S) {
    // Brow tine, curved main beam and two upright tines. The rack is one
    // part of the skull transform, including during a sharp head turn.
    const tube = (r: number[][]) => {
      const branch: Ring[] = r.map(([x, y, z, w]) => [x, y, w, w, sign * z])
      p.shell(
        branch,
        8,
        ({ t, v }) => ink(hue(rgb(0x755338), rgb(0xead7aa), smooth(0.04, 0.95, t)), 1 + 0.105 * v),
        B.skull,
        { mat: 1.31, axis: 'curve' },
      )
    }
    tube([
      [0.01, 0.076, 0.035, 0.023],
      [-0.021, 0.158, 0.08, 0.022],
      [-0.062, 0.22, 0.178, 0.02],
      [-0.072, 0.256, 0.238, 0.018],
      [-0.002, 0.294, 0.27, 0.014],
      [0.1, 0.332, 0.234, 0.012],
      [0.173, 0.386, 0.162, 0.006],
      [0.176, 0.408, 0.155, 0.001],
    ])
    tube([
      [-0.027, 0.17, 0.093, 0.012],
      [-0.028, 0.222, 0.084, 0.011],
      [-0.013, 0.285, 0.076, 0.006],
      [0.008, 0.321, 0.065, 0.001],
    ])
    tube([
      [-0.072, 0.25, 0.238, 0.015],
      [-0.114, 0.321, 0.245, 0.013],
      [-0.153, 0.422, 0.208, 0.009],
      [-0.161, 0.478, 0.162, 0.001],
    ])
    tube([
      [0.014, 0.298, 0.263, 0.014],
      [0.003, 0.371, 0.225, 0.011],
      [0.018, 0.437, 0.196, 0.006],
      [0.022, 0.463, 0.178, 0.001],
    ])
    if (p.level > 0) p.oval([-0.012, 0.151, sign * 0.076], [0.027, 0.012, 0.027], 0x866549, B.skull, 1.3, 9)
  }
}
