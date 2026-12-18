import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { initial, phase, flowing, hint, available, validSave, step } from '../src/game/chapter.ts'
const c = JSON.parse(readFileSync(new URL('../src/game/chapter.json', import.meta.url)))
const seconds = (items) => items.reduce((n, i) => n + i.seconds, 0)
assert.equal(seconds(c.intro), 9)
assert.equal(seconds(c.intro) + seconds(c.beats), 600)
assert.equal(c.targetMinutes, 10)
assert.equal(c.id, initial.id)
assert.equal(c.version, initial.version)
assert.deepEqual(
  c.cycle.map((x) => x.stage),
  ['still', 'gather', 'shower', 'drain'],
)
assert.deepEqual(
  c.beats.map((x) => x.phase),
  ['listen', 'trace', 'open', 'carry', 'plant'],
)
for (const x of [...c.intro, ...Object.values(c.actions), c.flow, ...c.cycle]) assert.ok(x.caption?.trim())
const start = { kind: 'start', actor: 'cedar' }
const enter = (site, actor = 'cedar') => ({ kind: 'enter', actor, site })
const tap = (action, actor = 'cedar', site = c.actions[action].site) => ({ kind: 'tap', actor, site, action })
const send = (s, e) => step(c, s, e)
const run = (events, s = initial) => events.reduce((s, e) => send(s, e).state, s)
const solo = [start, enter('pipe'), enter('furrow'), tap('brace'), tap('peel'), tap('take'), tap('sow')]
const end = run(solo)
assert.deepEqual(
  solo.map((_, i) => phase(run(solo.slice(0, i + 1)))),
  ['listen', 'trace', 'open', 'open', 'carry', 'plant', 'roam'],
)
const types = ['brace', 'peel', 'take', 'sow']
const places = ['furrow', 'pipe', 'bend', 'shelter']
const actors = ['cedar', 'redwood']
const commands = [
  start,
  ...actors.flatMap((a) => places.flatMap((p) => [enter(p, a), ...types.map((t) => tap(t, a, p))])),
]
const encode = JSON.stringify
const states = new Map([[encode(initial), initial]])
const phases = new Set()
let edges = 0
for (const s of states.values()) {
  Object.freeze(s)
  assert.equal(validSave(JSON.parse(encode(s))), true)
  phases.add(phase(s))
  // A single Cedar must be able to finish from every reachable snapshot.
  let finish = send(s, start).state
  for (let i = 0; i < 4 && phase(finish) !== 'roam'; i++)
    finish = send(finish, tap(available(finish, 'cedar')[0])).state
  assert.equal(phase(finish), 'roam')
  for (const e of commands) {
    const { state: n, effects } = send(s, e)
    edges++
    assert.deepEqual(send(s, e), { state: n, effects })
    assert.deepEqual(send(n, e), { state: n, effects: [] })
    assert.ok(validSave(n))
    if (
      e.kind === 'tap' &&
      (c.actions[e.action].site !== e.site || (e.actor === 'redwood' && ['take', 'sow'].includes(e.action)))
    )
      assert.equal(n, s)
    for (const flag of ['started', 'heard', 'farm', 'brace', 'peel']) assert.ok(!s[flag] || n[flag])
    assert.equal(effects.includes('flow'), !flowing(s) && flowing(n))
    assert.equal(effects.includes('farm'), !s.farm && n.farm)
    assert.equal(effects.includes('sow'), s.seed === 'held' && n.seed === 'planted')
    if (s.seed === 'planted') assert.equal(n.seed, 'planted')
    if (n.seed !== 'waiting') assert.ok(flowing(n))
    if (s.seed === 'waiting') assert.notEqual(n.seed, 'planted')
    if (!states.has(encode(n))) states.set(encode(n), n)
  }
}
assert.equal(phases.size, 7)
assert.deepEqual(run([start, tap('take'), tap('sow')]), run([start]))
assert.equal(hint(c, initial), null)
assert.equal(hint(c, end), null)
assert.equal(hint(c, run([start, tap('brace')])), c.remaining.peel)
assert.equal(hint(c, run([start, tap('peel')])), c.remaining.brace)
assert.equal(c.discoveries.length, 3)
let routes = 0
for (const order of [
  ['brace', 'peel'],
  ['peel', 'brace'],
]) {
  for (const a of actors)
    for (const b of actors) {
      const pair = [tap(order[0], a), tap(order[1], b)]
      const first = run([start, pair[0]])
      assert.deepEqual(run([pair[1], tap('take'), tap('sow')], JSON.parse(encode(first))), end)
      assert.deepEqual(run([tap(order[1]), tap('take'), tap('sow')], first), end)
      routes++
    }
}
assert.deepEqual(send(run([start, tap('peel')]), tap('brace', 'redwood')).effects, ['farm', 'brace', 'flow'])
assert.deepEqual(send(end, enter('shelter')).state, end)
assert.deepEqual(send(end, enter('bend', 'redwood')).state, end)
let walk = end
for (const [i, site] of ['bend', 'pipe', 'furrow', 'shelter'].entries()) {
  walk = send(walk, enter(site)).state
  assert.equal(walk.weather, ['gather', 'shower', 'drain', 'still'][i])
}
assert.deepEqual(walk, end)
for (const bad of [
  null,
  {},
  [],
  { ...initial, seed: 'held' },
  { ...initial, brace: true },
  { ...initial, version: 2 },
  { ...initial, weather: 'drain' },
  { ...end, peel: false },
  { ...end, last: null },
  { ...end, farm: 'yes' },
])
  assert.equal(validSave(bad), false)
console.log(
  'PASS · ' +
    states.size +
    ' reachable saves · ' +
    edges +
    ' transitions · ' +
    routes +
    ' role/order routes · ' +
    phases.size +
    ' phases · 600 s authored',
)
