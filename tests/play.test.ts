import test from 'node:test'
import assert from 'node:assert/strict'
import { Adventure } from '../src/game/adventure'
import { Basin, fallen, sites } from '../src/world/landmarks'
import { REGION, START, floor, middle } from '../src/world/basin'
import { gap, slide } from '../src/game/collision'
import { workingBank, bridgeLog } from '../src/world/bridge'
import { lead } from '../src/game/route'
import { logBody, spawn, safe, travel, traits } from '../src/game/motion'
import { direction, distance } from '../src/game/math'
import { rest, STEP, type Intent } from '../src/game/contracts'
import { isSnapshot, Saves, prefix } from '../src/game/storage'
import { flowing } from '../src/game/chapter'
import { validWaterways } from '../src/game/rootways'
const land = new Basin()
const tick = (g: Adventure, i: Partial<Intent> = {}) =>
  g.tick({ route: 'solo', actor: g.actor.id, intent: { ...rest(), ...i } })
const run = (g: Adventure, t: number, i: Partial<Intent> = {}) => {
  for (let j = 0; j < Math.round(t * 60); j++) tick(g, i)
}
const fresh = () => {
  let g = new Adventure(land)
  g.start()
  return g
}
const store = () => {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v)
    },
  }
}
const fwd = { x: 0, z: -1 }
const freeInlet = (g: Adventure) => {
  // Apply the same yaw and pitch as a user turning toward the washed
  // end. No target, physics, quest or position is assigned by the pull.
  run(g, 0.32)
  const yaw = direction(g.actor, { x: workingBank.x - 0.34, z: workingBank.z - 4.97 })
  g.view.yaw = yaw
  g.view.pitch = -0.35
  const target = g.branch.focus(g)
  assert.equal(target?.id, bridgeLog, JSON.stringify([g.actor.x, g.actor.z, target?.id]))
  run(g, 3.5, { yaw, brace: true, reach: true })
  tick(g, { cancelReach: true })
  run(g, 2)
  assert(g.contacts.bodies.changed.has(bridgeLog))
  assert(g.contacts.bodies.reach?.passage !== undefined, 'aperture')
  assert(g.story.peel, 'the beam must actually move')
}

test('Cedar accelerates, brakes to a stop and anchors while the branch reaches', () => {
  const a = fresh(),
    z = a.actor.z
  tick(a, { move: fwd })
  assert(a.actor.vz < -0.7 && a.actor.vz > -0.9)
  run(a, 1, { move: fwd })
  assert(Math.abs(a.actor.vz + traits(0.5).speed) < 0.01)
  const k = a.actor.z
  run(a, 0.6)
  assert(a.actor.z < k - 0.04 && a.actor.z > k - 0.1 && Math.abs(a.actor.vz) < 0.01 && a.actor.z < z)
  run(a, 0.5, { brace: true, move: fwd })
  assert.equal(a.actor.grip, 1)
  const anchored = a.actor.z
  run(a, 0.5, { brace: true, reach: true, move: fwd })
  assert.equal(a.actor.z, anchored)
  assert.equal(a.actor.extension, 1)
  run(a, 0.9)
  assert.equal(a.actor.extension, 0)
  assert.equal(a.actor.grip, 0)
})
test('An aerial kick clears the windfall without another ground launch', () => {
  const g = fresh()
  g.actor = spawn({ x: fallen.a.x + 4.6, z: -REGION.log + 2.25 })
  run(g, 0.96, { move: fwd })
  assert(g.actor.z > -REGION.log + 0.68)
  tick(g, { jump: true, move: fwd })
  run(g, 0.23, { move: fwd })
  assert(!g.actor.grounded)
  assert(g.actor.y - floor(g.actor.x, g.actor.z) > 0.74)
  tick(g, { jump: true, move: fwd })
  const jumps = g
    .drain()
    .map((e) => e.kind)
    .filter((e) => e === 'jump' || e === 'flip')
  assert.deepEqual(jumps, ['jump', 'flip'])
  run(g, 2, { move: fwd })
  assert(g.actor.z < -REGION.log - 1.4)
  assert.equal(g.actor.grounded, true)
  assert.equal(g.actor.y, land.floor(g.actor.x, g.actor.z))
})
test('Windfall requires both grip and reach, retains displacement and permits passage', () => {
  const g = fresh()
  g.actor = spawn({ x: fallen.a.x + 4.6, z: -REGION.log + 1.4 })
  run(g, 1, { reach: true })
  assert.equal(g.log.offset, 0)
  run(g, 1, { brace: true })
  assert.equal(g.log.offset, 0)
  run(g, 1.7, { brace: true, reach: true })
  assert(g.log.offset > 1 && g.log.offset < travel)
  run(g, 0.5)
  const q = g.log.offset
  run(g, 0.5)
  assert.equal(g.log.offset, q)
  run(g, 6, { reach: true, brace: true })
  assert.equal(g.log.offset, travel)
  assert.equal(g.drain().filter((e) => e.kind === 'rolled').length, 1)
  run(g, 2, { move: fwd })
  assert(g.actor.z < -REGION.log)
})
test('swept solids slide along walls and never tunnel, including a zero-length trunk capsule', () => {
  const wall = { id: 'bank', a: { x: -5, z: -1 }, b: { x: 3, z: -1 }, radius: 0.02 }
  const trunk = { id: 'fir', a: { x: 0, z: -1 }, b: { x: 0, z: -1 }, radius: 0.3 }
  for (const c of [wall, trunk]) {
    const p = slide({ x: 0, z: 1 }, { x: 0, z: -2000 }, 0.46, 0.2, [c])
    assert(gap(p.position, c) > 0.45999 && Math.abs(p.velocity.z) < 0.001)
  }
  const p = slide({ x: 0, z: 1 }, { x: 1, z: -10 }, 0.46, 0.4, [wall])
  assert(p.position.x > 0.39)
})
test('only the solo actor can dispatch. The world never advances in the opening', () => {
  const g = new Adventure(land)
  run(g, 2, { move: fwd })
  assert.equal(g.actor.z, START.z)
  assert.throws(() =>
    g.tick({
      route: 'shared',
      actor: 'cedar',
      sequence: 0,
      tick: 0,
      revision: 0,
      world: 'rain-creek',
      intent: rest(),
    }),
  )
})
test('both latch orders, no distant action, no waiting, no early planting, no rollback', () => {
  for (const first of ['peel', 'brace'] as const) {
    const g = fresh()
    tick(g, { reach: true, brace: true, tap: true })
    assert(!g.story.brace && !g.story.peel)
    // Moving checkpoints here skips the five seconds normally needed to
    // finish retracting the missed reach. Clear the held controls as on resume.
    g.releaseControls()
    for (const id of [first, first === 'peel' ? 'brace' : 'peel'] as const) {
      g.actor = spawn(id === 'peel' ? workingBank : sites[id])
      if (id === 'peel') {
        tick(g, { tap: true })
        assert(!g.story.peel)
        freeInlet(g)
      } else {
        tick(g, { tap: true })
        run(g, 1.5)
      }
      assert(g.story[id])
      assert(isSnapshot(g.snapshot(), land))
    }
    assert(flowing(g.story))
    g.actor = spawn(sites.sow)
    tick(g, { tap: true })
    assert.equal(g.story.seed, 'waiting')
    g.actor = spawn(sites.take)
    tick(g, { tap: true })
    assert.equal(g.story.seed, 'held')
    g.actor = spawn(sites.sow)
    tick(g, { plant: true })
    assert.equal(g.story.seed, 'held')
  }
})
for (const hero of ['cedar', 'redwood'] as const)
  test(
    hero +
      ' · a continuous input walk from the title spawn, with persistent stream changes and reload during a root run',
    () => {
      let g = new Adventure(land, undefined, hero),
        then = 0,
        last = { ...g.actor },
        seen = new Set<string>()
      g.start()
      for (let i = 0; i < 60 * 650; i++) {
        const goal = g.aim
        if (!goal) break
        const a = g.actor
        if (goal.id === 'peel' && distance(a, goal.pos) < 0.1) {
          seen.add(goal.id + '-' + goal.name)
          freeInlet(g)
          continue
        }
        if (g.near) {
          const key = g.near.action
          seen.add(g.near.id + '-' + g.near.name)
          tick(g, { [key]: true })
          run(g, 1.3)
          assert(isSnapshot(g.snapshot(), land), 'valid after ' + goal.name)
          continue
        }
        const steering = lead(a, goal),
          yaw = direction(a, steering)
        g.view.yaw = yaw
        tick(g, {
          yaw,
          move: { x: Math.sin(yaw), z: -Math.cos(yaw) },
          jump: g.windfall && gap(a, logBody(g.log.offset)) < 1.36 && a.z > -REGION.log,
        })
        if (g.links.drawing === 0 && g.links.paths[0].length > 5 && !then) {
          const snap = g.snapshot()
          assert(isSnapshot(snap, land))
          then = g.ticks
          g = new Adventure(land, JSON.parse(JSON.stringify(snap)), hero)
          assert.deepEqual(g.snapshot(), snap)
        }
        if (i % 240 === 0) {
          if (i)
            assert(
              distance(a, last) > 0.5,
              'stuck heading for ' + goal.name + ' at ' + JSON.stringify([a.x, a.z, steering]),
            )
          last = { ...a }
        }
      }
      console.log('Direct walk', hero, ((then + g.ticks) * STEP).toFixed(2), 's,', seen.size, 'contacts')
      assert.equal(g.done, true)
      assert(then > 0)
      assert.equal(seen.size, 10)
      assert.equal(g.mask, 7)
      assert(validWaterways(g.links, 7))
      assert.equal(g.story.seed, 'planted')
      assert(g.links.paths.every((p) => p.length >= 5))
      const after = g.snapshot()
      const reload = new Adventure(land, after, hero)
      run(reload, 60)
      assert.deepEqual(reload.snapshot(), after)
      for (let i = 0; i < 2; i++) {
        for (let [j, id] of (['take', 'peel', 'brace', 'sow'] as const).entries()) {
          reload.actor = spawn(sites[id], 0, 0.72, hero)
          tick(reload)
          assert.equal(reload.story.weather, ['gather', 'shower', 'drain', 'still'][j])
          // A revisit may nudge a loose stone at the landing. The weather
          // latch must still fire once only while it settles.
          const stage = reload.story.weather
          // Parked debris re-enters the nearby island every sixth tick.
          run(reload, 0.1)
          for (let t = 0; t < 720 && reload.contacts.bodies.active.size; t++) tick(reload)
          assert.equal(reload.contacts.bodies.active.size, 0)
          assert.equal(reload.story.weather, stage)
          const saved = reload.snapshot()
          run(reload, 3)
          assert.deepEqual(reload.snapshot(), saved)
        }
      }
    },
  )
test('two-slot save recovers from corruption, never grants a false clear, validates location and catches storage errors', () => {
  const m = store(),
    s = new Saves(land, m),
    g = fresh()
  assert(!s.read())
  const a = g.snapshot()
  assert(s.write(a))
  g.actor = spawn(sites.peel)
  tick(g, { tap: true })
  const b = g.snapshot()
  assert(s.write(b))
  assert.deepEqual(new Saves(land, m).read(), b)
  m.setItem(prefix + 'b', '{ ')
  assert.deepEqual(new Saves(land, m).read(), a)
  m.setItem(prefix + 'b', JSON.stringify({ schema: 7, revision: 3, state: a }))
  const v = new Saves(land, m)
  assert.deepEqual(v.read(), a)
  assert(v.write(a))
  assert.equal(JSON.parse(m.getItem(prefix + 'b')!).schema, 7)
  for (let bad of [
    null,
    0,
    {},
    { ...a, point: { x: 1e5, z: 1e9 } },
    { ...a, mask: 4 },
    { ...a, view: { yaw: NaN } },
    { ...a, offset: 10 },
    { ...a, chapter: { ...a.chapter, seed: 'held' } },
    { ...a, links: { paths: [[], [], []], drawing: 1 } },
  ])
    assert(!isSnapshot(bad, land))
  const broken = new Saves(land, {
    getItem: () => {
      throw Error('disabled')
    },
    setItem: () => {
      throw Error('full')
    },
  })
  assert.equal(broken.read(), undefined)
  assert.equal(broken.write(a), false)
  assert(broken.failed)
})

test('windfall stays in contact along the entire track and cannot sweep through a trunk', () => {
  const start = logBody(0)
  for (let k = 0; k <= 40; k++) {
    const log = logBody((k / 40) * travel)
    const dy = floor(log.a.x, log.a.z) - floor(start.a.x, start.a.z)
    for (let j = 0; j <= 15; j++) {
      const t = j / 15
      const x = log.a.x + (log.b.x - log.a.x) * t,
        z = log.a.z + (log.b.z - log.a.z) * t
      const px = start.a.x + (start.b.x - start.a.x) * t,
        pz = start.a.z + (start.b.z - start.a.z) * t
      assert(Math.abs(floor(px, pz) + dy - floor(x, z)) < 0.008, 'air gap on the track')
      for (const tree of land.cylinders(x, z)) assert(gap(tree, log) > tree.r)
    }
  }
})

test('the crossing stones support Cedar above the wet channel', async () => {
  const { crossings, riverbed } = await import('../src/world/basin')
  for (let { stones } of crossings) {
    for (let p of stones.slice(1, -1)) {
      const g = fresh()
      g.actor = spawn(p)
      run(g, 0.5)
      assert(g.actor.y >= riverbed(p.x, p.z))
      assert(Math.abs(g.actor.y - p.y - p.h) < 0.05)
      assert(g.actor.grounded && g.actor.y > 0)
    }
  }
})

test('the optional guide uses the actual windfall gap at both speeds, despite input delay', () => {
  for (const sprint of [false, true])
    for (const delay of [0, 0.8, 3.6, 10]) {
      const g = fresh()
      const forward = () => {
        const yaw = direction(g.actor, lead(g.actor, g.aim!))
        tick(g, { move: { x: Math.sin(yaw), z: -Math.cos(yaw) }, yaw, sprint })
      }
      for (let i = 0; i < 60 * 75 && gap(g.actor, logBody(0)) > 0.472; i++) forward()
      assert(gap(g.actor, logBody(0)) < 0.49, 'guide missed the windfall')
      for (let i = 0; i < 60 * delay; i++) forward()
      run(g, 5.8, { brace: true, reach: true })
      assert.equal(g.log.offset, travel, 'full travel')
      for (let i = 0; i < 60 * 12 && -g.actor.z < 70; i++) forward()
      assert(-g.actor.z >= 70, 'guide blocked after moving the windfall')
    }
})

test('recovery returns a wandering player to safe ground at every metre of trail', () => {
  const g = fresh()
  for (let s = REGION.min; s <= REGION.max; s++) {
    g.actor = spawn({ x: middle(s) - 61, z: -s })
    g.recover()
    assert(safe(land, g.actor, g.log.offset), 'blocked at ' + s)
  }
})
