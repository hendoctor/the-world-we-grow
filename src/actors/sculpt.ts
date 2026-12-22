import { at, radial, v } from '../engine/geometry'
import { TAU, clamp } from '../game/math'
import { Carve, normal, pt, shade } from './carve'
import type { Vector3 } from 'three'

type Vec = Vector3
const X = v(1),
  Y = v(0, 1),
  Z = v(0, 0, 1)
const redBark = [0x9b4b27, 0xbf6435, 0xa8512d, 0x934125, 0xd47742]
const sapwood = [0xddb789, 0xf8ddaf, 0xecc697, 0xc49068]
const cedarGreens = [0x356e56, 0x508449, 0x256353, 0x628f45, 0x4a8764, 0x346648]
const redGreens = [0x66802a, 0x6e9132, 0x67853c, 0x87a437, 0x526c29]
const bark = (red: boolean, n: number) => (red ? redBark[n % redBark.length] : sapwood[n % sapwood.length])
const greens = (red: boolean, n: number) =>
  red ? redGreens[n % redGreens.length] : cedarGreens[n % cedarGreens.length]
const spoke = (angle: number) => v(-Math.sin(angle), 0, Math.cos(angle))

// Ribbons follow a centreline. Each bends out from the underlying volume
// before its edge tucks back beneath the next plate.
function plate(b: Carve, path: Vec[], width: number, color: number, across: Vec, flat = 0.46, wood = 1) {
  b.tube(
    path,
    [0.004, width * 0.73, width, width * 0.74, 0.003],
    color,
    b.detail ? 9 : 7,
    flat,
    wood,
    across,
    0.08,
  )
}
function tuft(b: Carve, red: boolean, where: Vec, radius: number, n: number) {
  const hue = greens(red, n)
  b.bulb(where, 0.71 * radius, 0.36 * radius, 0.68 * radius, shade(hue, 0.55), 0.2, 8)
  const count = b.detail ? 15 : 8
  for (let i = 0; i < count; i++) {
    const angle = i * 2.4
    const near = radial(where, radius * (0.19 + 0.57 * b.r()), angle, (-0.16 + 0.41 * b.r()) * radius)
    const tip = radial(near, radius * (0.42 + 0.3 * b.r()), angle, radius * (0.08 + b.r() * 0.38))
    b.leaf(
      near,
      tip,
      spoke(angle),
      radius * (0.22 + 0.12 * b.r()),
      shade(greens(red, n + i), 0.82 + 0.29 * b.r()),
      -0.22,
      0,
      0.009,
    )
    if (b.detail || i % 2 === 0)
      b.bulb(
        near,
        0.27 * radius,
        0.29 * radius,
        0.262 * radius,
        shade(greens(red, n + i + 1), 0.72 + 0.44 * b.r()),
        0,
        5,
      )
  }
}
function evergreen(b: Carve) {
  b.bulb(v(0, 0.164, 0.047), 0.334, 0.184, 0.294, 0x1d4836, 0.25, 16)
  b.bulb(v(0, 0.027, 0.077), 0.321, 0.222, 0.236, 0x203e32, 0.3, 15)
  // A low fringe behind the ears, then two fans flowing diagonally
  // away from the part. Each frond has its own bend and folded scales.
  for (let layer = 0; layer < 3; layer++) {
    const count = [22, 20, 16][layer]
    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count + layer * 0.19
      const front = Math.max(0, -Math.sin(a))
      const edge = Math.abs(Math.cos(a))
      const bang = clamp((front - 0.46) * 2.65)
      const top = radial(v(-0.045, 0.153 + layer * 0.118, 0.023), 0.222 - 0.081 * layer, a, 0.011 * b.r())
      const drop =
        layer === 0 ? -0.26 + 0.045 * b.r() : layer === 1 ? -0.018 + 0.047 * b.r() : 0.16 + 0.097 * b.r()
      const h = drop + bang * (0.385 - 0.156 * layer) + 0.048 * Math.cos(a + 0.1)
      if (layer === 0 && bang > 0.59) continue
      const base = radial(
        v(0.02, 0, 0.018),
        0.423 + edge * 0.018 - 0.036 * layer,
        a + 0.15 + layer * 0.088,
        h,
      )
      base.z -= bang * 0.068
      const side = spoke(a)
      const hue = greens(false, i + layer * 2)
      b.spray(top, base, side, 0.098 - 0.005 * layer, shade(hue, 0.84 + layer * 0.16), -0.284)
      if (layer === 1 && front > 0.4) {
        const end = at(base, 0.053, -0.038, -0.012)
        b.spray(at(top, 0, 0.026, -0.029), end, side, 0.056, shade(hue, 1.24), -0.32)
      }
    }
  }
  for (let j = 0; j < 6; j++) {
    const o = v(-0.227, 0.239, 0.086 - j * 0.041),
      p = v(0.32 + 0.016 * b.r(), 0.461 - j * 0.027, 0.15 - j * 0.062)
    b.spray(o, p, Z, 0.077, greens(false, j), -0.162)
  }
  for (let i = 0; i < 13; i++) {
    const a = i * 0.22 + 0.18
    const origin = v(-0.201, 0.332, 0.032)
    const end = radial(v(0.05, 0, 0.044), 0.372, a, -0.094 + 0.092 * Math.sin(a * 2.6))
    b.spray(origin, end, spoke(a), 0.101, shade(greens(false, i), 1.1), -0.26)
  }
  b.cone(v(0.287, 0.276, -0.258), 0.047)
  b.cone(v(-0.314, 0.174, -0.249), 0.041)
  b.leaf(v(0.08, 0.34, 0.01), v(0.186, 0.461, 0.053), Z, 0.041, 0xc9db5f)
}
function redCrown(b: Carve) {
  // Tiered, spreading little trees, rather than a single round cap.
  for (let i = 0; i < 10; i++) {
    const level = i < 4 ? 0 : i < 8 ? 1 : 2,
      s = i % 2 ? 1 : -1
    const back = i % 4 < 2 ? 1 : -1
    const length = level === 0 ? 0.467 : level === 1 ? 0.399 : 0.157
    const base = v(s * (0.111 - level * 0.036), 0.009 + level * 0.091, 0.027)
    const mid = v(s * length * 0.66, 0.053 + level * 0.158, back * 0.089 + 0.028)
    const end = v(s * length, 0.004 + 0.177 * level + 0.035 * b.r(), back * 0.14 + 0.047)
    if (level === 2) {
      mid.y = 0.333
      end.y = 0.439
      end.z = 0.012
    }
    const high = at(end, -0.042 * s, 0.105, 0.03 * back)
    b.tube(
      [base, pt(base, mid, 0.54), mid, pt(mid, end, 0.66), end, high],
      [0.1, 0.082, 0.066, 0.044, 0.031, 0.014],
      bark(true, i + 1),
      9,
      0.88,
      1,
      Y,
    )
    const shoot = at(mid, 0.052 * s, 0.075, 0.067 * back)
    b.tube([pt(base, mid, 0.73), mid, shoot], [0.046, 0.035, 0.009], bark(true, i), 6)
    tuft(b, true, at(end, 0.024 * s, 0.042, 0), 0.101 + 0.027 * b.r(), i)
    tuft(b, true, shoot, 0.098 + 0.041 * b.r(), i + 3)
    if (b.detail) tuft(b, true, at(high, 0.035 * s, 0, -0.06), 0.088, i + 2)
  }
  tuft(b, true, v(0, 0.482, 0.06), 0.147, 3)
  tuft(b, true, v(0, 0.41, -0.113), 0.113, 0)
  for (let j = 0; j < 6; j++) {
    const a = (j * TAU) / 6
    b.spray(radial(v(), 0.144, a, 0.264), radial(v(), 0.268, a, 0.16), spoke(a), 0.067, redGreens[j % 5])
  }
}
export function head(b: Carve, red: boolean) {
  const w = red ? 0.278 : 0.322,
    h = red ? 0.242 : 0.284,
    d = red ? 0.238 : 0.259
  b.bulb(v(), w, h, d, red ? 0x6b301c : 0x927454, 0.76, 22, 0.86)
  // The grain travels from the chin, up the temples, to the crown.
  for (let i = 0; i < 16; i++) {
    const a = (i * TAU) / 16
    const face = Math.max(0, -Math.sin(a))
    const arc = (fraction: number, rad: number, t: number) =>
      v(rad * w * Math.cos(a + t), h * fraction, rad * d * Math.sin(a + t))
    const l = arc(-1.08, 0.14, -0.35)
    const temple = arc(-0.23, 1.005, 0.13)
    const start = arc(-0.79, 0.71, -0.148)
    const top = arc(0.47, 0.977, 0.16)
    const end = arc(red ? 1.68 : 1.06, 0.51, 0.058)
    plate(b, [l, start, temple, top, end], red ? 0.073 : 0.077, bark(red, i), spoke(a), 0.36)
    if (red && face > 0.29) {
      const under = arc(0.1, 0.908, 0)
      plate(
        b,
        [under, arc(0.48, 0.977, 0.04), arc(0.83, 0.982, 0.011), arc(1.24, 0.659, -0.18), end],
        0.084,
        bark(true, i + 1),
        spoke(a),
        0.31,
      )
    }
  }
  // A dark recessed oval, enclosed by two layers of carved sapwood.
  const faceW = red ? 0.232 : 0.267,
    faceH = red ? 0.098 : 0.193
  const z = red ? -0.184 : -0.174,
    y = red ? 0.004 : -0.009
  b.bulb(v(0, y, z + 0.013), faceW + 0.021, faceH + 0.025, 0.11, red ? 0xd58448 : 0xffdfac, 0.58, 26, 0.78)
  b.bulb(v(0, y, z - 0.003), faceW + 0.008, faceH + 0.006, 0.114, red ? 0x361a13 : 0x4e3425, 0.12, 26, 0.77)
  b.bulb(v(0, y, z - 0.015), faceW, faceH, 0.121, red ? 0x2f1e1b : 0x362922, 0, 28, 0.8)
  const zFront = z - 0.136
  const frame = []
  for (let i = 0; i <= 40; i++) {
    const angle = (i / 40) * TAU
    const x = Math.sign(Math.cos(angle)) * Math.abs(Math.cos(angle)) ** 0.76
    const q = Math.sign(Math.sin(angle)) * Math.abs(Math.sin(angle)) ** 0.8
    frame.push(v(x * (faceW + 0.008), y + q * (faceH + 0.012), z - 0.057 + 0.041 * x * x))
  }
  b.tube(
    frame,
    frame.map((p, i) => (red ? 0.014 : 0.019) + 0.007 * Math.cos((i * TAU) / 20) - 0.007 * p.y),
    red ? 0xbd703b : 0xe0b785,
    8,
    1,
    0.51,
    Z,
  )
  // Inset curved smile with a warm, very thin lower lip.
  const lips = (offset: number) =>
    [-1, -0.69, -0.29, 0.13, 0.54, 0.88, 1].map((t) =>
      v(
        t * (red ? 0.071 : 0.063),
        y + (red ? -0.05 : -0.067) + t * t * (red ? 0.018 : 0.027) + offset,
        zFront + 0.003 + 0.003 * t * t,
      ),
    )
  b.tube(lips(-0.005), [0.001, 0.005, 0.007, 0.008, 0.007, 0.003, 0.001], 0xde9862, 6, 1, 0, Y)
  b.tube(lips(0), [0.002, 0.006, 0.009, 0.01, 0.007, 0.006, 0.002], 0x120d0a, 6, 1, 0, Y)
  if (!red)
    for (const sign of [-1, 1]) {
      for (let j = 0; j < 3; j++)
        b.bulb(
          v((0.136 + 0.017 * j) * sign, -0.047 + 0.006 * (j % 2), -0.3 + 0.004 * j),
          0.006,
          0.005,
          0.005,
          0xce8853,
          0,
          5,
        )
    }
}
export function face(b: Carve, red: boolean) {
  for (const s of [-1, 1]) {
    const w = red ? 0.032 : 0.05
    const p = v(s * (red ? 0.118 : 0.12), 0, 0)
    b.bulb(at(p, 0, 0, 0.008), w + 0.009, w * 1.2 + 0.008, 0.022, 0xe17e35, 0, 13, 1, 0.48)
    b.bulb(p, w, w * 1.166, 0.024, 0xffdd88, 0, 16, 1, 1.38)
    b.bulb(at(p, 0, 0.002, -0.009), w * 0.83, w * 0.995, 0.018, 0xfff4c1, 0, 13, 1, 1.6)
  }
}
export function crown(b: Carve, red: boolean) {
  if (red) redCrown(b)
  else evergreen(b)
}

// Grow an overlapping mantle along an oblique band, leaving room for the
// elbow or knee to bend. Sprays face outward on the backs of the limbs too.
function mantle(
  b: Carve,
  red: boolean,
  centre: Vec,
  radius: number,
  height: number,
  count: number,
  tilt = 0,
) {
  for (let i = 0; i < count; i++) {
    const a = (TAU * i) / count
    const top = radial(centre, radius * 0.46, a + 0.28, tilt * Math.cos(a) + height * 0.096)
    const end = radial(
      centre,
      radius * (1.23 + 0.14 * b.r()),
      a,
      -height * (0.74 + 0.26 * b.r()) + tilt * Math.cos(a),
    )
    const tone = greens(red, i)
    if (!red || b.detail)
      b.spray(top, end, spoke(a), (radius * 3.82) / count, shade(tone, 0.87 + b.r() * 0.22), -0.128)
    else b.leaf(top, end, spoke(a), (radius * 3.6) / count, tone, -0.21)
  }
}

export function torso(b: Carve, red: boolean, height: number) {
  const w = red ? 0.372 : 0.244,
    d = red ? 0.228 : 0.157
  const levels = [-0.28, -0.19, -0.038, 0.24, 0.49, 0.725, 0.89, 0.99, 1.14, 1.36]
  const widths = [0.14, 0.44, 0.6, 0.527, 0.715, 0.953, 1, 0.823, 0.37, 0.32]
  const atY = (f: number) => v(0, height * f, 0.023 * Math.sin(f * Math.PI))
  b.tube(
    levels.map(atY),
    widths.map((n) => w * n),
    red ? 0x602817 : 0x30492d,
    18,
    d / w,
    1,
    X,
    0.14,
  )
  for (let side of [-1, 1]) {
    for (const front of [-1, 1]) {
      const p = (x: number, y: number, z: number) => v(w * x * side, height * y, d * z * front)
      for (let i = 0; i < 3; i++) {
        const u = i * 0.166
        const seam = [
          p(0.06, -0.209 + u, 0.21),
          p(0.27 + u * 0.3, 0.01 + u, 0.421),
          p(0.37 + u, 0.36 + u, 0.51),
          p(0.66 + u * 0.6, 0.69 + u * 0.66, 0.67 - u),
          p(0.639 + u * 0.79, 0.97, 0.338),
        ]
        plate(b, seam, w * (red ? 0.214 : 0.248), bark(red, i), v(1, -0.14 * side, 0), 0.55)
      }
      // A pointed heartwood breastplate framing the illuminated sprout.
      for (let i = 0; i < 4; i++) {
        const f = i * 0.164
        const rib = [
          p(0.014, -0.19 + f, 0.28 + f),
          p(0.104 + f * 0.28, 0.162 + f, 0.44 + f * 0.92),
          p(0.174 + f * 0.53, 0.52 + f * 0.64, 0.779 + f * 0.62),
          p(0.633 + f * 0.14, 0.744 + f * 0.57, 0.806 - f * 0.19),
          p(0.93 - f, 0.93 + f * 0.37, 0.35),
        ]
        const tint = red ? bark(true, i + 1) : [0x9fa95d, 0x416843, 0x426b3c, 0x38633d][i]
        plate(b, rib, w * (0.149 + 0.033 * i), tint, v(side, -0.56, 0.026 * front), 0.48, red ? 1 : 0.39)
      }
      const cord = [
        p(0.011, 0.28, 0.66),
        p(0.029, 0.58, 0.951),
        p(0.143, 0.88, 0.991),
        p(0.248, 1.08, 0.634),
        p(0.1, 1.315, 0.34),
      ]
      plate(b, cord, w * 0.083, red ? 0x758331 : 0x998a45, v(side, 0.1, 0), 0.53)
      if (!red || front === 1)
        for (let i = 0; i < 4; i++) {
          const a = p(0.39 + i * 0.119, 0.93 - i * 0.059, 0.65 - i * 0.02)
          const end = p(0.11 + i * 0.164, 0.33 + i * 0.083, 0.676 - i * 0.065)
          b.spray(a, end, v(side, -0.07, 0.07), w * 0.235, greens(red, i), front * side * -0.15)
        }
    }
  }
  // A twisted neck, visible under the chin and when looking over a shoulder.
  for (let i = 0; i < 5; i++) {
    const a = (i * TAU) / 5
    b.tube(
      [
        radial(atY(0.89), 0.104, a + 0.96, 0),
        radial(atY(1.13), w * 0.175, a + 0.52, 0),
        radial(atY(1.44), w * 0.238, a, 0),
      ],
      [w * 0.08, w * 0.199, w * 0.252],
      bark(red, i),
      7,
    )
  }
  for (const front of [-1, 1]) {
    const y = height * (front < 0 ? 0.778 : 0.698)
    const origin = v(0, y, d * 1.265 * front)
    const size = (red ? 1.18 : 0.93) * (front === -1 ? 1 : 0.77)
    const lower = at(origin, 0, -0.162 * size, -front * 0.079)
    b.tube(
      [lower, at(origin, 0, -0.045 * size, -front * 0.01), origin, at(origin, 0, 0.1 * size, -front * 0.006)],
      [0.001, 0.008, 0.007, 0.001],
      0xd9ac36,
      7,
      1,
      0,
      X,
      0,
      1,
      0.38,
    )
    for (const s of [-1, 1]) {
      const tip = at(origin, 0.143 * s * size, 0.103 * size, -0.019 * front)
      const base = at(origin, 0.007 * s, -0.019 * size, 0)
      const across = v(-0.72 * s, 1, 0.01)
      const ray = normal(base, tip)
      for (let layer = 0; layer < 3; layer++) {
        const step = front * (0.008 + layer * 0.009)
        const bottom = at(base, 0, 0, step).addScaledVector(ray, (layer - 1) * 0.012)
        const end = at(tip, 0, 0, step).addScaledVector(ray, (1 - layer) * 0.011)
        b.leaf(
          bottom,
          end,
          across,
          (0.062 - 0.011 * layer) * size,
          [0x412117, 0xedd448, 0xeff365][layer],
          0.078 * front * s,
          (front === -1 ? 1 : 0.42) * [0, 0.16, 0.86][layer],
          0,
        )
      }
      b.twig(
        at(base, 0, 0, front * 0.036),
        at(pt(tip, base, 0.24), 0, 0, front * 0.036),
        0.0035,
        0xfffac3,
        0.95,
      )
    }
  }
}
export type Limb = 'arm' | 'sleeve' | 'leg' | 'shin'
export function limb(b: Carve, red: boolean, side: number, part: Limb, length: number) {
  const lower = part === 'sleeve' || part === 'shin'
  const leg = part === 'leg' || part === 'shin'
  const width = red ? (leg ? 0.164 : 0.127) : leg ? 0.096 : 0.077
  const base = red ? 0x682d1a : 0x9b8053
  const pivot = (t: number) =>
    v(side * 0.014 * Math.sin(t * Math.PI), -length * t, (leg ? -1 : 1) * 0.016 * Math.sin(t * Math.PI))
  const levels = [-0.132, -0.055, 0.094, 0.312, 0.542, 0.77, 0.933, 1.039, 1.099]
  const shape = lower
    ? [0.19, 0.66, 0.91, 1, 0.844, 0.623, 0.644, 0.469, 0.18]
    : [0.25, 0.838, 1, 0.927, 0.934, 0.721, 0.61, 0.475, 0.1]
  b.tube(
    levels.map(pivot),
    shape.map((n) => n * width),
    base,
    12,
    0.96,
    0.84,
    Y,
  )
  const blades = red ? 8 : 4
  for (let i = 0; i < blades; i++) {
    const n = (i * TAU) / blades + 0.04,
      sign = side * (lower ? 1 : -1)
    const spokeAt = (t: number, r: number) =>
      radial(pivot(t), r * width, n + sign * t * (red ? 0.824 : 2.43), 0)
    const crest = [
      spokeAt(-0.06, 0.547),
      spokeAt(0.139, 0.832),
      spokeAt(0.407, 0.873),
      spokeAt(0.748, 0.66),
      spokeAt(1.06, 0.42),
    ]
    const color = red ? bark(true, i % 2 ? i : 3) : i === 2 ? 0xffe4b8 : bark(false, i)
    plate(b, crest, width * (red ? 0.495 : 0.629), color, spoke(n + sign * 0.51), red ? 0.57 : 0.719)
    if (red && b.detail) {
      const streak = crest.map((p, j) => p.clone().lerp(pivot((j - 0.1) / 4), -0.22))
      plate(b, streak, width * 0.087, i % 3 ? 0xd68551 : 0x5e321e, spoke(n + sign * 0.6), 0.85)
    }
  }
  if (red) {
    // Moss follows local fissures, rather than floating off the silhouette.
    for (const face of [-1, 1]) {
      const a = (face > 0 ? 1 : -1) * Math.PI * 0.5 - side * (lower ? 0.63 : 0.47)
      const groove = (t: number) => radial(pivot(t), width * (1.12 - 0.35 * t * t), a + t * side * 0.67, 0)
      const seam = [groove(0.025), groove(0.18), groove(0.382), groove(0.604), groove(0.857)]
      plate(b, seam, width * 0.134, 0x435021, spoke(a), 0.76, 0.12)
      const dots = b.detail ? 12 : 5
      for (let i = 0; i < dots; i++) {
        const t = 0.023 + 0.683 * b.r()
        const spot = groove(t).addScaledVector(spoke(a), (b.r() - 0.5) * width * 0.25)
        const r = width * (0.044 + 0.105 * b.r()) * (1 - t * 0.54)
        b.bulb(spot, r, r * 1.31, r, greens(true, i), 0.09, 5)
      }
    }
  }
  const joint = pivot(0.035)
  if (red) {
    if (part === 'arm') {
      b.bulb(joint, 0.174, 0.138, 0.157, 0x753d26, 0.76, 12)
      mantle(b, true, at(joint, 0.023 * side, 0.107, 0), 0.206, 0.175, 11, 0.064 * side)
      mantle(b, true, at(joint, 0.01 * side, 0.119, 0), 0.156, 0.148, 9, 0.028 * side)
      for (let i = 0; i < 4; i++) tuft(b, true, radial(joint, 0.098, (i * TAU) / 4, 0.11), 0.067, i)
    } else {
      const angle = side > 0 ? 0 : Math.PI
      const start = radial(pivot(0.11), width, angle, 0.02)
      for (const t of [-0.48, 0.16, 0.61]) {
        b.spray(
          start,
          radial(pivot(0.5 + t * 0.16), width * 1.38, angle + t, 0),
          spoke(angle + t),
          width * 0.389,
          greens(true, part === 'leg' ? 4 : 1),
          -0.136,
        )
      }
    }
    if (lower) {
      const direction = leg ? -1 : 1
      plate(
        b,
        [
          at(pivot(0.68), 0, 0, width * 0.659 * direction),
          at(pivot(0.51), 0.018 * side, 0, width * 0.99 * direction),
          at(pivot(0.28), 0.005 * side, 0, width * 1.139 * direction),
          at(joint, 0, 0, width * 0.89 * direction),
          at(joint, -0.014 * side, 0.063, width * 0.435 * direction),
        ],
        width * 0.64,
        0xbb5c2b,
        X,
        0.49,
      )
    }
  } else {
    const top = lower ? 0.19 : 0.027
    const cap = part === 'arm' ? 0.155 : leg ? 0.135 : 0.101
    mantle(b, false, at(pivot(top), 0, 0.041, 0), cap, lower ? 0.276 : leg ? 0.296 : 0.229, 9, side * 0.039)
    if (part === 'leg' || part === 'sleeve')
      mantle(b, false, at(pivot(top), 0, 0.096, 0), cap * 0.89, 0.183, 7, side * 0.045)
    const p = radial(pivot(top), cap * 0.79, side > 0 ? -0.56 : Math.PI + 0.56, 0.021)
    b.cone(p, leg ? 0.037 : 0.033)
    if (lower) {
      const reach = at(pivot(0.748), 0, 0, -width * 0.76)
      b.spray(at(pivot(0.27), side * width, 0.03, 0), reach, X, width * 0.52, 0x3d7a4c, 0.19 * side)
    }
  }
}
export function boot(b: Carve, red: boolean, side: number) {
  const w = red ? 0.192 : 0.143,
    sole = red ? 0.149 : 0.115
  const path = [
    v(0, -sole, 0),
    v(0, -sole + 0.007, -w * 0.28),
    v(0, -sole + 0.055, -w * 0.421),
    v(0, -sole + 0.124, -w * 0.282),
    v(0, 0.067, 0),
    v(0, 0.123, 0),
  ]
  const radius = [0.001, w * 0.919, w, w * 0.94, w * 0.591, 0.002]
  b.tube(path, radius, red ? 0x5d2c19 : 0x20372a, 16, 1.47, 0.62, X, 0, 0.89, 0, true)
  for (let i = 0; i < 10; i++) {
    const angle = (i * TAU) / 10
    const end = v(w * 1.051 * Math.cos(angle), -sole + 0.012, w * 1.511 * Math.sin(angle) - 0.427 * w)
    const top = radial(v(0, 0.056, 0), w * 0.423, angle - 0.34 * side, 0)
    if (red) {
      plate(
        b,
        [
          end,
          at(pt(end, top, 0.074), 0, 0.022, -0.002),
          at(pt(end, top, 0.26), 0, 0.051, -0.011),
          at(pt(end, top, 0.66), 0, 0.013, 0),
          top,
        ],
        w * 0.375,
        bark(true, i),
        spoke(angle),
        0.71,
      )
      if (i % 3 === 1) b.spray(top, pt(end, top, 0.22), spoke(angle), 0.047, greens(true, i), -0.142)
    } else {
      b.spray(top, end, spoke(angle), 0.062, greens(false, i), -0.284)
    }
  }
  if (!red) b.cone(v(0.112 * side, 0.076, -0.082), 0.034)
}
export function palm(b: Carve, red: boolean, side: number) {
  const k = red ? 1.21 : 1,
    skin = red ? 0x8d4427 : 0x435632
  b.bulb(v(0, -0.071 * k, 0), 0.086 * k, 0.103 * k, 0.063 * k, skin, 0.61, 11, 0.81)
  const thumb = [
    v(-side * 0.041 * k, -0.051 * k, -0.023),
    v(-side * 0.085 * k, -0.073 * k, -0.037),
    v(-side * 0.112 * k, -0.11 * k, -0.069),
  ]
  b.tube(thumb, [0.043 * k, 0.037 * k, 0.028 * k], red ? 0x9f502c : 0x637039, 8, 1, 0.58)
  b.bulb(thumb[2], 0.028 * k, 0.031 * k, 0.028 * k, skin, 0.5, 8)
  for (let i = -1; i <= 1; i++) {
    const start = v(0.041 * k * i, -0.109 * k, 0.046 * k)
    const tip = v(-0.025 * side, 0.015, 0.027)
    if (!red) b.leaf(tip, start, X, 0.029, greens(false, i + 3))
    else b.twig(start, tip, 0.025, 0xa9512a)
  }
}
export function digits(b: Carve, red: boolean, tip: boolean) {
  const k = red ? 1.25 : 1
  for (let i = -1; i <= 1; i++) {
    const color = red ? bark(true, i + 3) : i ? 0x47572f : 0x536535
    const start = v(0.055 * i * k, 0, 0)
    const along = (i === 0 ? 0.075 : 0.061) * k
    const end = at(start, i * 0.005, -along, tip ? -0.016 : 0)
    b.tube([start, pt(start, end, 0.5), end], [0.026 * k, 0.029 * k, 0.024 * k], color, 8, 0.98, 0.48)
    b.bulb(end, 0.025 * k, 0.03 * k, 0.025 * k, color, 0.48, 7)
  }
}
