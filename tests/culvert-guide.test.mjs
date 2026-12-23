// Drive the game through the same fixed-step compass samples as a
// full-forward touch stick. No synthetic saves, body poses or quest flags.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Adventure } from '../src/game/adventure.ts'
import { radius } from '../src/game/motion.ts'
import { gap } from '../src/game/collision.ts'
import { lead, bend } from '../src/game/route.ts'
import { Gestures } from '../src/interface/gestures.ts'
import { Orbit } from '../src/interface/orbit.ts'
import { Input } from '../src/interface/input.ts'
import { roadway } from '../src/world/landmarks.ts'
import { axisX, workingBank } from '../src/world/bridge.ts'
import { land } from './holds.mjs'
import { tick, tug, timber, walkAt } from './bridge-scenes.mjs'

test('a fully obstructed portal offers no alternative guide lane', () => {
  assert.equal(axisX, roadway)
  const g = walkAt('lodged')
  try {
    tick(g, {}, 8)
    const reach = g.contacts.bodies.reach
    assert.equal(reach.passage, undefined)
    assert.equal(reach.guideLane(g.actor.x), undefined)
    assert.deepEqual(lead(g.actor, bend, reach), lead(g.actor, bend))
  } finally {
    g.contacts.bodies.dispose()
  }
})

test('a full-stick guided walk follows the near opening after the released alder settles', () => {
  followGuide(true)
})
test('the guide reaches the only open lane when the alder rests across the right inlet', () => {
  followGuide(false)
})

function followGuide(twoOpenings) {
  const g = new Adventure(land)
  const stick = Object.assign(Object.create(Input.prototype), {
    gestures: new Gestures(),
    coast: new Orbit(),
    held: new Set(),
    fingers: new Map(),
    pressed: new Set(),
    x: 0,
    z: -1,
    guide: true,
    pitch: 0,
    yaw: 0,
    brisk: true,
    indicate() {},
  })
  const forward = (count = 1, game = g) => {
    for (let i = 0; i < count; i++) tick(game, stick.sample(game))
  }
  try {
    g.start()
    forward(840)
    tick(g, {}, 8)
    tick(g, { brace: true }, 8)
    tick(g, tug, 340)
    tick(g, { reachRelease: 'hold' })
    tick(g, {}, 16)
    for (let i = 0; !g.near && i < 1400; i++) forward()
    assert.equal(g.near?.id, 'brace')
    forward(16)
    tick(g, {}, 40)
    tick(g, { tap: true })
    tick(g, {}, 88)
    assert(g.story.brace)
    forward(635)
    // Two ticks of left-forward stick trim the final five centimetres
    // of the approach to reproduce the earlier pull with two openings.
    // Keep the natural stop, too. It leaves a single route to the left.
    if (twoOpenings) {
      tick(g, {}, 30)
      tick(g, { move: { x: -Math.sin(0.25), z: -Math.cos(0.25) } }, 2)
      tick(g, {}, 8)
    } else tick(g, {}, 40)
    assert.equal(g.aim?.id, 'peel')
    tick(g, { brace: true }, 8)
    for (let i = 0; !g.story.peel && i < 245; i++) tick(g, tug)
    assert(g.story.peel)
    assert.equal(g.branch.target?.id, timber)
    tick(g, tug, 92)
    tick(g, { reachRelease: 'hold' })
    tick(g, {}, 239)
    const d = g.contacts.bodies
    const save = g.snapshot()
    assert.equal(save.changes.find((row) => row[0] === timber)[8], 0)
    assert(d.reach.passage < axisX)
    if (twoOpenings) assert(d.reach.guideLane(g.actor.x) > axisX)
    else assert.equal(d.reach.guideLane(g.actor.x), d.reach.passage)
    assert.equal(lead(g.actor, g.aim, d.reach).x, d.reach.guideLane(g.actor.x))
    const cross = (game) => {
      assert(game.actor.z > -156)
      const clearance = () => {
        const log = game.contacts.obstacles(game.actor, []).find((c) => c.id === timber)
        if (log) assert(gap(game.actor, log) >= radius - 0.001)
      }
      clearance()
      for (let i = 0; i < 240 && game.actor.z > -165; i++) {
        forward(1, game)
        clearance()
      }
      assert(game.actor.z < -165, JSON.stringify([game.actor.x, game.actor.z]))
      assert(game.story.peel && game.story.brace)
      assert.equal(game.story.seed, 'waiting')
      assert.equal(game.aim?.id, 'take')
    }
    cross(g)
    // Use the same real checkpoint on both sides, plus the normal
    // recover-to-trail control. Every crossing still uses the real sweep.
    for (const side of [-1, 1, 0]) {
      const game = side
        ? walkAt('inlet', save, {
            x: axisX + 0.91 * side,
            // The right inlet checkpoint is inside the settled log in
            // the single-lane case. Approach from the open bank instead.
            ...(!twoOpenings && side > 0 ? { z: workingBank.z } : {}),
            first: false,
          })
        : new Adventure(land, save)
      try {
        if (side) {
          const lane = lead(game.actor, game.aim, game.contacts.bodies.reach)
          assert.equal(Math.sign(lane.x - axisX), twoOpenings ? side : -1)
        } else game.recover()
        cross(game)
      } finally {
        game.contacts.bodies.dispose()
      }
    }
    // The existing scenery reset parks the alder and reopens the centre.
    g.restoreScenery()
    assert.equal(d.reach.passage, axisX)
    const atInlet = { x: axisX + 0.8, z: -155 }
    assert.equal(d.reach.guideLane(atInlet.x), axisX)
    assert.deepEqual(lead(atInlet, bend, d.reach), lead(atInlet, bend))
  } finally {
    g.contacts.bodies.dispose()
  }
}
