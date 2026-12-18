import { distance, type XZ } from './math'
import { inBounds } from '../world/basin'
import { grove } from '../world/landmarks'
import { channels, type Goal } from './route'

export interface Waterways {
  /** Ordered, thinned centres of root runs in ground space. */
  paths: XZ[][]
  drawing: number
}
export const newWaterways = (): Waterways => ({ paths: [[], [], []], drawing: -1 })
export const endpoints: Goal[] = channels.map((g, i) => ({
  ...g,
  pos: grove[i],
  range: 3.3,
  name: ['The ash', 'The alder', 'The young cedar'][i],
  prompt: 'Join the roots',
  objective: 'Carry the creek to the ' + ['ash', 'alder', 'young cedar'][i],
  hint: 'Walk to the thirsty tree. Your roots will follow the path you take. Brace beside its trunk to share the water.',
}))
export const copyPoint = (p: XZ): XZ => ({ x: p.x, z: p.z })
export function recordTrace(path: XZ[], point: XZ) {
  if (!path.length) return
  const last = path[path.length - 1]
  if (distance(last, point) < 0.82 || distance(point, path[0]) > 42) return
  // Fold a returning root into itself when crossing a place already grown.
  const near = path.findIndex((p) => distance(point, p) < 1.07)
  if (near >= 0 && near < path.length - 2) path.length = near + 1
  if (path.length >= 56) {
    for (let k = 2; k < path.length; k += 2) path[k / 2] = path[k]
    path.length = 28
  }
  path.push(copyPoint(point))
}
export function validWaterways(input: unknown, mask: number) {
  if (!input || typeof input !== 'object') return false
  const w = input as Waterways
  if (
    !Number.isInteger(w.drawing) ||
    w.drawing < -1 ||
    w.drawing > 2 ||
    !Array.isArray(w.paths) ||
    w.paths.length !== 3
  )
    return false
  for (let i = 0; i < 3; i++) {
    const path = w.paths[i]
    const complete = !!(mask & (1 << i))
    if (!Array.isArray(path) || path.length > 60 || (w.drawing === i && complete)) return false
    if (complete || i === w.drawing) {
      if (
        path.length === 0 ||
        path.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.z) || !inBounds(p.x, p.z))
      )
        return false
      if (distance(path[0], channels[i].pos) > 0.01 || path.some((p) => distance(path[0], p) > 42.1))
        return false
      if (complete && distance(path[path.length - 1], grove[i]) > 0.01) return false
    } else if (path.length) return false
  }
  return true
}
