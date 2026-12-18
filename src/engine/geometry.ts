import * as T from 'three'
import { TAU, type Point } from '../game/math'

export type RGB = [number, number, number]
export const tint = (color: RGB, n: number): RGB => [color[0] * n, color[1] * n, color[2] * n]
export const rgb = (hex: number): RGB => [
  ((hex >> 16) & 255) / 255,
  ((hex >> 8) & 255) / 255,
  (hex & 255) / 255,
]
export const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
export const up = v(0, 1, 0)
export const xy = (p: Point) => v(p.x, p.y, p.z)
export const at = (p: Point, dx: number, dy: number, dz: number) => v(p.x + dx, p.y + dy, p.z + dz)
export const radial = (p: Point, r: number, a: number, h: number) =>
  v(p.x + r * Math.cos(a), p.y + h, p.z + r * Math.sin(a))

/** Indexed batches. First three aux channels are pass-specific. W is motion weight. */
export class Batch {
  pos: number[] = []
  nor: number[] = []
  uv: number[] = []
  color: number[] = []
  aux: number[] = []
  idx: number[] = []
  get count() {
    return this.pos.length / 3
  }
  vertex(p: Point, n: Point, u: number, v: number, c: RGB, a = 0, b = 0, d = 0, w = 0) {
    this.pos.push(p.x, p.y, p.z)
    this.nor.push(n.x, n.y, n.z)
    this.uv.push(u, v)
    this.color.push(...c)
    this.aux.push(a, b, d, w)
    return this.count - 1
  }
  quad(i: number, j: number, k: number, l: number) {
    this.idx.push(i, j, l, j, k, l)
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new T.Float32BufferAttribute(this.color, 3))
    g.setAttribute('aux', new T.Float32BufferAttribute(this.aux, 4))
    g.setIndex(this.idx)
    g.computeBoundingSphere()
    return g
  }
  mesh(mat: T.Material) {
    const mesh = new T.Mesh(this.geometry(), mat)
    // Detail passes explicitly select casters and reflective silhouettes.
    mesh.layers.enable(1)
    mesh.layers.enable(2)
    return mesh
  }
  face(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, color: RGB, scale = 1, flag = 0) {
    const n = v().crossVectors(v().subVectors(b, a), v().subVectors(d, a)).normalize()
    const i = this.count,
      u = a.distanceTo(b) / scale,
      w = a.distanceTo(d) / scale
    this.vertex(a, n, 0, 0, color, flag)
    this.vertex(b, n, u, 0, color, flag)
    this.vertex(c, n, u, w, color, flag)
    this.vertex(d, n, 0, w, color, flag)
    this.quad(i, i + 1, i + 2, i + 3)
  }
  box(c: Point, w: number, h: number, d: number, color: RGB, angle = 0, flag = 0, tilt = 0) {
    const q = new T.Quaternion().setFromEuler(new T.Euler(tilt, angle, 0, 'YXZ'))
    const b = Array.from({ length: 8 }, (_, i) =>
      v((i & 1 ? 0.5 : -0.5) * w, (i & 2 ? 0.5 : -0.5) * h, (i & 4 ? 0.5 : -0.5) * d)
        .applyQuaternion(q)
        .add(c as T.Vector3),
    )
    for (const [a, j, k, l] of [
      [0, 2, 3, 1],
      [4, 5, 7, 6],
      [0, 4, 6, 2],
      [1, 3, 7, 5],
      [2, 6, 7, 3],
      [0, 1, 5, 4],
    ]) {
      this.face(b[a], b[j], b[k], b[l], color, 2, flag)
    }
  }
  /** Swept tapered wood, frame transported along bent limbs. */
  limb(path: T.Vector3[], radii: number[], color: RGB, n = 7, seed = 0, wind = 0, scale = 1) {
    let axis = v(1, 0, 0),
      len = 0
    const start = this.count
    for (let i = 0; i < path.length; i++) {
      const t = v()
        .subVectors(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)])
        .normalize()
      if (Math.abs(t.dot(axis)) > 0.97) axis = Math.abs(t.y) < 0.93 ? v(0, 1, 0) : v(0, 0, 1)
      const rot = v().crossVectors(t, axis).normalize()
      axis = v().crossVectors(rot, t).normalize()
      if (i) len += path[i].distanceTo(path[i - 1])
      for (let j = 0; j <= n; j++) {
        const a = (j * TAU) / n + 0.04 * i
        const direction = axis.clone().multiplyScalar(Math.cos(a)).addScaledVector(rot, Math.sin(a))
        const knurl = 1 + 0.067 * Math.sin(a * 5 + seed + i * 0.5) + 0.038 * Math.sin(a * 3 + seed)
        const point = path[i].clone().addScaledVector(direction, radii[i] * knurl)
        const u = (j / n) * Math.max(1, Math.round((2.35 * radii[0]) / scale))
        this.vertex(
          point,
          direction,
          u + seed,
          len / (1.65 * scale) + seed,
          color,
          0,
          0,
          0,
          wind * (i / (path.length - 1)),
        )
        if (i && j) {
          const p = start + i * (n + 1) + j
          this.quad(p - n - 2, p - n - 1, p, p - 1)
        }
      }
    }
  }
  pole(a: T.Vector3, b: T.Vector3, r1: number, r2: number, c: RGB, n = 6) {
    this.limb([a, b], [r1, r2], c, n)
  }
  rock(
    center: Point,
    r: number,
    h: number,
    zr: number,
    seed: number,
    c: RGB,
    segments = 7,
    rings = 4,
    flag = 0,
  ) {
    const i = this.count
    for (let j = 0; j <= rings; j++) {
      const b = (j / rings) * Math.PI,
        p = Math.cos(b),
        w = Math.sin(b)
      for (let k = 0; k <= segments; k++) {
        const a = (TAU * k) / segments + seed + 0.13 * j,
          s = 1 + 0.15 * Math.sin(seed + a * 3 + b * 2) + 0.1 * Math.cos(a * 5 + b)
        const px = Math.cos(a) * w,
          pz = Math.sin(a) * w
        const n = v((px * 0.82) / r, p / h, (pz * 0.82) / zr).normalize()
        this.vertex(
          at(
            center,
            r * px * s + h * p * 0.075,
            h * p * (0.95 + 0.075 * Math.sin(seed + px * 4 + pz)),
            zr * pz * s,
          ),
          n,
          (k / segments) * 2 * r + 0.45 * seed,
          (j / rings) * h + 0.07 * seed,
          tint(c, 0.86 + 0.14 * p),
          flag,
        )
        if (k && j) {
          const m = i + j * (segments + 1) + k
          this.quad(m - segments - 2, m - segments - 1, m, m - 1)
        }
      }
    }
  }
  /** The two sides of one distant crown turn as a unit. */
  silhouette(base: T.Vector3, height: number, radius: number, atlas: number, c: RGB) {
    const col = atlas % 4,
      row = Math.floor(atlas / 4)
    const top = at(base, 0, height, 0),
      a = this.count
    for (let i = 0; i < 4; i++) {
      const side = i === 0 || i === 3 ? -1 : 1,
        left = side < 0,
        high = i > 1
      this.vertex(
        high ? top : base,
        up,
        col * 0.25 + (left ? 0.001 : 0.249),
        0.999 - row * 0.25 - (high ? 0 : 0.248),
        tint(c, high ? 1.08 : 0.59),
        atlas,
        0,
        side * radius,
        high ? 0.145 : 0,
      )
    }
    this.quad(a, a + 1, a + 2, a + 3)
  }
  /** A card is one ray of a grass cluster, frond, twig, or distant tree. */
  card(
    base: T.Vector3,
    tip: T.Vector3,
    half: T.Vector3,
    atlas: number,
    c: RGB,
    wind: number,
    normal = up,
    shade = 0.63,
    curve = 0,
    flag = 0,
  ) {
    const col = atlas % 4,
      row = Math.floor(atlas / 4)
    const u0 = col * 0.25 + 0.001,
      u1 = u0 + 0.248,
      v1 = 0.999 - row * 0.25,
      v0 = v1 - 0.248
    const a = this.count,
      d = tint(c, shade)
    this.vertex(base.clone().sub(half), normal, u0, v0, d, atlas, flag, curve, 0)
    this.vertex(base.clone().add(half), normal, u1, v0, d, atlas, flag, curve, 0)
    this.vertex(tip.clone().add(half), normal, u1, v1, c, atlas, flag, curve, wind)
    this.vertex(tip.clone().sub(half), normal, u0, v1, c, atlas, flag, curve, wind)
    this.quad(a, a + 1, a + 2, a + 3)
  }
}
