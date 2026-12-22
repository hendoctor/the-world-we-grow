// Ground checkpoints only. Changes/quest progress, if supplied, must come
// from a previous real save. No synthetic grip, velocity or story completion.
import assert from 'node:assert/strict'
import { Adventure } from '../src/game/adventure.ts'
import { rest } from '../src/game/contracts.ts'
import { spawn, traits } from '../src/game/motion.ts'
import { isSnapshot } from '../src/game/storage.ts'
import { pointAt } from '../src/world/inventory.ts'
import { bridgeLog, bridgeStone, axisX } from '../src/world/bridge.ts'
import { land, plan } from './holds.mjs'

export const timber = bridgeLog,
  shale = bridgeStone
const firstWalk = new Adventure(land)
firstWalk.start()
const empty = firstWalk.snapshot()
export const sites = {
  lodged: { x: 3.5, z: -153.5, target: timber, u: 0.91 },
  middle: { x: 3.5, z: -153.5, target: timber, u: 0.5 },
  wading: { x: 1.87, z: -154.5, target: timber, u: 0.91 },
  stone: { x: -0.35, z: -155.58, target: shale },
  inlet: { x: 1.68, z: -155.1, yaw: 0, pitch: -0.073 },
  outlet: { x: 1.08, z: -164.82, yaw: 2.87, pitch: -0.53 },
  bank: { x: -0.28, z: -156.62, yaw: 0.76, pitch: -0.55 },
  approach: { x: axisX, z: -156, yaw: 0, pitch: -0.11 },
  creek: { x: 2.88, z: -150, yaw: 0, pitch: -0.78, first: false },
  shoal: { x: 2.41, z: -150, yaw: 0, pitch: -0.97, first: false },
  farm: { x: -28.35408, z: -115.83274, yaw: -2.35619, pitch: 0.027, first: false },
}
export function record(site, previous = empty, extra = {}) {
  const {
    x,
    z,
    target,
    u = 0.5,
    first = true,
    ...look
  } = { ...(typeof site === 'string' ? sites[site] : site), ...extra }
  const point = { x, z }
  let { yaw, pitch } = look
  if (target) {
    const a = spawn(point)
    const h = plan.byId.get(target)
    const p = pointAt(h.a, h.b, u)
    if (h.stone) p.y += h.stone.h * 0.83
    yaw = Math.atan2(p.x - x, z - p.z)
    pitch = Math.atan2(p.y - a.y - traits(a.growth).eyes, Math.hypot(p.x - x, z - p.z))
  }
  const state = { ...structuredClone(previous), point, view: { yaw, pitch, first } }
  delete state.perch
  assert(isSnapshot(state, land), 'valid accessible ground at ' + JSON.stringify(point))
  return { schema: 1, terrain: 2, revision: 1, state }
}
export function walkAt(site, previous, extra) {
  return new Adventure(land, record(site, previous, extra).state)
}
export function tick(g, patch = {}, count = 1) {
  for (let n = 0; n < count; n++)
    g.tick({ route: 'solo', actor: g.actor.id, intent: { ...rest(), yaw: g.view.yaw, ...patch } })
}
export const tug = { brace: true, reach: true },
  north = { move: { x: 0, z: -1 }, sprint: true }
export function pullToRest() {
  const g = walkAt('lodged')
  tick(g, tug, 190)
  tick(g, { cancelReach: true }, 1)
  tick(g, {}, 610)
  return g
}
