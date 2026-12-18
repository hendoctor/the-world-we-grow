import test from 'node:test'
import assert from 'node:assert/strict'
import { walkAt, tick, tug, timber } from './bridge-scenes.mjs'

test('planting and building tension spreads work before a heavy yield, in the exact immediate order', () => {
  const staged = walkAt('lodged'),
    immediate = walkAt('lodged')
  const d = staged.contacts.bodies,
    other = immediate.contacts.bodies
  try {
    tick(staged, { brace: true }, 39)
    tick(immediate, { brace: true }, 39)
    assert(!d.world)
    let prior = 0,
      seen = 0
    for (let n = 0; n < 26; n++) {
      tick(staged, tug)
      tick(immediate, tug)
      if (other.staged) other.dispose()
      if (!d.staged) continue
      const next = d.staged.next
      assert(next - prior <= 10)
      prior = next
      seen++
      assert.equal(d.changed.size, 0)
      assert.equal(d.active.size, 0)
    }
    assert(seen >= 10)
    assert.equal(prior, d.staged.list.length)
    tick(staged, tug, 205)
    tick(immediate, tug, 205)
    assert(!d.staged)
    assert(staged.story.peel)
    assert.deepEqual(staged.snapshot(), immediate.snapshot())
  } finally {
    d.dispose()
    other.dispose()
  }
})

test('a cancelled or moving grip cannot leave a partial world on the next contact', () => {
  for (const way of ['cancel', 'move', 'immediate']) {
    const g = walkAt('lodged'),
      d = g.contacts.bodies
    try {
      tick(g, { brace: true }, 39)
      for (let i = 0; i < 12; i++) d.tick(g.actor, false, timber)
      assert(d.staged)
      assert(d.staged.next < d.staged.list.length)
      const old = d.world
      if (way === 'cancel') d.tick(g.actor, false)
      if (way === 'move') g.actor.x += 1.5
      d.prepare(g.actor)
      assert(!d.staged)
      assert.equal(d.world === old, way === 'immediate')
      assert.equal(d.changed.size, 0)
      assert(d.liveIsland)
      assert(d.pieces.has(timber))
    } finally {
      d.dispose()
    }
  }
})
