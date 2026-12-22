// These measurements run through the same 60 Hz controller and articulated
// skeleton as a walk. Units here are simulation metres and seconds.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Figure } from '../src/actors/figure.ts'
import { heroes, rest, STEP } from '../src/game/contracts.ts'
import { builds, gaitAt } from '../src/game/body.ts'
import { Branch } from '../src/game/grapple.ts'
import { gap, nearest } from '../src/game/collision.ts'
import { move, radius, spawn, stillLog } from '../src/game/motion.ts'
import { footprint } from '../src/game/steps.ts'
import { tick, timber, walkAt } from './bridge-scenes.mjs'
import { plan } from './holds.mjs'

const jog = { move: { x: 0, z: -1 } }
const run = { ...jog, sprint: true }
const pace = (a) => Math.hypot(a.vx, a.vz)
const near = (actual, expected, limit = 1e-6) =>
  assert(Math.abs(actual - expected) < limit, actual + ' vs ' + expected)

function track(hero, floor = () => 2, wet = false) {
  const actor = spawn({ x: 0, z: 0 }, 0, 0.5, hero)
  actor.y = floor(0, 0)
  const terrain = { floor, barriers: [], cylinders: () => [] }
  const log = stillLog()
  const figure = new Figure(hero, false)
  const game = {
    actor,
    branch: new Branch(terrain),
    traverse: { hanging: false },
    view: { yaw: 0 },
    motion: { landingSpeed: 0 },
    contacts: { support: floor, substrate: () => (wet ? 'water' : 'earth') },
    water: wet,
    ticks: 0,
  }
  const step = (input = {}) => {
    const events = move(actor, { ...rest(), ...input }, terrain, log, wet, game.branch)
    figure.pose(++game.ticks * STEP, STEP, false, game, floor)
    return events
  }
  return { a: actor, game, figure, step }
}

for (const hero of heroes) {
  const cedar = hero === 'cedar'
  test(hero + ' builds speed separately from steering and coasts down to a jog', () => {
    for (const wet of [false, true]) {
      const { a, step, figure } = track(hero, () => (wet ? -0.3 : 2), wet)
      const base = 4.5 * (wet ? 0.77 : 1),
        top = 7.35 * (wet ? 0.77 : 1)
      for (let i = 0; i < 8; i++) step({ move: { x: 0.18, z: -0.24 } })
      near(pace(a), 0.3 * base)
      for (let i = 0; i < 8; i++) step()
      let start = 0
      while (start < 12 && pace(a) < base - 1e-6) {
        step(jog)
        start++
      }
      near(pace(a), base)
      assert(start * STEP >= 0.08 && start * STEP <= 0.16)
      let at90 = 0,
        full = 0
      while (full < 24 && pace(a) < top - 1e-6) {
        const before = pace(a)
        step(run)
        full++
        assert(pace(a) > before && pace(a) - before < 0.26)
        if (!at90 && pace(a) >= top * 0.9) at90 = full
      }
      near(pace(a), top)
      near(at90 * STEP, cedar ? 0.18 : 0.2, 0.022)
      near(full * STEP, cedar ? 0.25 : 0.28, 0.024)
      step({ move: { x: 0, z: 1 }, sprint: true })
      near(a.vz, top)
      for (let i = 0; i < 9; i++) {
        const before = pace(a)
        step(jog)
        assert(a.vz < 0 && pace(a) < before && pace(a) >= base - 1e-6)
      }
      near(pace(a), base)
      for (let i = 0; i < 22; i++) step(run)
      const z = a.z
      for (let i = 0; i < 6; i++) step()
      near(pace(a), 0)
      assert(z - a.z < 0.21)
      figure.dispose()
    }
  })

  test(hero + ' has a stable sole through creep, jog, sprint and the return stride on a bank', () => {
    for (const grade of [-0.29, 0, 0.29]) {
      const floor = (_, z) => 12 - grade * z
      const { a, step, game, figure } = track(hero, floor)
      let last,
        lastId = -1,
        contacts = 0,
        strike = 0.5
      for (const input of [{ move: { x: 0, z: -0.3 } }, jog, run, jog]) {
        const marks = []
        for (let i = 0; i < 110; i++) {
          const events = step(input)
          const id = Math.floor(2 * a.gait)
          const sole = figure.soles[id % 2]
          if (events.includes('step')) {
            strike = gaitAt(a).stance
            const f = footprint(game, true)
            near(sole.x, f.x)
            near(sole.y, f.y)
            near(sole.z, f.z)
            if (i > 25) marks.push(i)
            contacts++
          }
          if (a.gait - id / 2 < Math.min(strike, gaitAt(a).stance)) {
            near(sole.y, floor(sole.x, sole.z))
            if (id === lastId) near(sole.distanceTo(last), 0, 0.003)
            if (id !== lastId) last = sole.clone()
            lastId = id
          }
        }
        if (input === run || input === jog) {
          const cadence = (marks.length - 1) / ((marks.at(-1) - marks[0]) * STEP)
          near(cadence, input === run ? (cedar ? 4.56 : 3.95) : cedar ? 4.17 : 3.59, 0.12)
        }
      }
      assert(contacts > 17)
      step({ brace: true })
      assert.equal(a.plants, undefined)
      figure.dispose()
    }
  })

  test(hero + ' pivots without snapping either foot across the body or delaying the turn', () => {
    for (const wet of [false, true]) {
      const { a, game, figure, step } = track(hero, () => (wet ? -0.2 : 1), wet)
      const prev = figure.soles.map((p) => p.clone())
      let contacts = 0
      for (const input of [jog, run]) {
        let direction = -1
        for (let i = 0; i < 16; ++i) {
          for (let n = 0; n < 32 + i; ++n) step({ ...input, move: { x: 0, z: direction } })
          const speed = pace(a)
          figure.soles.forEach((p, k) => prev[k].copy(p))
          direction *= -1
          for (let n = 0; n < 24; ++n) {
            const events = step({ ...input, move: { x: 0, z: direction } })
            near(a.vz, direction * speed)
            if (events.includes('step')) {
              const f = footprint(game, true)
              const sole = figure.soles[f.side < 0 ? 0 : 1]
              near(sole.x, f.x)
              near(sole.z, f.z)
              near(sole.y, f.y)
              contacts++
            }
            for (let k = 0; k < 2; ++k) {
              const p = figure.soles[k]
              assert(p.distanceTo(prev[k]) < (input === run ? 0.34 : 0.24), 'foot jumped on a pivot')
              prev[k].copy(p)
            }
          }
        }
        for (let i = 0; i < 18; ++i) {
          step()
          for (let k = 0; k < 2; ++k) {
            const p = figure.soles[k]
            assert(p.distanceTo(prev[k]) < 0.34, 'foot snapped back on release')
            prev[k].copy(p)
          }
        }
        assert.equal(a.plants, undefined)
        near(pace(a), 0)
      }
      assert(contacts >= 24)
      figure.dispose()
    }
  })

  test(hero + ' crosses a gap and meets the ground on the impact tick at either jump height', () => {
    for (const double of [false, true]) {
      let edge = -100
      const floor = (_, z) => (z < edge && z > edge - 2.65 ? -1 : 2)
      const { a, step, figure } = track(hero, floor)
      for (let n = 0; n < 45; n++) step(jog)
      const start = a.z
      edge = start - 0.35
      let apex = 0,
        high = 0,
        end = 0,
        rolled = 0
      const events = []
      for (let n = 1; n <= 100; n++) {
        events.push(...step({ ...jog, jump: n === 1 || (double && n === 27) }))
        near(a.vz, -4.5)
        if (a.y - 2 > apex) {
          apex = a.y - 2
          high = n
        }
        if (a.flip === 1 && !rolled) rolled = n
        if (a.grounded) {
          end = n
          break
        }
        assert.equal(a.plants, undefined)
      }
      assert(a.grounded && a.z < edge - 2.65)
      assert.deepEqual(events, double ? ['jump', 'flip', 'land'] : ['jump', 'land'])
      near(end * STEP, double ? 1.35 : 0.8, 0.025)
      near(high * STEP, double ? 0.77 : 0.38, 0.025)
      near(apex, double ? 3.19 : 1.8, 0.04)
      if (double) near((rolled - 26) * STEP, builds[hero].flipTime, STEP + 1e-6)
      near(Math.min(...figure.soles.map((p) => p.y)), 2)
      assert(a.impact > 0.95 && !a.flip && a.launchY === undefined)
      for (let i = 0; i < 17; i++) step(jog)
      assert.equal(a.impact, 0)
      figure.dispose()
    }
  })

  test(hero + ' cannot change bridge levels or cross the lodged alder by kicking from the channel', () => {
    for (const [x, z, start, delay] of [
      [3.35, -150, 43, 18],
      [3.35, -150, 43, 28],
      [1.45, -153.7, 43, 18],
    ]) {
      const g = walkAt('inlet')
      g.actor = spawn({ x, z }, 0, 0.5, hero)
      const h = plan.byId.get(timber)
      const d = g.contacts.bodies
      const wood = { a: d.point(h, 0), b: d.point(h, 1), radius: h.r, id: h.id }
      for (let i = 0; i < 145; i++) {
        tick(g, { ...run, jump: i === start || i === start + delay })
        assert(gap(g.actor, wood) >= radius - 0.004)
        assert(g.actor.z > nearest(g.actor, wood).z)
      }
      assert(g.actor.grounded && !g.story.peel)
      assert(g.drain().some((e) => e.kind === 'flip'))
      d.dispose()
    }
  })
}
