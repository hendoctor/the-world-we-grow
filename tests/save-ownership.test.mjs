import assert from 'node:assert/strict'
import test from 'node:test'
import { Adventure } from '../src/game/adventure.ts'
import { Saves, browserStore, prefix, legacyPrefix } from '../src/game/storage.ts'
import { Basin } from '../src/world/landmarks.ts'

const land = new Basin()
const walk = new Adventure(land)
walk.start()
const start = walk.snapshot()
walk.contacts.bodies.dispose()
const rescued = {
  ...start, hero: 'redwood',
  chapter: { ...start.chapter, heard: true, peel: true, farm: true, brace: true, seed: 'held' },
}
const record = (revision, state) => JSON.stringify({ schema: 1, terrain: 2, revision, state })

// Each tab calls the game's real localStorage adapter, then keeps its own
// reader. Both tabs refer to the same origin's keys, as in a browser.
function origin(t) {
  const slots = new Map()
  const localStorage = {
    getItem: key => slots.get(key) ?? null,
    setItem: (key, value) => { slots.set(key, value) },
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  })
  function tab() {
    const adapter = browserStore()
    assert.equal(adapter, localStorage)
    return new Saves(land, adapter)
  }
  return { slots, localStorage, tab }
}

for (const occupied of [false, true]) {
  test((occupied ? 'Continue' : 'an empty title') + ' cannot replace a later walk on Skip, Pause or pagehide', t => {
    const { slots, tab } = origin(t)
    if (occupied) {
      slots.set(prefix + 'a', record(17, start))
      slots.set(prefix + 'b', record(18, start))
    }
    const stale = tab(), active = tab()
    assert.deepEqual(stale.read(), occupied ? start : undefined)
    assert.deepEqual(active.read(), occupied ? start : undefined)
    assert(active.write(rescued))
    assert(active.write(rescued))
    assert(active.write(rescued))
    const kept = [...slots]
    const attempts = [stale.write(start), stale.write(start), stale.write(start)]
    assert.deepEqual(tab().read(), rescued, 'the winged seed and guardian must survive')
    assert.deepEqual([...slots], kept)
    assert.deepEqual(attempts, [false, false, false])
    assert(stale.failed)
    assert(active.write(rescued))
  })
}

test('a newer legacy walk remains authoritative until a draft is actually saved', t => {
  const { slots, tab } = origin(t)
  const { hero, ...legacy } = start
  slots.set(legacyPrefix + 'a', record(8, legacy))
  const stale = tab()
  assert.deepEqual(stale.read(), legacy)
  slots.set(legacyPrefix + 'b', record(9, rescued))
  const kept = [...slots]
  assert.equal(stale.write(start), false)
  assert.deepEqual([...slots], kept)
  const current = tab()
  assert.deepEqual(current.read(), rescued)
  assert(current.write(rescued))
  slots.set(legacyPrefix + 'a', record(20, legacy))
  assert(current.write(rescued))
  assert.deepEqual(tab().read(), rescued)
})

test('a fresh confirmation may replace a walk, but browsing or cancelling gives the previous tab no new rights', t => {
  const { slots, tab } = origin(t)
  const first = tab(), stale = tab()
  first.read()
  stale.read()
  assert(first.write(rescued))
  const kept = [...slots]
  const cancelled = tab()
  assert.deepEqual(cancelled.read(), rescued)
  assert.equal(stale.write(start), false)
  assert.deepEqual([...slots], kept)
  const confirmed = tab()
  assert.deepEqual(confirmed.read(), rescued)
  assert(confirmed.write(start))
  assert.deepEqual(tab().read(), start)
  assert.equal(first.write(rescued), false)
  assert.deepEqual(tab().read(), start)
})

test('revision ties, future schemas and deleted walks do not give a stale tab write access', t => {
  const { slots, tab } = origin(t)
  for (const replacement of [record(8, rescued), JSON.stringify({ schema: 77, revision: 91 }), null]) {
    slots.set(prefix + 'a', record(8, start))
    const current = tab()
    assert.deepEqual(current.read(), start)
    if (replacement === null) slots.delete(prefix + 'a')
    else slots.set(prefix + 'a', replacement)
    const kept = [...slots]
    assert.equal(current.write(start), false)
    assert.deepEqual([...slots], kept)
  }
})

test('a pending Start again loses consent when the latest slot changes during the prompt', t => {
  const { slots, tab } = origin(t)
  const active = tab()
  assert(active.write(start))
  const pending = tab()
  assert.deepEqual(pending.read(), start)
  assert(active.write(rescued))
  const kept = [...slots]
  assert(pending.stale())
  assert(!pending.write(start))
  assert.deepEqual([...slots], kept)
  const renewed = tab()
  assert.deepEqual(renewed.read(), rescued)
  assert(!renewed.stale())
  assert(renewed.write(start))
  assert.equal(renewed.revision, 3)
  assert.deepEqual(tab().read(), start)
})

test('a storage outage permits a practice visit without risking either unknown slot', t => {
  const { slots, tab, localStorage } = origin(t)
  slots.set(prefix + 'a', record(4, start))
  slots.set(prefix + 'b', record(5, rescued))
  const kept = [...slots]
  const get = localStorage.getItem
  localStorage.getItem = key => {
    if (key === prefix + 'b') throw Error('Temporarily unavailable')
    return get(key)
  }
  const practice = tab()
  assert.deepEqual(practice.read(), start)
  assert(practice.failed)
  localStorage.getItem = get
  assert(!practice.write(start))
  assert.deepEqual([...slots], kept)
  assert.deepEqual(tab().read(), rescued)
})

test('a transient write failure keeps the last good slot and allows retry with no intervening changes', t => {
  const { slots, tab, localStorage } = origin(t)
  const owner = tab()
  assert(owner.write(start))
  const kept = [...slots], set = localStorage.setItem
  localStorage.setItem = () => { throw Error('Quota exceeded') }
  assert(!owner.write(rescued))
  assert(owner.failed && !owner.conflict)
  assert.deepEqual([...slots], kept)
  localStorage.setItem = set
  assert(owner.write(rescued))
  assert(!owner.failed)
  assert.equal(owner.revision, 2)
  assert.deepEqual(tab().read(), rescued)
})

test('an unrelated preference, a fresh legacy write after migration and a corrupt fallback leave the draft writable', t => {
  const { slots, tab } = origin(t)
  slots.set(prefix + 'b', '{')
  slots.set(prefix + 'a', record(22, rescued))
  const owner = tab()
  assert.deepEqual(owner.read(), rescued)
  slots.set(legacyPrefix + 'a', record(300, start))
  slots.set('contrast', 'high')
  assert(!owner.stale())
  assert(owner.write(rescued))
  assert(owner.write(rescued))
  assert.equal(owner.revision, 24)
  assert.equal(slots.size, 4)
  assert.equal(slots.get(legacyPrefix + 'a'), record(300, start))
  assert.deepEqual(tab().read(), rescued)
})

test('a writer with no initial read cannot claim occupied or unsupported slots', t => {
  const { slots, tab } = origin(t)
  const future = JSON.stringify({ schema: 2, revision: 67, payload: 'x'.repeat(41000) })
  slots.set(prefix + 'a', future)
  slots.set(prefix + 'b', record(7, rescued))
  assert(!tab().write(start))
  const owner = tab()
  assert.deepEqual(owner.read(), rescued)
  assert(owner.write(start))
  assert.equal(slots.get(prefix + 'a'), future)
  assert.deepEqual(tab().read(), start)
})

test('a record that cannot be read back must not replace a valid slot', t => {
  const { slots, tab } = origin(t)
  const owner = tab()
  assert(owner.write(rescued))
  const kept = [...slots]
  assert(!owner.write({ ...start, extra: 'x'.repeat(40000) }))
  assert.deepEqual([...slots], kept)
  assert.deepEqual(tab().read(), rescued)
  slots.set(prefix + 'b', record(Number.MAX_SAFE_INTEGER, rescued))
  const full = tab()
  assert.deepEqual(full.read(), rescued)
  assert(!full.write(start))
  assert.deepEqual(tab().read(), rescued)
})
