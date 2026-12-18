import * as T from 'three'
import { clamp, mix, random, TAU } from '../game/math'
import { anatomy, type Species, type Vector } from './species'

// Longitudinal rings carry a centre, half width and half depth. A smooth
// profile and a common palette let the withers, skull, tail and four
// independent leg chains render in a single indexed draw.
export type Ring = [number, number, number, number, number?]
export type Paint = [number, number, number]
export type Sample = { x: number; y: number; z: number; t: number; u: number; v: number; ring: number }
export type Dye = number | Paint | ((p: Sample) => Paint)
export type Bind = number | ((p: Sample) => [number, number, number])
type Axis = 'across' | 'down' | 'curve' | 'limb'
export const rgb = (n: number): Paint => [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
export const hue = (a: Paint, b: Paint, m: number): Paint => [
  mix(a[0], b[0], m),
  mix(a[1], b[1], m),
  mix(a[2], b[2], m),
]
export const ink = (a: Paint, m: number): Paint => [a[0] * m, a[1] * m, a[2] * m]
export type Detail = 0 | 1 | 2
type Options = {
  mat?: number // 0..1 coat length, 1.4 hoof or horn, 2 eye/nostril, 3 sparkle
  axis?: Axis
  tuft?: number
  steps?: number
  fibre?: number
  flat?: boolean
}
const V = T.Vector3
export class Pelt {
  private pos: number[] = []
  private normals: number[] = []
  private dye: number[] = []
  private joints: number[] = []
  private uv: number[] = []
  private indices: number[] = []
  private random = random(7143)
  readonly shape
  constructor(
    readonly kind: Species,
    readonly level: Detail,
  ) {
    this.shape = anatomy[kind]
  }
  private point(
    p: T.Vector3,
    n: T.Vector3,
    c: Paint,
    w: [number, number, number],
    x: number,
    y: number,
    mat: number,
  ) {
    const index = this.pos.length / 3
    this.pos.push(p.x, p.y, p.z)
    this.normals.push(n.x, n.y, n.z)
    this.dye.push(c[0], c[1], c[2], mat)
    this.joints.push(...w)
    this.uv.push(x, y)
    return index
  }
  shell(rows: Ring[], sides: number, dye: Dye, binding: Bind, o: Options = {}) {
    const quality = this.level
    const split = o.steps ?? (quality === 2 ? 2 : 1)
    const parts = Math.max(4, Math.round((sides * [0.39, 0.67, 1][quality]) / 2) * 2)
    const axis = o.axis ?? 'across'
    const tint = typeof dye === 'number' ? rgb(dye) : dye
    const type = o.mat ?? this.shape.coat
    const hairs = o.tuft ?? 0
    const texel = o.fibre ?? 1 / this.shape.spacing
    const surface: Ring[] = []
    const along = rows.length - 1
    // A cubic interpolant through hand-placed contours. Limiting the two
    // radii prevents cusps at a pointed ear and a thin trailing leg.
    for (let i = 0; i < along; i++) {
      const a = rows[Math.max(0, i - 1)],
        b = rows[i],
        c = rows[i + 1],
        d = rows[Math.min(along, i + 2)]
      surface.push(b)
      for (let k = 1; k < split; k++) {
        const t = k / split
        const line: Ring = [0, 0, 0, 0, 0]
        for (let j = 0; j < 5; j++) {
          const p = a[j] ?? 0,
            q = b[j] ?? 0,
            r = c[j] ?? 0,
            s = d[j] ?? 0
          const val = q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (-p + 3 * q - 3 * r + s)))
          line[j] = j === 2 || j === 3 ? clamp(val, 0.74 * Math.min(q, r), 1.12 * Math.max(q, r)) : val
        }
        surface.push(line)
      }
    }
    surface.push(rows[along])
    const N = surface.length - 1
    const centres = surface.map((a) => new V(a[0], a[1], a[4] ?? 0))
    let widest = 0
    for (let [, , w, h] of surface) widest = Math.max(widest, (w + h) * 0.5)
    const radii: T.Vector3[] = []
    const vertices: T.Vector3[] = []
    const distances: number[] = []
    let arc = 0
    for (let i = 0; i <= N; i++) {
      if (i > 0) arc += centres[i].distanceTo(centres[i - 1])
      distances.push(arc)
      const aim =
        axis === 'across'
          ? new V(1, 0, 0)
          : axis === 'down'
            ? new V(0, -1, 0)
            : centres[Math.min(i + 1, N)]
                .clone()
                .sub(centres[Math.max(0, i - 1)])
                .normalize()
      if (axis === 'limb') {
        // Keep each knee round during a swing, without twisting the
        // shoulder skin towards the centreline of the rib cage.
        aim.set(i < 2 ? 0 : aim.x, Math.min(-0.52, aim.y), 0).normalize()
      }
      const up = new V(-aim.y, aim.x, 0)
      if (up.lengthSq() < 0.00001) up.set(0, 1, 0)
      up.normalize()
      const right = new V().crossVectors(aim, up).normalize()
      const [, , w, h] = surface[i]
      for (let s = 0; s < parts; s++) {
        const a = (TAU * s) / parts
        const u = Math.sin(a),
          v = Math.cos(a)
        const f = o.flat ? 0.84 : 1
        const radial = right
          .clone()
          .multiplyScalar(w * Math.sign(u) * Math.pow(Math.abs(u), f))
          .addScaledVector(up, h * Math.sign(v) * Math.pow(Math.abs(v), f))
        const rumple = type < 1.1 && quality === 2 ? 0.028 * type * (this.random() - 0.5) : 0
        radial.multiplyScalar(1 + rumple)
        radii.push(radial)
        vertices.push(radial.clone().add(centres[i]))
      }
    }
    const at = (i: number, s: number) => vertices[clamp(i, 0, N) * parts + ((s + parts) % parts)]
    const stride = parts + 1,
      offset = this.pos.length / 3
    // Keep the dorsal wrap phase continuous at the shared seam.
    const wraps = Math.max(1, Math.round(TAU * widest * texel))
    const y0 = this.random(),
      x0 = this.random()
    const tufts: {
      p: T.Vector3
      n: T.Vector3
      flow: T.Vector3
      c: Paint
      w: [number, number, number]
      x: number
      y: number
    }[] = []
    for (let i = 0; i <= N; i++) {
      for (let s = 0; s <= parts; s++) {
        const p = at(i, s),
          r = radii[i * parts + (s % parts)]
        const lateral = at(i, s + 1)
          .clone()
          .sub(at(i, s - 1))
        const flow = at(i + 1, s)
          .clone()
          .sub(at(i - 1, s))
        const normal = new V().crossVectors(lateral, flow).normalize()
        if (normal.lengthSq() < 0.1) normal.copy(r).normalize()
        if (normal.dot(r) < 0) normal.negate()
        const a = (TAU * s) / parts
        const sample: Sample = {
          x: p.x,
          y: p.y,
          z: p.z,
          t: i / N,
          u: Math.sin(a),
          v: Math.cos(a),
          ring: i / split,
        }
        const c = typeof tint === 'function' ? tint(sample) : tint
        const w: [number, number, number] =
          typeof binding === 'function' ? binding(sample) : [binding, binding, 0]
        const x = x0 + distances[i] * texel,
          y = y0 + (s / parts) * wraps
        const id = this.point(p, normal, c, w, x, y, type)
        if (i && s) {
          const a = id - stride - 1,
            b = id - stride,
            c = id - 1
          this.indices.push(a, b, c, b, id, c)
        }
        if (
          i &&
          s < parts &&
          i < N &&
          quality > 0 &&
          hairs > 0 &&
          r.length() > 0.004 &&
          this.random() < (quality === 2 ? 0.66 : 0.17)
        )
          tufts.push({ p, n: normal, flow: flow.normalize(), c, w, x, y })
      }
    }
    // Tapered guard hairs give the silhouette a broken edge when backlit.
    // These are skinned triangles, never camera-facing cards.
    for (const { p, n, flow, c, w, x, y } of tufts) {
      const length = hairs * (0.38 + 0.86 * this.random())
      const tangent = flow.clone().cross(n).normalize()
      for (let i = 0; i < (quality === 2 ? 2 : 1); i++) {
        const root = p
          .clone()
          .addScaledVector(n, -0.082 * length)
          .addScaledVector(tangent, length * (this.random() - 0.5) * 0.58)
        const end = root
          .clone()
          .addScaledVector(n, length * (0.18 + 0.31 * this.random()))
          .addScaledVector(flow, length * (axis === 'across' ? -1 : 1))
          .addScaledVector(tangent, length * (this.random() - 0.5) * 0.38)
        end.y -= length * 0.31
        const width = length * (0.039 + 0.079 * this.random())
        const a = this.point(root.clone().addScaledVector(tangent, width), n, c, w, x, y, type)
        this.point(root.clone().addScaledVector(tangent, -width), n, c, w, x, y + 0.02, type)
        this.point(end, n, ink(c, 1.035 + 0.14 * this.random()), w, x + 0.045, y + 0.01, type)
        this.indices.push(a, a + 1, a + 2)
      }
    }
    // Every exposed tube has a closed end, including the mirrored pass.
    for (const i of [0, N]) {
      const k = offset + i * stride
      for (let s = 1; s < parts - 1; s++) this.indices.push(k, k + s, k + s + 1)
    }
  }
  oval(p: Vector, r: Vector, c: Dye, b: Bind, mat = 0, sides = 10) {
    const count = this.level === 0 ? 4 : this.level === 1 ? 6 : 8,
      rings: Ring[] = []
    for (let i = 0; i <= count; i++) {
      const a = (i / count - 0.5) * Math.PI,
        w = Math.max(0.033, Math.cos(a))
      rings.push([p[0] + Math.sin(a) * r[0], p[1], r[2] * w, r[1] * w, p[2]])
    }
    this.shell(rings, sides, c, b, { mat, steps: 1 })
  }
  hairline(a: Vector, b: Vector, r: number, c: number, bone: number, mat = 0) {
    this.shell(
      [
        [a[0], a[1], r, r, a[2]],
        [b[0], b[1], r * 0.08, r * 0.08, b[2]],
      ],
      4,
      c,
      bone,
      { mat, steps: 1, axis: 'curve' },
    )
  }
  mesh() {
    const g = new T.BufferGeometry()
    const put = (key: string, src: number[], size: number) =>
      g.setAttribute(key, new T.Float32BufferAttribute(src, size))
    put('position', this.pos, 3)
    put('normal', this.normals, 3)
    put('pigment', this.dye, 4)
    put('boneLink', this.joints, 3)
    put('uv', this.uv, 2)
    g.setIndex(this.indices)
    const h = this.shape.shoulders
    g.boundingSphere = new T.Sphere(new V(0, h * 0.7, 0), h * 2.53)
    g.name = this.shape.name + ' · LOD ' + this.level
    return g
  }
}
