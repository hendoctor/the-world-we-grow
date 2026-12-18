import { FARM } from './basin'
import type { Barrier } from '../game/contracts'
import type { XZ } from '../game/math'

// Each new solid lies inside the old 3.95 m capsule or the old tray rows.
// Every safe v1 position is therefore still on the accessible side of a wall.
export const end = 4.4,
  side = 3,
  sill = 0.82,
  head = 3.37,
  plate = 4.08
export const eastDoor = 1.38,
  porchDoor = 1.29
export const windows = [-2.96, 0, 2.96]
export const farmLocal = (x: number, z: number): XZ => ({ x: x + FARM.x, z: z + FARM.z })
export const houseBounds = (pt: XZ, pad = 0) =>
  Math.abs(pt.x - FARM.x) < end + pad && Math.abs(pt.z - FARM.z) < side + pad
// Rendered openings and grip tests share this single architectural plan.
// Values are horizontal limits, lower edge and upper edge in local metres.
export type Opening = [number, number, number, number]
export const rear: Opening[] = windows.map((x) => [x - 1.12, x + 1.12, sill, head])
export const front: Opening[] = [
  [-3.75, -2.03, 1.08, 3.24],
  [-porchDoor, porchDoor, 0, 3.74],
  [2.03, 3.75, 1.08, 3.24],
]
export const west: Opening[] = [[-1.38, 1.38, 1.34, 3.29]]
export const east: Opening[] = [[-eastDoor, eastDoor, 0, 3.76]]
export function woodAt(w: Barrier, p: XZ, y: number) {
  const alongX = w.a.z === w.b.z
  const run = alongX ? p.x - FARM.x : p.z - FARM.z
  const openings = alongX ? (p.z < FARM.z ? rear : front) : p.x < FARM.x ? west : east
  const gap = openings.find(
    ([l, r, b, t]) => run > l + 0.066 && run < r - 0.066 && y > b + 0.06 && y < t - 0.06,
  )
  if (!gap) return run
  // Window sashes have a narrow vertical mullion. Otherwise use the
  // nearest jamb. The feet can still slide along the face on the way up.
  const [l, r] = gap,
    mid = (l + r) * 0.5
  if (Math.abs(run - mid) < 0.28 && gap[2] > 0) return mid
  return run < mid ? l : r
}
export const houseSolids: Barrier[] = []
const span = (ax: number, az: number, bx: number, bz: number, r = 0.14, h = 4.2) => {
  houseSolids.push({ a: farmLocal(ax, az), b: farmLocal(bx, bz), r, height: h, tag: 'farm' })
}
span(-end, -side, end, -side)
span(-end, -side, -end, side)
span(-4.72, 1.73, -4.72, 2.19, 0.37, 6.86)
for (const sign of [-1, 1]) {
  span(end, sign * eastDoor, end, sign * side)
  span(sign * porchDoor, side, sign * end, side)
}
span(-3.96, -1.92, -3.96, 1.89, 0.49, 1.55)
span(2.04, 2.55, 3.8, 2.55, 0.43, 1.15)
span(-3.76, 2.54, -2.72, 2.54, 0.47, 1.16)

export const trayRanges = [
  [-10, -4.27],
  [3.37, 9.1],
] as const

// Approaching from the ditch, the gap between the seed flats and the east
// threshold line up. Move the optional guide through it when leaving the room.
export function houseExit(p: XZ): XZ | undefined {
  const x = p.x - FARM.x,
    z = p.z - FARM.z
  if (x < -end + 0.48 || x > 18.8 || (Math.abs(z) > side - 0.47 && (x < end - 0.35 || Math.abs(z) > 2.05)))
    return
  if (x < end - 0.66 && Math.abs(z) > 0.97) return farmLocal(Math.min(x + 1.7, end - 1.0), 0)
  return farmLocal(20, 0)
}
