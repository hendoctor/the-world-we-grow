import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Figure } from '../src/actors/figure.ts'
import { Adventure } from '../src/game/adventure.ts'
import { builds, stanceTime } from '../src/game/body.ts'
import { Branch } from '../src/game/grapple.ts'
import { heroes, rest, STEP } from '../src/game/contracts.ts'
import { spawn, move, stillLog } from '../src/game/motion.ts'
import { forward } from '../src/game/collision.ts'
import { cases, checkpoint, land } from './holds.mjs'

function tick(g, input, count = 1) {
  for (let i = 0; i < count; i++)
    g.tick({ route: 'solo', actor: g.actor.id, intent: { ...rest(), yaw: g.view.yaw, ...input } })
}

function track(hero, growth = 0.5) {
  const floor = () => 1
  const terrain = { floor, barriers: [], cylinders: () => [] }
  const g = {
    actor: spawn({ x: 0, z: 0 }, 0, growth, hero),
    branch: new Branch(terrain),
    traverse: { hanging: false },
    view: { yaw: 0 },
    ticks: 0,
  }
  g.actor.y = 1
  const log = stillLog()
  const figure = new Figure(hero, false)
  const step = (intent = {}) => {
    const events = move(g.actor, { ...rest(), ...intent }, terrain, log, false, g.branch)
    g.ticks++
    figure.pose(g.ticks * STEP, STEP, false, g, floor)
    return events
  }
  return { a: g.actor, figure, step }
}

const run = { move: { x: 0, z: -1 }, sprint: true }
for (const hero of heroes) {
  test(hero + ' can stand in the starting landscape without starting a walk or loading a save', () => {
    const g = new Adventure(land, undefined, hero)
    const figure = new Figure(hero, false)
    const initial = g.snapshot()
    for (let i = 0; i < 4; i++) {
      figure.pose(i * STEP, STEP, false, g, (x, z) => g.contacts.ground(x, z))
      assert.equal(figure.group.position.x, g.actor.x)
      assert.equal(figure.group.position.z, g.actor.z)
      for (const p of figure.soles) assert(Math.abs(p.y - g.contacts.ground(p.x, p.z)) < 0.025)
    }
    assert.equal(g.ticks, 0)
    assert.equal(g.story.started, false)
    assert.deepEqual(g.snapshot(), initial)
    assert.deepEqual(g.drain(), [])
    figure.dispose()
    g.contacts.bodies.dispose()
  })
  test(hero + ' keeps each planted sole still, including at full stride and after growth', () => {
    for (const growth of [0.5, 0.72])
      for (const sprint of [false, true]) {
        const { a, figure, step } = track(hero, growth)
        const planted = [undefined, undefined]
        let points = 0,
          worst = 0
        for (let n = 0; n < 150; n++) {
          step({ ...run, sprint })
          if (n < 28) continue
          for (const [i, sole] of figure.soles.entries()) {
            const footPhase = (a.gait + 0.5 * i) % 1
            if (footPhase > stanceTime(hero, sprint ? 1 : 0)) {
              planted[i] = undefined
              continue
            }
            if (!planted[i]) planted[i] = sole.clone()
            worst = Math.max(worst, sole.distanceTo(planted[i]), Math.abs(sole.y - a.y))
            points++
          }
        }
        assert(points > 55)
        assert(worst < 0.003, 'planted sole drift in metres ' + worst)
        figure.dispose()
      }
  })
  test(hero + ' rotates one full turn about the hips, gathers both legs and unfolds before landing', () => {
    const { a, figure, step } = track(hero)
    for (let i = 0; i < 18; i++) step(run)
    assert(step({ ...run, jump: true }).includes('jump'))
    for (let i = 0; i < 12; i++) step(run)
    let last = 0,
      half = false
    const axis = new Vector3(0, 1, 0),
      feet = ['Left foot', 'Right foot'].map((n) => figure.group.getObjectByName(n))
    const first = step({ ...run, jump: true })
    assert(first.includes('flip'))
    let lowest = Infinity
    for (let i = 0; !a.grounded && i < 80; i++) {
      const turn = -figure.group.rotation.x
      assert(turn >= last && turn <= 2 * Math.PI)
      assert(turn - last < 0.34)
      last = turn
      const up = axis.clone().applyQuaternion(figure.group.quaternion)
      if (up.y < -0.98) {
        half = true
        for (const boot of feet) assert(boot.position.length() < builds[hero].hip * 0.64)
      }
      for (const sole of figure.soles) lowest = Math.min(sole.y, lowest)
      assert(Number.isFinite(figure.hand.length()))
      step({ ...run, jump: i % 2 === 0 })
    }
    assert(half && a.grounded && last === 2 * Math.PI)
    assert(lowest > 0.98, 'foot passed through the floor at ' + lowest)
    assert(figure.group.rotation.x === 0)
    assert(a.impact > 0)
    figure.dispose()
  })
  test(hero + ' uses a fixed grip for a climb or mantle, then detaches without a stray flip', () => {
    for (const first of [false, true]) {
      const g = new Adventure(land, checkpoint({ ...cases.get('fern'), first }).state, hero)
      const hold = { reach: true }
      tick(g, hold, 94)
      assert(g.traverse.hanging)
      const start = g.actor.y
      tick(g, { ...hold, move: forward(g.view.yaw) }, 34)
      assert(g.actor.y > start && g.traverse.hanging)
      tick(g, { ...hold, jump: true })
      tick(g, hold, 4)
      tick(g, { ...hold, jump: true })
      assert.equal(g.actor.flip, 0)
      assert(!g.drain().some((v) => ['flip', 'jump'].includes(v.kind)))
      g.releaseControls()
      tick(g, {}, 132)
      assert(g.actor.grounded && !g.branch.busy && !g.traverse.hanging)
      assert.equal(g.view.first, first)
      g.contacts.bodies.dispose()
    }
  })
}
