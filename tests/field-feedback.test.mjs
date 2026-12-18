import test from 'node:test'
import assert from 'node:assert/strict'
import { surfaceName, pullAdvice } from '../src/interface/footing.ts'
import { walkAt, tick, timber } from './bridge-scenes.mjs'
import { plan } from './holds.mjs'

test('a foothold that cannot carry the load never suggests an impossible grip', () => {
  const h = plan.byId.get(timber)
  for (const u of [0, 0.5, 0.96, 1]) {
    assert.match(pullAdvice(h, u, 'stone', 0.5, 0), /stone/)
    assert.match(pullAdvice(h, u, 'water', 0.5, 0), /creek/)
  }
  assert.match(pullAdvice(h, 1, 'earth', 0.5, 0), /give/)
  assert.match(pullAdvice(h, 0.5, 'earth', 0.5, 0), /cone/)
  assert.equal(surfaceName(h, false), 'Lodged alder')
  assert.equal(surfaceName(h, true), 'Loose alder')
  assert.equal(h.name, 'Lodged alder')
})
test('a deliberate cone attempt gets temporary feedback that cannot use the winged seed', () => {
  for (const [site, result] of [
    ['lodged', 'joined'],
    ['wading', 'soil'],
  ]) {
    const g = walkAt(site),
      seed = g.story.seed
    tick(g, { plant: true })
    assert.equal(g.creek.note?.kind, result)
    assert.equal(!!g.creek.anchor, result === 'joined')
    tick(g, {}, 121)
    assert.equal(g.creek.note, undefined)
    assert.equal(g.story.seed, seed)
    assert(!('note' in g.snapshot()))
    g.contacts.bodies.dispose()
  }
})
