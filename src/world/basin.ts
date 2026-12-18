import { bell, clamp, noise, smooth, mix, random, type XZ } from '../game/math'

export const REGION = {
  id: 'rain-creek',
  min: -55,
  max: 604,
  halfWidth: 83,
  start: 0,
  log: 63,
  dam: 161,
  grove: 532,
  farm: 116,
  seed: 0x1ec33,
  water: 0,
} as const
export function middle(s: number) {
  return (
    12 * Math.sin(s / 31 - 0.45) +
    12 * Math.sin(s / 79 - 0.9) +
    4.8 * Math.cos(s / 14 + 0.2) +
    1.1 * Math.sin(s / 5.8)
  )
}
export function width(s: number) {
  const narrow = smooth(13, 2, Math.abs(s - REGION.dam))
  return (
    (3.25 +
      0.53 * Math.sin(s * 0.142) +
      0.45 * Math.cos(s * 0.237) +
      5.5 * bell(s, 13, 20) +
      2.2 * bell(s, 122, 15) +
      2.1 * bell(s, 142, 12) +
      2.1 * bell(s, 452, 10) +
      4.6 * bell(s, 526, 20)) *
      (1 - narrow) +
    1.72 * narrow
  )
}
export function pathOffset(s: number) {
  const bluff = bell(s, 1, 9) * 2.1
  const wander = (1.3 + Math.sin(s * 0.119)) * (1 + 0.65 * Math.sin(s / 10))
  return 2.5 + wander + bluff + 6 * bell(s, 128, 19) + 5 * bell(s, 381, 19)
}
export function pathX(s: number) {
  return middle(s) + width(s) + pathOffset(s)
}
export const onPath = (s: number, offset = 0): XZ => ({ x: pathX(s) + offset, z: -s })
export const onBank = (s: number, offset = 0, side = 1): XZ => ({
  x: middle(s) + side * (width(s) + offset),
  z: -s,
})
export const atCreek = (s: number, offset = 0): XZ => ({ x: middle(s) + offset, z: -s })
export function inBounds(x: number, z: number) {
  return -z >= REGION.min && -z <= REGION.max && Math.abs(x - middle(-z)) <= REGION.halfWidth
}
export const FARM = onBank(REGION.farm, 25, -1)
export const START = onPath(0)
export const POCKET = onPath(REGION.grove - 4, -0.78)
export const REDWOOD = { x: POCKET.x + 0.28, z: POCKET.z - 5.82 }
export const LOG = onPath(REGION.log)
export const windfallSpan = {
  a: { x: LOG.x - 4.6, z: LOG.z - 0.58 },
  b: { x: LOG.x + 5.3, z: LOG.z + 0.68 },
}
export function windfallTrack(x: number, z: number) {
  const { a, b } = windfallSpan,
    u = x - a.x
  const d = Math.abs(z - a.z - (u * (b.z - a.z)) / (b.x - a.x))
  return (1 - smooth(0.57, 2.26, d)) * smooth(-0.93, -0.01, u) * smooth(17.68, 16.26, u)
}
export const GROVE = onPath(REGION.grove)
export const GATE = atCreek(REGION.dam - 1.5, 0.4)
export const trailDistance = (x: number, z: number) => Math.abs(x - pathX(-z))
export const bankDistance = (x: number, z: number) => Math.abs(x - middle(-z)) - width(-z)
export function season(s: number) {
  return smooth(45, 125, s) * smooth(295, 199, s)
}

/** Continuous collision surface. The mesh samples the same function. */
export function riverbed(x: number, z: number): number {
  let s = -z,
    diff = x - middle(s),
    ax = Math.abs(diff),
    d = ax - width(s)
  const eddies = 0.52 * (noise(x * 0.59, z * 0.59) - 0.5) + 0.34 * Math.sin(0.87 * x - 0.35 * z)
  const shore = d + eddies
  const bed = -0.54 + 0.14 * Math.sin(s * 0.3 + diff) * Math.cos(x * 1.4)
  const bank = 0.65 * smooth(-2.15, 1.22, shore)
  const wash = 0.33 * smooth(0.1, 3.5, d)
  const sunken = 0.14 * bell(d - pathOffset(s), 0, 1.1) * (diff > 0 ? 1 : 0)
  const ridges = (0.56 + noise(0.04 * x, 0.034 * z) * 2.4) * smooth(0.68, 9, d)
  const bluff = bell(s, 0, 12) * smooth(-0.3, 7, d) * 1.55
  const rolling = (3.2 * noise(x / 17, z / 24) + 5.0 * noise(x / 29, z / 30)) * smooth(6, 32, d)
  const border = Math.max(s - 560, -s - 12, ax - 47)
  const hills = (11 + 32 * noise(x / 30, z / 36)) * smooth(0, 66, border)
  const pebbles = (noise(x * 1.25, z * 1.25) - 0.5) * 0.075
  let value =
    bed * (1 - smooth(-2, 0, d)) + bank + wash - 0.42 + ridges + rolling + bluff + hills + pebbles - sunken
  value += 0.33 * (noise(x * 0.21, z * 0.21) - 0.5) * smooth(-0.2, 2, d)
  // An old timber slip forms a straight grade under the entire swept log.
  if (Math.abs(s - REGION.log) < 5)
    value = mix(value, 0.143 + (x - windfallSpan.a.x) * 0.149, windfallTrack(x, z))
  const road = Math.abs(s - REGION.dam)
  const embank = smooth(8, 2, road) * smooth(3, 5, ax)
  value = Math.max(value, embank * 2.35 - 1.1 * (1 - embank))
  // Water scours a continuous trough beneath the existing arch. Shared by
  // the rendered terrain, the character controller and the local heightfield.
  if (road < 3.68) {
    const edge = Math.abs(x - middle(REGION.dam))
    const scour = smooth(3.68, 2.34, road) * smooth(1.88, 1.03, edge)
    value = mix(value, Math.min(value, -1.08 + 0.075 * edge * edge), scour)
  }
  const flat = 1 - smooth(6, 12, Math.hypot(x - FARM.x, z - FARM.z))
  const pocket = 1 - smooth(1.56, 3.92, Math.hypot(x - POCKET.x, z - POCKET.z))
  return (value * (1 - flat) + flat * 5.6) * (1 - pocket) + (1.13 + 0.021 * (x - POCKET.x)) * pocket
}

// Shallow crossing stones are shared by the visible meshes, gait contacts
// and collision simulation. Keep the mud bed underneath the actual rocks.
export const crossings = [112, 318, 457].map((s, i) => {
  const r = random(883 - i),
    w = width(s) + 1
  return {
    s,
    stones: Array.from({ length: 12 }, (_, j) => {
      const p = atCreek(s + Math.cos(j * 0.51) * 0.48, mix(-w, w, j / 11))
      const y = Math.max(-0.218, riverbed(p.x, p.z) - 0.16)
      return {
        ...p,
        y,
        rx: Math.max(0.61, (0.58 * w) / 5.5),
        h: 0.326 + 0.074 * r(),
        rz: 0.59 + 0.22 * r(),
        seed: r() * 16,
      }
    }),
  }
})
// Scoured groups of stones share one data set between the footing queries,
// visible bank and the eddy map. Their layout never changes progression.
export type ShoalStone = (typeof crossings)[number]['stones'][number]
export const shoals = new Map<number, ShoalStone[]>()
const scatter = random(794188)
function scatterStones(s0: number, offset: number, radius: number, count: number) {
  for (let i = 0; i < count; i++) {
    const a = i * 2.399 + scatter() * 0.82,
      delta = i === 0 ? 0 : Math.sqrt(i / count) * radius * (1.8 + 1.4 * scatter())
    const m = atCreek(s0, offset)
    const x = m.x + delta * Math.cos(a),
      z = m.z + delta * Math.sin(a)
    if (trailDistance(x, z) < 1.56 || windfallTrack(x, z) > 0.09 || Math.abs(-z - REGION.dam) < 4.3) continue
    const base = riverbed(x, z)
    const rx = radius * (i === 0 ? 1 : 0.085 + 0.54 * scatter() ** 2),
      rz = rx * (0.47 + scatter() * 0.67)
    const y = base - rx * 0.163
    const h = rx * (0.57 + 0.48 * scatter()) + 0.026
    const p = { x, y, z, rx, rz, h, seed: scatter() * 32 }
    const key = Math.floor(-z / 8)
    if (!shoals.has(key)) shoals.set(key, [])
    shoals.get(key)!.push(p)
  }
}
for (let s = -58; s < 640; s += 1.8 + 5 * scatter()) {
  if (Math.abs(s - 162) < 7 || Math.abs(s - 63) < 5) continue
  const sign = scatter() > 0.5 ? 1 : -1
  scatterStones(
    s,
    sign * (width(s) + scatter() * 2.46 - 1.8),
    0.21 + 0.76 * scatter() ** 1.7,
    5 + Math.floor(scatter() * 7),
  )
}
for (const [s, u, radius] of [
  [2, 6, 0.86],
  [6, 8.08, 1.13],
  [11, 7.46, 0.78],
  [13, 6.09, 1.03],
  [18, 7.16, 0.93],
  [20, 7.63, 0.63],
  [23, 6.68, 1.24],
  [24.7, 6.48, 1.03],
  [27, 5.23, 0.57],
  [29, 4.61, 0.96],
  [31, 3.31, 0.91],
  [32.5, 2.6, 0.68],
  [19, -7.52, 1.11],
  [21, -6.81, 0.85],
  [25, -6.63, 0.86],
  [28, -5.5, 0.83],
  [34, -3.4, 0.81],
  [38, -2.1, 0.72],
  [41, 1.32, 0.81],
  [88, 2.95, 0.79],
  [122, 3.1, 0.98],
  [136, -2.72, 0.91],
  [141, -1.91, 1.07],
]) {
  scatterStones(s, u, radius, 13)
}
// Bars of glacial till break the broad pool into a short riffle where
// the channel narrows. Exposed rocks, current and contacts share centres.
const till = random(831267)
for (const [s, u, w, n] of [
  [4.5, 6, 0.57, 5],
  [11.75, 3.79, 0.52, 4],
  [14.6, -0.72, 0.29, 3],
  [17.6, -4.71, 0.64, 5],
  [19, 4.91, 0.34, 4],
  [20.4, 3.42, 0.45, 3],
  [22.92, -5.51, 0.48, 8],
  [23.8, -2.89, 0.69, 4],
  [24.5, 2.52, 0.51, 6],
  [24.99, 5.24, 0.39, 4],
  [26.25, 1.17, 0.35, 6],
  [26.39, 3.7, 0.38, 3],
  [26.87, -3.23, 0.81, 8],
  [27.46, -0.52, 0.51, 5],
  [28.25, 2.26, 0.59, 7],
  [29.69, -1.63, 0.32, 6],
  [29.72, -3.41, 0.58, 4],
  [30.77, 0.68, 0.38, 4],
  [32.1, 1.8, 0.57, 4],
  [32.13, -2.62, 0.54, 4],
  [33.6, -0.94, 0.64, 4],
  [35.7, -2, 0.52, 8],
  [36.36, 1.35, 0.43, 7],
  [37.1, -0.14, 0.29, 3],
  [38.19, -1.86, 0.64, 4],
  [42.1, 1.91, 0.35, 5],
  [46.4, -1.26, 0.46, 4],
  [88.5, -1.55, 0.53, 6],
  [107.55, -1.8, 0.44, 6],
  [121, -2.6, 0.43, 6],
  [135.52, 2.64, 0.51, 7],
  [150.1, -1.33, 0.51, 3],
  [154.2, 1.86, 0.37, 4],
  [256.1, 2.12, 0.43, 5],
  [467.4, 2.58, 0.53, 8],
]) {
  for (let i = 0; i < n; i++) {
    const a = 2.39996 * i + 0.83 * till(),
      d = i ? w * (1.1 + 1.53 * till()) : 0
    const p = atCreek(s + Math.sin(a) * d, u + Math.cos(a) * d)
    const rx = w * (i ? 0.21 + 0.48 * till() : 1),
      rz = rx * (0.57 + 0.72 * till())
    const exposed = rx * (0.11 + till() * 0.57) - 0.021
    const h = rx * (0.66 + 0.52 * till()) + 0.048
    const key = Math.floor(-p.z / 8)
    if (!shoals.has(key)) shoals.set(key, [])
    shoals
      .get(key)!
      .push({ ...p, rx, rz, y: Math.max(exposed - h, riverbed(p.x, p.z) - rx * 0.23), h, seed: till() * 61 })
  }
}
export const driftwood = [
  { a: { x: -14.29, z: -23.32 }, b: { x: -8.11, z: -27.3 }, r: 0.221 },
  { a: { x: -13.9, z: -29.3 }, b: { x: -9.37, z: -30.26 }, r: 0.158 },
  { a: { x: 2.42, z: -32.3 }, b: { x: -0.53, z: -34.78 }, r: 0.137 },
  { a: { x: -15.12, z: -15.9 }, b: { x: -14.12, z: -9.3 }, r: 0.25 },
].map(({ a, b, r }) => ({
  a: { ...a, y: Math.max(0.014, riverbed(a.x, a.z) + r * 0.33) },
  b: { ...b, y: Math.max(-0.036, riverbed(b.x, b.z) + r * 0.42) },
  r,
}))
export function floor(x: number, z: number) {
  return raisedSurface(x, z, riverbed(x, z))
}

// A rendered ribbon and the continuous collision bed differ by a few cm.
// Both need the very same stone caps, shoals and lodged timber above them.
export function raisedSurface(x: number, z: number, h: number, absent?: (source: XZ) => boolean) {
  for (const group of crossings) {
    if (Math.abs(z + group.s) > 1.87) continue
    for (const p of group.stones) {
      const u = (x - p.x) / p.rx,
        w = (z - p.z) / p.rz,
        d = u * u + w * w
      if (d > 2.56) continue
      const top = p.y + p.h * (0.966 - 0.26 * clamp(d))
      h = Math.max(h, mix(top, h, smooth(0.47, 2.56, d)))
    }
  }
  const index = Math.floor(-z / 8)
  for (let k = index - 1; k <= index + 1; k++)
    for (const p of shoals.get(k) ?? []) {
      if (p.rx < 0.225 || Math.abs(p.x - x) > p.rx * 1.23 || Math.abs(p.z - z) > p.rz * 1.23) continue
      if (absent?.(p)) continue
      const d = ((p.x - x) / p.rx) ** 2 + ((p.z - z) / p.rz) ** 2
      if (d < 1.42)
        h = Math.max(h, mix(p.y + p.h * Math.sqrt(Math.max(0.07, 1 - 0.83 * d)), h, smooth(0.76, 1.42, d)))
    }
  if (z < -8 && z > -36)
    for (const { a, b, r } of driftwood) {
      if (absent?.(a)) continue
      const dx = b.x - a.x,
        dz = b.z - a.z
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz))
      const d = (x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2
      if (d < (r + 0.36) ** 2)
        h = Math.max(
          h,
          mix(mix(a.y, b.y, t) + r * (1.15 - 0.37 * t), h, smooth(r * r * 0.24, (r + 0.36) ** 2, d)),
        )
    }
  return h
}

export const groundPoint = (p: XZ, height = 0) => ({ ...p, y: floor(p.x, p.z) + height })
export const corridor = (s: number) => ({
  left: middle(s) - REGION.halfWidth,
  right: middle(s) + REGION.halfWidth,
})
export function sampleTrail(s: number) {
  const x = pathX(s),
    y = floor(x, -s)
  return { x, z: -s, y, yaw: Math.atan((pathX(s + 3) - x) / 3) }
}
export function clampToBasin(pos: XZ) {
  pos.z = clamp(pos.z, -REGION.max, -REGION.min)
  const { left, right } = corridor(-pos.z)
  pos.x = clamp(pos.x, left, right)
}
