import { houseSolids, trayRanges } from './housePlan'
import { type XZ, distance, random, noise } from '../game/math'
import { type Tap } from '../game/chapter'
import { type Cylinder, type Surface, type Barrier } from '../game/contracts'
import {
  floor,
  windfallSpan,
  windfallTrack,
  REGION,
  REDWOOD,
  POCKET,
  LOG,
  START,
  GATE,
  FARM,
  middle,
  onBank,
  bankDistance,
  trailDistance,
} from './basin'

export const sites: Record<Tap, XZ> = {
  brace: onBank(115, 0.25, -1),
  peel: onBank(REGION.dam - 3, -0.05),
  take: onBank(338, 0.2),
  sow: POCKET,
}
export const grove = [onBank(428, 15.2, 1), onBank(467, 20.5, -1), onBank(519, 12.7, 1)]
export const fallen: Barrier = {
  ...windfallSpan,
  r: 0.34,
  height: 0.69,
  tag: 'fallen',
}
export const roadway = middle(REGION.dam)
const z = -REGION.dam
export const walls: Barrier[] = [
  fallen,
  {
    a: { x: roadway - 3.05, z: z + 1.63 },
    b: { x: roadway + 3.05, z: z + 1.63 },
    r: 0.48,
    height: 3.7,
    tag: 'wall',
  },
  {
    a: { x: roadway - 3.05, z: z - 1.63 },
    b: { x: roadway + 3.05, z: z - 1.63 },
    r: 0.48,
    height: 3.7,
    tag: 'wall',
  },
  {
    a: { x: roadway - 2.9, z: z - 1.5 },
    b: { x: roadway - 2.9, z: z + 1.5 },
    r: 0.45,
    height: 3.7,
    tag: 'wall',
  },
  {
    a: { x: roadway + 2.9, z: z - 1.5 },
    b: { x: roadway + 2.9, z: z + 1.5 },
    r: 0.45,
    height: 3.7,
    tag: 'wall',
  },
  ...houseSolids,
]
export const orchard = Array.from({ length: 7 }, (_, i) => ({
  x: FARM.x - 12 + i * 4.95,
  z: FARM.z + 16.8 + 1.65 * Math.sin(i * 1.2),
}))
for (const p of orchard) walls.push({ a: p, b: p, r: 0.26, height: 3.1, tag: 'farm' })
for (let i = 0; i < 6; i++) {
  const x = FARM.x + 8 + i * 1.76
  for (const [a, b] of trayRanges)
    walls.push({ a: { x, z: FARM.z + a }, b: { x, z: FARM.z + b }, r: 0.69, height: 1.14, tag: 'farm' })
}
walls.push({
  a: { x: FARM.x + 7.1, z: FARM.z + 12.3 },
  b: { x: FARM.x + 12.9, z: FARM.z + 12.3 },
  r: 0.73,
  height: 1.23,
  tag: 'farm',
})
export interface Plant extends Cylinder {
  species: 'fir' | 'birch' | 'alder' | 'shrub' | 'redwood' | 'grove'
  seed: number
}
// Centre of a stem at a fraction of its full height. The visible trunk
// and its flexible low fork grow along the same bent line.
export function stemAt(t: Cylinder, fraction: number, lean: number) {
  return {
    x: t.x + (lean * fraction + 0.4 * Math.sin(fraction * 4.5) * t.r),
    y: t.base + fraction * t.height,
    z: t.z + (t.r * 0.9 * fraction + 0.52 * Math.sin(fraction * 8.5) * t.r),
  }
}
export const stemLean = (height: number, conifer: boolean, first: number) =>
  (first - 0.5) * height * (conifer ? 0.103 : 0.235)

export function plant(p: XZ, height: number, species: Plant['species'], seed: number): Plant {
  return {
    ...p,
    base: floor(p.x, p.z),
    r: height * (species === 'shrub' ? 0.042 : species === 'redwood' ? 0.062 : 0.023),
    height,
    species,
    seed,
  }
}

export const shelterFeet = [-1, 1].map((side) => ({ x: POCKET.x + side * 2.68, z: POCKET.z - 1.06 }))
for (const p of shelterFeet) walls.push({ a: p, b: p, r: 0.38, height: 3.8, tag: 'wall' })
const reserved = [START, GATE, ...Object.values(sites), ...grove, REDWOOD, LOG]
export class Basin implements Surface {
  readonly barriers = walls
  readonly floor = floor
  readonly woods = new Map<number, Plant[]>()
  readonly stems = new Map<number, Plant[]>()
  readonly trees: Plant[] = []
  constructor() {
    const r = random(REGION.seed)
    const addTree = (tree: Plant) => {
      // An old timber clearing continues over the ridge. Keep a low swathe
      // of coppice in the sun path instead of a solid wall of tall crowns.
      const north = FARM.z - tree.z
      const lateral = tree.x - FARM.x + (0.315 / 0.906) * north
      if (
        tree.species !== 'shrub' &&
        north > 8 &&
        north < 100 &&
        tree.base + tree.height > 5.6 + (north * 0.282) / 0.906 - 0.4 &&
        lateral > -2.9 - tree.height * 0.155 &&
        lateral < 4.71 + tree.height * 0.15
      ) {
        const available = 5.11 + (north * 0.282) / 0.906 - tree.base
        if (available < 3.6) return
        tree = { ...tree, height: available, r: (tree.r * available) / tree.height }
      }
      this.trees.push(tree)
      const k = Math.floor(-tree.z / 32)
      if (!this.woods.has(k)) this.woods.set(k, [])
      this.woods.get(k)!.push(tree)
      if (tree.species === 'shrub') return
      const id = this.key(tree.x, tree.z)
      if (!this.stems.has(id)) this.stems.set(id, [])
      this.stems.get(id)!.push(tree)
    }
    addTree(plant(REDWOOD, 29, 'redwood', 8716))
    for (let i = 0; i < grove.length; i++) addTree(plant(grove[i], 5.2 + i * 0.73, 'grove', 2014 + i))
    // Deliberate openings hold a view across the water toward the old city.
    const frame: [number, number, number, Plant['species']][] = [
      [10.7, 4.4, 19, 'fir'],
      [14.2, 2, 21, 'birch'],
      [13.7, -3.7, 11, 'alder'],
      [-2.4, 3.4, 19, 'fir'],
      [-4.65, 1.25, 16, 'birch'],
      [-3, 6.8, 25, 'fir'],
      [15, -12.4, 18, 'fir'],
      [16, -13.7, 12, 'alder'],
      [-21, -8, 22, 'fir'],
      [-21.6, -11, 13, 'alder'],
      [-22.3, -14.3, 21, 'birch'],
      [-24, -17, 26, 'fir'],
      [-26, -28, 17, 'fir'],
      [-23, -24, 11, 'alder'],
      [7, -24, 1.9, 'shrub'],
    ]
    for (let [x, z, h, sp] of frame) addTree(plant({ x, z }, h, sp, Math.floor(r() * 10000)))
    const step = 3.96
    for (let s0 = -233; s0 < REGION.max + 220; s0 += step) {
      for (let x0 = -163; x0 < 163; x0 += step) {
        const x = x0 + step * r(),
          s = s0 + step * r(),
          z = -s
        const pt = { x, z }
        const bank = bankDistance(x, z)
        if (
          bank < 1.35 ||
          trailDistance(x, z) < 2.28 ||
          Math.abs(REGION.dam - s) < 4.4 ||
          distance(pt, FARM) < 13
        )
          continue
        if (
          (s > -11 && s < 31 && x > -27 && x < 16) ||
          (s > 0 && s < 81 && x < -9 && x > -1.19 * s - 8 && x < -0.11 * s)
        )
          continue
        if (s > 80 && s < 150 && x < middle(s) && x > FARM.x - 9) continue
        if (reserved.some((p) => distance(pt, p) < 5.6)) continue
        const woods = noise(x * 0.035, s * 0.038)
        const dense = (s > 151 && s < 321) || (s > 424 && s < 552)
        const chance = dense ? 0.65 : 0.37
        if (r() > (chance + 0.64 * (woods - 0.52)) * (bank < 4.5 ? 0.47 : 1)) continue
        const h = (6 + 12 * r() + 8 * woods) * (bank < 5 ? 0.83 : 1)
        const type = r() < 0.17 ? 'alder' : r() < 0.25 ? 'birch' : 'fir'
        addTree(plant(pt, h, type, Math.floor(r() * 100000)))
      }
    }
    for (let i = 0; i < 1300; i++) {
      const s = r() * 808 - 100
      const p = onBank(s, 1.39 + r() ** 1.9 * 24, r() > 0.5 ? 1 : -1)
      if (trailDistance(p.x, p.z) < 1.9 || reserved.some((q) => distance(q, p) < 2.9)) continue
      if (s > 86 && s < 145 && p.x < middle(s)) continue
      const size = 1 + r() * 2.2
      if (windfallTrack(p.x, p.z) < 0.46) addTree(plant(p, size, 'shrub', i + 5783))
    }
    // Establish subject, midground and skyline independently of the
    // inherited random stream. Existing trunks and saves keep their place.
    const colonnade: [number, number, number, Plant['species']][] = [
      [-18.2, -1.7, 21, 'fir'],
      [-16.5, -7.2, 13, 'alder'],
      [-18.32, -11.82, 24, 'fir'],
      [-15.53, -14.24, 15.8, 'birch'],
      [-21.4, -18.32, 19.3, 'alder'],
      [-17.6, -20.1, 25, 'fir'],
      [-14.24, -24.3, 21.6, 'fir'],
      [-16.1, -26.6, 15.8, 'alder'],
      [-19.41, -25.08, 16.2, 'fir'],
      [-12.9, -28.12, 20.9, 'fir'],
      [-13.76, -30.2, 14.6, 'alder'],
      [-17.87, -33.65, 23.2, 'fir'],
      [-10.27, -32.31, 15.3, 'birch'],
      [-11.43, -35.8, 12.08, 'alder'],
      [-10.71, -39.31, 21.02, 'fir'],
      [-12.01, -43.17, 13.3, 'alder'],
      [-2.9, -42.45, 14.14, 'birch'],
      [-4.1, -45.6, 17.5, 'fir'],
      [6.05, -5.51, 16.5, 'alder'],
      [3.93, -9.97, 18.2, 'fir'],
      [7.86, -12.8, 13.2, 'birch'],
      [12.8, -16.7, 20.6, 'fir'],
      [13.42, -20.08, 15.7, 'alder'],
      [10.9, -24.28, 19.5, 'fir'],
      [9.79, -27.87, 14.1, 'alder'],
      [8.21, -30.08, 22.4, 'fir'],
      [8.94, -34.79, 16.8, 'birch'],
      [3.17, -35.72, 14.8, 'alder'],
      [10.91, -39.97, 18.26, 'fir'],
      [12.04, -41.14, 19.33, 'fir'],
      [-19.87, -122.5, 14.8, 'alder'],
      [-20.36, -126.42, 16.7, 'fir'],
      [-21.96, -130.37, 22.6, 'fir'],
      [-25.89, -132.24, 12.3, 'birch'],
      [-29.69, -135.87, 14.7, 'alder'],
      [-37.46, -122.65, 19.4, 'fir'],
      [-42.65, -125.35, 14.9, 'alder'],
      [-43.44, -119.07, 20.1, 'fir'],
      [-37.36, -111.6, 16.4, 'birch'],
    ]
    const fringe = random(361761)
    for (let i = 0; i < 140; i++) {
      const s = fringe() * 59 + 1,
        p = onBank(s, 7.1 + fringe() * 24, -1)
      if (
        (s > 28 && Math.abs(p.x + (0.315 / 0.906) * (s - 22) - 1) < 6.4) ||
        Math.abs(p.x + (0.315 / 0.906) * s - 3.26) < 4.5
      )
        continue
      colonnade.push([
        p.x,
        p.z,
        7.4 + fringe() * 17.45,
        fringe() > 0.42 ? 'fir' : fringe() > 0.46 ? 'alder' : 'birch',
      ])
    }
    for (const [x, z, h, kind] of colonnade) {
      const pt = { x, z }
      // The distant skyline stays visible from the ridge through a
      // narrow opening in the west-bank foliage.
      if (z < -20 && z > -85 && Math.abs(x - (3.3 + z * 0.548)) < 0.056 * -z + 0.087 * h) continue
      if (trailDistance(x, z) < 1.43 || this.cylinders(x, z).some((q) => distance(q, pt) < 1.46 + q.r))
        continue
      addTree({ ...plant(pt, h, kind, Math.floor(1e6 * fringe())), riverside: true })
    }
  }
  private key(x: number, z: number) {
    return Math.floor(x / 10) + Math.floor(z / 10) * 100
  }
  cylinders(x: number, z: number) {
    let id = this.key(x, z),
      found: Plant[] = []
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const q = this.stems.get(id + i + j * 100)
        if (q) found.push(...q)
      }
    return found
  }
}
