import assert from 'node:assert/strict'
import test from 'node:test'
import { Adventure } from '../src/game/adventure'
import { Saves } from '../src/game/storage'
import { STEP } from '../src/game/contracts'
import { distance } from '../src/game/math'
import { spawn } from '../src/game/motion'
import { Basin, plant } from '../src/world/landmarks'
import { exposure, Resident, Wildlife } from '../src/wildlife/ecology'
import type { Noise } from '../src/wildlife/familiarity'
import { personal, ranges } from '../src/wildlife/habitat'
import type { Activity, Presence } from '../src/wildlife/species'

const land = new Basin()
const away = spawn({ x: 0, z: -660 })
const resident = (mark: number) => new Resident(land, ranges.find((s) => s.mark === mark)!)
function lookout(r: Resident, room = 1.22, angle = r.site.mark === 11 ? 2 : 0) {
  const a = r.animal,
    d = personal[a.kind] * room
  const o = spawn({ x: a.x + Math.sin(a.yaw + angle) * d, z: a.z - Math.cos(a.yaw + angle) * d })
  o.y = land.floor(o.x, o.z)
  return o
}

function visit(r: Resident, observer: Presence, seconds: number, restoration = 0, pulse: Noise = 0) {
  const events = new Map<Activity, number>()
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    r.tick(observer, STEP, undefined, i === 0 ? pulse : 0, restoration)
    if (!events.has(r.animal.mode)) events.set(r.animal.mode, i * STEP)
  }
  return events
}

const marks = [11, 21, 31, 41]
test('Each species stays wary on arrival and learns gradually on distinct visits. Restoration helps only if Cedar visits', () => {
  const gains = []
  for (const mark of marks) {
    const r = resident(mark),
      restored = resident(mark),
      o = lookout(r)
    visit(restored, away, 10, 1)
    assert.equal(restored.familiarity.trust, 0)
    const reaction = visit(r, o, 2)
    assert(reaction.has(mark === 21 ? 'freeze' : 'watch'))
    assert.equal(r.familiarity.trust, 0)
    visit(r, o, 7)
    visit(restored, o, 9, 1)
    const gain = r.familiarity.trust
    assert(gain > 0 && restored.familiarity.trust > gain && restored.familiarity.trust <= 0.33)
    visit(r, away, 9)
    visit(r, o, 9)
    assert.equal(r.familiarity.trust, gain * 2)
    gains.push(gain)
  }
  assert(gains[3] < Math.min(...gains.slice(0, 3)), 'The bear learns most slowly')
})

test('Camping, a short absence, a hidden observer and save/reload cannot grant extra trust', () => {
  const r = resident(11),
    o = lookout(r)
  visit(r, o, 55)
  assert.deepEqual(r.familiarity.memory(), [11, 18, 1])
  const hidden = resident(11)
  const screened = lookout(hidden, 1.22, 0)
  assert.equal(exposure(land, hidden.trees, hidden.animal, screened).sight, 0)
  visit(hidden, screened, 8, 1)
  assert.equal(hidden.familiarity.trust, 0)

  const w = new Wildlife(land)
  assert.equal(w.memory(), undefined)
  for (let i = 0; i < 7 / STEP; i++) w.tick(o, STEP)
  const game = new Adventure(land)
  game.start()
  const slots = new Map<string, string>()
  const storage = {
    getItem: (k: string) => slots.get(k) ?? null,
    setItem: (k: string, v: string) => slots.set(k, v),
  }
  const state = { ...game.snapshot(), wildlife: w.memory() }
  assert(new Saves(land, storage).write(state))
  const saved = new Saves(land, storage).read() as typeof state
  assert.deepEqual(saved.wildlife, [[11, 18, 1]])
  const loaded = new Wildlife(land)
  loaded.remember(saved.wildlife)
  for (let i = 0; i < 6 / STEP; i++) loaded.tick(away, STEP)
  for (let i = 0; i < 8 / STEP; i++) loaded.tick(o, STEP)
  assert.deepEqual(loaded.memory(), saved.wildlife)
  for (let i = 0; i < 9 / STEP; i++) loaded.tick(away, STEP)
  for (let i = 0; i < 8 / STEP; i++) loaded.tick(o, STEP)
  assert.deepEqual(loaded.memory(), [[11, 36, 1]])
  assert.equal(loaded.residents.find((x) => x.site.mark === 51)!.familiarity.trust, 0)
})

test('Trust changes visible behavior. At the same lookout a familiar deer relaxes earlier', () => {
  const first = resident(11),
    learner = resident(11),
    o = lookout(first)
  for (let i = 0; i < 3; i++) {
    visit(learner, o, 7)
    visit(learner, away, 9)
  }
  const familiar = resident(11)
  familiar.familiarity.remember(learner.familiarity.memory())
  assert.equal(familiar.familiarity.trust, 0.54)
  function relax(r: Resident) {
    const modes = visit(r, o, 14)
    assert(modes.has('watch'))
    const firstQuiet = [...modes.values()].find((t) => t > 1)
    assert(firstQuiet)
    return firstQuiet
  }
  const initial = relax(first),
    later = relax(familiar)
  assert(later < initial - 2)
  console.log('Alder bank seconds to resume activity', { initial, later })
})

test('One-frame impacts carry from their own location, survive gaps between checks and decay as animals take cover', () => {
  const r = resident(11),
    a = r.animal,
    o = lookout(r, 3.25)
  visit(r, o, 1)
  const near = { x: a.x - 1, z: a.z + 1.8, strength: 1 }
  visit(r, o, 0.25, 0, { ...away, strength: 1 })
  assert.equal(r.familiarity.signal, 0)
  const response = visit(r, o, 2, 0, near)
  assert(response.has('watch') && response.has('withdraw'))
  assert(distance(r.familiarity.origin, near) < 0.001)
  const recovery = visit(r, lookout(r, 5), 34)
  assert(recovery.has('shelter'))
  assert(['wander', 'listen', 'rest', 'browse'].includes(a.mode))
  assert.equal(r.familiarity.signal, 0)
})

test('Even familiar residents yield to a landing, nearby crack or invasion of bear space', () => {
  for (const mark of marks) {
    const r = resident(mark),
      o = lookout(r)
    r.familiarity.remember([mark, 100, 0])
    visit(r, o, 2)
    r.tick({ ...o, impact: 0.94 }, STEP, undefined, { ...away, strength: 1 })
    assert(r.familiarity.signal > 0.6)
    const response = visit(r, o, 2)
    assert(response.has('withdraw'), r.site.kind)
    const after = r.familiarity.trust
    assert(after < 1 && after > 0.65)
    visit(r, o, 1, 0, 1)
    assert.equal(r.familiarity.trust, after, 'No penalty every frame of a single scare')
  }
  const r = resident(11),
    o = lookout(r)
  visit(r, o, 7, 1)
  assert.equal(r.familiarity.trust, 0.28)
  assert(visit(r, o, 2, 1, 1).has('withdraw'))
  assert.equal(r.familiarity.trust, 0)

  const bear = resident(41)
  bear.familiarity.remember([41, 100, 0])
  assert(visit(bear, lookout(bear, 0.72), 2).has('withdraw'))
  assert(bear.perceived.safe >= personal.bear)
})

test('A brisk walk ending at a respectful distance is distinct from a rush straight at a familiar fox', () => {
  function approach(r: Resident, from: number, to: number, speed: number) {
    const o = lookout(r, from),
      end = lookout(r, to),
      d = distance(o, end)
    o.vx = ((end.x - o.x) * speed) / d
    o.vz = ((end.z - o.z) * speed) / d
    let fled = false
    for (let i = 0; i * STEP * speed < d; i++) {
      r.tick(o, STEP)
      fled ||= r.animal.mode === 'withdraw'
      o.x += o.vx * STEP
      o.z += o.vz * STEP
      o.y = land.floor(o.x, o.z)
    }
    return fled || visit(r, end, 8).has('withdraw')
  }
  const deer = resident(11)
  assert(!approach(deer, 1.35, 1.22, 2.85))
  assert.equal(deer.familiarity.trust, 0.18)
  const fox = resident(31)
  fox.familiarity.remember([31, 100, 0])
  assert(approach(fox, 2.1, 0.93, 4.6))
  assert(fox.familiarity.trust < 1)
})

test('Nearby shrub movement adds sound while stillness does not', () => {
  const r = resident(11),
    o = lookout(r)
  const brush = plant(o, 3.1, 'shrub', 17)
  assert.equal(exposure(land, [brush], r.animal, o).heard, 0)
  o.vx = 1.5
  assert(exposure(land, [brush], r.animal, o).heard > exposure(land, [], r.animal, o).heard)
})

test('Ignore legacy, oversized, unknown and malformed save entries. Valid snapshots are bounded and detached', () => {
  const w = new Wildlife(land)
  for (const data of [
    undefined,
    {},
    [null],
    Array(11).fill([11, 18, 1]),
    [
      [88, 100, 1],
      [11, -1, 0],
      [11, 101, 1],
      [11, 3.4, 1],
      [11, 20, 7],
      [11, NaN, 0],
      [11, '44', 0],
    ],
  ]) {
    w.remember(data)
    assert.equal(w.memory(), undefined)
  }
  w.remember([
    [21, 33, 1],
    [22, 0, -1],
  ])
  const m = w.memory()!
  m[0][1] = 99
  assert.deepEqual(w.memory(), [
    [21, 33, 1],
    [22, 0, -1],
  ])
})
