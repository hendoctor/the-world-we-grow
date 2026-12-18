import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { Adventure } from '../src/game/adventure'
import { onPath } from '../src/world/basin'
import { Basin } from '../src/world/landmarks'
import { spawn } from '../src/game/motion'
import { Rig } from '../src/engine/camera'

test('Continue starts in the saved part of the valley on the very first frame', () => {
  const land = new Basin()
  for (const aspect of [16 / 9, 390 / 844]) {
    for (const first of [true, false]) {
      const camera = new PerspectiveCamera(55, aspect, 0.065, 945)
      const rig = new Rig(camera)
      const game = new Adventure(land)
      rig.update(game, 1 / 60, 2, true, false)
      game.start()
      game.actor = spawn(onPath(417))
      game.view.first = first
      game.view.yaw = Math.PI / 2
      const { x, y, z } = game.actor
      rig.cut()
      rig.update(game, 1 / 60, 2.017, false, false)
      const aim = camera.getWorldDirection(new Vector3())
      assert(aim.x > 0.9)
      const gap = camera.position.distanceTo(new Vector3(x, y + 1.88, z))
      assert(gap < (first ? 0.26 : 9), 'camera stays close to Cedar on restore')
      if (!first) {
        const trunk = new Vector3(x, y + 1.88, z).project(camera)
        assert(trunk.z < 1 && Math.abs(trunk.x) < 0.72 && Math.abs(trunk.y) < 0.72)
      }
    }
  }
})

import { FARM, floor, onBank, START, driftwood } from '../src/world/basin'
import { farmLocal, houseBounds, houseSolids } from '../src/world/housePlan'
import { rest } from '../src/game/contracts'
import { gap } from '../src/game/collision'
import { clearArm } from '../src/engine/camera'
import { safe, traits } from '../src/game/motion'
import { prefix, Saves } from '../src/game/storage'
import { distance, TAU } from '../src/game/math'

function rigAt(x: number, z: number, yaw = 0, first = false, aspect = 16 / 9) {
  const camera = new PerspectiveCamera(56, aspect, 0.065, 945),
    rig = new Rig(camera)
  const land = new Basin(),
    game = new Adventure(land)
  game.start()
  game.actor = spawn({ x, z }, yaw)
  game.view = { yaw, pitch: -0.14, first }
  rig.cut()
  rig.update(game, 1 / 60, 0, false, false)
  return { camera, rig, game, land }
}

test('a moving V toggle preserves full game state and direction, including rapid reversals', () => {
  const { camera, rig, game } = rigAt(START.x, 0, 0.38)
  let last = camera.position.clone(),
    closest = Infinity,
    longest = 0
  for (let i = 0; i < 280; i++) {
    const intent = { ...rest(), move: { x: Math.sin(0.38), z: -Math.cos(0.38) }, yaw: 0.38 }
    game.tick({ route: 'solo', actor: 'cedar', intent })
    if ([19, 73, 81, 101, 188, 194, 197, 199, 202].includes(i)) game.view.first = !game.view.first
    const state = structuredClone(game.snapshot())
    rig.update(game, 1 / 60, i / 60, false, false)
    assert.deepEqual(game.snapshot(), state)
    const aim = camera.getWorldDirection(new Vector3())
    assert(Math.abs(Math.atan2(aim.x, -aim.z) - 0.38) < 1e-6)
    assert(camera.position.distanceTo(last) < 1.13, 'no instant displacement on a toggle')
    closest = Math.min(closest, rig.contact.actual)
    longest = Math.max(longest, rig.contact.actual)
    last = camera.position.clone()
  }
  assert(closest < 0.21 && longest > 5.7)
  assert(game.actor.z < -5)
})

test('open doors admit the sweep, solid sashes and the projecting roof stop it', () => {
  const { game } = rigAt(FARM.x, FARM.z)
  const o = new Vector3(FARM.x, 7.51, FARM.z)
  assert.equal(clearArm(game, o, new Vector3(5.97, 0, 0)), 1)
  assert.equal(clearArm(game, o, new Vector3(0, 0, 5.97)), 1)
  const c = clearArm(game, o, new Vector3(0, 0, -6))
  assert(c > 0.39 && c < 0.45)
  const t = clearArm(game, new Vector3(FARM.x + 7.1, 7.2, FARM.z), new Vector3(-6, 5, 0.1))
  assert(t > 0.3 && t < 0.43)
  // The view up from the field cannot enter the roof above the porch.
  const r = clearArm(game, new Vector3(FARM.x, 7.2, FARM.z + 8), new Vector3(0, 5, -6))
  assert(r < 0.75 && r > 0.59)
})

test('an obstruction shortens the arm immediately and releases without clipping or a spring-through', () => {
  const { game, rig, camera } = rigAt(FARM.x, FARM.z, Math.PI)
  assert(rig.contact.blocked)
  assert(rig.contact.actual < 2.9)
  assert(camera.position.z > FARM.z - 2.8)
  game.view.yaw = 0
  let prior = rig.contact.actual
  for (let i = 0; i < 90; i++) {
    rig.update(game, 1 / 60, i / 60, false, false)
    assert(rig.contact.actual <= prior + 0.47)
    assert(rig.contact.actual >= prior - 0.0001)
    prior = rig.contact.actual
  }
  assert(!rig.contact.blocked)
  assert(rig.contact.actual > 5.8)
  game.view.yaw = Math.PI
  rig.update(game, 1 / 60, 3, false, false)
  assert(rig.contact.actual < 2.9 && camera.position.z > FARM.z - 2.8)
})

test('all camera orbits keep the lens clear of real farmhouse walls, rock bars, bank and forest', () => {
  const { game, camera, rig, land } = rigAt(FARM.x, FARM.z)
  let count = 0,
    blocked = 0
  const points = []
  for (let x = -4; x < 7; x += 0.68) for (let z = -4; z < 5; z += 0.79) points.push(farmLocal(x, z))
  for (let s = 0; s <= 167; s += 3.27) points.push(onPath(s), onBank(s, -0.4), onBank(s, 1.5, -1))
  for (const p of points) {
    if (!safe(land, p, 0)) continue
    game.actor = spawn(p)
    for (let i = 0; i < 28; i++) {
      game.view = { yaw: (TAU * i) / 28, pitch: [-0.78, 0.09, -0.17, 0.63][i % 4], first: false }
      rig.cut()
      rig.update(game, 1 / 59, i / 59, false, false)
      const lens = camera.position
      assert(lens.y > floor(lens.x, lens.z) + 0.25 && lens.y > 0.25)
      if (houseBounds(lens, 0.63))
        for (const w of houseSolids) {
          const d = gap(lens, { a: w.a, b: w.b, id: w.tag, radius: w.r })
          if (lens.y < 5.6 + w.height + 0.08) assert(d > 0.16, 'window, chimney, wall or bench')
        }
      for (const c of land.cylinders(lens.x, lens.z)) {
        if (lens.y > c.base - 0.12 && lens.y < c.base + c.height + 0.06)
          assert(distance(lens, c) > c.r + 0.17)
      }
      if (rig.contact.blocked) blocked++
      count++
    }
  }
  assert(count > 6000 && blocked > 500)
})

test('no unbounded idle sway, and Comfort removes roll, gait shake and camera lag', () => {
  const { game, camera, rig } = rigAt(START.x, 0, 0.23, true)
  const height = traits(game.actor.growth).eyes
  const start = camera.position.clone(),
    rotation = camera.quaternion.clone()
  for (let i = 0; i < 370; i++) rig.update(game, 1 / 60, 20 + i * 0.45, false, false)
  assert(camera.position.distanceTo(start) < 1e-6)
  assert(camera.quaternion.angleTo(rotation) < 0.00001)
  let pulse = 0,
    roll = 0
  game.actor.vx = 0.46
  game.actor.vz = -1.52
  for (let i = 0; i < 270; i++) {
    game.actor.gait += 0.02
    rig.update(game, 1 / 60, i / 60, false, false)
    pulse = Math.max(pulse, Math.abs(camera.position.y - game.actor.y - height))
    roll = Math.max(roll, Math.abs(rig.contact.roll))
  }
  assert(pulse > 0.008 && pulse < 0.052 && roll > 0.001 && roll < 0.022)
  for (let i = 0; i < 140; i++) {
    game.actor.gait += 0.093
    rig.update(game, 1 / 60, i / 60, false, true)
    assert(rig.contact.roll === 0)
    assert(camera.position.distanceTo(start) < 1e-6)
  }
})

test('the bank, displaced windfall and driftwood all contribute to the lens clearance query', () => {
  const { game } = rigAt(3, 0)
  const { a, b, r } = driftwood[2]
  const p = { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 }
  assert(floor(p.x, p.z) > (a.y + b.y) / 2 + r * 0.68)
  const down = new Vector3(0, -3.2, 0)
  const t = clearArm(game, new Vector3(p.x, 2.2, p.z), down)
  assert(2.2 - 3.2 * t > floor(p.x, p.z) + 0.23)
  game.log.offset = 6.35
  const shape = game.land.barriers.find((w) => w.tag === 'fallen')!
  const x = shape.b.x + 5.72,
    z = shape.b.z + 0.74
  assert(clearArm(game, new Vector3(x, floor(x, z) + 0.58, z + 1.6), new Vector3(0, 0, -2.8)) < 0.57)
})

test('legacy records under a new bank trunk keep their story, angle and seed with a bounded footing repair', () => {
  const land = new Basin(),
    game = new Adventure(land)
  game.start()
  game.view = { first: true, yaw: -2.42, pitch: -1.063 }
  const map = new Map<string, string>()
  const store = {
    getItem: (s: string) => map.get(s) ?? null,
    setItem: (s: string, v: string) => {
      map.set(s, v)
    },
  }
  let count = 0
  for (const c of land.trees.filter((c) => c.riverside)) {
    if (
      !safe(
        {
          floor: land.floor,
          barriers: land.barriers,
          cylinders: (x, z) => land.cylinders(x, z).filter((k) => !k.riverside),
        },
        c,
        0,
      )
    )
      continue
    game.actor = spawn({ x: c.x, z: c.z })
    const state = game.snapshot(),
      key = prefix + 'a'
    const history = JSON.stringify({ schema: 1, revision: 49, state })
    map.set(key, history)
    map.delete(prefix + 'b')
    const save = new Saves(land, store)
    const after = save.read()
    assert(after, 'keep v1 progress')
    assert.deepEqual({ ...after, point: state.point }, state)
    assert(safe(land, after.point, 0) && distance(after.point, state.point) < 1.57)
    assert.equal(map.get(key), history)
    assert(save.write(after))
    assert.equal(map.get(key), history)
    assert.deepEqual(new Saves(land, store).read(), after)
    count++
  }
  assert(count > 26)
})
