import * as T from 'three'
import { Batch, at, v, rgb, tint, up } from '../engine/geometry'
import { sectionBands } from '../engine/patches'
import type { Mats } from '../engine/material'
import { noise, random, TAU } from '../game/math'
import { middle, width, riverbed as floor, pathOffset } from './basin'
import { QUALITY, type Tier } from '../engine/lighting'

export function surfaceNormal(x: number, z: number, w = 0.31) {
  return v(floor(x - w, z) - floor(x + w, z), 2 * w, floor(x, z - w) - floor(x, z + w)).normalize()
}

// Ribbons follow both banks. Denser samples along the playable edge leave
// enough room in the budget for an uninterrupted ground plane at the skyline.
function row(s: number, lean: boolean) {
  const w = width(s)
  const offsets = [0, w * 0.33, w * 0.62, w * 0.79, w * 0.9]
  if (lean) {
    for (let i = 0; i < 15; i++) offsets.push(w + i * 0.86)
    for (let i = 0; i < 7; i++) offsets.push(w + 13 + i * 3.84)
    for (let i = 0; i < 7; i++) offsets.push(w + 40 + i * 8)
    for (let i = 0; i < 5; i++) offsets.push(w + 98 + i * 24)
    return [
      ...offsets
        .slice(1)
        .reverse()
        .map((q) => -q),
      ...offsets,
    ]
  }
  for (let i = 0; i < 28; i++) offsets.push(w + i * 0.52)
  for (let i = 0; i < 18; i++) offsets.push(w + 15 + i * 1.52)
  for (let i = 0; i < 15; i++) offsets.push(w + 44 + i * 4.4)
  for (let i = 0; i < 10; i++) offsets.push(w + 112 + i * 13)
  return [
    ...offsets
      .slice(1)
      .reverse()
      .map((q) => -q),
    ...offsets,
  ]
}
// The low six bits of a cached key hold the row count (maximum 49).
const indicesPerStrip = 64
function* section(start: number, len: number, mat: T.Material, steps: number, lean: boolean) {
  const g = new Batch()

  for (let j = 0; j <= steps; j++) {
    const s = start + (len * j) / steps,
      z = -s,
      cx = middle(s),
      w = width(s),
      path = w + pathOffset(s)
    const xs = row(s, lean)
    for (let k = 0; k < xs.length; k++) {
      const off = xs[k],
        x = cx + off,
        y = floor(x, z),
        bank = Math.abs(off) - w
      const n = surfaceNormal(x, z)
      const damp = noise(x * 0.04, z * 0.04)
      const t = 0.81 + 0.35 * noise(x * 0.12, z * 0.12)
      const i = g.vertex(v(x, y, z), n, x, z, [t, t, t], off - path, bank, damp)
      if (j && k) g.quad(i - xs.length - 1, i - xs.length, i, i - 1)
    }
    yield
  }
  const mesh = g.mesh(mat)
  mesh.userData.lean = lean
  mesh.userData.steps = steps
  mesh.layers.disable(1)
  const columns = g.count / (steps + 1)
  return sectionBands(mesh, (i) => Math.floor((i % columns) / 5))
}

export class Land {
  readonly group = new T.Group()
  readonly patches = new Map<number, T.Mesh>()
  private span = 32
  constructor(private mats: Mats) {
    this.group.add(hills(mats), city(mats))
  }
  // Interpolate the *rendered* mesh. Each ribbon is a pair of oblique
  // rows and its diagonal runs from the upper right to the lower left.
  // In the coarsest preset this matters even for a paw a few cm wide.
  sample = (x: number, z: number): number => {
    const patch = Math.floor(-z / this.span)
    const mesh = this.patches.get(patch)
    if (!mesh) return floor(x, z)
    const steps = mesh.userData.steps as number
    const p = mesh.geometry.getAttribute('position')
    const stride = p.count / (steps + 1)
    const row = (-z / this.span - patch) * steps
    const at = Math.min(steps - 1, Math.floor(row)),
      t = row - at,
      u = 1 - t
    let lo = at * stride,
      hi = lo + stride - 1
    while (hi - lo > 1) {
      const i = (hi + lo) >> 1
      if (p.getX(i) * u + p.getX(i + stride) * t < x) lo = i
      else hi = i
    }
    const i = lo + stride,
      j = hi + stride
    const cut = p.getX(hi) * u + p.getX(i) * t
    const h = p.getY(hi) * u + p.getY(i) * t
    const slope =
      x < cut
        ? (p.getY(hi) - p.getY(lo)) / (p.getX(hi) - p.getX(lo))
        : (p.getY(j) - p.getY(i)) / (p.getX(j) - p.getX(i))
    return h + (x - cut) * slope
  }
  // A streamed ribbon has three resolutions. The near and far edges
  // change together every 32 metres. Prepare only the missing rows for the
  // next boundary. Keep both immediate neighbours for a quick reversal.
  private reserve = new Map<number, T.Mesh | ReturnType<typeof section>>()
  private tier?: Tier
  private center?: number
  private prepared?: number

  private density(d: number, tier: Tier) {
    if (tier === 'software' || tier === 'light') return d <= 1 ? (tier === 'light' ? 32 : 23) : d <= 2 ? 8 : 4
    return d <= 1 ? 49 : d <= 3 ? 16 : 6
  }

  private take(i: number, n: number, lean: boolean, slices = Infinity) {
    const id = i * indicesPerStrip + n
    const job = this.reserve.get(id) ?? section(i * this.span, this.span, this.mats.earth, n, lean)
    if (job instanceof T.Mesh) {
      this.reserve.delete(id)
      return job
    }
    while (slices-- > 0) {
      const row = job.next()
      if (row.done) {
        this.reserve.delete(id)
        return row.value
      }
    }
    this.reserve.set(id, job)
    return undefined
  }

  update(z: number, tier: Tier) {
    const s = -z,
      center = Math.floor(s / this.span)
    const outer = Math.ceil(QUALITY[tier].range / this.span) + 1
    const lean = tier === 'software' || tier === 'light'
    const reset = this.tier !== tier
    if (reset || this.center !== center) {
      if (reset) this.reserve.clear()
      // Cuts, a change of preset or an unusually long step can need a
      // cold mesh. Never leave a hole or give paws a half-built triangle.
      for (let i = center - outer; i <= center + outer; i++) {
        const n = this.density(Math.abs(i - center), tier)
        const previous = this.patches.get(i)
        if (previous?.userData.steps === n && previous?.userData.lean === lean) continue
        if (previous) {
          this.group.remove(previous)
          previous.geometry.dispose()
          // Detach GPU resources now. The reserve holds CPU arrays only.
          if (!reset) this.reserve.set(i * indicesPerStrip + previous.userData.steps, previous)
        }
        const patch = this.take(i, n, lean)!
        this.patches.set(i, patch)
        this.group.add(patch)
      }
      for (const [i, patch] of this.patches) {
        if (Math.abs(i - center) <= outer + 1) continue
        this.group.remove(patch)
        patch.geometry.dispose()
        this.patches.delete(i)
      }
      for (const id of this.reserve.keys()) {
        const i = Math.floor(id / indicesPerStrip),
          n = id - i * indicesPerStrip
        const d = Math.abs(i - center)
        if (d > outer + 1 || (this.density(d + 1, tier) !== n && this.density(Math.abs(d - 1), tier) !== n))
          this.reserve.delete(id)
      }
      this.tier = tier
      this.center = center
      this.prepared = undefined
      return
    }
    const next = center + (s < (center + 0.5) * this.span ? -1 : 1)
    if (next === this.prepared) return
    // Three rows per draw cover a sprint at 12 fps on Low. Keep this
    // work out of fixed simulation ticks and out of shadow/reflection passes.
    let remaining = lean ? 3 : 5
    for (let i = next - outer; i <= next + outer; i++) {
      const n = this.density(Math.abs(i - next), tier),
        id = i * indicesPerStrip + n
      if (this.patches.get(i)?.userData.steps === n || this.reserve.get(id) instanceof T.Mesh) continue
      while (remaining-- > 0) {
        const mesh = this.take(i, n, lean, 1)
        if (mesh) {
          this.reserve.set(id, mesh)
          break
        }
      }
      if (remaining <= 0) return
    }
    this.prepared = next
  }
}

function hills(m: Mats) {
  const b = new Batch(),
    c = v(0, 0, -245)
  for (let ring = 0; ring < 3; ring++) {
    const r = 536 + ring * 71,
      n = 138
    let colors = [0x394d53, 0x4f6770, 0x708187]
    const start = b.count
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU
      const cos = Math.cos(a),
        sin = Math.sin(a)
      const x = cos * r,
        z = sin * r
      const lift = 0.36 + 0.43 * noise(12 * cos, 12 * sin) + 0.23 * noise(29 * cos, 29 * sin)
      const h = ((32 + ring * 36) * lift + 12 * noise(80 * cos, 80 * sin)) * (1 + 0.5 * cos)
      for (let j = 0; j <= 4; j++) {
        const s = 1 - j / 4,
          offset = (j === 4 ? 0 : noise(x * 0.33 + j, z * 0.33 + j) * 16) + j * 21
        const col = tint(rgb(colors[ring]), 0.71 + 0.34 * noise(0.03 * x + j * 0.21, 0.035 * z))
        b.vertex(at(c, x - offset * cos, h * s - 12 * j, z - offset * sin), up, 0, 0, col)
        const p = start + i * 5 + j
        if (i && j) b.quad(p - 6, p - 5, p, p - 1)
      }
    }
  }
  const g = b.mesh(m.far)
  g.layers.disable(1)
  // Order the three rings together by horizon azimuth.
  return sectionBands(g, (i) => Math.floor((i % (139 * 5)) / 20))
}

function city(m: Mats) {
  const b = new Batch(),
    rng = random(847)
  // Silhouette of a deserted manufacturing city, across the west ridge.
  for (let i = 0; i < 54; i++) {
    const x = -124 - 127 * rng(),
      z = -244 - 85 * rng() + 0.21 * (x + 176)
    const w = 4 + rng() * 9,
      d = 6 + rng() * 8
    const h = 24 + 22 * rng() + 29 * Math.exp(-Math.pow((x + 152) / 24, 2))
    const c = tint(rgb(0x425563), 0.68 + rng() * 0.41)
    b.box(v(x, (h - 5) * 0.5, z), w, h + 5, d, c)
    if (i % 3 === 0) {
      b.box(v(x, h + 0.8, z), w * 0.7, 1.6, d * 0.63, tint(c, 0.93))
      b.box(v(x + 0.1 * w, h + 3.2, z), 0.22, 5.6, 0.22, c)
    }
    if (i % 4 === 0) {
      for (let j = 1; j <= 4; j++) {
        b.box(
          v(x - w * 0.5 + j * w * 0.2, h * 0.5, z + d * 0.5 + 0.035),
          w * 0.065,
          h - 3,
          0.08,
          tint(c, 1.4),
        )
      }
    }
    if (i % 8 === 0) {
      b.box(v(x, h + 1, z), 1.2, 5, 1.2, c)
      b.box(v(x, h + 4, z), 0.25, 4, 0.25, c)
    }
  }
  // A distant pair of radio spires and stepped cooling stacks rise above
  // the orchard. Their foundations remain outside the entire playable strip.
  for (let i = 0; i < 11; i++) {
    const x = -121 - 6.47 * i,
      z = -338 - 21 * Math.sin(i * 0.74)
    const h = 52 + 13 * Math.cos(i * 2.24) + 12 * (i % 3 === 0 ? 1 : 0)
    const tint = i % 2 ? rgb(0x45505c) : rgb(0x566970)
    b.box(v(x, h * 0.5, z), 7.6, h, 11.6, tint)
    b.box(v(x, h + 1.25, z), 5.45, 2.5, 8.74, tint)
    if (i === 3 || i === 6) {
      b.box(v(x, h + 5.26, z), 3.22, 7.6, 4.7, tint)
      b.box(v(x, h + 12.5, z), 0.62, 8.6, 0.79, tint)
    }
    for (let j = 0; j < 4; j++) b.box(v(x, h - 2 - 2.56 * j, z + 5.66), 7.9, 0.43, 0.93, rgb(0x8a9897))
  }
  const g = b.mesh(m.city)
  g.layers.disable(1)
  return sectionBands(g, (_, x) => Math.floor(x / 12))
}
