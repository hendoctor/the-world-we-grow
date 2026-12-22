import assert from 'node:assert/strict'
import test from 'node:test'
import { Adventure } from '../src/game/adventure'
import { Saves, prefix, legacyPrefix } from '../src/game/storage'
import { Basin } from '../src/world/landmarks'

const make = () => {
  const m = new Map<string, string>()
  const storage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      m.set(k, v)
    },
  }
  const basin = new Basin()
  const a = new Adventure(basin)
  a.start()
  const old = a.snapshot()
  const rec = (revision: number, state = old) => JSON.stringify({ schema: 1, terrain: 2, revision, state })
  return { m, storage, basin, old, rec }
}

test('the draft reads both previous slots once, writes only its own and keeps new fields through downgrade', () => {
  const { m, storage, basin, old, rec } = make()
  m.set(legacyPrefix + 'a', rec(137))
  m.set(legacyPrefix + 'b', '{')
  const untouched = [...m]
  const draft = new Saves(basin, storage)
  assert.deepEqual(draft.read(), old)
  assert.deepEqual([...m], untouched)
  assert.equal(draft.revision, 137)
  const next = {
    ...old,
    view: { ...old.view, first: true },
    wildlife: [[11, 18, 1] as [number, number, number]],
  }
  for (let i = 0; i < 3; i++) assert(draft.write(next))
  for (const [k, raw] of untouched) assert.equal(m.get(k), raw)
  assert(m.has(prefix + 'a') && m.has(prefix + 'b'))
  // A later v4 walk may have a higher revision. It cannot supersede
  // the candidate's own saves or strip the world and wildlife records.
  m.set(legacyPrefix + 'b', rec(1500))
  assert.deepEqual(new Saves(basin, storage).read(), next)
})
test('newer schemas remain reserved in both namespaces', () => {
  const { m, storage, basin, old, rec } = make()
  m.set(legacyPrefix + 'a', rec(9))
  const future = JSON.stringify({ schema: 29, revision: 500 })
  m.set(legacyPrefix + 'b', future)
  m.set(prefix + 'a', future)
  const draft = new Saves(basin, storage)
  assert.deepEqual(draft.read(), old)
  assert(draft.write(old))
  assert.equal(m.get(prefix + 'a'), future)
  assert.equal(m.get(legacyPrefix + 'b'), future)
  assert.equal(m.get(legacyPrefix + 'a'), rec(9))
  assert.equal(JSON.parse(m.get(prefix + 'b')!).revision, 10)
})

test('a walk without a guardian or with an unknown id stays readable as Cedar', () => {
  const { m, storage, basin, old } = make()
  const { hero, ...original } = old
  assert.equal(hero, 'cedar')
  for (const state of [original, { ...original, hero: 'other' }, { ...original, hero: null }]) {
    const raw = JSON.stringify({ schema: 1, revision: 17, terrain: 2, state })
    m.set(prefix + 'a', raw)
    const reader = new Saves(basin, storage)
    const saved = reader.read()
    assert(saved)
    const walk = new Adventure(basin, saved)
    assert.equal(walk.actor.id, 'cedar')
    assert.deepEqual(walk.snapshot(), old)
    assert.equal(m.get(prefix + 'a'), raw)
    assert.equal(m.size, 1)
    walk.contacts.bodies.dispose()
  }
})
test('Continue and the backup slot recover the guardian that belongs to each checkpoint', () => {
  const { m, storage, basin, old } = make()
  const writer = new Saves(basin, storage)
  const redwood = { ...old, hero: 'redwood' as const, view: { ...old.view, first: true } }
  assert(writer.write(redwood))
  const continued = new Adventure(basin, new Saves(basin, storage).read())
  assert.equal(continued.actor.id, 'redwood')
  assert.deepEqual(continued.snapshot(), redwood)
  continued.actor.id = 'cedar'
  const next = continued.snapshot()
  assert.deepEqual(next, { ...redwood, hero: 'cedar' })
  assert(writer.write(next))
  const keep = new Saves(basin, storage)
  assert.deepEqual(keep.read(), next)
  assert.equal(keep.revision, 2)
  m.set(prefix + 'b', '{"schema":1')
  const damaged = [...m]
  const backup = new Saves(basin, storage)
  assert.deepEqual(backup.read(), redwood)
  assert.equal(backup.revision, 1)
  assert.deepEqual([...m], damaged)
  continued.contacts.bodies.dispose()
})
