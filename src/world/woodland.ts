import * as T from 'three'
import { sectionBands } from '../engine/patches'
import { houseBounds } from './housePlan'
import { at, Batch, radial, rgb, tint, up, v, type RGB } from '../engine/geometry'
import type { Mats } from '../engine/material'
import { type Tier, QUALITY } from '../engine/lighting'
import { type Plant, type Basin, grove, stemAt, stemLean } from './landmarks'
import { floor, bankDistance, trailDistance, REGION, shoals, riverbed } from './basin'
import { mobileStone } from './inventory'
import { meadow } from './understory'
import { fieldstones } from './fieldstones'
import { random, noise, clamp, smooth, TAU, type XZ } from '../game/math'
const dryLeaf = rgb(0xbf8036)
const freshLeaves = [rgb(0xa0ed63), rgb(0x8ade69), rgb(0x65c782)]
const FIR = rgb(0x54915c),
  OAK = rgb(0x87b657),
  MAPLE = rgb(0xb29d4d)
function treeColor(t: Plant) {
  const c =
    t.species === 'fir' || t.species === 'redwood'
      ? FIR
      : t.species === 'birch'
        ? OAK
        : t.species === 'grove'
          ? dryLeaf
          : t.seed % 4 === 0
            ? MAPLE
            : OAK
  return tint(c, 0.64 + 0.36 * ((t.seed % 3287) / 3287))
}

function skyline(t: Plant, leaves: Batch) {
  const b = v(t.x, t.base - 0.42, t.z)
  const col = treeColor(t),
    h = t.height
  const birch = t.species === 'birch',
    oak = t.species === 'alder'
  const atlas = birch ? 11 : oak ? 14 : [8, 9, 10, 15][t.seed % 4]
  leaves.silhouette(b, h + 0.72, h * (birch ? 0.245 : oak ? 0.365 : 0.229), atlas, col)
}

function bush(t: Plant, wood: Batch, leaves: Batch) {
  const r = random(t.seed)
  const p = v(t.x, t.base - 0.16, t.z)
  const col = t.seed % 3 === 0 ? rgb(0x999339) : t.seed % 4 === 0 ? rgb(0x548964) : rgb(0x759542)
  const h = (0.41 + 0.24 * r()) * t.height
  for (let i = 0; i < 9; i++) {
    let a = i * 2.4
    const q = i / 9
    const end = radial(p, h * (0.79 - 0.49 * q), a, h * (0.43 + 0.41 * q + 0.23 * r()))
    const elbow = p.clone().lerp(end, 0.43)
    elbow.y -= 0.071 * h
    if (i % 2 === 0) wood.pole(p, end, 0.031, 0.006, rgb(0x8f6846), 3)
    for (let j = 0; j < 3; j++) {
      const angle = a + 0.76 * (j - 1)
      const n = v(Math.cos(a), 0.84, Math.sin(a)).normalize()
      const half = v(Math.sin(angle), r() - 0.5, -Math.cos(angle))
        .normalize()
        .multiplyScalar(h * (0.126 + 0.09 * r()))
      const tip = radial(end, (0.23 + 0.12 * r()) * h, angle, (-0.09 + r() * 0.28) * h)
      leaves.card(
        j === 1 ? elbow : elbow.clone().lerp(end, 0.41),
        tip,
        half,
        7,
        tint(col, 0.78 + q * 0.42 + r() * 0.18),
        0.055,
        n,
        0.56,
      )
    }
  }
}

// Mid-distance trees keep a three-dimensional trunk, broken branches and
// separate sprays. Farther still, one scan-derived silhouette takes over.
function middleTree(t: Plant, wood: Batch, leaves: Batch, lean: boolean) {
  const start = v(t.x, t.base - 0.27, t.z),
    h = t.height + 0.27,
    rad = t.r
  const r = random(t.seed),
    pine = t.species === 'fir',
    leaf = treeColor(t)
  const dx = (r() - 0.5) * h * (pine ? 0.103 : 0.235)
  const ring = (fraction: number) =>
    at(
      start,
      dx * fraction + 0.4 * Math.sin(fraction * 4.5) * rad,
      h * fraction,
      rad * 0.9 * fraction + 0.52 * Math.sin(fraction * 8.5) * rad,
    )
  const bark = t.species === 'birch' ? rgb(0xf6efdc) : rgb(0x957965)
  wood.limb(
    [ring(0), ring(0.12), ring(0.55), ring(1)],
    [1.28 * rad, rad, 0.68 * rad, 0.017],
    bark,
    lean ? 4 : 6,
    r(),
    0.13,
  )
  const count = lean ? (t.riverside ? 19 : 12) : 21
  const begin = pine ? 0.15 + 0.21 * r() : 0.24 + 0.18 * r()
  for (let i = 0; i < count; i++) {
    const q = i / count,
      f = begin + (0.94 - begin) * q
    const a = i * 2.399 + 0.51 * r()
    const base = ring(f)
    const length =
      h * (pine ? 0.251 * Math.pow(1 - q, 0.54) : 0.16 + 0.15 * Math.sin(q * 3.142)) * (0.82 + 0.36 * r())
    const rise = pine ? length * (0.21 * r() - 0.15) : length * (0.17 + 0.61 * r())
    const end = radial(base, length, a, rise)
    if (i % 3 === 0 || (!lean && i % 2 === 0)) wood.pole(base, end, rad * 0.145, 0.009, bark, 3)
    const normal = v(Math.cos(a), 0.875, Math.sin(a)).normalize()
    const c = tint(leaf, (0.77 + 0.32 * q) * (0.8 + 0.42 * r()))
    for (let j = 0; j < (lean ? 2 : pine ? 3 : 4); j++) {
      const angle = a + (j - 1) * 0.34
      const w = length * (pine ? 0.51 : 0.59)
      const side = v(-Math.sin(angle), j % 2 === 0 ? -0.67 : 0.75, Math.cos(angle))
        .normalize()
        .multiplyScalar(w)
      const goal = radial(
        base,
        length * (0.82 + 0.28 * r()),
        angle,
        rise + length * (r() - 0.31) * (pine ? 0.46 : 0.91),
      )
      const origin = base.clone().lerp(end, (pine ? 0.03 : 0.16) + 0.048 * j)
      leaves.card(origin, goal, side, pine ? 5 : 7, c, 0.12, normal, 0.68)
    }
  }
  const from = ring(0.74)
  for (let i = 0; i < 3; i++) {
    const a = 2.094 * i
    leaves.card(
      from,
      radial(ring(1), 0.2, a, h * 0.03),
      v(Math.sin(a) * h * 0.093, 0, Math.cos(a) * h * 0.093),
      pine ? 5 : 7,
      tint(leaf, 1.14),
      0.19,
      up,
      0.7,
    )
  }
}
function nearTree(t: Plant, wood: Batch, leaves: Batch, quality: number) {
  if (t.species === 'shrub') {
    bush(t, wood, leaves)
    return
  }
  const r = random(t.seed),
    h = t.height
  const start = v(t.x, t.base, t.z)
  const pine = t.species === 'fir' || t.species === 'redwood',
    giant = t.species === 'redwood',
    dry = t.species === 'grove'
  const leaf = treeColor(t)
  const rad = t.r,
    reach = h * (pine ? 0.228 : 0.32)
  const lean = stemLean(h, pine, r())
  const prime = t.riverside && quality > 0.7
  const rough = prime ? 10 : quality > 0.55 ? 8 : 6
  const woodTint = t.species === 'birch' ? rgb(0xf6efdc) : giant ? rgb(0xbb794a) : rgb(0x957965)
  const point = (f: number) => {
    const { x, y, z } = stemAt(t, f, lean)
    return v(x, y, z)
  }
  {
    const branchCount = giant ? 11 : prime ? 8 : 4
    for (let i = 0; i < branchCount; i++) {
      const a = (i * TAU) / branchCount + r() * 0.45
      if (giant && Math.sin(a + 0.12) > 0.27) continue
      const end = radial(start, rad * (2.22 + (giant ? 1.22 : 2.41) * r()), a + 0.12, 0.03)
      end.y = floor(end.x, end.z) - 0.04
      const crown = radial(start, rad * (giant ? 1.13 : 1.12), a - 0.25, giant ? 0.77 : 0.16)
      if (prime) {
        const elbow = radial(start, rad * (1.7 + r()), a - 0.21, 0)
        elbow.y = riverbed(elbow.x, elbow.z) + rad * 0.24
        const tail = radial(end, 0.37 + r() * 1.15, a + 0.53, 0)
        tail.y = riverbed(tail.x, tail.z) - 0.05
        wood.limb(
          [point(0.057 + 0.067 * r()), crown, elbow, end, tail],
          [rad * 0.84, rad * 0.57, rad * 0.36, 0.068, 0.016],
          tint(woodTint, 0.82 + 0.24 * r()),
          7,
          r(),
        )
      } else
        wood.limb([point(0.09), crown, end], [rad * 0.68, rad * 0.39, 0.024], woodTint, giant ? 10 : 4, r())
    }
    wood.limb(
      [
        at(start, 0, -0.68, 0),
        point(0.03),
        point(0.1),
        point(0.31),
        point(0.57),
        point(0.76),
        point(0.95),
        point(1),
      ],
      [1.46 * rad, rad * 1.26, rad, 0.89 * rad, 0.65 * rad, 0.41 * rad, 0.22 * rad, 0.012],
      woodTint,
      giant ? 16 : rough,
      r(),
      0.16,
      giant ? 2 : 1,
    )
  }
  const baseTier = giant ? 0.19 : pine ? 0.14 + r() * 0.25 : 0.18 + r() * 0.29
  if (!dry && (prime || quality > 0.59)) {
    for (let i = 0; i < (prime ? 11 : 4); i++) {
      const a = TAU * r(),
        branch = point(0.076 + r() * (baseTier + 0.21))
      const l = rad * (1.4 + 4.7 * r() ** 2),
        k = 0.55 + r() * 0.23
      const end = radial(branch, l, a, l * (r() - 0.34))
      const hub = branch.clone().lerp(end, k)
      hub.y -= rad * 0.3
      wood.limb([branch, hub, end], [rad * 0.23, rad * 0.089, 0.011], woodTint, 4, r())
      if (i % 3 === 0)
        wood.pole(hub, radial(hub, l * 0.56, a + 1.08, l * 0.11), rad * 0.08, 0.009, woodTint, 3)
    }
  }
  const count = Math.round((pine ? 25 : 15) * quality) + (giant ? 25 : pine ? 12 : 7)
  for (let j = 0; j < count; j++) {
    const q = j / count
    const a = j * 2.39996 + 0.42 * r()
    const f = baseTier + (pine ? 0.989 - baseTier : 0.865 - baseTier) * q
    const l = reach * (pine ? Math.pow(1 - q, 0.61) : 0.51 + 0.52 * Math.sin(q * 3.14)) * (0.82 + 0.42 * r())
    const fall = pine ? -0.16 + 0.2 * q + 0.28 * r() : 0.086 + 0.67 * r()
    const p = point(f),
      m = radial(p, l * (pine ? 0.48 : 0.37), a, l * (pine ? -0.133 + 0.23 * q : fall * 0.67 + 0.071)),
      tip = radial(p, l, a + (r() - 0.5) * (pine ? 0.22 : 0.55), l * fall)
    if (!pine && !dry) {
      const elbow = m.clone().lerp(tip, 0.51)
      elbow.y -= 0.115 * l
      wood.limb(
        [p, m, elbow, tip],
        [rad * (0.41 - 0.23 * q), rad * 0.17, 0.039, 0.012],
        woodTint,
        quality < 0.5 ? 3 : 5,
        r(),
        0.09,
      )
      const n = prime ? 9 : quality > 0.54 ? 6 : 4
      for (let k = 0; k < n; k++) {
        const f = (k + 1) / n
        const base = f < 0.5 ? m.clone().lerp(elbow, f * 2) : elbow.clone().lerp(tip, 2 * f - 1)
        const d = a + (k % 2 ? 1 : -1) * (0.25 + 0.93 * r()) * (1 - 0.46 * f)
        const len = l * (0.39 + 0.31 * r()) * (1 - 0.44 * f)
        const tip2 = radial(base, len, d, (-0.26 + 0.76 * r() + 0.12 * q) * l)
        const joint = base.clone().lerp(tip2, 0.6)
        joint.y += 0.45 * len
        if (k % 2 === 0 || prime)
          wood.limb([base, joint, tip2], [rad * 0.079, 0.018, 0.004], woodTint, 3, r(), 0.086)
        for (let i = 0; i < (prime ? 5 : 3); i++) {
          const theta = d + (i % 2 ? 1 : -1) * r() * 1.5
          const from = i === 0 ? base : joint.clone().lerp(tip2, r() * 0.79)
          const len2 = l * (0.23 + 0.18 * r()) * (0.93 + 0.15 * q)
          const away = radial(from, len2, theta, len2 * (-0.73 + 1.52 * r()))
          const half = v(-Math.sin(theta), r() * 1.98 - 1, Math.cos(theta))
            .normalize()
            .multiplyScalar(len2 * (0.45 + 0.39 * r()))
          const normal = v(Math.cos(theta), 0.26 + 1 * r(), Math.sin(theta)).normalize()
          const c = tint(leaf, (0.76 + 0.48 * r()) * (0.87 + 0.33 * q))
          leaves.card(from, away, half, 7, c, 0.135 + q * 0.13, normal, 0.73)
        }
      }
      continue
    }
    if (j % 2 === 1 || dry || giant)
      wood.limb([p, m, tip], [rad * 0.24, rad * 0.115, 0.017], woodTint, 4, r(), 0.12)
    if (pine) {
      // A double layer of radiating cedar sprays. The hanging tips occupy
      // the space between the lower shelves, never a flat ring.
      for (let k = 0; k < 2; k++) {
        const normal = v(0.68 * Math.cos(a), 0.91, Math.sin(a) * 0.68).normalize()
        const half = v(-Math.sin(a), k === 0 ? 0.67 : -0.58, Math.cos(a))
          .normalize()
          .multiplyScalar(l * (0.42 + r() * 0.15))
        const pt = radial(p, l * (0.91 + 0.19 * r()), a + 0.07 * k, k === 0 ? l * 0.21 : -l * 0.08)
        leaves.card(p, pt, half, 5, tint(leaf, 0.81 + 0.31 * q + 0.2 * r()), 0.17, normal, 0.63)
      }
    }
    const n = pine ? (quality < 0.39 ? 3 : 5) : quality < 0.39 ? 4 : 7
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1)
      const b = t < 0.53 ? p.clone().lerp(m, t / 0.53) : m.clone().lerp(tip, (t - 0.53) * 1.47)
      const tipAngle = i === 0 ? a : a + (i % 2 ? 1 : -1) * (0.24 + 0.45 * r())
      const len = l * (0.55 + 0.15 * r()) * (1 - t * 0.48)
      const aim = radial(b, len, tipAngle, pine ? -0.16 * l : (0.52 + 0.49 * r()) * l)
      const dx = Math.cos(tipAngle + Math.PI * 0.5),
        dz = Math.sin(tipAngle + Math.PI * 0.5)
      const tilt = (r() - 0.5) * 0.97
      const half = v(dx, tilt, dz)
        .normalize()
        .multiplyScalar(len * (pine ? 0.56 : 0.78))
      const normal = v(Math.cos(a), 0.77 + 1 * r(), Math.sin(a)).normalize()
      const c = tint(leaf, (0.81 + 0.41 * r()) * (0.83 + 0.24 * q))
      if (pine) {
        aim.y += (0.09 + 0.53 * r()) * len
        if (i % 2 === 0) half.y += len * 0.57
      }
      if (dry && i % 2 === 0) continue
      leaves.card(b, aim, half, pine ? 5 : 7, c, 0.11 + 0.13 * q, normal, 0.76)
    }
  }
  if (pine) {
    for (let i = 0; i < 6; i++) {
      const a = i * 1.047
      leaves.card(
        point(0.74),
        radial(point(1), 0.25, a, 0.3),
        v(Math.cos(a) * h * 0.056, 0, Math.sin(a) * h * 0.056),
        5,
        tint(leaf, 1.13),
        0.23,
        up,
        0.7,
      )
    }
  }
}

// Individual pinnae come from the licensed sword-fern scan. Bend each
// blade along a three-segment arc, keeping the root attached to the bank.
function fiddlehead(g: Batch, base: T.Vector3, size: number, r: () => number, light: boolean) {
  const color = tint(rgb(0x71a539), 0.78 + 0.44 * r())
  for (let j = 0; j < (light ? 6 : 11); j++) {
    const a = j * 2.399 + 0.66 * r(),
      dx = Math.cos(a),
      dz = Math.sin(a)
    const length = size * (0.57 + 0.61 * r()),
      reach = length * (0.42 + 0.53 * r())
    const rise = length * (0.93 + 0.31 * r()),
      slump = 0.38 + 0.57 * r()
    const w = length * (0.071 + 0.053 * r())
    const twist = (r() - 0.5) * 1.46
    const steps = light ? 2 : 3
    for (let k = 0; k <= steps; k++) {
      const u = k / steps
      const p = at(base, dx * reach * u, rise * u * (1 - u * slump), dz * reach * u)
      const n = v(
        -dx * rise * (1 - 2 * u * slump) - dz * twist,
        reach,
        -dz * rise * (1 - 2 * u * slump) + dx * twist,
      ).normalize()
      const i = g.count
      for (let side of [-1, 1]) {
        const t = at(p, side * w * dz, side * w * twist, -side * w * dx)
        g.vertex(
          t,
          n,
          0.375 + side * 0.124,
          0.001 + u * 0.248,
          tint(color, 0.44 + 0.76 * u),
          13,
          0,
          0,
          0.061 * u * u,
        )
      }
      if (k) g.quad(i - 2, i - 1, i + 1, i)
    }
  }
}

function shrubsAndStones(g: Batch, s: Batch, cx: number, cz: number, tier: Tier) {
  const light = tier === 'light' || tier === 'software'
  const size = 12,
    x0 = cx * size,
    z0 = cz * size
  const limit = tier === 'software' ? 148 : light ? 235 : tier === 'balanced' ? 354 : 445
  for (const turf of meadow(cx, cz, limit)) {
    if (turf.index >= limit) break
    const { x, y, z, type, height, body, angle: a, tone, half: w } = turf
    const color =
      type === 2 || type === 12
        ? ([1.06, 1.06, 1.07] as RGB)
        : type === 3
          ? rgb(0xab9d58)
          : type === 4
            ? rgb(0x87964a)
            : body > 0.55
              ? rgb(0x93b34c)
              : rgb(0x659449)
    const col = tint(color, tone)
    const b = v(x, y, z),
      t = v(x + 0.11 * height, y + height, z + 0.16 * height)
    for (let j = 0; j < (light && type !== 0 && type !== 1 ? 1 : 2); j++) {
      const dir = a + j * 1.571
      const dx = w * Math.cos(dir),
        dz = w * Math.sin(dir)
      const slope = (floor(x + dx, z + dz) - floor(x - dx, z - dz)) * 0.5
      g.card(b, t, v(dx, slope, dz), type, col, 0.116 * height, up, 0.47)
    }
  }
  const under = random(12972 + cx * 823 + cz * 1019)
  for (let i = 0; i < (tier === 'software' ? 4 : light ? 9 : 28); i++) {
    const x = x0 + size * under(),
      z = z0 + size * under()
    const path = trailDistance(x, z),
      bank = bankDistance(x, z)
    if (houseBounds({ x, z }, 0.42) || bank < -0.1 || path < 1.1 || Math.abs(REGION.dam + z) < 2.64) continue
    if (bank > 5.5 && noise(x * 0.13, z * 0.21) < 0.46) continue
    const h = 0.47 + under() * 0.66
    fiddlehead(g, v(x, floor(x, z) - 0.05, z), h, under, light)
  }
  // Sparse individual blades soften the base of larger clumps. A blade is
  // one tapered triangle, lit and wind-bent by the same shader as its tuft.
  const count = tier === 'fine' ? 282 : tier === 'balanced' ? 145 : tier === 'light' ? 85 : 27
  const grass = random(12917 + cx * 1425 + cz * 1107)
  for (let i = 0; i < count; i++) {
    const x = x0 + size * grass(),
      z = z0 + size * grass()
    const bank = bankDistance(x, z),
      edge = trailDistance(x, z)
    if (houseBounds({ x, z }, 0.28) || bank < 0.06 || edge < 0.54 || Math.abs(REGION.dam + z) < 2.2) continue
    const y = floor(x, z),
      gradient = noise(0.14 * x, 0.24 * z)
    const garden = gradient > 0.61 ? rgb(0xaec554) : gradient > 0.32 ? rgb(0x949f46) : rgb(0x579552)
    const h = (0.131 + 0.29 * grass()) * clamp(edge - 0.43, 0.15, 1)
    const n = tier === 'software' ? 4 : 6
    for (let k = 0; k < n; k++) {
      const a = TAU * grass(),
        dx = Math.sin(a),
        dz = Math.cos(a)
      const s = 0.16 * grass(),
        w = (0.013 + grass() * 0.021) * clamp(h * 5)
      const b = v(x + dx * s, y - 0.058, z + dz * s)
      const c = tint(garden, 0.64 + 0.47 * grass()),
        shade = tint(c, 0.31)
      const normal = v(0.31 * dx, 1, 0.31 * dz).normalize()
      const a0 = g.vertex(at(b, -w * dz, 0, w * dx), normal, -1, 0, shade)
      g.vertex(at(b, w * dz, 0, -w * dx), normal, -1, 0, shade)
      g.vertex(
        at(b, dx * h * 0.36, h * (0.62 + grass() * 0.57), dz * h * 0.36),
        normal,
        -1,
        0,
        c,
        0,
        0,
        0,
        0.17 * h,
      )
      g.idx.push(a0, a0 + 1, a0 + 2)
    }
  }
  for (let k = Math.floor(-(z0 + size) / 8); k <= Math.floor(-z0 / 8); k++) {
    for (const p of shoals.get(k) ?? []) {
      if (
        mobileStone(p) ||
        p.x < x0 ||
        p.x >= x0 + size ||
        p.z < z0 ||
        p.z >= z0 + size ||
        (light && p.rx < 0.173)
      )
        continue
      const high = !light && p.rx > 0.4
      const c = tint(rgb(0xa59f92), 0.75 + 0.31 * (p.seed % 1))
      s.rock(p, p.rx, p.h, p.rz, p.seed, c, high ? 11 : light ? 5 : 6, high ? 7 : light ? 3 : 4)
    }
  }
  for (const p of fieldstones(cx, cz, !light)) {
    if (mobileStone(p)) continue
    s.rock(p, p.rx, p.h, p.rz, p.seed, tint(rgb(0xaaa59a), p.shade), p.rx > 0.26 ? 7 : 5, p.rx > 0.26 ? 4 : 3)
  }
}

// One continuous range per material belongs to the grove tree in this
// 16 m strip. Keep the dry shading and move a soft colour boundary up the
// original vertices. No crown, trunk or collision shape is swapped out.
function colourRise(geometry: T.BufferGeometry, start: number, end: number, gain: RGB) {
  const color = geometry.getAttribute('color') as T.BufferAttribute
  const position = geometry.getAttribute('position')
  const dry = color.array.slice(start * 3, end * 3)
  let min = Infinity,
    max = -Infinity,
    previous = 0
  for (let i = start; i < end; i++) {
    min = Math.min(min, position.getY(i))
    max = Math.max(max, position.getY(i))
  }
  const span = Math.max(0.01, max - min)
  return (progress: number) => {
    if (previous === progress) return
    previous = progress
    for (let i = start; i < end; i++) {
      const height = (position.getY(i) - min) / span
      const blend = smooth(0, 0.27, progress * 1.27 - height)
      for (let c = 0; c < 3; c++)
        color.array[3 * i + c] = dry[3 * (i - start) + c] * (1 + (gain[c] - 1) * blend)
    }
    // A culled patch may go many frames without an upload.
    color.clearUpdateRanges()
    color.addUpdateRange(start * 3, dry.length)
    color.needsUpdate = true
  }
}

interface Patch {
  group: T.Group
  detail: number
  revive?: (hydration: ArrayLike<number>) => void
}
function clean(g: T.Group) {
  g.removeFromParent()
  for (const child of g.children) (child as T.Mesh).geometry.dispose()
}
export class Woodland {
  readonly group = new T.Group()
  private forest = new Map<number, Patch>()
  private meadow = new Map<number, Patch>()
  constructor(
    private w: Basin,
    private materials: Mats,
  ) {}
  // Reuse the existing strips when crossing a cell. A new near strip is
  // generated only as its eye distance changes class, or on a long detour.
  private plantSection(index: number, center: XZ, depth: number, tier: Tier) {
    const wood = new Batch(),
      leaf = new Batch(),
      far = new Batch(),
      group = new T.Group()
    const q = QUALITY[tier],
      compact = tier === 'software'
    const patch: Patch = { group, detail: depth }
    let tree: { id: number; stem: number; stemEnd: number; leaf: number; leafEnd: number } | undefined
    group.userData.x = center.x
    // Displaceable driftwood now lives in the nearby physics batch.
    for (const t of this.w.woods.get(Math.floor(index / 2)) ?? []) {
      if (Math.floor(-t.z / 16) !== index) continue
      const dx = Math.abs(t.x - center.x)
      if (dx > q.range + 26) continue
      const anchor = t.species === 'grove' || t.species === 'redwood'
      const reduced = tier === 'light' || compact
      const eligible =
        (depth > 1 && dx < q.near + (compact ? 6 : 9)) ||
        (!!t.riverside && dx < 33 && Math.abs(center.z - t.z) < 38)
      const high = depth === 3 && dx < (tier === 'fine' ? 21 : reduced ? 9 : 16)
      if (anchor) {
        const stem = wood.count,
          first = leaf.count
        nearTree(t, wood, leaf, q.branches)
        if (t.species === 'grove') {
          const id = grove.findIndex((p) => p.x === t.x && p.z === t.z)
          if (id >= 0) tree = { id, stem, stemEnd: wood.count, leaf: first, leafEnd: leaf.count }
        }
      } else if (t.species === 'shrub') {
        if (eligible && (!reduced || t.seed % 2 === 0)) bush(t, wood, leaf)
      } else if (!compact && high) nearTree(t, wood, leaf, q.branches)
      else if (eligible) middleTree(t, wood, leaf, reduced)
      else skyline(t, far)
    }
    const stems = wood.count ? wood.mesh(this.materials.stem) : null
    const crown = leaf.count ? leaf.mesh(this.materials.canopy) : null
    // Keep one draw per strip. Leave the index order of quest trees intact
    // for their independent colour rise and identity checks.
    for (const mesh of [stems, crown])
      if (mesh) {
        if (!tree && (compact || tier === 'light') && mesh.geometry.index!.count > 600)
          sectionBands(mesh, (_, x) => Math.floor(x / 5), 1.25)
        group.add(mesh)
      }
    if (tree && stems && crown) {
      const { id, stem, stemEnd, leaf, leafEnd } = tree
      const fresh = freshLeaves[id]
      const trunk = colourRise(stems.geometry, stem, stemEnd, [0.72, 0.86, 0.87])
      const leaves = colourRise(crown.geometry, leaf, leafEnd, [
        fresh[0] / dryLeaf[0],
        fresh[1] / dryLeaf[1],
        fresh[2] / dryLeaf[2],
      ])
      patch.revive = (hydration) => {
        const amount = hydration[id] ?? 0
        trunk(clamp(amount / 0.76))
        leaves(clamp((amount - 0.09) / 0.91))
      }
    }
    if (far.count) {
      const distant = far.mesh(this.materials.leaf)
      let radius = 1
      for (let i = 2; i < far.aux.length; i += 4) radius = Math.max(radius, Math.abs(far.aux[i]))
      distant.userData.crownWidth = radius + 1.25
      if (distant.geometry.boundingSphere) distant.geometry.boundingSphere.radius += radius + 0.25
      distant.layers.disable(1)
      if (compact || tier === 'light') sectionBands(distant, (_, x) => Math.floor(x / 12), radius + 1.25)
      distant.renderOrder = 2
      group.add(distant)
    }
    this.forest.set(index, patch)
    this.group.add(group)
  }
  private previousTier?: Tier
  update(point: XZ, tier: Tier, hydration?: ArrayLike<number>) {
    const q = QUALITY[tier]
    if (this.previousTier !== tier) {
      this.previousTier = tier
      this.clear()
    }
    const index = Math.floor(-point.z / 16),
      span = Math.ceil((q.range + 10) / 16)
    for (let i = index - span; i <= index + span; i++) {
      const old = this.forest.get(i)
      const d = Math.abs(i * 16 + 8 + point.z)
      const inner = d < q.near + 8 + ((old?.detail ?? 0) >= 2 ? 3 : 0)
      const full = tier === 'fine' ? 24 : tier === 'balanced' ? 19 : tier === 'light' ? 12 : -1
      const detail = d < full + (old?.detail === 3 ? 3.2 : 0) ? 3 : inner ? 2 : 1
      if (
        old?.detail === detail &&
        Math.abs(old.group.userData.x - point.x) < (detail === 3 ? 6.8 : inner ? 8 : 27)
      )
        continue
      if (old) clean(old.group)
      this.plantSection(i, point, detail, tier)
    }
    for (const [id, patch] of this.forest) {
      if (Math.abs(id - index) > span) {
        clean(patch.group)
        this.forest.delete(id)
      } else if (hydration) patch.revive?.(hydration)
    }
    const x = Math.floor(point.x / 12),
      z = Math.floor(point.z / 12),
      wide = Math.ceil(q.plants / 12)
    const inRange = new Set<number>()
    for (let i = x - wide; i <= x + wide; i++)
      for (let j = z - wide; j <= z + wide; j++) {
        const key = i + j * 1024
        if (Math.hypot(i * 12 + 6 - point.x, j * 12 + 6 - point.z) > q.plants + 7) continue
        inRange.add(key)
        if (this.meadow.has(key)) continue
        const leaf = new Batch(),
          stone = new Batch(),
          g = new T.Group()
        shrubsAndStones(leaf, stone, i, j, tier)
        if (leaf.count) {
          const herbs = leaf.mesh(this.materials.canopy)
          herbs.layers.disable(1)
          herbs.layers.disable(2)
          g.add(herbs)
        }
        if (stone.count) {
          const rocks = stone.mesh(this.materials.stone)
          if (tier === 'software') rocks.layers.disable(2)
          g.add(rocks)
        }
        this.meadow.set(key, { group: g, detail: 1 })
        this.group.add(g)
      }
    for (const [id, { group }] of this.meadow)
      if (!inRange.has(id)) {
        clean(group)
        this.meadow.delete(id)
      }
  }
  clear() {
    for (let store of [this.forest, this.meadow]) {
      for (let { group } of store.values()) clean(group)
      store.clear()
    }
  }
}
