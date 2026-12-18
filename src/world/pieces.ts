import * as T from 'three'
import { Batch, xy, v, at, rgb, radial, tint } from '../engine/geometry'
import type { Mats } from '../engine/material'
import type { Tier } from '../engine/lighting'
import { type Hold, centre, span } from './inventory'
import { random, distance, clamp, TAU } from '../game/math'
import type { Adventure } from '../game/adventure'
import type { Pose } from '../game/dynamics'

const wood = rgb(0x9d7754),
  heart = rgb(0xd0a563)
function member(h: Hold, b: Batch, leaf: Batch, reduced: boolean) {
  const a = xy(h.a),
    f = xy(h.b),
    r = h.r
  if (h.stone) {
    const p = h.stone
    const color = h.shade
      ? tint(rgb(h.kind === 'field' ? 0xaaa59a : 0xaaa797), h.shade)
      : tint(rgb(0xa59f92), 0.75 + 0.31 * (p.seed % 1))
    b.rock(p, p.rx, p.h, p.rz, p.seed, color, reduced ? 5 : 8, reduced ? 3 : 5)
    return
  }
  if (h.kind === 'post' || h.kind === 'rail') {
    const post = h.kind === 'post',
      along = f.clone().sub(a).normalize()
    const rot = new T.Quaternion().setFromUnitVectors(v(1, 0, 0), along)
    const p = xy(centre(h))
    const box = (
      x: number,
      y: number,
      z: number,
      w: number,
      height: number,
      depth: number,
      color: number,
    ) => {
      const i = b.count
      b.box(v(x, y, z), w, height, depth, rgb(color))
      for (let j = i * 3; j < b.pos.length; j += 3) {
        const u = v().fromArray(b.pos, j).applyQuaternion(rot).add(p)
        u.toArray(b.pos, j)
        v().fromArray(b.nor, j).applyQuaternion(rot).toArray(b.nor, j)
      }
    }
    box(0, 0, 0, span(h), 2 * r, post ? 0.179 : 0.114, post ? 0x886a56 : 0xa48060)
    if (post) {
      box(span(h) * 0.5, 0.002, 0, 0.018, 0.176, 0.174, 0xbaa184)
      box(-0.35, 0, 0, 0.13, 0.19, 0.184, 0x655946)
    } else {
      for (const sign of [-1, 1]) {
        box(sign * (span(h) * 0.5 - 0.091), 0.015, 0, 0.041, 0.034, 0.131, 0x564739)
        if (!reduced) box(sign * (span(h) * 0.5 - 0.21), -0.036, 0, 0.42, 0.011, 0.118, 0x664635)
      }
    }
    return
  }
  const live = h.kind === 'bough',
    drift = h.kind === 'drift' || h.lodged,
    dry = h.kind === 'snag'
  const tinting = h.lodged
    ? rgb(0xc28b5d)
    : h.retain
      ? rgb(0xd9ab6e)
      : h.host?.species === 'birch'
        ? rgb(0xd8cbab)
        : live
          ? rgb(0x987960)
          : drift
            ? rgb(0x866852)
            : wood
  const path = [a, a.clone().lerp(f, 0.24), a.clone().lerp(f, 0.72), f]
  path[1].z -= drift ? 0.132 : 0.044
  path[2].y += drift ? 0.086 : 0.061
  const end = live || dry ? 0.28 : drift ? 0.52 : 0.69
  const sides = reduced && !h.lodged ? 5 : 8
  const first = b.count
  b.limb(path, [r * 1.17, r, r * (live ? 0.61 : 0.87), r * end], tinting, sides, 71, 0, 0.75)
  // Pull pale longitudinal scars through the existing bark vertices.
  // They rotate with the wood. Ends and smaller scoured limbs expose
  // more of the grain. Keep crevices and the wet underside dark.
  if (drift || h.retain) {
    const phase = 1.18 * h.a.x + 2.31 * h.b.z
    for (let i = 0; i < path.length; i++)
      for (let j = 0; j <= sides; j++) {
        const k = first + i * (sides + 1) + j
        const w = ((j % sides) * TAU) / sides + 0.13 * i
        const exposed = Math.max(
          0,
          0.53 + 0.42 * Math.sin(2 * w + phase) + 0.23 * Math.cos(3 * w - 0.49 * phase),
        )
        const pale = (i === 3 ? 0.37 : 0.13) + 0.72 * exposed * exposed
        b.aux[4 * k] = Math.min(1, pale)
      }
  }
  const n = drift ? 12 : live ? 3 : 2
  for (let j = 0; j < n; j++) {
    const k = drift ? j / n : 0.42 + 0.18 * j,
      angle = j * 2.399 + h.a.x * 0.49
    const root = a.clone().lerp(f, k),
      length = r * (live ? 3.28 : 2.25)
    const tip = radial(root, length, angle, r * (0.91 + Math.sin(j * 1.24)))
    b.pole(root, tip, 0.3 * r, 0.016, tinting, reduced ? 3 : 5)
    if (drift || live) {
      const color = live ? rgb(0x65804b) : rgb(0x87954e)
      const from = live ? tip : root
      leaf.card(
        from,
        at(from, live ? 0.27 : 0, r * (live ? 2.4 : 1.51), live ? 0.18 : 0),
        v(r, 0, 0.4 * r),
        live ? 6 : 7,
        tint(color, 0.76 + 0.31 * k),
        0.039,
      )
    }
  }
  if (h.retain) {
    // River-washed bark and a chipped pale end stay attached to the same
    // rigid piece in the sleeping batch as well as under load.
    const dir = f.clone().sub(a).normalize()
    const outer = f.clone().addScaledVector(dir, r * 0.53)
    for (let j = 0; j < (h.lodged ? 7 : 3); j++) {
      const angle = 2.3999 * j
      const p = at(f, 0, Math.cos(angle) * r * 0.29, Math.sin(angle) * r * 0.29)
      const chip = p.clone().lerp(outer, 0.4 + 0.4 * Math.sin(angle + 0.9))
      b.pole(p, chip, r * 0.18, r * 0.029, tint(heart, 0.95 + 0.17 * Math.cos(j)), 4)
    }
    for (let k = first + path.length * (sides + 1); k < b.count; k++) b.aux[4 * k] = 0.55
    if (!h.lodged)
      for (let j = 0; j < 4; j++) {
        const u = 0.13 + j * 0.163
        const point = a.clone().lerp(f, u)
        const rise = 0.08 + 0.085 * Math.sin(1.27 * j + h.b.x)
        const y = at(point, -0.135, r * 0.83 + rise, 0.04)
        b.pole(point, y, 0.022, 0.014, rgb(0xb58558), 3)
        leaf.card(y, at(y, -0.136, 0.158, 0.016), v(0.084, 0, 0.072), 4, rgb(0xbda465), 0.046)
      }
  }
  if (!live) {
    b.rock(f, r * end, r * end, r * end, 1.8, heart, 5, 3)
    if (!drift) b.rock(a, r, r, r, 0.3, rgb(0xb99570), 5, 3)
  }
}

type Slice = { h: Hold; from: number; to: number; prior?: Pose; flexed?: boolean }
type Part = { mesh: T.Mesh; pos: Float32Array; nor: Float32Array; slices: Slice[] }
const point = v(),
  quat = new T.Quaternion(),
  origin = v(),
  shift = v()
function deform(part: Part, g: Adventure, steady: boolean) {
  const pos = part.mesh.geometry.getAttribute('position') as T.BufferAttribute
  const nor = part.mesh.geometry.getAttribute('normal') as T.BufferAttribute
  let dirty = false
  for (const slice of part.slices) {
    const h = slice.h,
      pose = g.contacts.bodies.changed.get(h.id)
    const flex = g.traverse.flex?.id === h.id && !pose ? g.traverse.flex.force : undefined
    if (!flex && !slice.flexed && pose === slice.prior) continue
    slice.prior = pose
    slice.flexed = !!flex
    const c = centre(h)
    origin.set(c.x, c.y, c.z)
    if (pose) {
      shift.set(pose.p.x, pose.p.y, pose.p.z)
      quat.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w).normalize()
    }
    const axis = xy(h.b).sub(xy(h.a)),
      l = axis.lengthSq()
    for (let k = slice.from; k < slice.to; k++) {
      point.fromArray(part.pos, k * 3)
      if (pose) point.sub(origin).applyQuaternion(quat).add(shift)
      else if (flex) {
        const t = clamp(
          ((point.x - h.a.x) * axis.x + (point.y - h.a.y) * axis.y + (point.z - h.a.z) * axis.z) / l,
        )
        const weight =
          (steady ? 0.55 : 1) * (h.lodged || h.kind === 'rail' ? Math.sin(t * Math.PI) * 0.45 : t * t)
        point.x += weight * flex.x
        point.y += weight * flex.y
        point.z += weight * flex.z
      }
      pos.setXYZ(k, point.x, point.y, point.z)
      point.fromArray(part.nor, k * 3)
      if (pose) point.applyQuaternion(quat)
      nor.setXYZ(k, point.x, point.y, point.z)
    }
    pos.addUpdateRange(slice.from * 3, (slice.to - slice.from) * 3)
    nor.addUpdateRange(slice.from * 3, (slice.to - slice.from) * 3)
    dirty = true
  }
  if (dirty) {
    pos.needsUpdate = true
    nor.needsUpdate = true
  }
}

/** Draw at most four nearby contact batches. Stationary geometry keeps its
 * GPU buffers. Only uprooted or bending members issue partial updates. */
export class Pieces {
  readonly group = new T.Group()
  private parts: Part[] = []
  private last?: Adventure
  private tier?: Tier
  private where = { x: 1e4, z: 1e4 }
  private generation = -1
  private flexed = false
  private fragments: T.Mesh
  private original: number[]
  constructor(private m: Mats) {
    const chips = new Batch()
    const rnd = random(721)
    for (let j = 0; j < 24; j++) {
      chips.box(v(), 0.036 + rnd() * 0.034, 0.021, 0.1 + rnd() * 0.136, tint(heart, 0.7 + 0.34 * rnd()), j)
    }
    this.original = chips.pos
    this.fragments = chips.mesh(m.plain)
    this.fragments.layers.set(0)
    this.fragments.frustumCulled = false
    this.group.add(this.fragments)
  }
  private rebuild(g: Adventure, tier: Tier) {
    for (const { mesh } of this.parts) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
    }
    this.parts.length = 0
    const reduced = tier === 'software' || tier === 'light'
    const range = tier === 'software' ? 14 : tier === 'light' ? 19 : tier === 'balanced' ? 25 : 31
    const a = g.actor
    this.where = { x: a.x, z: a.z }
    this.tier = tier
    this.generation = -1
    this.last = g
    const lists = [new Batch(), new Batch(), new Batch()]
    const slices: Slice[][] = [[], [], []]
    // Only the bridge, nursery and old creek logs need longer sight lines.
    const longViews = a.z > -205 && a.z < 32
    const items = g.contacts.bodies.nearby(a, longViews ? 40 : range)
    for (const h of items) {
      if (!h.draw) continue
      const d = distance(a, g.contacts.bodies.point(h))
      if (d > (h.kind === 'post' || h.kind === 'rail' || h.kind === 'drift' || h.lodged ? 40 : range))
        continue
      const start = lists.map((b) => b.count)
      member(h, h.stone ? lists[0] : lists[1], lists[2], reduced && d > 4)
      lists.forEach((b, i) => {
        if (b.count > start[i]) slices[i].push({ h, from: start[i], to: b.count })
      })
    }
    lists.forEach((b, i) => {
      if (!b.count) return
      const mesh = b.mesh([this.m.stone, this.m.stem, this.m.canopy][i])
      if (reduced && i !== 1) mesh.layers.disable(2)
      if (i === 2 && reduced) mesh.layers.disable(1)
      // The source geometry can be far from its journalled position.
      // Bound the resident patch at its loaded centre, including drift.
      mesh.geometry.boundingSphere = new T.Sphere(v(a.x, a.y, a.z), 52)
      this.group.add(mesh)
      this.parts.push({ mesh, pos: new Float32Array(b.pos), nor: new Float32Array(b.nor), slices: slices[i] })
    })
  }
  update(g: Adventure, tier: Tier, steady: boolean) {
    const dyn = g.contacts.bodies
    if (
      this.last !== g ||
      this.tier !== tier ||
      distance(g.actor, this.where) > 4.5 ||
      (this.generation !== dyn.layout && !dyn.changed.size)
    )
      this.rebuild(g, tier)
    // A sleeping object already has a resident slice. Bake its final
    // transform once, without reallocating all of the nearby woodland.
    if (this.generation !== dyn.layout || dyn.active.size || g.traverse.flex || this.flexed) {
      for (const p of this.parts) deform(p, g, steady)
      this.generation = dyn.layout
      this.flexed = !!g.traverse.flex
    }
    const list = g.bursts,
      n = tier === 'software' ? 3 : tier === 'light' ? 4 : 6
    const age = list.length ? g.ticks - list[list.length - 1].at : 99
    this.fragments.visible = !steady && age < 49
    if (!this.fragments.visible) return
    const pos = this.fragments.geometry.getAttribute('position') as T.BufferAttribute
    let k = 0
    for (const burst of list) {
      const t = (g.ticks - burst.at) / 60
      if (t < 0 || t > 0.81) continue
      for (let i = 0; i < n; i++) {
        const theta = TAU * (i * 0.618 + burst.at * 0.317)
        const d = t * (0.54 + 0.72 * Math.abs(Math.sin(theta * 3)))
        const { p } = burst
        const x = p.x + d * Math.cos(theta),
          z = p.z + d * Math.sin(theta)
        const y = p.y + t * (1.04 + 1.91 * Math.abs(Math.cos(theta))) - 5.6 * t * t
        if (y < g.contacts.ground(x, z)) continue
        const size = (1 - t / 0.82) * (burst.kind === 'splinter' ? 1 : 0.54)
        for (let j = 0; j < 24; j++, k++) {
          point
            .fromArray(this.original, k * 3)
            .multiplyScalar(size)
            .applyAxisAngle(axis, theta + t * 9)
          pos.setXYZ(k, x + point.x, y + point.y, z + point.z)
        }
      }
    }
    this.fragments.geometry.setDrawRange(0, (k / 24) * 36)
    pos.needsUpdate = true
  }
}
const axis = v(0.63, 0.57, 0.46).normalize()
