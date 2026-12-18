import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Adventure } from '../src/game/adventure.ts'
import { Contacts } from '../src/game/contacts.ts'
import { maxActive, maxChanges } from '../src/game/dynamics.ts'
import { middle, riverbed } from '../src/world/basin.ts'
import { axisX, headroom, maxFeet, throat, binding } from '../src/world/bridge.ts'
import { centre } from '../src/world/inventory.ts'
import { distance } from '../src/game/math.ts'
import { forward, nearest, gap } from '../src/game/collision.ts'
import { radius } from '../src/game/motion.ts'
import { isSnapshot } from '../src/game/storage.ts'
import {
  bendEnvelope,
  branchResponse,
  impactResponse,
  ContactTrail,
  disturbance,
} from '../src/game/response.ts'
import { StreamField, lanes, sections } from '../src/game/streamField.ts'
import { step, flowing } from '../src/game/chapter.ts'
import { chapter } from '../src/game/route.ts'
import { cases, checkpoint, land, plan } from './holds.mjs'
import { record, sites, walkAt, pullToRest, tick, timber, shale, tug, north } from './bridge-scenes.mjs'

const hit = {
  at: 0,
  position: { x: 0, y: 0, z: 0 },
  velocity: { x: 0, y: 0, z: -3.7 },
  direction: { x: 0, y: 0, z: -1 },
  kg: 100,
  motion: 'sprint',
  material: 'wood',
}
const sha = (x) => createHash('sha256').update(x).digest('hex')
const held = { reach: true }
const near = (a, b, margin = 1e-5) => assert(Math.abs(a - b) < margin, a + ' vs ' + b)
const flow = (g, s, offset = 0) => g.contacts.bodies.reach.field.current(middle(s) + offset, -s)
const safeStep = (g, input, index) => {
  const { x, y, z } = g.actor
  tick(g, input)
  assert(
    // The athletic controller's maximum stride is 7.35 m/s. Allow a
    // millimetre for the overlap tolerance at the wall.
    distance(g.actor, { x, z }) <= 7.35 / 60 + 0.001,
    'horizontal ejection at tick ' + index + ' ' + [x, z, g.actor.x, g.actor.z],
  )
  // Crossing the stone arc must be continuous. Beyond the bridge, the
  // controller may step up/down a walkable rock, at most 32 cm high.
  const crossing = Math.abs(z + throat) < 6
  assert(
    Math.abs(g.actor.y - y) < (crossing ? 0.174 : 0.321),
    'vertical ejection at tick ' + index + ' ' + [y, g.actor.y],
  )
}
const after = pullToRest().snapshot()
const rock = plan.byId.get(shale)
const stonePickup = (g) => {
  assert.equal(g.branch.focus(g)?.id, shale)
  tick(g, held, 46)
  assert.equal(g.traverse.mode, 'drag')
  tick(g, { ...held, jump: true })
  tick(g, held, 67)
  assert.equal(g.traverse.mode, 'lift')
  assert(g.contacts.bodies.point(rock).y > 0.62)
}
test('dependency-free surface contract respects grazing velocity, material, mass and leverage', () => {
  assert.equal(impactResponse({ ...hit, direction: { x: 1, y: 0, z: 0 } }, 8, 40, false).release, false)
  assert.equal(impactResponse(hit, 8, 40, false).release, true)
  assert.equal(impactResponse({ ...hit, material: 'joint' }, 10, 510, false).release, true)
  assert.equal(
    impactResponse({ ...hit, material: 'stone', velocity: { x: 0, z: -1.4, y: 0 } }, 18, 97, false).release,
    false,
  )
  assert.equal(impactResponse(hit, 116, 1360, false, true).release, false)
  assert.equal(impactResponse(hit, 116, 1360, true, true).release, true)
  const load = { footing: 1470, grip: 1, growth: 0.6, lever: 0.76, tension: 1, seed: false, yieldN: 1360 }
  assert(!branchResponse(load).yields)
  assert(branchResponse({ ...load, seed: true }).yields)
  assert.equal(
    branchResponse({ ...load, seed: true, grip: 0 }).capacity,
    branchResponse({ ...load, grip: 0 }).capacity,
  )
  assert(!branchResponse({ ...load, tension: 0 }).yields)
})
test('autonomous walk nudges a limb, sprint tips a linked fence, sleeping poses persist and reset', () => {
  for (const [key, sprint, count] of [
    ['limb', false, 1],
    ['fence', false, 0],
    ['fence', true, 3],
    ['field', false, 0],
    ['field', true, 1],
  ]) {
    const scene = cases.get(key)
    const g = new Adventure(land, checkpoint(scene).state)
    tick(g, { move: forward(g.view.yaw), sprint }, sprint ? 80 : 168)
    assert.equal(g.contacts.bodies.changed.has(scene.id), count > 0, key)
    assert(g.contacts.bodies.changed.size >= count)
    if (key === 'fence' && sprint)
      for (const rail of plan.links.get(scene.id)) assert(g.contacts.bodies.changed.has(rail.id))
    tick(g, {}, 591)
    assert.equal(g.contacts.bodies.active.size, 0)
    const state = g.snapshot()
    assert(isSnapshot(state, land))
    const resumed = new Adventure(land, state)
    assert.deepEqual(resumed.snapshot().changes, state.changes)
    resumed.restoreScenery()
    assert.equal(resumed.snapshot().changes, undefined)
    assert.deepEqual(resumed.story, state.chapter)
    g.contacts.bodies.dispose()
  }
})
test('movement sample is immutable and delivered once after travel before each local step', () => {
  const g = walkAt('creek')
  const first = g.motion
  const d = g.contacts.bodies
  const order = [],
    impulses = []
  const consume = g.consumeMotion,
    physics = d.tick.bind(d),
    land = g.contacts.landed.bind(g.contacts)
  let previous = first.current
  g.contacts.landed = (a, m, y) => {
    assert(m.landed && y < 0)
    impulses.push([m.tick, y])
    near(y, -m.mass * m.landingSpeed)
    land(a, m, y)
  }
  g.onMotion = (m) => {
    assert.equal(m, g.motion)
    for (const object of [m, m.previous, m.current, m.velocity]) assert(Object.isFrozen(object))
    assert.deepEqual(m.previous, previous)
    for (const axis of ['x', 'y', 'z']) {
      near(m.current[axis], g.actor[axis])
      near(m.velocity[axis] * m.dt, m.current[axis] - m.previous[axis])
    }
    assert.equal(m.tick, order.length / 2 + 1)
    order.push('motion')
    previous = m.current
    consume(m)
    consume(m) // simulate an accidental second delivery
  }
  d.tick = (...args) => {
    assert.equal(order.at(-1), 'motion')
    order.push('physics')
    physics(...args)
  }
  tick(g, { jump: true })
  tick(g, {}, 95)
  assert.equal(order.length, 192)
  assert.equal(impulses.length, 1)
  assert.equal(g.motion.landingImpulse, 0)
  g.recover()
  assert.equal(order.length, 192)
  assert.deepEqual(g.motion.previous, g.motion.current)
  assert.equal(g.motion.landingImpulse, 0)
})

test('overlapping supports receive just one share of the movement lane touchdown', () => {
  // Motion candidate example, tick 64. Resolved speed is only 3.21 m/s in Y
  // on this tick. The contact used the actual 8.275 m/s approach instead.
  const g = walkAt('creek'),
    p = { x: 3.2637781016657987, y: 0.8676899047948574, z: -5.932500000000006 }
  const sample = {
    tick: 64,
    dt: 1 / 60,
    previous: { x: p.x, y: 0.9212193708055589, z: -5.874166666666673 },
    current: p,
    velocity: { x: 0, y: -3.2117679606420912, z: -3.500000000000014 },
    grounded: true,
    landed: true,
    mass: 100,
    landingSpeed: 8.274999999999993,
    landingImpulse: 827.4999999999993,
  }
  const supports = ['test/b', 'test/a'].map((id) => ({
    ...rock,
    id,
    a: { ...p, y: p.y - rock.stone.h },
    b: { ...p, y: p.y - rock.stone.h },
  }))
  g.contacts.local = () => supports
  const impacts = []
  g.contacts.bodies.touch = (_, h, c) => impacts.push({ h, c })
  g.consumeMotion(sample)
  g.consumeMotion(sample)
  assert.equal(impacts.length, 1)
  const { h, c } = impacts[0]
  assert.equal(h.id, 'test/a')
  near(c.impulseY, -827.5)
  near(c.velocity.y, -8.275)
  const { impulse } = impactResponse(c, h.mass, h.force, true)
  assert(impulse.y < 0 && Math.abs(impulse.y) < 827.5)
  assert.equal(impulse.x, 0)
  assert.equal(impulse.z, 0)
  const walk = { ...hit, velocity: { x: 0, y: 0, z: -3.5 }, motion: 'walk', material: 'joint' }
  assert(!impactResponse(walk, 10, 480, false).release)
  assert(impactResponse({ ...walk, motion: 'sprint' }, 10, 480, false).release)
  // 31.82 N s still does not reach a stronger 510 N joint's 32.13 N s limit.
  assert(!impactResponse({ ...walk, motion: 'sprint' }, 10, 510, false).release)
})

test('blade envelope yields, springs back and settles. Idle and repeated contacts stay bounded', () => {
  const e = disturbance({ ...hit, material: 'plant' })
  assert(bendEnvelope(e, 0.08) > 0.25)
  assert(bendEnvelope(e, 0.37) < 0)
  assert.equal(bendEnvelope(e, 1.06), 0)
  const trail = new ContactTrail()
  for (let i = 0; i < 512; i++) {
    trail.advance(i / 60)
    trail.track({ x: 0, z: -i * 0.51, y: -0.32 }, hit.velocity, hit.kg, true, true, true, false, false)
  }
  assert.equal(trail.plants.length, 6)
  assert.equal(trail.water.length, 8)
  trail.advance(12)
  assert.equal(trail.plants.length + trail.water.length, 0)
  const g = walkAt('creek')
  tick(g, {}, 180)
  assert.equal(g.contacts.bodies.trail.water.length, 0)
})
test('the same water point distinguishes a step, sprint, launch and one water entry before bed contact', () => {
  const path = []
  for (const sprint of [false, true]) {
    const g = walkAt('creek', undefined, { z: -148.8 })
    for (let i = 0; i < 120 && g.actor.z > sites.creek.z - 0.16; i++) tick(g, { ...north, sprint })
    const e = g.contacts.bodies.trail.water.at(-1)
    assert(distance(e.position, sites.creek) < 0.24)
    assert.equal(e.motion, sprint ? 'sprint' : 'walk')
    assert.equal(e.position.y, 0)
    assert(e.direction.z < -0.99)
    path.push(e)
  }
  const g = walkAt('creek')
  tick(g, { jump: true })
  tick(g, {}, 54)
  const marks = g.contacts.bodies.trail.water
  assert.deepEqual(
    marks.map((m) => m.motion),
    ['launch', 'landing'],
  )
  assert.equal(g.actor.grounded, true)
  assert(marks[1].velocity.y < -3.5 && marks[1].direction.y === -1)
  assert.equal(distance(marks[1].position, sites.creek), 0)
  const [walk, run, land] = [...path, marks[1]]
  assert(walk.amplitude < 0.21 && run.amplitude > 0.55 && land.amplitude > 0.82)
  assert(walk.spray === 0 && run.spray > 0 && land.spray > run.spray * 2)
  assert(walk.reach < run.reach && run.reach < land.reach)
  tick(g, {}, 117)
  assert.equal(g.contacts.bodies.trail.water.length, 0)
})
test('a centered obstacle produces symmetric shelter and opposite deflection. Lifting restores identical field bytes', () => {
  const field = new StreamField({ start: 0, end: 24, throat: 9, centre: () => 0, width: () => 1.7 })
  field.solve([])
  const original = sha(field.pixels)
  const p = { x: 0, y: 0, z: -9 }
  const body = { a: p, b: p, radius: 0.288, halfHeight: 0.264, solidity: 1 }
  field.solve([body])
  const blocked = sha(field.pixels)
  assert.notEqual(blocked, original)
  const speed = field.current(0, -9)
  assert(Math.abs(speed.z) < 0.05)
  assert(field.current(0.31, -8.61).x > 0)
  assert.equal(field.pixels.length, lanes * sections * 4)
  for (let j = 0; j < sections; j++)
    for (let i = 0; i < lanes / 2; i++) {
      const k = 4 * (j * lanes + i),
        m = 4 * (j * lanes + lanes - 1 - i)
      const f = field.pixels
      assert.equal(f[k], f[m])
      assert(Math.abs(f[k + 1] + f[m + 1] - 256) <= 1)
      assert.equal(f[k + 2], f[m + 2])
      assert.equal(f[k + 3], f[m + 3])
    }
  p.y = 0.7
  field.solve([body])
  assert.equal(sha(field.pixels), original)
  p.y = -0.97
  field.solve([body])
  assert.equal(sha(field.pixels), original)
  p.y = 0
  field.solve([body])
  assert.equal(sha(field.pixels), blocked)
})
test('unbraced, middle and weak-footing pulls fail. A dry end pull releases the beam and moves other loose bodies', () => {
  for (const [key, input] of [
    ['lodged', held],
    ['middle', tug],
    ['wading', tug],
  ]) {
    const g = walkAt(key)
    assert.equal(g.branch.focus(g)?.id, timber)
    tick(g, input, 124)
    assert.equal(g.traverse.mode, 'stuck')
    assert(g.traverse.effort < 0.91)
    if (key === 'middle')
      assert.deepEqual(
        g.snapshot().changes.map((row) => row[0]),
        [binding],
      )
    else assert.equal(g.snapshot().changes, undefined)
    assert(!g.story.peel)
    tick(g, { cancelReach: true })
    tick(g, {}, 70)
    assert(!g.branch.busy)
  }
  const g = walkAt('lodged')
  const d = g.contacts.bodies
  assert(d.reach.field.flux < 0.27)
  assert.equal(g.contacts.substrate(g.actor, g.water, g.actor.y), 'earth')
  tick(g, tug, 28)
  assert(g.traverse.flex)
  assert(!d.changed.size)
  tick(g, tug, 162)
  assert.equal(g.traverse.mode, 'drag')
  assert(d.changed.has(timber))
  assert(d.changed.size >= 3)
  assert(d.maxAwake <= maxActive)
  tick(g, { cancelReach: true })
  tick(g, {}, 610)
  assert.deepEqual(g.snapshot().changes, after.changes)
  assert(d.reach.field.flux > 0.63)
  assert(d.active.size === 0)
  const hash = sha(d.reach.field.pixels)
  const before = d.reach.field.revision
  tick(g, {}, 180)
  assert.equal(d.reach.field.revision, before)
  assert.equal(sha(new Adventure(land, after).contacts.bodies.reach.field.pixels), hash)
  const restored = g.snapshot()
  g.restoreScenery()
  assert(g.story.peel)
  assert(g.contacts.bodies.changed.has(timber))
  assert(g.contacts.bodies.reach.field.flux > 0.54)
  assert.notEqual(g.contacts.bodies.reach.passage, undefined)
  assert.deepEqual(g.story, restored.chapter)
})
test('the stone in front of the beam can be lifted in both views without disturbing the lodged alder', () => {
  for (const first of [false, true]) {
    const g = walkAt('stone', undefined, { first })
    const field = g.contacts.bodies.reach.field,
      init = field.current(rock.a.x, rock.a.z),
      flux = field.flux
    const far = field.current(axisX, -164)
    stonePickup(g)
    assert(!g.contacts.bodies.changed.has(timber))
    assert(g.contacts.bodies.changed.has(shale))
    assert(Math.abs(field.current(rock.a.x, rock.a.z).z - init.z) > 0.09)
    assert(Math.abs(field.current(axisX, -164).z - far.z) < 0.04)
    assert(Math.abs(field.flux - flux) < 0.01)
    assert(!g.story.peel)
  }
})
test('log and stone have different inlet and downstream effects. A remaining log shelters the far reach', () => {
  const jam = walkAt('stone'),
    clear = walkAt('stone', after)
  const upstream = (g) => g.contacts.bodies.reach.field.current(rock.a.x, rock.a.z)
  const section = (g, s = 164) =>
    Array.from({ length: 13 }, (_, i) => flow(g, s, (i - 6) * 0.21)).reduce((n, x) => n - x.z, 0) / 13
  const before = section(jam),
    logAfter = section(clear)
  assert(logAfter > before + 0.31, JSON.stringify({ before, logAfter }))
  // A freed stick can shelter one station even in a healthy current.
  // Require a broad faster passage and a jet at the actual walkable line.
  assert(section(clear, throat + 0.71) > section(jam, throat + 0.71) + 0.34)
  const lane = clear.contacts.bodies.reach.passage
  assert.notEqual(lane, undefined)
  const jet = (g) => -g.contacts.bodies.reach.field.current(lane, -throat - 0.71).z
  assert(jet(clear) > jet(jam) + 0.34)
  const localBefore = upstream(jam)
  stonePickup(jam)
  assert(Math.abs(section(jam) - before) < 0.04)
  assert(Math.abs(upstream(jam).z) > Math.abs(localBefore.z) + 0.09)
  assert(!jam.story.peel)
  const local = upstream(clear)
  assert(Math.abs(local.z) < 0.13)
  stonePickup(clear)
  assert(Math.abs(upstream(clear).z) > Math.abs(local.z) + 0.57)
  assert(section(clear) > before + 0.31)
  assert(Math.abs(upstream(clear).foam - local.foam) > 0.03)
  tick(clear, { cancelReach: true })
  tick(clear, {}, 603)
  assert(distance(clear.contacts.bodies.point(rock), rock.a) > 0.47)
  const saved = clear.snapshot()
  const resume = new Adventure(land, saved)
  assert.deepEqual(resume.snapshot().changes, saved.changes)
  assert.equal(sha(resume.contacts.bodies.reach.field.pixels), sha(clear.contacts.bodies.reach.field.pixels))
  assert(!flowing(saved.chapter))
})
test('straight movement stops at the lodged beam, passes the rotated member and stops again on true re-obstruction', () => {
  for (const [prev, pass] of [
    [undefined, false],
    [after, true],
    [{ ...after, changes: [[timber, 1945, 69, -158480, 0, 0, 0, 1000, 0]] }, false],
    [{ ...after, changes: [[timber, 2025, 69, -158480, 0, 0, 0, 1000, 0]] }, false],
  ]) {
    const g = walkAt('inlet', prev)
    const p = { ...g.actor }
    tick(g, {}, 2)
    near(distance(p, g.actor), 0)
    const wood = () => {
      const h = plan.byId.get(timber),
        d = g.contacts.bodies
      return { id: h.id, a: d.point(h, 0), b: d.point(h, 1), radius: h.r }
    }
    for (let i = 0; i < 225; i++) {
      safeStep(g, { ...north, jump: i === 47 || i === 115 }, i)
      // An oblique pole can turn past its midpoint while its near edge
      // still blocks Cedar. Test the moving segment every tick, allowing
      // 4 mm for the fixed step of the live body AFTER the movement sweep.
      if (!pass) assert(gap(g.actor, wood()) >= radius - 0.004, 'overlap at ' + i)
    }
    if (pass) assert(g.actor.z < -165)
    else {
      const d = g.contacts.bodies
      // A loose beam is not a wall. A sprint can nudge it downstream
      // without letting the player pass through its current location.
      const log = plan.byId.get(timber)
      const centre = d.point(log, 0.5)
      if (!prev) assert(g.actor.z > -158)
      else assert(centre.z < -158.65)
      assert(g.actor.z > nearest(g.actor, wood()).z)
      assert.equal(d.reach.passage, undefined)
      assert(g.actor.z > -161)
    }
    assert.equal(flowing(g.story), false)
    assert(isSnapshot(g.snapshot(), land))
  }
})
test('vault collision is continuous from either direction including jumps and cancelled grips', () => {
  for (const [offset, launch] of [
    [0.8, 25],
    [1.5, 14],
    [0, 25],
    [-0.8, 18],
  ]) {
    const g = walkAt('approach', undefined, { x: axisX + offset, z: -166 })
    for (let t = 0; t < 130; t++) {
      safeStep(g, { sprint: true, move: { x: 0, z: 1 }, jump: t === launch }, t)
      if (headroom(g.actor)) assert(g.actor.y <= maxFeet(g.actor.x, g.actor.growth) + 0.001)
    }
  }
  const g = walkAt('approach', undefined, { z: -166, pitch: 0.8 })
  tick(g, { sprint: true, move: { x: 0, z: 1 } }, 82)
  tick(g, {}, 20)
  assert(headroom(g.actor))
  assert.equal(g.branch.focus(g), undefined)
  tick(g, held, 60)
  tick(g, { ...held, move: north.move }, 84)
  assert(g.actor.y < 0 && !g.traverse.hanging)
  const x = walkAt('approach', undefined, { z: -154.65, pitch: 0.2 })
  for (let i = 0; i < 130; i++) safeStep(x, i < 109 ? held : { cancelReach: true }, i)
  assert(!x.traverse.hanging)
})
test('a freely floating log samples approaching water, not its own sheltered center', () => {
  const state = record('approach').state
  state.changes = [[timber, 2550, -217, -161000, 0, 707, 0, 707, 1]]
  const g = walkAt('approach', state)
  tick(g, {}, 120)
  const d = g.contacts.bodies
  assert(d.point(plan.byId.get(timber)).z < -161.85)
  tick(g, {}, 609)
  assert(d.active.size === 0)
})
test('the bank cone adds a local foothold and never spends the story seed', () => {
  const seed = walkAt('middle')
  tick(seed, { plant: true })
  tick(seed, {}, 80)
  assert(seed.creek.anchor)
  assert(seed.creek.purchase(seed.actor) > 0.95)
  assert.equal(seed.creek.purchase({ x: 0, z: -155 }), 0)
  const planted = walkAt('middle', seed.snapshot())
  assert.deepEqual(planted.creek.anchor, seed.creek.anchor)
  tick(planted, tug, 190)
  tick(planted, { cancelReach: true })
  tick(planted, {}, 180)
  assert(planted.contacts.bodies.changed.has(timber))
  assert(planted.story.peel)
  assert.equal(planted.story.seed, 'waiting')
  const wet = walkAt('wading')
  tick(wet, { plant: true })
  tick(wet, { brace: true }, 160)
  assert(!wet.creek.anchor)
  const rooted = walkAt('middle')
  tick(rooted, { brace: true }, 145)
  assert(rooted.creek.anchor)
})
test('v4 after the jam restores a clear passage without dropping the winged seed', () => {
  const state = record('middle').state
  for (const action of ['brace', 'peel', 'take'])
    state.chapter = step(chapter, state.chapter, {
      kind: 'tap',
      actor: 'cedar',
      action,
      site: chapter.actions[action].site,
    }).state
  assert.equal(state.chapter.seed, 'held')
  const g = walkAt('middle', state)
  assert(g.contacts.bodies.changed.has(timber))
  assert(!g.creek.anchor)
  assert(g.contacts.bodies.reach.passage !== undefined)
  const saved = g.snapshot()
  const reload = walkAt('middle', saved)
  assert.deepEqual(reload.snapshot().changes, saved.changes)
  assert.equal(g.story.seed, 'held')
  g.restoreScenery()
  assert.equal(g.story.seed, 'held')
  assert(flowing(g.story))
})
test('only six new route pieces retain slots. Full journals still accept ordinary near-player contacts', () => {
  const both = [...plan.byId.values()].filter((h) => h.retain)
  assert.equal(both.length, 6)
  const other = [...plan.byId.values()].filter((h) => h.mass && h.kind === 'field' && h.a.z < -210)
  const changes = [...both, ...other.slice(0, maxChanges - both.length)].map((h) => {
    const p = centre(h)
    return [
      h.id,
      Math.round(p.x * 1000),
      Math.round(1000 * Math.max(p.y, riverbed(p.x, p.z) + 0.02)),
      Math.round(p.z * 1000),
      0,
      0,
      0,
      1000,
      0,
    ]
  })
  const c = new Contacts(land, changes)
  assert.equal(c.bodies.changed.size, maxChanges)
  const g = walkAt('inlet')
  const h = plan.byId.get('cobble/3199/-154896')
  assert(c.bodies.pull(g.actor, h, 0.5, h.a, 450, false, true))
  assert.equal(c.bodies.changed.size, maxChanges)
  for (const piece of both) assert(c.bodies.changed.has(piece.id))
  c.bodies.dispose()
})

test('a failed loose-scenery module keeps a planted pull and its crossing playable', () => {
  const g = walkAt('lodged')
  const d = g.contacts.bodies
  Object.defineProperty(d, 'available', { value: false })
  Object.defineProperty(d, 'loading', { value: true, configurable: true })
  tick(g, tug, 80)
  assert.equal(g.traverse.mode, 'unavailable')
  assert.equal(d.changed.size, 0)
  Object.defineProperty(d, 'loading', { value: false })
  let prev = d.point(plan.byId.get(timber)),
    split = false
  for (let i = 0; i < 213; i++) {
    tick(g, tug)
    if (d.changed.has(binding) && !d.changed.has(timber)) split = true
    const next = d.point(plan.byId.get(timber))
    assert(distance(next, prev) < 0.05)
    prev = next
  }
  tick(g, { cancelReach: true })
  tick(g, {}, 211)
  assert(split)
  assert.equal(d.active.size, 0)
  assert.equal(d.changed.size, 5)
  assert(g.story.peel, JSON.stringify([d.reach.field.flux, d.reach.passage, d.save()]))
  const state = g.snapshot()
  const passage = walkAt('inlet', state, { x: d.reach.passage })
  tick(passage, north, 168)
  assert(passage.actor.z < -165)
  assert(isSnapshot(state, land))
  assert.deepEqual(new Adventure(land, state).snapshot().changes, state.changes)
})

test('a single release crest crosses the outlet without jumping back when the free timber bobs', () => {
  const g = walkAt({ x: 3.54, z: -154.84, yaw: -0.096, pitch: -0.45, first: false })
  const f = g.contacts.bodies.reach.field
  let prev = 0,
    times = 0,
    peak = 0,
    outlet = 0,
    episodes = 0
  for (let i = 0; i < 350; i++) {
    tick(g, {
      brace: i >= 23 && i < 248,
      reach: i >= 47 && i < 235,
      reachPressed: i === 47,
      reachRelease: i === 235 ? 'hold' : undefined,
    })
    if (f.crest && !prev) episodes++
    if (f.crest && prev) {
      assert(f.crest >= prev)
      assert(f.crest - prev < 0.125)
    }
    if (f.crest > 162) times++
    if (f.crest >= 163.5 && f.crest <= 164.5) outlet = Math.max(outlet, -f.current(axisX, -164).z)
    peak = Math.max(peak, f.pulse)
    prev = f.crest
  }
  assert.equal(episodes, 1)
  assert(times > 75 && peak > 0.53)
  assert(outlet > 0.78)
  assert(g.story.peel)
})
test('the same moving impulses bend and rustle real ground cover, staying silent on an open trail or the bridge', async () => {
  const { brushAt, meadow } = await import('../src/world/understory.ts')
  const low = meadow(0, -2, 148).filter((p) => p.index < 148)
  const fine = meadow(0, -2, 445)
  assert.deepEqual(
    fine.filter((p) => p.index < 148),
    low,
  )
  const plant = low.find((p) => p.height > 0.54)
  assert(plant)
  assert(brushAt(plant).strength > 0.46)
  assert.equal(brushAt({ ...plant, y: plant.y + 2.35 }), undefined)
  assert.equal(brushAt({ x: axisX, z: -161, y: 3.158 }), undefined)
  const g = walkAt({ x: 4.35, z: -19.53, yaw: 0, pitch: -0.21, first: false })
  let impulses = 0
  for (let n = 0; n < 140; n++) {
    tick(g, n < 110 ? north : {})
    const trail = g.contacts.bodies.trail,
      last = trail.plants.at(-1)
    if (last?.at === trail.now && last.brush) impulses++
  }
  assert(impulses >= 3)
  tick(g, {}, 120)
  assert(!g.contacts.bodies.trail.plants.length)
})
