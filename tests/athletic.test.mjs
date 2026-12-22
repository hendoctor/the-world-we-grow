// Standalone 60 Hz contract tests. These exercise the actual controller,
// gameplay command boundary, geometry and camera without a renderer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three'
import { Adventure } from '../src/game/adventure.ts'
import { rest, STEP } from '../src/game/contracts.ts'
import { move, spawn, stillLog, traits, sprintScale, radius } from '../src/game/motion.ts'
import { bridgeArm, soffit, trunkHeight } from '../src/game/bridge.ts'
import { Branch } from '../src/game/grapple.ts'
import { Cedar } from '../src/actors/cedar.ts'
import { lead } from '../src/game/route.ts'
import { Rig } from '../src/engine/camera.ts'
import { Basin, roadway } from '../src/world/landmarks.ts'
import { REGION, START } from '../src/world/basin.ts'
import { bridgeDeck } from '../src/world/inventory.ts'
import { isSnapshot } from '../src/game/storage.ts'
import { cases, checkpoint, land } from './holds.mjs'

const near = (a, b, tolerance = 1e-7) => assert(Math.abs(a - b) < tolerance, a + ' != ' + b)
const pace = (a) => Math.hypot(a.vx, a.vz)
const next = (g, input = {}) =>
  g.tick({ route: 'solo', actor: g.actor.id, intent: { ...rest(), yaw: g.view.yaw, ...input } })
const north = { x: 0, z: -1 }
const east = { x: 1, z: 0 }
const flat = () => 1
function track(floor = flat, growth = 0.5) {
  const terrain = { floor, barriers: [], cylinders: () => [] }
  const a = { ...spawn({ x: 0, z: 0 }, 0, growth), y: floor(0, 0) }
  const log = stillLog(),
    branch = new Branch(terrain)
  const effects = []
  const tick = (input = {}, n = 1) => {
    for (let i = 0; i < n; i++) effects.push(...move(a, { ...rest(), ...input }, terrain, log, false, branch))
  }
  return { a, tick, effects }
}

test('jog and sprint turn immediately, keep analog range and brake on release', () => {
  for (const growth of [0.5, 0.56, 0.6, 0.72]) {
    const { a, tick } = track(flat, growth)
    const jog = traits(growth).speed,
      run = jog * sprintScale
    tick({ move: { x: 0.18, z: -0.24 } }, 5)
    near(pace(a), jog * 0.3)
    let n = 0
    while (n < 22 && pace(a) < run * 0.9) {
      const before = pace(a)
      tick({ move: north, sprint: true })
      assert(pace(a) > before && pace(a) <= run)
      n++
    }
    assert(n * STEP >= 0.2 && n * STEP <= 0.32)
    tick({ move: north, sprint: true }, 7)
    near(a.vz, -run)
    const start = { ...a }
    tick({ move: east, sprint: true })
    near(a.z, start.z)
    near(a.vx, run)
    tick({ move: { x: -1, z: 0 }, sprint: true })
    near(a.x, start.x)
    near(a.vx, -run)
    tick({ move: { x: 1, z: -1 }, sprint: true })
    near(pace(a), run)
    const before = { ...a }
    tick({}, 7)
    near(pace(a), 0)
    assert(Math.hypot(a.x - before.x, a.z - before.z) <= 0.3)
    tick({ move: east, sprint: true }, 10)
    tick({ move: east, sprint: true, brace: true }, 5)
    near(pace(a), 0)
    assert(!a.sprinting)
  }
})

test('air steering is bounded, a fresh late press flips once and coyote expires at a ledge', () => {
  const { a, tick, effects } = track()
  tick({ move: north, sprint: true }, 12)
  tick({ move: north, sprint: true, jump: true })
  const airborne = a.vz
  tick({ move: east, sprint: true, jump: true })
  assert(!a.grounded && a.vx > 0 && a.vz < 0)
  near(Math.hypot(a.vx, a.vz - airborne), 26 * STEP)
  tick({}, 36)
  assert(!a.grounded && a.vy < 0)
  tick({ jump: true })
  tick({}, 65)
  assert.deepEqual(
    effects.filter((e) => e === 'jump' || e === 'flip' || e === 'land'),
    ['jump', 'flip', 'land'],
  )
  for (const delay of [3, 9]) {
    const s = track((x) => (x < 0.5 ? 2 : 0))
    while (s.a.grounded && s.a.x < 1) s.tick({ move: east })
    assert(!s.a.grounded)
    s.tick({}, delay)
    s.tick({ jump: true })
    assert.equal(s.effects.includes('jump'), delay === 3)
    s.tick({}, 90)
    assert(s.a.grounded)
    assert.equal(s.effects.filter((e) => e === 'land').length, 1)
  }
})

test('continuous grades stick in both directions, steep faces slide, short steps climb and high steps block', () => {
  for (const grade of [-0.94, 0, 0.52, 0.99]) {
    const s = track((x) => 10 + grade * x)
    for (let i = 0; i < 96; i++) {
      s.tick({ move: i < 48 ? east : { x: -1, z: 0 }, sprint: true })
      assert(s.a.grounded)
      near(s.a.y, 10 + grade * s.a.x)
    }
    assert(!s.effects.includes('land'))
  }
  for (const x of [1, 0.12]) {
    const s = track((px) => 1 + px * 2)
    s.tick({ move: { x, z: 0 } }, 42)
    near(s.a.x, 0)
    s.tick({ move: { x: 1, z: -1 }, sprint: true }, 42)
    near(s.a.x, 0)
    assert(s.a.z < -2)
  }
  for (const step of [0.18, 0.62, 2.5]) {
    const s = track((x) => 1 + (x > 0.45 ? step : 0))
    s.tick({ move: east, sprint: true }, 24)
    assert.equal(s.a.x > 1, step === 0.18)
    near(s.a.y, step === 0.18 ? 1.18 : 1)
    if (step === 0.62) {
      s.tick({ move: east, jump: true, sprint: true })
      s.tick({ move: east, sprint: true }, 55)
      assert(s.a.x > 1 && s.a.grounded)
      near(s.a.y, 1.62)
    }
  }
})

test('motion feed snapshots resolved travel and one downward impulse per landing, independent of frame grouping', () => {
  const world = new Basin()
  function run(fps) {
    const g = new Adventure(world),
      samples = []
    g.onMotion = (m) => {
      assert.equal(g.motion, m)
      assert.equal(g.ticks, m.tick)
      samples.push(m)
    }
    next(g)
    assert.equal(samples.length, 0)
    g.start()
    for (let i = 1; i <= fps * 2; i++) {
      while (g.ticks < Math.floor((60 * i) / fps))
        next(g, { move: north, sprint: g.ticks < 35, jump: g.ticks === 10 })
    }
    assert.equal(samples.length, 120)
    let landing
    for (const [i, s] of samples.entries()) {
      assert(
        Object.isFrozen(s) &&
          Object.isFrozen(s.current) &&
          Object.isFrozen(s.previous) &&
          Object.isFrozen(s.velocity),
      )
      if (i) assert.deepEqual(s.previous, samples[i - 1].current)
      for (const axis of ['x', 'y', 'z']) near((s.current[axis] - s.previous[axis]) / STEP, s.velocity[axis])
      if (s.landed) {
        assert(!landing && s.grounded && !samples[i - 1].grounded)
        assert(s.landingSpeed > 3)
        near(s.landingImpulse, s.landingSpeed * s.mass)
        landing = s
      } else {
        near(s.landingImpulse, 0)
        near(s.landingSpeed, 0)
      }
    }
    assert.equal(g.drain().filter((e) => e.kind === 'land').length, 1)
    assert(landing)
    assert(!('motion' in g.snapshot()))
    g.recover()
    assert.deepEqual(g.motion.current, g.motion.previous)
    near(g.motion.landingImpulse, 0)
    assert.equal(samples.length, 120)
    return samples
  }
  const ref = run(60)
  for (const fps of [8, 24, 30, 120]) assert.deepEqual(run(fps), ref)
})

test('a grip and mantle publish real travel without an impact or a second physics step', () => {
  const scene = cases.get('arch')
  const g = new Adventure(land, checkpoint(scene).state)
  let stepCount = 0,
    climbing = false,
    lifted = false,
    moved = false,
    impacts = 0
  g.onMotion = (s) => {
    stepCount++
    if (s.landed || s.landingImpulse) impacts++
    if (g.traverse.mantling) {
      lifted = true
      if (Math.abs(s.velocity.y) > 0.01 && !g.actor.vy) moved = true
    }
    if (g.traverse.hanging) climbing = true
  }
  for (let i = 0; i < 480; i++) {
    next(g, {
      reach: true,
      move: i >= 102 ? { x: Math.sin(g.view.yaw), z: -Math.cos(g.view.yaw) } : rest().move,
      jump: i === 102,
    })
    if (lifted && g.actor.grounded) break
  }
  assert(climbing && lifted && moved && g.actor.grounded)
  assert.equal(stepCount, g.ticks)
  assert.equal(impacts, 0)
  near(g.actor.y, bridgeDeck)
})

const cz = -REGION.dam
test('the lens passes through an open arch and hits the underside, abutment, stairs and deck', () => {
  const x = roadway,
    z = cz
  const beam = (p, d) => bridgeArm(p, d, 0.2)
  near(beam({ x, y: 1, z: z + 6 }, { x: 0, y: 0, z: -12 }), 1)
  const up = beam({ x, y: 1, z }, { x: 0, y: 3, z: 0 })
  near(1 + 3 * up, 1.932, 0.001)
  const down = beam({ x, y: 6, z }, { x: 0, y: -5, z: 0 })
  near(6 - 5 * down, bridgeDeck + 0.2)
  const bank = beam({ x: x + 3, y: 1, z: z - 5 }, { x: 0, y: 0, z: 10 })
  assert(bank > 0.23 && bank < 0.28)
  assert(beam({ x: x - 6, y: 2.6, z }, { x: 3, y: 0, z: 0 }) < 0.4)
  near(beam({ x: x - 7, y: 5, z }, { x: 12, y: 0, z: 0 }), 1)
})

test('deck rail, underpass shoulder and closed spandrel resist repeated sprint pressure', () => {
  for (const s of [-1, 1]) {
    const g = new Adventure(land)
    g.start()
    const start = { x: roadway, z: cz }
    g.actor = spawn(start)
    g.actor.y = bridgeDeck
    for (let i = 0; i < 100; i++) next(g, { move: { x: 0, z: s }, sprint: true })
    near(g.actor.y, bridgeDeck)
    assert(Math.abs(g.actor.z - cz) < 1.2)
    g.actor = spawn(start)
    for (let i = 0; i < 110; i++) {
      next(g, { move: { x: s, z: 0 }, sprint: true })
      assert(g.actor.y + trunkHeight <= soffit(g.actor.x, g.actor.z, radius) + 1e-5)
    }
    assert(Math.abs(g.actor.x - roadway) < 1.2)
    g.actor = spawn({ x: roadway + 2.7 * s, z: cz + 4 })
    for (let i = 0; i < 122; i++) next(g, { move: north, sprint: true, jump: i === 29 })
    assert(g.actor.z > cz + 2.5 && g.actor.y < 2)
  }
})

for (const hero of ['cedar', 'redwood'])
  test(
    hero + ' · off-centre walks, sprints and jumps across both bridge levels keep both lenses clear',
    () => {
      const g = new Adventure(land)
      g.start()
      g.contacts.bodies.restoreOpenReach()
      let samples = 0,
        routes = 0,
        impacts = 0,
        worstFrame = 0,
        worstStep = 0
      for (const deck of [false, true])
        for (const sprint of [false, true])
          for (const sign of [1, -1]) {
            for (const lane of deck ? [-0.94, -0.55, 0, 0.55, 0.94] : [-0.46, -0.22, 0, 0.22, 0.46])
              for (const jumping of [true, false]) {
                const dir = deck ? { x: sign, z: 0 } : { x: 0, z: sign }
                const yaw = Math.atan2(dir.x, -dir.z)
                const cams = []
                for (const aspect of [16 / 9, 390 / 844])
                  for (const first of [false, true]) {
                    const camera = new PerspectiveCamera(56, aspect, 0.065, 945),
                      rig = new Rig(camera)
                    rig.cut()
                    cams.push({ camera, rig, first, prev: null })
                  }
                g.actor = spawn(
                  deck ? { x: roadway - 6.55 * sign, z: cz + lane } : { x: roadway + lane, z: cz - 4 * sign },
                  yaw,
                  0.72,
                  hero,
                )
                g.view = { yaw, pitch: -0.16, first: false }
                const a = g.actor
                const project = () => (deck ? a.x - roadway : a.z - cz) * sign
                const end = deck ? 6.35 : 3.88
                let landed = 0,
                  jumped = false
                for (let i = 0; i < 330 && project() <= end; i++) {
                  const jump = jumping && !jumped && project() >= -1.2
                  next(g, { sprint, move: dir, jump })
                  jumped ||= jump
                  if (g.motion.landed) {
                    landed++
                    impacts++
                  }
                  if (!jumping) assert(a.grounded)
                  if (deck && Math.abs(a.x - roadway) < 4.4) assert(a.y >= bridgeDeck - 1e-6)
                  if (!deck) assert(a.y + trunkHeight <= soffit(a.x, a.z, radius) + 1e-5)
                  const v = g.motion.velocity
                  worstStep = Math.max(worstStep, Math.hypot(v.x, v.z) * STEP)
                  for (const c of cams) {
                    g.view.first = c.first
                    c.rig.update(g, STEP, i * STEP, false, false)
                    const p = c.camera.position
                    if (c.prev) worstFrame = Math.max(worstFrame, p.distanceTo(c.prev))
                    if (!deck && Math.abs(p.z - cz) < 2.37)
                      assert(Math.hypot(p.x - roadway, Math.max(0, p.y - 0.032)) < 1.93)
                    if (deck && Math.abs(p.z - cz) < 2.13 && Math.abs(p.x - roadway) < 4.44)
                      assert(p.y > bridgeDeck + 0.17)
                    assert(p.y >= g.contacts.ground(p.x, p.z) + 0.26)
                    const facing = c.camera.getWorldDirection(new Vector3())
                    near(facing.x * Math.cos(yaw) + facing.z * Math.sin(yaw), 0)
                    c.prev = p.clone()
                    samples++
                  }
                }
                assert(project() > end)
                assert.equal(landed, +jumping)
                routes++
              }
          }
      console.log('Bridge', JSON.stringify({ hero, routes, samples, impacts, worstFrame, worstStep }))
      assert.equal(routes, 80)
      assert(worstStep < 0.13 && worstFrame < 0.24)
    },
  )

test('an elevated bridge save restores on the deck and preserves a validated ground fallback', () => {
  const g = new Adventure(land)
  g.start()
  g.actor = spawn({ x: roadway - 6.2, z: cz })
  while (g.actor.x < roadway && g.ticks < 130) next(g, { move: east, sprint: true })
  near(g.actor.y, bridgeDeck)
  const state = g.snapshot()
  assert(isSnapshot(state, land) && state.perch)
  const resumed = new Adventure(land, state)
  near(resumed.actor.y, bridgeDeck)
  near(resumed.motion.landingImpulse, 0)
  near(resumed.actor.x, g.actor.x)
  next(resumed)
  assert(resumed.actor.grounded && !resumed.motion.landed)
  resumed.view.yaw = Math.PI / 2
  assert.notEqual(resumed.contacts.aim(resumed.actor, resumed.view, 0)?.h.kind, 'arch')
  const dest = lead(resumed.actor, resumed.aim)
  assert(dest.x > roadway + 5.5 && dest.z === cz)
})

test('view yaw stays on the input tick, idle settles and the low motion preset holds level', () => {
  const g = new Adventure(land)
  g.start()
  g.actor = spawn(START)
  const camera = new PerspectiveCamera(55, 16 / 9, 0.065, 945),
    rig = new Rig(camera)
  rig.cut()
  let roll = 0
  for (let i = 0; i < 240; i++) {
    g.view.yaw = Math.atan2(Math.sin(i * 0.041), Math.cos(i * 0.041))
    g.view.first = i % 80 >= 40
    rig.update(g, STEP, i * STEP, false, false)
    const axis = camera.getWorldDirection(new Vector3())
    near(axis.x * Math.cos(g.view.yaw) + axis.z * Math.sin(g.view.yaw), 0)
    roll = Math.max(roll, Math.abs(rig.contact.roll))
  }
  assert(roll > 0 && roll <= 0.0121)
  for (let i = 0; i < 110; i++) rig.update(g, STEP, 5 + i * STEP, false, false)
  const idle = camera.position.clone()
  for (let i = 0; i < 120; i++) {
    rig.update(g, STEP, 7 + i * STEP, false, false)
    assert(camera.position.distanceTo(idle) < 1e-6)
  }
  g.view.first = true
  for (let i = 0; i < 120; i++) {
    g.view.yaw += 0.04
    rig.update(g, STEP, 9 + i * STEP, false, true)
    assert.equal(rig.contact.roll, 0)
  }
})

for (const hero of ['cedar', 'redwood'])
  test(hero + ' · the mature crown clears the arch during sprints and low jumps', () => {
    const m = new MeshBasicMaterial()
    const cedar = new Cedar({ plain: m, bark: m, leaf: m, glow: m, stone: m })
    const g = new Adventure(land)
    g.start()
    g.contacts.bodies.restoreOpenReach()
    const q = new Vector3()
    let count = 0,
      worst = 0
    for (const lane of [-0.45, 0, 0.45])
      for (const sign of [-1, 1])
        for (const jump of [false, true]) {
          g.actor = spawn({ x: roadway + lane, z: cz + 4 * sign }, sign > 0 ? 0 : Math.PI, 0.72, hero)
          g.view.yaw = g.actor.yaw
          let jumped = false
          for (let i = 0; i < 132 && (g.actor.z - cz) * sign > -3.9; i++) {
            const press = jump && !jumped && (g.actor.z - cz) * sign < 0.95
            next(g, { move: { x: 0, z: -sign }, sprint: true, jump: press })
            jumped ||= press
            cedar.roots.step(g)
            cedar.update(g, i / 60, STEP, false)
            cedar.trunk.updateMatrixWorld()
            for (const node of cedar.trunk.children) {
              const pos = node.geometry.attributes.position
              for (let j = 0; j < pos.count; j++) {
                q.fromBufferAttribute(pos, j).applyMatrix4(node.matrixWorld)
                if (Math.abs(q.z - cz) > 2.21) continue
                count++
                worst = Math.max(worst, Math.hypot(q.x - roadway, Math.max(0, q.y - 0.032)))
              }
            }
          }
          assert((g.actor.z - cz) * sign <= -3.9)
        }
    console.log('Crown', JSON.stringify({ hero, count, worst }))
    assert(count > 4e6 && worst < 2.1)
    cedar.group.traverse((n) => n.geometry?.dispose())
    m.dispose()
  })
