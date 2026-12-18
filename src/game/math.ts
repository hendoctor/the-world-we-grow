export type XZ = { x: number; z: number }
export type Point = XZ & { y: number }
export const TAU = Math.PI * 2
export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const damp = (a: number, b: number, k: number, dt: number) => mix(a, b, 1 - Math.exp(-k * dt))
export const wrap = (r: number) => Math.atan2(Math.sin(r), Math.cos(r))
export const distance = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z)
export const direction = (a: XZ, b: XZ) => Math.atan2(b.x - a.x, a.z - b.z)
export const bell = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2))
export function random(seed: number) {
  return () => {
    let a = (seed += 0x6d2b79f5)
    a = Math.imul(a ^ (a >>> 15), a | 1)
    a ^= a + Math.imul(a ^ (a >>> 7), a | 61)
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296
  }
}
export function hash(x: number, y: number) {
  let a = Math.imul(x, 0x1f1f1f1f) ^ Math.imul(y, 0x76ab3843)
  a = Math.imul(a ^ (a >>> 16), 0x45d9f3b)
  return ((a ^ (a >>> 16)) >>> 0) / 4294967296
}
export function noise(x: number, y: number) {
  let i = Math.floor(x),
    j = Math.floor(y),
    u = smooth(0, 1, x - i),
    v = smooth(0, 1, y - j)
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v)
}
