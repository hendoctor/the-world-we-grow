import * as T from 'three'
import { rgb, tint, v } from '../engine/geometry'
import type { Mats } from '../engine/material'
import { clamp, distance, mix, smooth, type XZ } from '../game/math'

type Ground = (x: number, z: number) => number
const FILL = 1.35,
  GREEN = 2.35
const bark = rgb(0x876047),
  bed = rgb(0x76563b),
  pool = rgb(0x476e66),
  sky = rgb(0xb8dacb)
const profile = [-1, -0.52, 0, 0.52, 1]
const width = profile.length
const dry = profile.map((x) => tint(bed, 0.83 + 0.19 * (1 - Math.abs(x))))
// At most 300 subdivisions plus one extra row per saved corner (60).
const capacity = 360
const arch = profile.map((_, j) => {
  const angle = (j / (width - 1) - 0.5) * Math.PI
  return { dx: Math.sin(angle), dy: Math.cos(angle) }
})

// Allocate the two main-pass meshes once per active run. Indices stay
// fixed while Cedar draws or folds back. Only upload the used rows.
function strip(group: T.Group, material: T.Material, lanes: number) {
  const stride = lanes * width,
    size = stride * capacity
  const g = new T.BufferGeometry()
  const attr = (name: string, n: number) => {
    const a = new T.BufferAttribute(new Float32Array(size * n), n)
    g.setAttribute(name, a)
    return a
  }
  const pos = attr('position', 3),
    normal = attr('normal', 3),
    uv = attr('uv', 2),
    color = attr('color', 3)
  attr('aux', 4)
  const indices = new Uint16Array((capacity - 1) * lanes * (width - 1) * 6)
  let t = 0
  for (let k = 0; k < size; k++) {
    if (lanes === 1) normal.setXYZ(k, 0, 1, 0)
    else color.setXYZ(k, ...bark)
    if (k < stride || k % width === 0) continue
    indices[t++] = k - stride - 1
    indices[t++] = k - stride
    indices[t++] = k - 1
    indices[t++] = k - stride
    indices[t++] = k
    indices[t++] = k - 1
  }
  g.setIndex(new T.BufferAttribute(indices, 1))
  const mesh = new T.Mesh(g, material)
  mesh.name = lanes === 1 ? 'Root run' : 'Root banks'
  group.add(mesh)
  const changing = lanes === 1 ? [pos, uv, color] : [pos, uv, normal]
  for (const a of changing) a.setUsage(T.DynamicDrawUsage)
  const upload = (a: T.BufferAttribute, rows: number) => {
    a.clearUpdateRanges()
    a.addUpdateRange(0, rows * stride * a.itemSize)
    a.needsUpdate = true
  }
  return {
    pos,
    normal,
    uv,
    color,
    reshape(rows: number, bounds: T.Sphere) {
      g.boundingSphere = bounds
      g.setDrawRange(0, Math.max(0, rows - 1) * lanes * (width - 1) * 6)
      for (const a of changing) if (a !== color) upload(a, rows)
    },
    recolour(rows: number) {
      upload(color, rows)
    },
  }
}

// Preserve trace corners, including loops. Cap subdivisions for unusually
// long detours in old saves. Both banks turn with the actual route.
function stations(points: XZ[], ground: Ground) {
  const path: T.Vector3[] = []
  let length = 0
  for (let i = 1; i < points.length; i++) length += distance(points[i - 1], points[i])
  if (!length) return path
  const step = Math.max(0.22, length / 300)
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      n = Math.ceil(distance(a, b) / step)
    for (let j = 0; j < n; j++) {
      const x = mix(a.x, b.x, j / n),
        z = mix(a.z, b.z, j / n)
      // Keep every saved corner, including the two endpoints. Let the
      // little run seek the low side in between those pins.
      const dx = b.x - a.x,
        dz = b.z - a.z
      const span = Math.hypot(dx, dz) || 1
      const twist =
        Math.sin((Math.PI * j) / n) *
        Math.min(0.205, span * 0.105) *
        (0.64 * Math.sin(0.91 * x + 0.67 * z) + 0.36 * Math.sin(1.92 * z - 0.48 * x))
      const u = x - (dz / span) * twist,
        w = z + (dx / span) * twist
      path.push(v(u, ground(u, w), w))
    }
  }
  const end = points[points.length - 1]
  path.push(v(end.x, ground(end.x, end.z), end.z))
  return path
}

// The existing save owns the route and completion bits. Only the arrival
// animation is transient. Restoring a wet route or choosing reduced motion
// displays the finished run and corresponding tree in the same frame.
export class RootRun {
  readonly group = new T.Group()
  private length = 0
  private last?: XZ
  private bed = 0
  private elapsed = 0
  private previous = 0
  private rows = 0
  private lengths = new Float32Array(capacity)
  private banks?: ReturnType<typeof strip>
  private water?: ReturnType<typeof strip>
  constructor(private materials: Mats) {}

  private shape(points: XZ[], ground: Ground) {
    const path = stations(points, ground)
    this.rows = path.length
    if (!this.rows) {
      for (const child of this.group.children) (child as T.Mesh).geometry.dispose()
      this.group.clear()
      this.water = this.banks = undefined
      return
    }
    const banks = (this.banks ??= strip(this.group, this.materials.bark, 2))
    const water = (this.water ??= strip(this.group, this.materials.plain, 1))
    const bounds = new T.Box3().setFromPoints(path).expandByScalar(0.42).getBoundingSphere(new T.Sphere())
    const lengths = this.lengths
    let length = 0
    for (let i = 0; i < path.length; i++) {
      const p = path[i],
        a = path[Math.max(0, i - 1)],
        b = path[Math.min(path.length - 1, i + 1)]
      if (i) length += p.distanceTo(a)
      lengths[i] = length
      const d = distance(a, b) > 0.001 ? a : p
      const span = distance(d, b) || 1
      const nx = -(b.z - d.z) / span,
        nz = (b.x - d.x) / span
      const half = 0.17 + 0.041 * Math.cos(length * 1.71) + 0.027 * Math.sin(length * 4.2)
      for (let side = -1; side <= 1; side += 2) {
        const radius = 0.071 + 0.022 * Math.sin(length * 2.5 + side) + 0.009 * Math.cos(7.43 * length + side)
        const center = side * (half + radius * 0.45)
        const base = ground(p.x + nx * center, p.z + nz * center)
        for (let j = 0; j < width; j++) {
          const { dx, dy } = arch[j],
            shift = center + dx * radius
          const k = (i * 2 + (side > 0 ? 1 : 0)) * width + j
          banks.pos.setXYZ(k, p.x + shift * nx, base + (dy * 1.65 - 0.37) * radius, p.z + shift * nz)
          banks.normal.setXYZ(k, dx * nx, dy, dx * nz)
          banks.uv.setXY(k, j / width + side, length / 1.2)
        }
      }
      for (let j = 0; j < width; j++) {
        const x = p.x + nx * half * profile[j],
          z = p.z + nz * half * profile[j]
        const y = ground(x, z) + 0.038 + 0.008 * (1 - Math.abs(profile[j]))
        const k = i * width + j
        water.pos.setXYZ(k, x, y, z)
        water.uv.setXY(k, profile[j], length)
      }
    }
    banks.reshape(this.rows, bounds)
    water.reshape(this.rows, bounds)
    this.previous = -1
  }

  private fill(elapsed: number) {
    if (!this.water || elapsed === this.previous) return
    this.previous = elapsed
    const color = this.water.color,
      lengths = this.lengths,
      length = lengths[this.rows - 1]
    const front = length * (1 - (1 - clamp(elapsed / FILL)) ** 1.6)
    const motion = 1 - smooth(FILL, FILL + GREEN, elapsed)
    for (let i = 0; i < this.rows; i++) {
      const s = lengths[i],
        behind = front - s
      const wet = elapsed ? smooth(-0.22, 0, behind) : 0
      const crest = (1 - smooth(0, 0.86, behind)) * (1 - smooth(FILL, FILL + 0.34, elapsed))
      const ripple = Math.sin(s * 4.6 - elapsed * 8.7)
      for (let j = 0; j < width; j++) {
        const k = (i * width + j) * 3
        const shine =
          (0.19 + 0.15 * Math.cos(0.95 * s - 1.4 * j)) * (1 - Math.abs(profile[j])) +
          0.12 * Math.sin(s * 2.1 + j)
        const drift = motion * Math.max(0, ripple - 0.36) * (j === 1 || j === 3 ? 0.66 : 0.19)
        const reflection = clamp(shine + drift + crest * 0.84)
        for (let c = 0; c < 3; c++) color.array[k + c] = mix(dry[j][c], mix(pool[c], sky[c], reflection), wet)
      }
    }
    this.water.recolour(this.rows)
  }

  update(points: XZ[], done: boolean, dt: number, instant: boolean, visible: boolean, ground: Ground) {
    this.elapsed = !done ? 0 : instant ? FILL + GREEN : Math.min(FILL + GREEN, this.elapsed + dt)
    this.group.visible = visible
    if (visible) {
      const last = points.at(-1)
      const bed = last ? ground(last.x, last.z) + ground(points[0].x, points[0].z) : 0
      // recordTrace appends a fresh point even when it folds a loop. Also
      // re-project when the local terrain triangles change detail level.
      if (this.length !== points.length || this.last !== last || this.bed !== bed) {
        this.last = last
        this.length = points.length
        this.bed = bed
        this.shape(points, ground)
      }
      this.fill(this.elapsed)
    }
    return this.elapsed >= FILL + GREEN ? 1 : clamp((this.elapsed - FILL) / GREEN)
  }
}
