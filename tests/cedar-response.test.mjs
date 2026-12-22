import assert from 'node:assert/strict'
import test from 'node:test'
import { Adventure } from '../src/game/adventure.ts'
import { ContactTrail } from '../src/game/response.ts'
import { sprintScale, traits } from '../src/game/motion.ts'
import { tick, walkAt } from './bridge-scenes.mjs'
import { land } from './holds.mjs'

test('a dry start, sprint break and pivot respond within a short stride without exceeding the safe pace', () => {
  const g = new Adventure(land)
  g.start()
  const a = g.actor,
    base = traits(a.growth).speed,
    north = { x: 0, z: -1 }
  tick(g, { move: north }, 4)
  assert(-a.vz > 0.75 * base && -a.vz <= base)
  tick(g, { move: north }, 4)
  assert(Math.abs(a.vz + base) < 0.001)
  tick(g, { move: north, sprint: true }, 3)
  assert(-a.vz > base && -a.vz < base * sprintScale * 0.8)
  tick(g, { move: north, sprint: true }, 13)
  assert(Math.abs(a.vz + base * sprintScale) < 0.001)
  const yaw = a.yaw
  tick(g, { move: { x: 1, z: 0 }, sprint: true })
  assert(a.vx > 7 && Math.abs(a.vz) < 0.001 && a.yaw - yaw > 0.4)
  const x = a.x
  tick(g, {}, 6)
  assert.equal(a.vx, 0)
  assert(a.x - x < 0.21)
  g.contacts.bodies.dispose()
})

test('ripples, sprint wake, takeoff and a single landing splash follow the local current', () => {
  const g = walkAt('creek'),
    d = g.contacts.bodies
  const events = new Set()
  let impacts = 0
  for (let i = 0; i < 98; i++) {
    tick(g, { move: { x: 0, z: i < 26 ? -1 : 0 }, sprint: i >= 14 && i < 26, jump: i === 29 })
    for (const wave of d.trail.water) events.add(wave)
    if (g.motion.landed) {
      impacts++
      assert(g.actor.impact > 0.65)
    }
  }
  const sequence = [...events]
  const get = (motion) => sequence.find((w) => w.motion === motion)
  const walk = get('walk'),
    sprint = get('sprint'),
    launch = get('launch'),
    landing = get('landing')
  assert.equal(impacts, 1)
  assert.equal(g.actor.impact, 0)
  assert.equal(sequence.filter((e) => e.motion === 'landing').length, 1)
  assert.equal(walk.spray, 0)
  assert(walk.radial > sprint.radial && sprint.reach > walk.reach && sprint.spray > 0)
  assert(landing.spray > sprint.spray && launch.spray > 0 && landing.radial > launch.radial)
  for (const e of [walk, sprint, launch, landing]) assert(e.centre.z < e.position.z - 0.1)
  tick(g, {}, 91)
  assert.equal(d.trail.water.length, 0)
  d.dispose()
})

test('wet footfalls leave room for a jump or landing in the same rendered frame', () => {
  const trail = new ContactTrail()
  const hit = (at, motion) => {
    trail.advance(at)
    const v = { x: 0, y: 0, z: -1 }
    return trail.hit({ at, position: v, direction: v, velocity: v, motion, material: 'water', kg: 100 })
  }
  const first = hit(1, 'sprint')
  assert.equal(trail.audibleWater(-1), first)
  hit(1.06, 'sprint')
  assert.equal(trail.audibleWater(1), undefined)
  const launch = hit(1.09, 'launch')
  assert.equal(trail.audibleWater(1), launch)
  const landing = hit(1.75, 'landing')
  hit(1.77, 'walk')
  hit(1.8, 'debris')
  assert.equal(trail.audibleWater(launch.at), landing)
  assert.equal(trail.audibleWater(landing.at), undefined)
  trail.advance(2.3)
  assert.equal(trail.audibleWater(-1), undefined)
})
