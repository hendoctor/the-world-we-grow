// A grounded Cedar save can be valid at a gap of 46 cm. Redwood needs
// another 32 mm. Cast/slide must always start on the near side of the solid.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Adventure } from '../src/game/adventure.ts'
import { body } from '../src/game/body.ts'
import { add, gap, perp, sub, unit } from '../src/game/collision.ts'
import { direction } from '../src/game/math.ts'
import { bodies, logBody, move, safe, spawn, stillLog } from '../src/game/motion.ts'
import { Saves } from '../src/game/storage.ts'
import { Input } from '../src/interface/input.ts'
import { Orbit } from '../src/interface/orbit.ts'
import { Gestures } from '../src/interface/gestures.ts'
import { rest } from '../src/game/contracts.ts'
import { Contacts } from '../src/game/contacts.ts'
import { soffit, trunkHeight } from '../src/game/bridge.ts'
import { fallen, roadway } from '../src/world/landmarks.ts'
import { LOG, REGION } from '../src/world/basin.ts'
import { land } from './holds.mjs'
import { tick, walkAt } from './bridge-scenes.mjs'

function forward(g, touch, count) {
  const keys = Object.assign(Object.create(Input.prototype), {
    guide: false, gestureMode: touch, gestures: new Gestures(), coast: new Orbit(),
    held: new Set(touch ? [] : ['KeyW']), pressed: new Set(), fingers: new Map(),
    x: 0, z: touch ? -1 : 0, yaw: 0, pitch: 0, clearHover() {}, indicate() {},
  })
  for (let i = 0; i < count; i++) tick(g, keys.sample(g))
}

function pauseAndSwap(game, resume) {
  assert(game.actor.id === 'cedar' && game.actor.grounded && !game.gesture)
  game.releaseControls()
  game.actor.id = 'redwood'
  const data = new Map()
  const store = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
  assert(new Saves(land, store).write(game.snapshot()))
  if (!resume) return game
  const saved = new Saves(land, store).read()
  assert.equal(saved?.hero, 'redwood')
  game.contacts.bodies.dispose()
  return new Adventure(land, saved)
}

for (const resume of [false, true]) {
  const entry = resume ? 'Continue and stick' : 'Resume and W'
  test(entry + ' respect the Rain meadow alder when switching to Redwood', () => {
    let g = new Adventure(land)
    try {
      g.start()
      const tree = land.trees.find(t => t.x === 6.05 && t.z === -5.51)
      assert(tree)
      g.view.yaw = direction(g.actor, tree)
      forward(g, resume, 110)
      tick(g, {}, 12)
      const trunk = bodies(land, g.actor, g.log.offset).find(c => c.source === tree)
      assert(trunk)
      assert(Math.abs(gap(g.actor, trunk) - body(g.actor).sweep) < 0.0001)
      g = pauseAndSwap(g, resume)
      for (let n = 0; n < 38; n++) {
        forward(g, resume, 1)
        const d = gap(g.actor, trunk)
        assert(d >= body(g.actor).sweep - 0.0001, 'entered alder at tick ' + n + ', clearance ' + d)
        assert(safe(land, g.actor, g.log.offset))
      }
    } finally {
      g.contacts.bodies.dispose()
    }
  })
  test(entry + ' never give Redwood a free lift onto the windfall', () => {
    let g = walkAt({ x: LOG.x, z: LOG.z + 2.1, yaw: 0, pitch: 0, first: false })
    try {
      forward(g, resume, 25)
      tick(g, {}, 14)
      const timber = logBody(g.log.offset)
      assert(Math.abs(gap(g.actor, timber) - body(g.actor).sweep) < 0.0001)
      g = pauseAndSwap(g, resume)
      tick(g)
      const rise = g.actor.y - g.contacts.ground(g.actor.x, g.actor.z)
      assert(Math.abs(rise) < 0.001, 'unexpected rise ' + rise)
      forward(g, resume, 38)
      assert(gap(g.actor, timber) >= body(g.actor).sweep - 0.0001)
      assert(g.actor.z > LOG.z)
      tick(g, { jump: true })
      forward(g, resume, 65)
      assert(g.actor.z < LOG.z - 1.5, 'a normal jump must still clear the log')
    } finally {
      g.contacts.bodies.dispose()
    }
  })

  test(entry + ' keep a narrow two-tree checkpoint stable while shoulders are tucked', () => {
    // The meadow fir/alder gap and the slightly wider gap by the family grove.
    for (const [x, z, press] of [[15.53387, -13.111, { x: -0.61, z: 0.79 }], [-55.36737, -476.61051, { x: -0.01104, z: 0.99994 }]]) {
      let g = walkAt({ x, z, yaw: 0, pitch: 0, first: false })
      try {
        const trees = bodies(land, g.actor, 0).filter(c => c.id === 'trunk' && gap(g.actor, c) < 0.492)
        assert.equal(trees.length, 2)
        assert(safe(land, g.actor, 0))
        g = pauseAndSwap(g, resume)
        tick(g, {}, 24)
        assert(Math.hypot(g.actor.x - x, g.actor.z - z) < 0.001, 'drift at rest')
        for (let n = 0; n < 24; n++) {
          tick(g, { move: press, sprint: true })
          assert(trees.every(c => gap(g.actor, c) >= 0.45999), 'stem entered a tree')
        }
        tick(g, { move: { x: press.z, z: -press.x } }, 32)
        assert(Math.hypot(g.actor.x - x, g.actor.z - z) > 0.5, 'unable to walk away')
        assert(trees.every(c => gap(g.actor, c) >= body(g.actor).sweep - 0.0001))
        assert(safe(land, g.actor, g.log.offset))
      } finally {
        g.contacts.bodies.dispose()
      }
    }
  })
}

// Keep the exact slide path. Only the obstacle layout and ground are synthetic.
// This places a second solid one millimetre beyond Redwood's resting sweep.
function wedge(point, across, width = 0.96) {
  return [-1, 1].map((side) => {
    const p = add(point, across, (0.2 + width / 2) * side)
    return Object.freeze({ id: 'trunk', a: p, b: p, radius: 0.2 })
  })
}

function flatMotion(point, obstacles, ground = () => 0, growth = 0.5) {
  const a = spawn(point, 0, growth, 'redwood')
  a.y = ground(a.x, a.z)
  const world = { floor: ground, cylinders: () => [], barriers: [] }
  const contacts = {
    obstacles: () => Object.freeze(obstacles),
    separate: Contacts.prototype.separate,
    ground,
    support: ground,
  }
  const log = stillLog()
  return {
    a, log,
    step: (v, action = {}, branch = {}) => move(
      a, { ...rest(), move: v, ...action }, world, log, false, { tension: 0, ...branch }, contacts,
    ),
  }
}

test('folding at two trunks keeps the full sweep against other solids, including a redirected step', () => {
  const origin = { x: 0, z: 0 }
  const ahead = { x: 0, z: -1 }
  for (const id of ['wall', 'fence', 'jam', 'trunk']) {
    for (const grade of [0, 2.3]) {
      const p = { x: 0, z: -0.593 }
      const stop = Object.freeze({
        id, radius: 0.10, a: id === 'trunk' ? p : { ...p, x: -1 }, b: id === 'trunk' ? p : { ...p, x: 1 },
      })
      const pair = wedge({ x: 0, z: grade ? -0.1 : 0 }, { x: 1, z: 0 }, grade ? 0.96 : 0.925)
      let redirect = false
      const { a, step } = flatMotion(origin, [...pair, stop], x => {
        if (Math.abs(x) > 0.037 && Math.abs(x) < 0.064) redirect = true
        return grade * x
      })
      const sweep = body(a).sweep
      for (let i = 0; i < 12; i++) {
        step(grade ? { x: 1, z: -1 } : ahead)
        assert(gap(a, stop) >= sweep - 1e-7, id + ' lost shoulder clearance')
        assert(pair.every(c => gap(a, c) >= 0.46 - 1e-7), id + ' pushed the stem into a tree')
      }
      if (grade) assert(redirect, 'the slope must trigger a second sweep')
      assert(a.z < -0.0005, id + ' should permit the available travel')
    }
  }
})

test('a paired trunk does not reduce the windfall sweep or grant a free step onto the log', () => {
  const timber = logBody(0)
  const tangent = unit(sub(timber.b, timber.a)), away = perp(tangent)
  const origin = add(timber.a, tangent, 3)
  const start = add(origin, away, timber.radius + 0.493)
  const { a, step } = flatMotion(start, [...wedge(start, tangent), timber])
  const sweep = body(a).sweep
  for (let i = 0; i < 12; i++) {
    step({ x: -away.x, z: -away.z })
    assert(gap(a, timber) >= sweep - 1e-7)
    assert.equal(a.y, 0)
  }
  assert(gap(a, timber) < sweep + 0.0001)
})

test('tucked shoulders protect the grown stem and never alter the source capsules', () => {
  const origin = { x: 0, z: 0 }
  const pair = wedge(origin, { x: 1, z: 0 })
  const { a, step } = flatMotion(origin, pair, () => 0, 1)
  const stem = body(a).radius
  assert(stem > 0.46 && stem < 0.48)
  for (let i = 0; i < 40; i++) {
    step({ x: i < 20 ? -1 : 1, z: 0 })
    assert(pair.every(c => c.radius === 0.2 && gap(a, c) >= stem - 1e-7))
  }
})

test('an off-centre swap protects the near stem even when the far shoulder starts free', () => {
  const origin = { x: 0, z: 0 }
  const pair = wedge({ x: 0.019, z: 0 }, { x: 1, z: 0 })
  for (const jump of [false, true]) {
    const { a, step } = flatMotion(origin, pair)
    assert(gap(a, pair[0]) < body(a).sweep && gap(a, pair[1]) > body(a).sweep)
    for (let i = 0; i < 28; i++) {
      step({ x: -1, z: 0 }, { jump: jump && i === 0 })
      if (!i && jump) assert(!a.grounded)
      assert(gap(a, pair[0]) >= 0.46 - 1e-7)
    }
    for (let i = 0; i < 32; i++) step({ x: 0, z: -1 })
    assert(a.z < -0.5 && pair.every(c => gap(a, c) >= body(a).sweep))
  }
})

test('two trunks near a vault entrance cannot move the soffit out of the way', () => {
  const start = { x: roadway, z: -REGION.dam + 2.697 }
  const { a, step } = flatMotion(start, wedge(start, { x: 1, z: 0 }, 0.942), () => 1.65)
  const sweep = body(a).sweep
  assert(sweep > 0.471 && soffit(a.x, a.z, sweep) === Infinity)
  for (let i = 0; i < 12; i++) {
    step({ x: 0, z: -1 })
    assert(soffit(a.x, a.z, sweep) >= a.y + trunkHeight)
  }
})

test('a tucked step across the lip of the windfall keeps the normal support height', () => {
  const timber = logBody(0)
  const tangent = unit(sub(timber.b, timber.a)), away = perp(tangent)
  const start = add(add(timber.a, tangent, 3), away, timber.radius + 0.493)
  const { a, step } = flatMotion(start, [...wedge(start, tangent), timber])
  const sweep = body(a).sweep
  a.y = fallen.height
  a.vx = -away.x * 1.2
  a.vz = -away.z * 1.2
  step({ x: -away.x, z: -away.z })
  const cross = gap(a, timber)
  assert(cross < sweep - 0.015 && cross > 0.46 - 0.015, 'cross the shallow lip')
  assert(a.grounded && Math.abs(a.y - fallen.height * (1 - 0.16 * cross / sweep)) < 1e-7)
})

test('the moving end of a dragged log retains full clearance between two trunks', () => {
  const timber = logBody(0), tangent = unit(sub(timber.b, timber.a))
  const start = add(timber.b, tangent, timber.radius + 0.493)
  const { a, step, log } = flatMotion(start, [...wedge(start, perp(tangent)), timber])
  a.grip = 1
  step({ x: 0, z: 0 }, { brace: true }, { driving: true, direct: { roll: 1 } })
  assert(log.blocked && log.offset > 0)
  assert(gap(a, logBody(log.offset)) >= body(a).sweep - 1e-7)
})
