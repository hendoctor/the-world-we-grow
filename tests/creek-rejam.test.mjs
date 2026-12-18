// A whole sequence from ordinary inputs. Only the initial viewing position
// is specified. The second load always receives the journal the first earned.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Adventure } from '../src/game/adventure.ts'
import { forward, perp } from '../src/game/collision.ts'
import { middle } from '../src/world/basin.ts'
import { land, plan } from './holds.mjs'
import { walkAt, tick, tug, timber, shale } from './bridge-scenes.mjs'

const outlet = (d) => -d.reach.field.current(middle(164) - 0.88, -164).z
const play = (push) => {
  const g = walkAt('lodged')
  const d = g.contacts.bodies
  tick(g, {}, 24)
  const seed = g.story.seed
  tick(g, tug, 190)
  assert.equal(g.traverse.mode, 'drag')
  assert(g.story.peel)
  const chapter = structuredClone(g.story)
  assert.equal(g.branch.target.anchor.h.id, timber)
  assert(!d.changed.has(shale))
  assert(d.changed.size >= 3 && d.reach.field.flux > 0.67)
  // As in Input.sample, keyboard W+A supplies two unit components.
  const f = forward(g.view.yaw),
    p = perp(f)
  tick(g, { ...tug, move: { x: f.x - p.x, z: f.z - p.z } }, push)
  assert.equal(g.traverse.mode, 'push')
  assert.equal(g.branch.target.anchor.h.id, timber)
  tick(g, { cancelReach: true })
  tick(g, {}, 1150)
  assert.equal(g.story.seed, seed)
  assert.equal(d.active.size, 0)
  const stone = plan.byId.get(shale)
  const moved = d.point(stone)
  assert(Math.hypot(stone.a.x - moved.x, stone.a.z - moved.z) > 2)
  assert.deepEqual(g.story, chapter)
  const result = { state: g.snapshot(), q: d.reach.field.flux, water: outlet(d) }
  d.dispose()
  return result
}
const approach = (sample, sideTicks = 22) => {
  const g = new Adventure(land, sample.state)
  const d = g.contacts.bodies,
    f = forward(g.view.yaw),
    p = perp(f)
  assert.deepEqual(g.snapshot().changes, sample.state.changes)
  assert(Math.abs(outlet(d) - sample.water) < 0.01)
  tick(g, { move: { x: -p.x, z: -p.z } }, sideTicks)
  tick(g, { move: f, sprint: true }, 360)
  tick(g, {}, 42)
  const result = { at: -g.actor.z, q: d.reach.field.flux, water: outlet(d) }
  assert.deepEqual(g.story, sample.state.chapter)
  d.dispose()
  return result
}
test('a short push catches the stone and reblocks the route. Another braced pull opens it again after reload', () => {
  const short = play(36),
    long = play(54)
  assert.deepEqual(short.state.point, long.state.point)
  assert.deepEqual(short.state.view, long.state.view)
  assert(short.q < 0.32 && short.water < 0.31)
  assert(long.q > 0.78 && long.water > 0.76)
  // The quicker Cedar takes 22 steps of the fixed clock to line up
  // with the inlet. After a short push the jam really needs a second
  // pull. A straight sprint cannot substitute for that second pull.
  const restored = new Adventure(land, short.state)
  const d = restored.contacts.bodies
  assert.equal(d.reach.passage, undefined)
  tick(restored, {}, 23)
  tick(restored, tug, 189)
  assert.equal(restored.traverse.mode, 'drag')
  assert.equal(restored.branch.target.anchor.h.id, timber)
  tick(restored, { cancelReach: true })
  tick(restored, {}, 730)
  assert.equal(d.active.size, 0)
  assert.notEqual(d.reach.passage, undefined)
  assert.deepEqual(restored.story, short.state.chapter)
  const reopened = { state: restored.snapshot(), water: outlet(d) }
  d.dispose()
  const jam = approach(short),
    direct = approach(long),
    secondPull = approach(reopened)
  assert(jam.at > 156.5 && jam.at < 158.5 && jam.q < 0.32)
  assert(direct.at > 164.4 && direct.q > 0.68)
  assert(secondPull.at > 168 && secondPull.q > 0.68)
  assert(secondPull.water - jam.water > 0.45)
})
