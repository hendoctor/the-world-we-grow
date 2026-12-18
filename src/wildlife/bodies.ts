import { bell, clamp, smooth } from '../game/math'
import { joint as B, type Species } from './species'
import { Pelt, hue, ink, rgb, type Dye, type Paint, type Ring, type Sample } from './loft'

type Fleece = {
  back: number
  flank: number
  belly: number
  ruff: number
  mask: number
  chin: number
  limb: number
  pad: number
  nose: number
  ear: number
  lining: number
  iris: number
}
export const colours: Record<Species, Fleece> = {
  deer: {
    back: 0x734735,
    flank: 0xb47c54,
    belly: 0xe0c6a0,
    ruff: 0x987055,
    mask: 0x5a3e30,
    chin: 0xf1e6ce,
    limb: 0xab7654,
    pad: 0x392b26,
    nose: 0x211b1c,
    ear: 0x825a40,
    lining: 0xc5977a,
    iris: 0x4c281b,
  },
  fox: {
    back: 0x814431,
    flank: 0xd7692b,
    belly: 0xd6bb99,
    ruff: 0xc65525,
    mask: 0x4b251b,
    chin: 0xf2e6d5,
    limb: 0xb95d2b,
    pad: 0x251e1c,
    nose: 0x1e1a1a,
    ear: 0x432817,
    lining: 0x965c49,
    iris: 0xb46921,
  },
  bear: {
    back: 0x413734,
    flank: 0x332e2b,
    belly: 0x292320,
    ruff: 0x322c2a,
    mask: 0x42312b,
    chin: 0x9f694d,
    limb: 0x2e2927,
    pad: 0x27221f,
    nose: 0x171418,
    ear: 0x211e1c,
    lining: 0x473431,
    iris: 0x774427,
  },
  rabbit: {
    back: 0x71523d,
    flank: 0xb58c63,
    belly: 0xe2ceae,
    ruff: 0xb57640,
    mask: 0x805335,
    chin: 0xf4e7ca,
    limb: 0xba8c5b,
    pad: 0xcaa879,
    nose: 0x885149,
    ear: 0xb78965,
    lining: 0xcc8f74,
    iris: 0x54311e,
  },
}
// Uneven longitudinal cross sections preserve the changing depth of
// a rib cage, flank, breast, haunches and saddle under the same skin.
const torsos: Record<Species, Ring[]> = {
  deer: [
    [-0.612, 0.796, 0.025, 0.038],
    [-0.588, 0.819, 0.096, 0.126],
    [-0.52, 0.839, 0.151, 0.176],
    [-0.403, 0.826, 0.187, 0.224],
    [-0.272, 0.808, 0.189, 0.218],
    [-0.17, 0.79, 0.161, 0.206],
    [-0.024, 0.767, 0.184, 0.233],
    [0.128, 0.75, 0.195, 0.251],
    [0.245, 0.752, 0.188, 0.269],
    [0.348, 0.775, 0.166, 0.26],
    [0.44, 0.777, 0.137, 0.218],
    [0.505, 0.776, 0.096, 0.16],
    [0.54, 0.793, 0.026, 0.055],
  ],
  fox: [
    [-0.326, 0.302, 0.016, 0.027],
    [-0.287, 0.318, 0.07, 0.074],
    [-0.217, 0.322, 0.087, 0.105],
    [-0.134, 0.311, 0.079, 0.092],
    [-0.063, 0.3, 0.072, 0.101],
    [0.033, 0.294, 0.081, 0.109],
    [0.129, 0.295, 0.09, 0.121],
    [0.198, 0.302, 0.083, 0.12],
    [0.264, 0.312, 0.071, 0.109],
    [0.306, 0.318, 0.056, 0.078],
    [0.321, 0.323, 0.018, 0.034],
  ],
  bear: [
    [-0.791, 0.638, 0.041, 0.063],
    [-0.739, 0.654, 0.173, 0.197],
    [-0.643, 0.68, 0.262, 0.287],
    [-0.492, 0.687, 0.321, 0.347],
    [-0.358, 0.677, 0.332, 0.345],
    [-0.197, 0.649, 0.306, 0.334],
    [-0.012, 0.633, 0.316, 0.33],
    [0.164, 0.616, 0.309, 0.342],
    [0.281, 0.643, 0.304, 0.341],
    [0.396, 0.658, 0.307, 0.334],
    [0.518, 0.657, 0.254, 0.303],
    [0.613, 0.676, 0.193, 0.219],
    [0.682, 0.671, 0.091, 0.094],
    [0.693, 0.671, 0.026, 0.026],
  ],
  rabbit: [
    [-0.195, 0.117, 0.012, 0.021],
    [-0.181, 0.124, 0.048, 0.068],
    [-0.154, 0.135, 0.065, 0.091],
    [-0.11, 0.145, 0.082, 0.109],
    [-0.07, 0.142, 0.083, 0.106],
    [-0.029, 0.134, 0.074, 0.092],
    [0.009, 0.131, 0.068, 0.084],
    [0.05, 0.128, 0.064, 0.083],
    [0.087, 0.13, 0.056, 0.079],
    [0.117, 0.12, 0.049, 0.068],
    [0.137, 0.131, 0.035, 0.052],
    [0.145, 0.131, 0.014, 0.019],
  ],
}
const necks: Record<Species, Ring[]> = {
  deer: [
    [-0.126, -0.019, 0.128, 0.151],
    [-0.046, -0.019, 0.146, 0.176],
    [0.049, -0.046, 0.138, 0.187],
    [0.153, -0.031, 0.128, 0.163],
    [0.263, -0.02, 0.111, 0.141],
    [0.384, -0.013, 0.102, 0.124],
    [0.463, -0.015, 0.097, 0.111],
    [0.543, -0.017, 0.093, 0.108],
    [0.61, -0.003, 0.079, 0.078],
    [0.661, 0.012, 0.032, 0.041],
  ],
  fox: [
    [-0.082, -0.019, 0.082, 0.092],
    [-0.021, -0.013, 0.091, 0.116],
    [0.028, -0.017, 0.095, 0.122],
    [0.079, -0.01, 0.092, 0.118],
    [0.108, -0.013, 0.085, 0.107],
    [0.158, -0.007, 0.069, 0.086],
    [0.193, -0.004, 0.059, 0.061],
    [0.224, 0, 0.018, 0.024],
  ],
  bear: [
    [-0.12, -0.032, 0.24, 0.251],
    [-0.013, -0.026, 0.272, 0.282],
    [0.118, -0.019, 0.251, 0.254],
    [0.177, -0.021, 0.228, 0.225],
    [0.255, -0.028, 0.196, 0.203],
    [0.312, -0.022, 0.175, 0.177],
    [0.375, -0.012, 0.149, 0.152],
    [0.43, -0.012, 0.066, 0.072],
  ],
  rabbit: [
    [-0.074, 0.004, 0.048, 0.045],
    [-0.012, -0.006, 0.058, 0.065],
    [0.022, -0.013, 0.059, 0.068],
    [0.054, -0.007, 0.051, 0.059],
    [0.076, 0, 0.042, 0.044],
    [0.098, 0, 0.024, 0.03],
  ],
}
const tails: Record<Species, Ring[]> = {
  deer: [
    [-0.024, -0.008, 0.009, 0.009],
    [0.009, 0, 0.039, 0.034],
    [0.057, -0.006, 0.057, 0.041],
    [0.099, -0.01, 0.063, 0.039],
    [0.148, -0.008, 0.052, 0.031],
    [0.196, -0.002, 0.039, 0.024],
    [0.238, 0.008, 0.017, 0.015],
    [0.25, 0.006, 0.003, 0.002],
  ],
  fox: [
    [-0.023, 0, 0.007, 0.008],
    [0.014, 0, 0.033, 0.037],
    [0.083, -0.009, 0.056, 0.057],
    [0.161, -0.016, 0.072, 0.079],
    [0.218, -0.022, 0.078, 0.087],
    [0.316, -0.022, 0.073, 0.085],
    [0.397, -0.018, 0.064, 0.072],
    [0.481, -0.006, 0.055, 0.06],
    [0.539, 0.006, 0.031, 0.039],
    [0.59, 0.014, 0.004, 0.006],
  ],
  bear: [
    [-0.024, 0, 0.025, 0.03],
    [0.024, 0, 0.049, 0.043],
    [0.052, 0, 0.042, 0.033],
    [0.092, -0.006, 0.01, 0.01],
  ],
  rabbit: [
    [-0.016, -0.001, 0.014, 0.01],
    [0.004, 0, 0.025, 0.024],
    [0.025, 0, 0.031, 0.03],
    [0.045, 0.003, 0.026, 0.025],
    [0.065, 0.005, 0.014, 0.016],
    [0.069, 0.004, 0.003, 0.003],
  ],
}
export function body(p: Pelt) {
  const kind = p.kind,
    fox = kind === 'fox',
    bear = kind === 'bear',
    rabbit = kind === 'rabbit',
    deer = kind === 'deer'
  const sw = colours[kind]
  const [back, flank, belly, ruff, chin, mask] = [sw.back, sw.flank, sw.belly, sw.ruff, sw.chin, sw.mask].map(
    rgb,
  )
  const tufts = { deer: 0.016, fox: 0.04, bear: 0.063, rabbit: 0.009 }[kind]
  const paint: Dye = ({ t, v }) => {
    const shoulder = bell(t, 0.756, 0.143)
    let skin = hue(flank, back, smooth(0.26, 1, v) * (0.87 - 0.18 * shoulder))
    const bellyLine = -0.81 + 0.13 * bell(t, 0.34, 0.19) - 0.15 * shoulder
    skin = hue(skin, belly, smooth(bellyLine + 0.18, bellyLine - 0.14, v))
    if (deer) {
      skin = hue(skin, chin, (1 - smooth(0.03, 0.117, t)) * smooth(0.36, -0.05, v))
      skin = hue(skin, ruff, 0.61 * smooth(0.57, 0.85, t))
    }
    if (fox) {
      skin = hue(skin, ruff, 0.62 * smooth(0.48, 0.8, t))
      skin = hue(skin, mask, 0.31 * bell(t, 0.22, 0.136) * smooth(0.0, 0.73, v))
      skin = hue(skin, chin, smooth(0.61, 0.915, t) * smooth(-0.34, -1, v))
    }
    if (bear) skin = ink(skin, 1 + 0.096 * shoulder)
    if (rabbit) skin = hue(skin, ruff, smooth(0.08, 0.65, v) * bell(t, 0.813, 0.16))
    return ink(skin, 0.84 + 0.13 * smooth(-1, 0.03, v) + 0.05 * shoulder)
  }
  if (!fox) p.shell(torsos[kind], bear ? 28 : 24, paint, B.body, { tuft: tufts, flat: bear })
  const throat: Dye = ({ v, t }) => {
    let tone = hue(ruff, back, smooth(0.09, 1, v) * 0.66)
    if (deer) {
      tone = hue(tone, mask, 0.31 * smooth(-0.06, -0.65, v) * bell(t, 0.45, 0.26))
      tone = hue(tone, chin, smooth(0.597, 0.75, t) * smooth(-0.36, -0.8, v))
    } else if (fox) {
      tone = hue(flank, ruff, 0.74 * smooth(0.1, 0.9, v))
      tone = hue(tone, chin, smooth(-0.04, -0.5, v))
    } else if (rabbit) {
      tone = hue(tone, chin, smooth(0.25, -0.83, v))
    } else tone = hue(tone, mask, 0.17 * smooth(0.3, 1, t))
    return ink(tone, 0.91 + 0.14 * v + 0.095 * bell(t, 0.38, 0.31))
  }
  const reach = bear ? 1.24 : deer ? 0.94 : fox ? 1.03 : 1
  const base: Ring[] = necks[kind].map(([x, y, w, h], i) => {
    const anchor = i === 0 ? 0.32 : i === 1 ? 0.906 : 1
    const neckWidth = deer ? (i < 4 ? 1.16 : 1.086) : fox ? 1.014 : 1
    return [x * reach, y, w * neckWidth * anchor, h * neckWidth * anchor]
  })
  if (fox) {
    // The deep white ruff changes direction with the head. Loft it from
    // the ribs into the head as one surface to avoid a collar-like rim.
    const saddle: Ring[] = [
      ...torsos.fox.slice(0, 7),
      [0.162, 0.301, 0.092, 0.122],
      [0.191, 0.303, 0.094, 0.124],
      [0.221, 0.308, 0.095, 0.126],
      [0.262, 0.314, 0.093, 0.119],
      [0.297, 0.317, 0.086, 0.105],
      [0.34, 0.32, 0.077, 0.091],
      [0.387, 0.323, 0.065, 0.069],
      [0.426, 0.327, 0.026, 0.033],
    ]
    p.shell(
      saddle,
      26,
      (q) => {
        const a = paint({ ...q, t: clamp((q.x + 0.326) / 0.647) })
        const b = throat({ ...q, t: clamp((q.x - 0.101) / 0.329) })
        return hue(a, b, smooth(0.118, 0.299, q.x + 0.03 * q.v))
      },
      ({ x }) => [B.body, B.neck, smooth(0.097, 0.342, x)],
      { tuft: tufts * 1.06 },
    )
  } else p.shell(base, 22, throat, B.neck, { tuft: tufts * 1.06 })
  // The dark dorsal stripe and pale underside stay on opposite sides
  // when a white-tailed deer raises its tail over the rump.
  const tailPaint = ({ v, t }: Sample): Paint => {
    if (fox) {
      let a = hue(flank, back, smooth(0.04, 0.94, v) * 0.76)
      a = hue(a, mask, 0.34 * bell(t, 0.56, 0.14) + 0.38 * bell(t, 0.81, 0.08))
      return hue(a, chin, smooth(0.72 + 0.042 * v, 0.825 + 0.048 * v, t))
    }
    if (bear) return back
    return hue(
      ink(chin, 1.08),
      deer ? flank : back,
      smooth(deer ? 0.12 : -0.03, 0.62, v) * (1 - smooth(0.81, 1, t)),
    )
  }
  p.shell(
    tails[kind],
    16,
    tailPaint,
    ({ x }) => {
      const u = clamp(x / p.shape.tail[2])
      return u < 0.5
        ? [B.tail, B.tail + 1, smooth(0.16, 0.47, u)]
        : [B.tail + 1, B.tail + 2, smooth(0.51, 0.89, u)]
    },
    { tuft: tufts * (fox ? 1.17 : 0.8) },
  )
}
