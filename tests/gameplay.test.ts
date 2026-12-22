import test from 'node:test'
import assert from 'node:assert/strict'
import { Adventure } from '../src/game/adventure'
import { rest, type Intent, type Surface, type Barrier } from '../src/game/contracts'
import { direction, distance, type XZ } from '../src/game/math'
import { beat, REACH, reachLimit, WIND } from '../src/game/grapple'
import { gap } from '../src/game/collision'
import { spawn, traits, logBody, sprintScale, safe } from '../src/game/motion'
import { isSnapshot } from '../src/game/storage'
import { Basin, sites } from '../src/world/landmarks'
import { START, onPath, LOG, crossings, atCreek, floor } from '../src/world/basin'
import { substrate } from '../src/engine/roots'
import { Cedar } from '../src/actors/cedar'
import { Mesh, MeshBasicMaterial, Raycaster, Vector3, DoubleSide } from 'three'
import { Land } from '../src/world/terrain'
import type { Mats } from '../src/engine/material'

const world = new Basin()
const play = (p: XZ = START, terrain: Surface = world) => {
  const g = new Adventure(terrain)
  g.start()
  g.actor = spawn(p)
  g.view.yaw = 0
  g.drain()
  return g
}
const step = (g: Adventure, n = 1, action: Partial<Intent> = {}) => {
  for (let i = 0; i < n; i++)
    g.tick({ route: 'solo', actor: 'cedar', intent: { ...rest(), yaw: g.view.yaw, ...action } })
}
const forward = { x: 0, z: -1 }
const pace = (g: Adventure) => Math.hypot(g.actor.vx, g.actor.vz)
const atFork = (terrain: Surface = world) => {
  const g = play(onPath(7.75), terrain)
  g.view.yaw = direction(g.actor, g.branch.boughs[0].rest)
  return g
}
test('sprint is directional, bounded, stops within thirty centimetres and uses terrain speed', () => {
  const top = traits(0.5).speed * sprintScale
  for (const move of [forward, { x: 1, z: -1 }, { x: -1, z: 0 }]) {
    const g = play()
    let last = 0
    for (let i = 1; i <= 26; i++) {
      step(g, 1, { move, sprint: true })
      if (last < top - 1e-8) assert(pace(g) > last)
      else assert(Math.abs(pace(g) - top) < 1e-8)
      assert(pace(g) <= top + 1e-8)
      if (i <= 15) assert(pace(g) < top)
      assert.equal(g.actor.y, floor(g.actor.x, g.actor.z))
      last = pace(g)
    }
    assert(Math.abs(pace(g) - top) < 1e-8)
    const stopped = { ...g.actor }
    step(g, 7)
    assert.equal(pace(g), 0)
    assert(distance(stopped, g.actor) <= 0.3)
  }
  const wet = play(atCreek(25))
  // Sample the water before reaching the next shoal at the new speed.
  step(wet, 21, { move: forward, sprint: true })
  assert(Math.abs(pace(wet) - top * 0.77) < 1e-8)
  const g = play()
  step(g, 22, { sprint: true, move: forward })
  step(g, 9, { move: forward })
  assert.equal(pace(g), traits(0.5).speed)
  step(g, 22, { sprint: true, move: forward })
  step(g, 16, { move: forward, brace: true, sprint: true, jump: true })
  assert.equal(g.actor.grip, 1)
  assert(!g.actor.sprinting && g.actor.grounded && !pace(g))
  const frozen = { ...g.actor }
  step(g, 90, { brace: true, reach: true, move: forward, sprint: true })
  assert.equal(distance(frozen, g.actor), 0)
  assert.equal(g.actor.extension, 1)
})
test('swept log and sloping banks keep a sprint on solid ground across both views', () => {
  for (const first of [false, true]) {
    const g = play({ x: LOG.x, z: LOG.z + 4.7 })
    g.view.first = first
    for (let i = 0; i < 72; i++) {
      step(g, 1, { move: forward, sprint: true })
      assert(gap(g.actor, logBody(0)) >= 0.4599)
      assert.equal(g.actor.y, world.floor(g.actor.x, g.actor.z))
      assert(safe(world, g.actor, 0))
    }
    assert.equal(g.log.offset, 0)
    assert(!g.log.linked)
    step(g, 21, { brace: true, reach: true, sprint: true })
    assert.equal(g.log.offset, 0)
    step(g, 55, { brace: true, reach: true, sprint: true })
    assert(g.log.linked && g.log.offset > 0.55 && !g.actor.sprinting)
    step(g, 1, { brace: true, reach: true, cancelReach: true })
    assert(!g.log.linked)
    step(g, 30)
    const x = g.log.offset
    step(g, 30)
    assert.equal(g.log.offset, x)
  }
})
test('the close log grip works in both orders, follows the wood and respects a cancelled re-aim', () => {
  const point = { x: LOG.x, z: LOG.z + 1.71 }
  for (const mode of ['root', 'reach', 'cancel']) {
    const g = play(point)
    g.view.yaw = Math.PI
    step(g, 28, { reach: mode !== 'root', brace: mode === 'root' })
    assert.equal(g.log.offset, 0)
    assert(!g.branch.caught)
    step(g, 1, { reach: true, brace: true })
    if (mode === 'cancel') {
      step(g, 1, { reach: true, brace: true, cancelReach: true })
      step(g, 90, { reach: true, brace: true })
      assert.equal(g.log.offset, 0)
      continue
    }
    step(g, 51, { reach: true, brace: true })
    assert(g.branch.driving)
    const hand = { ...g.branch.end! },
      offset = g.log.offset
    step(g, 20, { reach: true, brace: true })
    assert(g.log.offset > offset)
    assert(g.branch.end!.x > hand.x)
    assert.equal(distance(point, g.actor), 0)
    step(g, 300, { reach: true, brace: true })
    assert.equal(g.log.offset, 6.35)
    assert(!g.branch.caught && !g.log.linked)
  }
})
test('pulling the short end until the windfall rolls out of reach is distinct from missing a grab', () => {
  const g = play({ x: 12, z: -65 })
  g.view.yaw = Math.PI / 2
  step(g, 175, { reach: true, brace: true })
  assert(g.log.offset > 3.5 && g.log.offset < 5)
  assert(!g.branch.caught && !g.log.linked)
  assert.equal(g.branch.message, 'rolled-away')
  step(g, 75)
  assert.equal(g.branch.message, undefined)
  assert.equal(g.log.speed, 0)
  assert.equal(g.snapshot().offset, g.log.offset)
  g.contacts.bodies.dispose()
})
test('a fork winds up, casts, latches, pulls, rebounds and settles without moving Cedar', () => {
  const g = atFork(),
    b = g.branch.boughs[0],
    start = { ...g.actor },
    state = g.snapshot()
  assert.equal(g.branch.focus(g)?.id, b.id)
  step(g, beat.coil, { reach: true })
  assert.equal(g.branch.phase, 'windup')
  assert(g.branch.windup > 0.5 && g.actor.extension === 0)
  step(g, 6, { reach: true })
  assert(g.actor.extension > 0.5 && g.actor.extension < 1 && !g.branch.caught)
  step(g, 4, { reach: true })
  assert.equal(g.branch.phase, 'latch')
  assert(g.branch.caught)
  assert.equal(distance(b.rest, b.tip), 0)
  step(g, 16, { reach: true, sprint: true })
  assert(b.load > 1 && distance(b.rest, b.tip) > 1)
  assert(!g.actor.sprinting)
  assert.equal(g.branch.phase, 'pull')
  assert.deepEqual(g.branch.end, b.tip)
  step(g, 34, { reach: true })
  assert.equal(g.branch.phase, 'hold')
  assert.equal(distance(g.actor, start), 0)
  step(g, 9)
  assert(b.load < 0)
  step(g, 70)
  assert.equal(g.branch.phase, 'idle')
  assert.deepEqual(b.tip, b.rest)
  assert.deepEqual(g.snapshot(), state)
  assert.deepEqual(
    g.drain().map((c) => [c.kind, c.at]),
    [
      ['coil', 1],
      ['reach-out', 6],
      ['catch', 16],
    ],
  )
})
test('a tap completes a pull, another press or jump cancels, no stale target after reload', () => {
  for (const mode of ['tap', 'second', 'jump', 'cancel', 'reset', 'recover']) {
    const g = atFork()
    step(g, 1, { hook: g.branch.boughs[0].id })
    step(g, 20)
    assert(g.branch.caught)
    const save = g.snapshot()
    assert(isSnapshot(save, world))
    const restored = new Adventure(world, save)
    assert.deepEqual(restored.snapshot(), save)
    assert(!restored.branch.busy && !restored.actor.sprinting && restored.actor.grip === 0)
    if (mode === 'tap') step(g, 30)
    if (mode === 'second') step(g, 1, { reach: true })
    if (mode === 'jump') step(g, 1, { jump: true })
    if (mode === 'cancel') step(g, 1, { cancelReach: true })
    if (mode === 'reset') g.releaseControls()
    if (mode === 'recover') g.recover()
    assert(!g.branch.caught)
    step(g, 90)
    assert(!g.branch.busy)
    assert.equal(g.actor.extension, 0)
    assert(!g.log.linked && g.log.offset === 0)
  }
})
test('a rapid follow-up folds all the way back, and stopping controls clears the queued press', () => {
  for (const reset of [false, true]) {
    const g = atFork()
    step(g, 36, { reach: true })
    step(g, 1, { cancelReach: true })
    const start = g.actor.extension
    step(g, 1, { hook: g.branch.boughs[0].id })
    assert(g.actor.extension > 0.9 && g.actor.extension < start)
    if (reset) g.releaseControls()
    step(g, 11)
    assert.equal(g.actor.extension, 0)
    step(g, 20)
    assert.equal(g.branch.caught, !reset)
    assert.equal(g.drain().filter((c) => c.kind === 'catch').length, reset ? 1 : 2)
  }
})
test('the four tutorial boughs and windfall keep their original marked identities', () => {
  const g = atFork()
  assert.deepEqual(
    g.branch.boughs.map((b) => b.id),
    [1741, 45792, 88554, 17032],
  )
  for (const b of g.branch.boughs) {
    const q = play({ x: b.rest.x - 1.15, z: b.rest.z + 3.5 })
    assert(safe(q.land, q.actor, 0))
    q.view.yaw = direction(q.actor, b.tip)
    step(q, 24, { reach: true })
    assert.equal(q.branch.target?.id, b.id)
  }
  assert(!g.branch.focus(g, 124))
  assert(!g.branch.focus(g, WIND))
  g.view.yaw += Math.PI
  assert(!g.branch.focus(g))
  step(g, 22, { reach: true })
  assert(!g.branch.caught)
  assert.equal(g.branch.result, 'open')
  const tooFar = play(onPath(5.75))
  const b = tooFar.branch.boughs[0]
  tooFar.view.yaw = direction(tooFar.actor, b.rest)
  assert(distance(tooFar.actor, b.tip) > REACH)
  step(tooFar, 22, { reach: true })
  assert.equal(tooFar.branch.result, 'far')
  assert(!tooFar.branch.caught)
  const empty = play(onPath(7.75), { barriers: [], floor, cylinders: () => [] })
  assert.equal(empty.branch.boughs.length, 0)
  step(empty, 1, { hook: b.id })
  step(empty, 22)
  assert(!empty.branch.caught)
})
test('walls, rising terrain, the back of a tree and mid-pull obstruction stop the reach', () => {
  const walls: Barrier[] = []
  const terrain: Surface = { barriers: walls, floor, cylinders: world.cylinders.bind(world) }
  const g = atFork(terrain),
    p = g.branch.boughs[0].rest
  step(g, 24, { reach: true })
  assert(g.branch.caught)
  const z = (g.actor.z + p.z) * 0.5
  walls.push({ a: { x: p.x - 8, z }, b: { x: p.x + 8, z }, r: 0.13, height: 4, tag: 'wall' })
  step(g, 1, { reach: true })
  assert(!g.branch.caught)
  assert.equal(g.branch.result, 'blocked')
  const h = atFork(terrain)
  step(h, 20, { reach: true })
  assert.equal(h.branch.result, 'blocked')
  assert(!h.branch.caught && h.branch.end!.z > z)
  const bank = atFork({
    ...terrain,
    barriers: [],
    floor: (x, zz) => floor(x, zz) + (Math.abs(zz - z) < 0.42 ? 3 : 0),
  })
  assert(reachLimit(bank, p) < 0.55)
  assert(!bank.branch.focus(bank))
  const tree = world.trees.find((t) => t.seed === 1741 && t.x === 15)!
  const rear = play({ x: tree.x + 1.32, z: tree.z + 0.2 })
  rear.view.yaw = direction(rear.actor, p)
  step(rear, 1, { hook: g.branch.boughs[0].id })
  step(rear, 21)
  assert(!rear.branch.caught)
  assert.equal(rear.branch.result, 'blocked')
  step(rear, 36)
  step(rear, 22, { reach: true })
  assert.equal(rear.branch.target?.anchor?.h.host, tree)
  assert.equal(rear.branch.target?.anchor?.h.kind, 'stem')
})
test('A tap cannot remove the jam. R still lifts the fork. The seed remains story-gated', () => {
  const g = play(sites.take)
  step(g, 22, { reach: true })
  assert.equal(g.story.seed, 'waiting')
  assert.equal(g.branch.target?.anchor?.h.kind, 'cobble')
  assert(!g.gesture)
  g.releaseControls()
  g.actor = spawn(sites.peel)
  step(g)
  step(g, 1, { reach: true })
  assert(!g.story.peel)
  g.releaseControls()
  g.actor = spawn({ x: 3.5, z: -153.5 })
  g.view = { yaw: -0.068, pitch: -0.353, first: false }
  step(g, 192, { yaw: -0.068, brace: true, reach: true })
  step(g, 1, { cancelReach: true })
  step(g, 140)
  assert(g.story.peel && !g.branch.busy)
  g.actor = spawn(sites.brace)
  step(g)
  step(g, 1, { brace: true, reach: true })
  assert(g.story.brace && !g.branch.busy)
  g.actor = spawn(sites.take)
  step(g)
  step(g, 1, { reach: true })
  assert.equal(g.story.seed, 'held')
  g.actor = spawn(sites.sow)
  step(g, 1, { plant: true })
  assert.equal(g.story.seed, 'held')
  assert.equal(g.mask, 0)
})
test('rendered bank contact agrees with independent downward triangle intersections at each tier', () => {
  const m = new MeshBasicMaterial({ side: DoubleSide })
  const land = new Land({ earth: m, far: m, city: m } as unknown as Mats)
  const ray = new Raycaster()
  for (const tier of ['software', 'light', 'balanced', 'fine'] as const) {
    land.update(START.z, tier)
    for (const z of [-1.33, -0.43, -0.073, 0.001, 0.44, 0.9701, 1.25]) {
      const patch = land.patches.get(z > 0 ? -1 : 0)!
      for (const offset of [-1.42, -0.35, 0.58, 1.19]) {
        const x = START.x + offset
        ray.set(new Vector3(x, 100, z), new Vector3(0, -1, 0))
        const hit = ray.intersectObject(patch)[0]
        assert(hit && Math.abs(land.sample(x, z) - hit.point.y) < 1e-5)
      }
    }
  }
  land.group.traverse((object) => {
    if (object instanceof Mesh) object.geometry.dispose()
  })
  m.dispose()
})
test('root contact material, finite skin and planted pose are stable on a slope and across view changes', () => {
  const g = play()
  assert.equal(substrate(g, START), 'earth')
  assert.equal(substrate(g, onPath(6, 2.5)), 'moss')
  assert.equal(substrate(g, atCreek(30)), 'water')
  assert.equal(substrate(g, crossings[0].stones[6]), 'stone')
  assert(Math.abs(floor(START.x + 0.9, 0) - floor(START.x - 0.9, 0)) > 0.19)
  const m = new MeshBasicMaterial()
  const cedar = new Cedar({ plain: m, bark: m, leaf: m, stone: m, glow: m } as unknown as Mats)
  const render = (still = false) => cedar.update(g, g.ticks / 60, 1 / 60, g.view.first, still)
  render()
  const y = cedar.trunk.position.y
  const bark = cedar.group.children.find((o) => o instanceof Mesh && !o.frustumCulled) as Mesh
  const attr = bark.geometry.getAttribute('position')
  step(g, 21, { brace: true })
  render()
  assert(cedar.trunk.position.y < y - 0.095)
  const count = 6 * (9 * 10 + 2 * 5 * 6)
  const slice = () =>
    Array.from(attr.array.slice((13 * 11 + 3 * 5 * 7) * 3, (13 * 11 + 3 * 5 * 7 + count) * 3))
  const planted = slice()
  assert.equal(planted.length, count * 3)
  assert(planted.every(Number.isFinite))
  for (let i = 0; i < 6; i++) {
    const ring = (i * (9 * 10 + 2 * 5 * 6) + 8 * 10) * 3
    const [x, y, z] = planted.slice(ring, ring + 3)
    const penetration = world.floor(x, z) - y
    assert(penetration > 0.06 && penetration < 0.16)
  }
  g.view.yaw = 2.4
  g.view.first = true
  step(g, 40, { brace: true })
  render(true)
  assert.deepEqual(slice(), planted)
  // V3 has three independent lenses. First person hides the trunk only
  // in the eye pass. Shadow and reflection cameras still need it.
  const layers = (eye: boolean) => {
    let meshes = 0
    cedar.trunk.traverseVisible((node) => {
      if (!(node instanceof Mesh)) return
      meshes++
      assert.equal(node.layers.isEnabled(0), eye)
      assert(node.layers.isEnabled(1) && node.layers.isEnabled(2))
    })
    assert(meshes >= 4)
  }
  layers(false)
  g.view.first = false
  render(true)
  layers(true)
  assert.deepEqual(slice(), planted)
  assert(!cedar.group.children.some((o) => o instanceof Mesh && o !== bark && o.visible))
  m.dispose()
})

test('a narrow first-person lens rules out an off-screen fork and keeps an edge pull in view', () => {
  const g = atFork(),
    b = g.branch.boughs[0]
  const half = Math.atan((390 / 844) * Math.tan((71 * Math.PI) / 360))
  g.view.first = true
  const direct = g.view.yaw
  g.view.yaw = direct - 0.53
  step(g, 1, { hook: b.id, aimWidth: half })
  step(g, 17, { aimWidth: half })
  assert(!g.branch.caught)
  step(g, 48)
  g.view.yaw = direct - 0.293
  step(g, 34, { reach: true, aimWidth: half })
  assert(g.branch.caught)
  assert(Math.abs(direction(g.actor, b.tip) - g.view.yaw) < 0.238)
  const releasedLoad = g.branch.tension
  step(g)
  // A held cast reaches the pull before release. Its pose yields smoothly
  // and a subsequent cancel immediately ends the physical connection.
  step(g, 11)
  assert(!g.branch.caught && !g.branch.driving)
  assert(g.branch.tension > releasedLoad * 0.5)
  step(g, 7)
  assert.equal(g.branch.tension, 0)
  step(g, 30)
  assert.equal(g.branch.shapeId, undefined)
  assert.deepEqual(g.actor.x, onPath(7.75).x)
})
test('the woody tip, fingers and shaft finish short of a wall, bank or sloping soil', () => {
  const material = new MeshBasicMaterial()
  const cedar = new Cedar({
    plain: material,
    bark: material,
    leaf: material,
    glow: material,
  } as unknown as Mats)
  const bark = cedar.group.children.find((o) => o instanceof Mesh && !o.frustumCulled) as Mesh
  const vertices = bark.geometry.getAttribute('position')
  const wall: Barrier = {
    a: { x: START.x - 11, z: -1.96 },
    b: { x: START.x + 11, z: -1.96 },
    tag: 'wall',
    r: 0.15,
    height: 4,
  }
  const g = play(START, { barriers: [wall], floor, cylinders: () => [] })
  for (const yaw of [-0.48, 0, 0.49, 1.26, -1.42]) {
    for (const pitch of [-1.13, -0.5, 0.11]) {
      g.view = { yaw, pitch, first: true }
      for (let i = 0; i < 63; i++) {
        step(g, 1, { reach: i < 31 })
        cedar.update(g, g.ticks / 60, 1 / 60, true, false)
        for (let k = 0; k < 13 * 11 + 3 * 5 * 7; k++) {
          const x = vertices.getX(k),
            y = vertices.getY(k),
            z = vertices.getZ(k)
          assert(z > wall.a.z + wall.r - 0.002, 'bark beyond wall at ' + [yaw, pitch, i, k, z])
          assert(y >= floor(x, z) - 0.002, 'bark below ground at ' + [yaw, pitch, i, k, y - floor(x, z)])
        }
      }
    }
  }
  material.dispose()
})
test('bracing out of a run finishes braking before any root sticks or log drives', () => {
  const g = play()
  step(g, 23, { sprint: true, move: forward })
  const from = { ...g.actor }
  step(g, 8, { brace: true, sprint: true, move: forward })
  assert(pace(g) === 0 && g.actor.grip === 0.5)
  assert(distance(from, g.actor) < 0.27)
  const stopped = { ...g.actor }
  step(g, 20, { brace: true, reach: true, sprint: true, move: forward })
  assert.deepEqual(g.actor.grip, 1)
  assert(distance(stopped, g.actor) === 0)
  assert(g.drain().filter((e) => e.kind === 'grip').length === 1)
})

test('a recorded leaf identity does not bypass aim when the player turns or switches lenses', () => {
  const g = atFork(),
    id = g.branch.boughs[0].id
  const straight = g.view.yaw
  assert.equal(g.branch.focus(g, id)?.id, id)
  g.view.yaw = straight + 0.86
  assert.equal(g.branch.focus(g, id), undefined)
  g.view.yaw = straight + 0.4
  assert.equal(g.branch.focus(g, id)?.id, id)
  g.view.first = true
  step(g, 1, { hook: id, aimWidth: 0.3 })
  step(g, 27, { aimWidth: 0.3 })
  assert(!g.branch.caught && !g.branch.driving)
  g.view.yaw = straight
  g.view.pitch = -1.08
  assert.equal(g.branch.focus(g, id), undefined)
})
