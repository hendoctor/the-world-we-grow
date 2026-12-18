// XZ ground plane. All normals point into free space.
export type Point = Readonly<{ x: number; z: number }>
export interface Capsule {
  readonly id: string
  readonly source?: import('./contracts').Cylinder | import('./contracts').Barrier
  readonly a: Point
  readonly b: Point
  readonly radius: number
}
export type Bounds = Readonly<{ minX: number; minZ: number; maxX: number; maxZ: number }>
export const SKIN = 1e-5
export const ZERO: Point = { x: 0, z: 0 }
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi))
export const add = (p: Point, v: Point, k = 1): Point => ({ x: p.x + v.x * k, z: p.z + v.z * k })
export const sub = (p: Point, q: Point): Point => add(p, q, -1)
export const mul = (v: Point, k: number): Point => ({ x: v.x * k, z: v.z * k })
export const perp = (v: Point): Point => ({ x: -v.z, z: v.x })
export const dot = (p: Point, q: Point) => p.x * q.x + p.z * q.z
export const length = (v: Point) => Math.hypot(v.x, v.z)
export const unit = (v: Point): Point => (length(v) > 1e-10 ? mul(v, 1 / length(v)) : ZERO)
export const forward = (yaw: number): Point => ({ x: Math.sin(yaw), z: -Math.cos(yaw) })
export const wrap = (yaw: number) => Math.atan2(Math.sin(yaw), Math.cos(yaw))

export function nearest(p: Point, body: Capsule): Point {
  const s = sub(body.b, body.a)
  const n = dot(s, s)
  return n < 1e-20 ? body.a : add(body.a, s, clamp(dot(sub(p, body.a), s) / n, 0, 1))
}

export function gap(p: Point, body: Capsule) {
  return length(sub(p, nearest(p, body))) - body.radius
}

export function segmentGap(c: Capsule, d: Capsule) {
  const side = (p: Point, s: Capsule) => dot(sub(p, s.a), perp(sub(s.b, s.a)))
  if (side(c.a, d) * side(c.b, d) < 0 && side(d.a, c) * side(d.b, c) < 0) {
    return -c.radius - d.radius
  }
  return Math.min(
    gap(c.a, d) - c.radius,
    gap(c.b, d) - c.radius,
    gap(d.a, c) - d.radius,
    gap(d.b, c) - d.radius,
  )
}

export function edges({ minX, minZ, maxX, maxZ }: Bounds): Capsule[] {
  const corners = [
    { x: minX, z: minZ },
    { x: maxX, z: minZ },
    { x: maxX, z: maxZ },
    { x: minX, z: maxZ },
  ]
  return corners.map((a, i) => ({ id: '@edge' + i, a, b: corners[(i + 1) % 4]!, radius: 0 }))
}

interface Hit {
  distance: number
  normal: Point
}

/** Cast a disk along a unit ray against a capsule inflated by the disk radius.
 * The earliest entry lies on a circular end or one of the two straight sides.
 * Ignore separating and grazing contacts so we can slide without sticking.
 */
function castOne(p: Point, ray: Point, radius: number, body: Capsule): Hit | undefined {
  const r = radius + body.radius
  let best: Hit | undefined
  function take(t: number, normal: Point) {
    if (t >= -1e-9 && (!best || t < best.distance) && dot(ray, normal) < -1e-9) {
      best = { distance: Math.max(t, 0), normal }
    }
  }
  const segment = sub(body.b, body.a)
  const size = length(segment)
  if (size > 1e-10) {
    const along = mul(segment, 1 / size)
    const n = perp(along)
    const start = sub(p, body.a)
    const speed = dot(ray, n)
    if (Math.abs(speed) > 1e-9) {
      const sign = speed < 0 ? 1 : -1
      const t = (sign * r - dot(start, n)) / speed
      const x = dot(start, along) + t * dot(ray, along)
      if (x >= 0 && x <= size) take(t, mul(n, sign))
    }
  }
  for (const end of size > 1e-10 ? [body.a, body.b] : [body.a]) {
    const delta = sub(end, p)
    const a = dot(delta, ray)
    if (a <= 0) continue
    const across = dot(delta, perp(ray))
    const disc = r * r - across * across
    if (disc <= 0) continue
    const t = a - Math.sqrt(disc)
    take(t, unit(sub(mul(ray, t), delta)))
  }
  return best
}

export function cast(p: Point, ray: Point, radius: number, bodies: readonly Capsule[]) {
  let first: Hit | undefined
  for (const b of bodies) {
    const hit = castOne(p, ray, radius, b)
    if (hit && (!first || hit.distance < first.distance)) first = hit
  }
  return first
}

export function slide(start: Point, velocity: Point, radius: number, dt: number, bodies: readonly Capsule[]) {
  let position = start
  let v = velocity
  let remaining = dt
  // Always discard residual time on exhaustion. Never step through a thin wall.
  for (let i = 0; i < 4 && remaining > 0; ++i) {
    const speed = length(v)
    if (speed < 1e-9) break
    const ray = mul(v, 1 / speed)
    const hit = cast(position, ray, radius, bodies)
    if (!hit || hit.distance > remaining * speed) {
      position = add(position, v, remaining)
      break
    }
    position = add(position, ray, Math.max(0, hit.distance - SKIN))
    remaining -= hit.distance / speed
    v = add(v, hit.normal, -dot(v, hit.normal))
  }
  return { position, velocity: v }
}
