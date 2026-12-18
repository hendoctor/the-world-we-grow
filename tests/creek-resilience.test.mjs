// Geometry, contact budgets and replay safety beyond the authored pair.
// Deliberately synthetic journal setups are confined to these source tests.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { MeshBasicMaterial } from 'three'
import { ContactView, contactUniforms } from '../src/engine/contactView.ts'
import { StreamField, maxObstacles } from '../src/game/streamField.ts'
import { random } from '../src/game/math.ts'
import { isSnapshot } from '../src/game/storage.ts'
import { middle, width } from '../src/world/basin.ts'
import { reachStart, reachEnd, throat } from '../src/world/bridge.ts'
import { plan, land } from './holds.mjs'
import { walkAt, pullToRest, tick, tug, north, timber, shale } from './bridge-scenes.mjs'

const digest = (field) => createHash('sha256').update(field.pixels).digest('hex')
const clear = pullToRest().snapshot()
test('ordinary fallen wood across the portal changes flow again, drifts through and stays downstream', () => {
  // Synthetic starting pose ONLY. The following push, motion, current
  // response, collision with masonry, sleeping and reload use normal code.
  const h = plan.byId.get('limb/9041/-37960')
  assert(!h.lodged && !h.retain && h.mass === 59)
  const displaced = [h.id, 1945, 0, -158480, 0, 707, 0, 707, 0]
  const g = walkAt('inlet', { ...clear, changes: [...clear.changes, displaced] })
  const d = g.contacts.bodies,
    field = d.reach.field
  const flux = field.flux
  const quiet = walkAt('inlet', clear).contacts.bodies.reach.field
  assert(quiet.flux - flux > 0.32)
  const outlet = () => field.current(middle(164) - 0.88, -164)
  assert(-outlet().z < 0.35)
  // The athletic sprint reaches this timber in 30 ticks. Check on either
  // side of contact and stop beside the outlet to keep the live body in range.
  tick(g, north, 20)
  assert.equal(d.active.size, 0)
  tick(g, north, 24)
  assert(d.active.has(h.id))
  tick(g, north, 188)
  assert(g.actor.z < -161)
  assert(field.flux > flux + 0.28)
  const released = d.point(h)
  tick(g, {}, 700)
  assert(d.point(h).z < released.z - 1.1)
  assert(d.point(h).z < -163)
  assert.equal(d.active.size, 0)
  assert(-outlet().z > 0.76)
  const snapshot = g.snapshot()
  assert(isSnapshot(snapshot, land))
  const copy = walkAt('inlet', snapshot)
  assert.deepEqual(copy.snapshot().changes, snapshot.changes)
  assert.equal(digest(copy.contacts.bodies.reach.field), digest(field))
  assert.deepEqual(snapshot.chapter, clear.chapter)
  d.dispose()
})
test('obstacle order, prior layouts, degenerate segments and dry obstacles cannot leave stale current', () => {
  const field = new StreamField({ start: reachStart, end: reachEnd, centre: middle, width, throat })
  const dice = random(81238)
  field.solve([])
  const original = digest(field)
  for (let n = 0; n < 32; n++) {
    const count = 1 + Math.floor(dice() * maxObstacles)
    const bodies = Array.from({ length: count }, (_, k) => {
      const s = reachStart + dice() * (reachEnd - reachStart)
      const a = { x: middle(s) + (dice() - 0.5) * width(s) * 2.8, y: dice() * 0.66 - 0.43, z: -s }
      const b =
        k % 2 ? a : { x: a.x + dice() * 2.9 - 1.45, y: a.y + dice() * 0.4 - 0.2, z: a.z + dice() * 1.6 - 0.8 }
      return { a, b, radius: dice() * 0.38 + 0.07, halfHeight: 0.19, solidity: 0.35 + dice() * 0.65 }
    })
    field.solve(bodies)
    const hash = digest(field)
    assert(field.flux >= 0.139 && field.flux <= 1)
    field.solve(bodies.toReversed())
    assert.equal(digest(field), hash)
    for (let i = 0; i < 80; i++) {
      const s = reachStart - 2 + dice() * (reachEnd - reachStart + 4)
      const p = field.current(middle(s) + (dice() - 0.5) * width(s) * 3, -s)
      assert(Object.values(p).every(Number.isFinite))
      assert(p.z <= 0 && p.z >= -2.401)
      assert(p.foam >= 0 && p.foam <= 1 && p.cover >= 0 && p.cover <= 1)
    }
    field.solve(bodies.map(({ a, b, ...other }) => ({ ...other, a: { ...a, y: 5 }, b: { ...b, y: 5 } })))
    assert.equal(digest(field), original)
  }
})
test('reset during a live pull drops contacts and restores the original channel, even after a partial save', () => {
  const original = walkAt('lodged')
  const hash = digest(original.contacts.bodies.reach.field)
  let openHash
  for (const t of [13, 38, 46, 74, 148, 255]) {
    const g = walkAt('lodged')
    tick(g, tug, t)
    const d = g.contacts.bodies
    if (t >= 74) assert(d.active.has(timber))
    const pending = g.snapshot()
    assert(isSnapshot(pending, land))
    const copy = walkAt('lodged', pending)
    tick(copy, {}, 740)
    assert.equal(copy.contacts.bodies.active.size, 0)
    if (t >= 74) assert(copy.contacts.bodies.changed.has(timber))
    for (const a of [g, copy]) {
      const chapter = structuredClone(a.story)
      a.restoreScenery()
      const b = a.contacts.bodies
      assert(!a.branch.busy && !b.active.size && !b.falling.size)
      assert(!b.trail.water.length && !b.trail.plants.length)
      assert.deepEqual(a.story, chapter)
      // The chapter learns about a real opening. Once that happens, reset
      // parks the same five pieces on the bank, including when a saved pull
      // finishes moving only after reload.
      if (chapter.peel) {
        assert.equal(b.changed.size, 5)
        assert(b.changed.has(timber))
        assert(b.reach.passage !== undefined)
        assert(b.reach.field.flux > 0.78)
        openHash ??= digest(b.reach.field)
        assert.notEqual(openHash, hash)
        assert.equal(digest(b.reach.field), openHash)
      } else {
        assert.equal(b.changed.size, 0)
        assert.equal(digest(b.reach.field), hash)
      }
      tick(a, {}, 25)
      assert.equal(a.snapshot().changes?.length, chapter.peel ? 5 : undefined)
      assert.equal(a.motion.landingImpulse, 0)
      assert(isSnapshot(a.snapshot(), land))
    }
  }
})
test('damaged, duplicate or unknown transforms do not replace a valid sleeping pose or affect saved progress', () => {
  const fake = [shale, 1234, 0, -157000, 0, 0, 0, 1000, 0]
  const changes = [
    null,
    {},
    [shale],
    ['missing', ...fake.slice(1)],
    [shale, 1, 1, -157000, 0, 0, 0, 0, 0],
    [shale, 0, 0, -1e9, 0, 0, 0, 1000, 0],
    [shale, 0, 800000, -157000, 0, 0, 0, 1000, 0],
    [shale, 0, 0, -157000, 0, 0, 0, 1000, 8],
    [shale, 123.7, 0, -157000, 0, 0, 0, 1000, 0],
    ...clear.changes,
    [timber, ...fake.slice(1)],
  ]
  const copy = walkAt('inlet', { ...clear, changes })
  assert.deepEqual(copy.snapshot().changes, clear.changes)
  assert.equal(
    digest(copy.contacts.bodies.reach.field),
    digest(walkAt('inlet', clear).contacts.bodies.reach.field),
  )
  assert.deepEqual(copy.story, clear.chapter)
})
test('contact rendering respects reduced motion, shared buffers and the software budget', () => {
  const g = walkAt('shoal'),
    trail = g.contacts.bodies.trail
  const m = new MeshBasicMaterial(),
    light = contactUniforms()
  const v = new ContactView({ city: m }, light)
  const pos = v.spray.geometry.getAttribute('position')
  const pixels = light.reachFlow.value.image.data
  const hit = {
    at: 0,
    position: { x: g.actor.x, y: 0, z: g.actor.z },
    direction: { x: 0, y: -1, z: 0 },
    velocity: { x: 0, y: -8, z: 0 },
    kg: 118,
    motion: 'landing',
    material: 'water',
  }
  for (let i = 0; i < 15; i++) trail.hit(hit)
  trail.advance(0.08)
  v.update(g, 'software', false)
  assert.equal(light.rippleCount.value, 5)
  assert(v.spray.visible)
  assert.equal(v.spray.geometry.drawRange.count, 50 * 108)
  assert.equal(pixels.byteLength, 24576)
  const generation = light.reachFlow.value.version
  v.update(g, 'fine', false)
  assert.equal(light.rippleCount.value, 6)
  assert.equal(v.spray.geometry.drawRange.count, 76 * 108)
  assert.equal(pos, v.spray.geometry.getAttribute('position'))
  assert(Array.from(pos.array).every(Number.isFinite))
  assert.equal(light.reachFlow.value.version, generation)
  v.update(g, 'fine', true)
  assert(!v.spray.visible)
  assert(light.rippleCount.value > 0)
  trail.advance(3)
  v.update(g, 'light', false)
  assert.equal(light.rippleCount.value, 0)
  assert(!v.spray.visible)
  assert.equal(light.reachFlow.value.image.data, pixels)
  light.reachFlow.value.dispose()
  v.spray.geometry.dispose()
  v.leaves.mesh.geometry.dispose()
  m.dispose()
})
