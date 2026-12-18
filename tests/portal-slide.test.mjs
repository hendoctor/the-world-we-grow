import test from 'node:test'
import assert from 'node:assert/strict'
import { pullToRest, tick, walkAt } from './bridge-scenes.mjs'
import { soffit, trunkHeight } from '../src/game/bridge.ts'
import { radius } from '../src/game/motion.ts'
import { axisX } from '../src/world/bridge.ts'

test('diagonal stick input slides along the stone face until the whole crown fits', () => {
  const a = pullToRest()
  const state = a.snapshot()
  a.contacts.bodies.dispose()
  for (const [x, n] of [
    [1.14, 155.15],
    [1.22, 155.15],
    [3.93, 155.15],
    [1.18, 166.85],
    [3.91, 166.85],
  ]) {
    const inward = Math.sign(axisX - x)
    const direction = Math.sign(n - 161)
    const g = walkAt({ x, z: -n, yaw: 0, pitch: -0.2 }, state)
    const p = g.actor
    const check = () =>
      assert(
        p.y + trunkHeight <= soffit(p.x, p.z, radius) + 1e-4,
        JSON.stringify([x, n, p.x, -p.z, p.y, soffit(p.x, p.z, radius)]),
      )
    const head = { sprint: true, move: { x: 0, z: direction } }
    const angle = { sprint: true, move: { x: 0.48 * inward, z: 0.877 * direction } }
    for (let i = 0; i < 90; i++) {
      tick(g, head)
      check()
    }
    const held = p.x
    assert((p.z + 161) * direction < -2.61, JSON.stringify([x, n, p.x, -p.z]))
    for (let i = 0; i < 36; i++) {
      tick(g, angle)
      check()
    }
    assert((p.x - held) * inward > 0.35, 'Glued to pier at ' + [x, n, p.x, -p.z])
    for (let i = 0; i < 132; i++) {
      tick(g, head)
      check()
    }
    assert((p.z + 161) * direction > 3.25, 'Blocked after correction at ' + [x, n, p.x, -p.z])
    g.contacts.bodies.dispose()
  }
})
