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
