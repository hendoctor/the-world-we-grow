/**
 * Section-averaged current for a short reach. Y is up, downstream station
 * s = -Z in metres. The channel can bend and narrow. All arrays are reused.
 * Flow is a steady local approximation, not a depth or flood solver.
 */
import type { Vec } from './response'
export type Obstruction = {
  a: Vec
  b: Vec
  radius: number
  halfHeight: number
  /** Fraction of the face that stops surface flow, 0..1. */
  solidity: number
}
export type Channel = {
  start: number
  end: number
  throat: number
  centre: (s: number) => number
  width: (s: number) => number
}
export type Current = { x: number; z: number; foam: number; cover: number }
const sat = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const lanes = 48
export const sections = 128
export const maxObstacles = 28
const n = lanes * sections

export class StreamField {
  readonly pixels = new Uint8Array(n * 4)
  private readonly stop = new Float32Array(n)
  private readonly cover = new Float32Array(sections)
  private readonly middle = new Float32Array(sections)
  private readonly half = new Float32Array(sections)
  private readonly weights = new Float32Array(lanes)
  private readonly shade = new Float32Array(n)
  private readonly wake = new Float32Array(n)
  private readonly lateral = new Float32Array(n)
  private readonly ds: number
  revision = 0
  /** Remaining through-flow, including seepage under floating timber. */
  flux = 1
  crest = 0
  pulse = 0
  constructor(readonly channel: Channel) {
    this.ds = (channel.end - channel.start) / sections
    if (!(this.ds > 0) || !(channel.throat > channel.start && channel.throat < channel.end))
      throw Error('Invalid reach')
    for (let j = 0; j < sections; j++) {
      const s = channel.start + (j + 0.5) * this.ds
      this.middle[j] = channel.centre(s)
      this.half[j] = channel.width(s)
      if (!(this.half[j] > 0)) throw Error('No channel width')
    }
    let sum = 0
    for (let i = 0; i < lanes; i++) {
      const u = (2 * i + 1) / lanes - 1
      this.weights[i] = 1 - 0.86 * u * u
      sum += this.weights[i]
    }
    for (let i = 0; i < lanes; i++) this.weights[i] /= sum
  }
  private project({ a, b, radius: r, halfHeight: h, solidity }: Obstruction) {
    if (!(r > 0 && h > 0) || Math.min(a.y, b.y) > h + 0.025 || Math.max(a.y, b.y) < -h - 0.19) return
    const dx = b.x - a.x,
      dz = b.z - a.z
    const inverse = 1 / Math.max(1e-8, dx * dx + dz * dz)
    const lo = Math.max(0, Math.floor((-Math.max(a.z, b.z) - r - this.channel.start) / this.ds) - 1)
    const hi = Math.min(sections - 1, Math.ceil((-Math.min(a.z, b.z) + r - this.channel.start) / this.ds) + 1)
    for (let j = lo; j <= hi; j++) {
      const z = -this.channel.start - (j + 0.5) * this.ds
      const span = (2 * this.half[j]) / lanes,
        start = this.middle[j] - this.half[j] + 0.5 * span
      const left = Math.max(0, Math.floor((Math.min(a.x, b.x) - r - start) / span) - 1)
      const right = Math.min(lanes - 1, Math.ceil((Math.max(a.x, b.x) + r - start) / span) + 1)
      for (let i = left; i <= right; i++) {
        const x = start + i * span
        const u = sat(((x - a.x) * dx + (z - a.z) * dz) * inverse)
        const y = mix(a.y, b.y, u)
        const exposure = sat((y + h + 0.19) / 0.28) * sat((h - y + 0.025) / 0.124)
        const d = Math.sqrt((a.x + u * dx - x) ** 2 + (a.z + u * dz - z) ** 2)
        const area = sat((r + 0.09 - d) / 0.15)
        const k = j * lanes + i
        this.stop[k] = Math.max(this.stop[k], area * exposure * sat(solidity))
      }
    }
  }
  solve(bodies: readonly Obstruction[]) {
    this.stop.fill(0)
    for (let b = 0; b < Math.min(bodies.length, maxObstacles); b++) this.project(bodies[b])
    let loss = 0
    for (let j = 0; j < sections; j++) {
      let total = 0
      for (let i = 0; i < lanes; i++) total += this.weights[i] * this.stop[j * lanes + i]
      this.cover[j] = total
      // The narrowest effective section controls the local backwater.
      const distance = Math.abs(this.channel.start + (j + 0.5) * this.ds - this.channel.throat)
      loss = Math.max(loss, total * sat((6.2 - distance) / 3.95))
    }
    this.flux = 1 - 0.86 * loss
    // Diffuse pressure a short distance upstream to turn the flow before
    // contact. A pair of trailing sheets separates at the obstacle edges.
    for (let k = n - 1; k >= 0; k--) {
      const i = k % lanes,
        next = k + lanes
      const p =
        next >= n
          ? 0
          : (this.shade[next] * 2 +
              this.shade[i === 0 ? next : next - 1] +
              this.shade[i === lanes - 1 ? next : next + 1]) *
            0.207
      this.shade[k] = Math.max(p, this.stop[k])
    }
    for (let j = 0; j < sections; j++) {
      const s = this.channel.start + (j + 0.5) * this.ds
      const influence = sat((s - this.channel.start - 0.75) / 5.1) * sat((this.channel.end - s - 0.5) / 4.2)
      const supply = 1 - (1 - this.flux) * influence
      const bypass = 1 / Math.max(0.23, 1 - this.cover[j] * 0.88)
      for (let i = 0; i < lanes; i++) {
        const k = j * lanes + i,
          prev = k - lanes
        const left = i === 0 ? k : k - 1,
          right = i === lanes - 1 ? k : k + 1
        const pressure = this.shade[Math.max(k - i, k - 3)] - this.shade[Math.min(k - i + lanes - 1, k + 3)]
        const split = 0.76 * pressure
        const wake0 =
          j === 0
            ? 0
            : (0.59 * this.wake[prev] + 0.205 * (this.wake[left - lanes] + this.wake[right - lanes])) * 0.956
        const away = j === 0 ? 0 : this.lateral[prev] * 0.89
        const diverted = Math.abs(split) > Math.abs(away) ? split : away
        const shadow = (this.wake[k] = Math.max(wake0, this.stop[k]))
        this.lateral[k] = diverted
        const edge = 1 - ((2 * i + 1) / lanes - 1) ** 2
        const seam = j === 0 ? 0 : Math.abs(this.wake[left - lanes] - this.wake[right - lanes])
        const free = 1 - this.stop[k]
        const jet = supply * bypass * (0.65 + 0.63 * edge) + 0.58 * Math.abs(diverted)
        const speed = Math.min(2.4, jet * (1 - 0.78 * shadow)) * free
        const side = edge * free * (diverted - 0.27 * seam * Math.sign(diverted))
        const foam = sat(
          1.37 * seam +
            Math.abs(diverted) * (0.49 + 0.53 * free) +
            0.55 * this.shade[k] * free +
            0.69 * shadow * (1 - shadow) +
            Math.max(0, speed - 1.04) * 1.45,
        )
        // RGBA8, linear. R = speed/2.4, G = lateral m/s remapped to
        // 0..1, B = aeration, A = shelter. Also sampled by the CPU.
        this.pixels[4 * k] = Math.round(speed * (255 / 2.4))
        this.pixels[4 * k + 1] = Math.round(128 + 127 * side)
        this.pixels[4 * k + 2] = Math.round(255 * foam)
        this.pixels[4 * k + 3] = Math.round(255 * shadow)
      }
    }
    this.revision++
  }
  current(x: number, z: number): Current {
    const s = -z,
      j = (s - this.channel.start) / this.ds - 0.5
    const row = Math.min(sections - 2, Math.max(0, Math.floor(j)))
    const f = sat(j - row),
      w = mix(this.half[row], this.half[row + 1], f)
    const band = (x - mix(this.middle[row], this.middle[row + 1], f)) / w
    if (Math.abs(band) > 1 || s < this.channel.start || s > this.channel.end)
      return { x: 0, z: 0, foam: 0, cover: 0 }
    const u = (0.5 + 0.5 * band) * lanes - 0.5
    const lane = Math.min(lanes - 2, Math.max(0, Math.floor(u)))
    const t = sat(u - lane)
    const data = this.pixels,
      k = (row * lanes + lane) * 4,
      l = k + lanes * 4
    const read = (i: number) =>
      mix(mix(data[k + i], data[k + i + 4], t), mix(data[l + i], data[l + i + 4], t), f)
    const q = sat(Math.abs(s - this.crest) / 1.81)
    const push = this.pulse * (1 - q * q * (3 - 2 * q)) * (1 - read(3) / 255)
    const speed = ((read(0) * 2.4) / 255) * (1 + 0.69 * push),
      turn = read(1) - 128
    const slope =
      (this.middle[row + 1] - this.middle[row] + band * (this.half[row + 1] - this.half[row])) / this.ds
    return {
      x: speed * slope + turn / 127,
      z: -speed,
      foam: sat(read(2) / 255 + 0.61 * push),
      cover: read(3) / 255,
    }
  }
}
