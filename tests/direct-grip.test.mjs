// Project the same live members the player sees. No save editing, injected
// velocities, actor teleport during a hold or shortcut to the open channel.
import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { Adventure } from '../src/game/adventure.ts'
import { hand, length3, reach } from '../src/game/contacts.ts'
import { gap } from '../src/game/collision.ts'
import { logBody, radius, travel } from '../src/game/motion.ts'
import { windPoint, WIND } from '../src/game/grapple.ts'
import { LOG } from '../src/world/basin.ts'
import { Saves } from '../src/game/storage.ts'
import { direction, distance } from '../src/game/math.ts'
import { Rig } from '../src/engine/camera.ts'
import { rest } from '../src/game/contracts.ts'
import { Gestures } from '../src/interface/gestures.ts'
import { pickGrip } from '../src/interface/grip.ts'
import { axisX, workingBank, binding } from '../src/world/bridge.ts'
import { sites } from '../src/world/landmarks.ts'
import { land, plan } from './holds.mjs'
import { tick, walkAt, timber, shale } from './bridge-scenes.mjs'

const bank = () => walkAt({ ...workingBank, yaw: -0.068, pitch: -0.35, first: false })
function screen(g, width = 1080, height = 650) {
  const camera = new PerspectiveCamera(50, width / height, 0.01, 200)
  const rig = new Rig(camera)
  rig.cut()
  rig.update(g, 1, 1, false, false)
  camera.updateMatrixWorld()
  const box = { left: 14, top: 23, width, height }
  const pixel = (p) => {
    const q = new Vector3(p.x, p.y, p.z).project(camera)
    return [Math.round(box.left + ((q.x + 1) * width) / 2), Math.round(box.top + ((1 - q.y) * height) / 2)]
  }
  const pick = (x, y) => pickGrip(g, camera, box, x, y, width !== 1080)
  const select = (id, u) => {
    const [x, y] = pixel(g.contacts.bodies.point(plan.byId.get(id), u))
    const grip = pick(x, y)
    assert.equal(grip?.target.id, id)
    return (dx = 0, dy = 0) => ({ grip: grip.sample(x + dx, y + dy) })
  }
  return { pixel, pick, select }
}
function drag(g, hold, dx, dy, steps = 36, settle = 24) {
  tick(g, hold())
  for (let i = 1; i <= steps; i++) tick(g, hold((dx * i) / steps, (dy * i) / steps))
  for (let i = 0; i < settle; i++) tick(g, hold(dx, dy))
}

function reload(g) {
  const data = new Map()
  const store = { getItem: (key) => data.get(key) ?? null, setItem: (key, v) => data.set(key, v) }
  assert(new Saves(land, store).write(g.snapshot()))
  const saved = new Saves(land, store).read()
  assert(saved)
  return new Adventure(land, saved, g.actor.id)
}

for (const hero of ['cedar', 'redwood'])
  test(
    hero + ' · the chase lens, portrait and landscape grabs all move the alder and save the opened lane',
    () => {
      for (const [w, h, dx, dy] of [
        [1080, 650, 166, 92],
        [390, 844, 134, 106],
        [844, 390, 112, 62],
      ]) {
        const g = bank(),
          d = g.contacts.bodies,
          r = d.reach
        g.actor.id = hero
        const obj = plan.byId.get(timber),
          p = d.point(obj, 0.8)
        const view = { ...g.view },
          actor = { ...g.actor }
        const hold = screen(g, w, h).select(timber, 0.8)
        const before = r.field.flux
        assert.equal(r.passage, undefined)
        drag(g, hold, dx, dy)
        assert(g.branch.caught && g.branch.direct && !g.branch.toggled)
        assert.equal(g.traverse.mode, 'drag')
        assert(g.actor.grip > 0.95)
        assert(distance(actor, g.actor) < 0.001)
        assert.deepEqual(g.view, view)
        assert(d.point(obj, 0.8).x > p.x + 0.5)
        assert(d.point(obj, 0.8).z > p.z + 0.4)
        assert.equal(g.drain().filter((c) => c.kind === 'catch').length, 1)
        tick(g)
        assert(!g.branch.target && !g.branch.direct && !g.branch.toggled)
        assert.equal(g.traverse.mode, 'idle')
        tick(g, {}, 580)
        assert(distance(actor, g.actor) < 0.02, 'a released log must not tow the player down the bank')
        assert(g.story.peel)
        assert(r.field.flux > before + 0.3)
        assert.notEqual(r.passage, undefined)
        assert(d.changed.has(timber) && d.changed.has(binding))
        const restored = reload(g)
        assert.equal(restored.actor.id, hero)
        assert.equal(restored.branch.busy, false)
        assert.equal(restored.actor.grip, 0)
        assert.deepEqual(restored.snapshot().changes, g.snapshot().changes)
        assert.notEqual(restored.contacts.bodies.reach.passage, undefined)
        assert(restored.story.peel)
        restored.contacts.bodies.dispose()
        d.dispose()
      }
    },
  )

for (const hero of ['cedar', 'redwood'])
  test(hero + ' · the alder stays clear after nearby portrait pulls at the end of the log', () => {
    for (const u of [0.8, 0.91])
      for (const angle of [-0.28, -0.13, 0, 0.13, 0.28]) {
        const g = bank()
        g.actor.id = hero
        const hold = screen(g, 390, 844).select(timber, u)
        const c = Math.cos(angle),
          s = Math.sin(angle)
        drag(g, hold, Math.round(134 * c - 106 * s), Math.round(134 * s + 106 * c))
        tick(g)
        tick(g, {}, 580)
        assert(g.story.peel)
        assert.notEqual(g.contacts.bodies.reach.passage, undefined, `u=${u} angle=${angle}`)
        const saved = reload(g)
        assert.notEqual(saved.contacts.bodies.reach.passage, undefined)
        saved.contacts.bodies.dispose()
        g.contacts.bodies.dispose()
      }
  })

test('the optional guide lines up with a narrow off-centre lane after a drag and reload', () => {
  const orchard = walkAt({ ...sites.brace, yaw: 0, pitch: -0.15, first: false })
  tick(orchard, { brace: true })
  tick(orchard, {}, 95)
  assert(orchard.story.brace)
  const g = walkAt({ ...workingBank, yaw: -0.068, pitch: -0.35, first: false }, orchard.snapshot())
  const hold = screen(g).select(timber, 0.81)
  for (let i = 0; i < 59; i++) {
    const phase = Math.min(1, i / 52)
    tick(g, hold(23 * phase, 152 * phase))
  }
  tick(g, {}, 570)
  assert(g.story.peel)
  const game = reload(g)
  const lane = game.contacts.bodies.reach.passage
  assert(Math.abs(lane - axisX) > 0.6)
  assert.equal(game.aim.id, 'take')
  assert.equal(game.waypoint(game.aim).x, lane)
  for (let i = 0; i < 460 && game.actor.z >= -165; i++) {
    const yaw = direction(game.actor, game.waypoint(game.aim))
    tick(game, { move: { x: Math.sin(yaw), z: -Math.cos(yaw) }, yaw })
  }
  assert(game.actor.z < -165)
  for (const walk of [orchard, g, game]) walk.contacts.bodies.dispose()
})

test('picking uses the first-person lens and checks reach again on the tick', () => {
  const g = walkAt('lodged'),
    d = g.contacts.bodies
  const { pick, select } = screen(g)
  assert.equal(pick(15, 24), undefined)
  assert.equal(pick(NaN, 220), undefined)
  assert.equal(pick(1200, 325), undefined)
  const hold = select(timber, 0.91)
  tick(g, hold())
  assert(Math.abs(g.branch.target.anchor.u - 0.91) < 0.015)
  for (let i = 0; i < 72; i++) tick(g, hold(1, 0))
  assert(!d.changed.size && !g.branch.toggled && !g.actor.grip)
  tick(g, { cancelReach: true, ...hold(45, 0) })
  tick(g, hold(120, 0), 60)
  assert(!g.branch.busy && !d.changed.size)
  const remote = walkAt('outlet')
  const stale = screen(g).select(timber, 0.91)()
  tick(remote, stale)
  assert(!remote.branch.target)
  assert(!g.contacts.grab(g.actor, g.log.offset, timber, 1.5))
  assert(!g.contacts.grab(g.actor, g.log.offset, 'invalid', 0.5))
  tick(g, stale)
  assert(g.branch.direct)
  tick(g, hold(NaN, 0))
  assert(!g.branch.direct && !g.branch.target)
  d.dispose()
  remote.contacts.bodies.dispose()
})

test('resting the hand on the log before pulling gives Cedar time to brace without a false warning', () => {
  const g = bank(),
    hold = screen(g).select(timber, 0.81)
  for (let i = 0; i < 90; i++) tick(g, hold())
  assert.equal(g.traverse.mode, 'caught')
  for (let i = 1; i <= 36; i++) {
    tick(g, hold(i * 4, i * 2))
    assert.notEqual(g.traverse.mode, 'stuck')
  }
  assert(g.contacts.bodies.changed.has(timber))
  g.contacts.bodies.dispose()
})

test('a firm bank, an end grip and a rooted cone each change the pull without a required button chord', () => {
  for (const [site, seed, dx, dy, yields] of [
    ['wading', false, 240, 95, false],
    ['middle', false, 32, 20, false],
    ['middle', true, 32, 20, true],
    ['middle', false, 243, 152, true],
  ]) {
    const g = walkAt(site),
      d = g.contacts.bodies
    if (seed) {
      tick(g, { plant: true })
      tick(g, {}, 70)
      assert(g.creek.purchase(g.actor) > 0.9)
    }
    const hold = screen(g).select(timber, site === 'middle' ? 0.5 : 0.91)
    drag(g, hold, dx, dy)
    assert.equal(d.changed.has(timber), yields)
    if (!yields) assert.equal(g.traverse.mode, 'stuck')
    assert.equal(g.story.peel, false)
    g.releaseControls()
    assert(!g.branch.target && !g.branch.direct)
    d.dispose()
  }
})

for (const hero of ['cedar', 'redwood'])
  test(hero + ' · willow and shale lift and drop independently, with only a local change to current', () => {
    for (const [id, dx, dy] of [
      [binding, 60, -82],
      [shale, -74, -84],
    ]) {
      const g = bank(),
        d = g.contacts.bodies,
        field = d.reach.field
      g.actor.id = hero
      const h = plan.byId.get(id),
        p = d.point(h)
      const before = field.current(p.x, p.z).z,
        flux = field.flux
      const hold = screen(g).select(id)
      drag(g, hold, dx, dy)
      assert.equal(g.actor.grip, 0)
      assert.equal(g.traverse.mode, 'lift')
      assert(d.point(h).y > p.y + 0.8)
      assert.equal(d.changed.has(timber), false)
      assert.equal(g.story.peel, false)
      assert(Math.abs(field.flux - flux) < 0.02)
      if (id === shale) assert(field.current(p.x, p.z).z < before - 0.12)
      const lifted = reload(g)
      assert(!lifted.branch.busy)
      assert(lifted.contacts.bodies.changed.has(id))
      lifted.contacts.bodies.dispose()
      tick(g, {}, 580)
      assert(d.point(h).y < p.y + 0.4)
      assert(distance(d.point(h), p) > 0.4)
      assert(!g.story.peel && !d.changed.has(timber))
      assert.equal(d.reach.passage, undefined)
      const restored = reload(g)
      assert.deepEqual(restored.snapshot().changes, g.snapshot().changes)
      d.dispose()
      restored.contacts.bodies.dispose()
    }
  })

test('a second press catches a falling stick or stone without requiring another drag', () => {
  for (const id of [binding, shale]) {
    const g = bank(),
      d = g.contacts.bodies,
      h = plan.byId.get(id)
    drag(g, screen(g).select(id), id === binding ? 60 : -74, -95, 36, 11)
    tick(g, {}, 4)
    const start = d.point(h)
    assert(start.y > 1 && d.active.has(id))
    const hold = screen(g).select(id)
    for (let n = 0; n < 60; n++) tick(g, hold())
    assert(g.branch.caught && length3(start, d.point(h)) < 0.08)
    assert.equal(g.actor.grip, 0)
    tick(g, {}, 60)
    assert(d.point(h).y < start.y - 0.5)
    d.dispose()
  }
})

test('a captured pointer beyond the window cannot stretch the branch or sling the stone away', () => {
  const g = bank(),
    d = g.contacts.bodies,
    h = plan.byId.get(shale)
  const hold = screen(g).select(shale)
  drag(g, hold, -74, -84)
  let last = d.point(h)
  for (let i = 0; i < 72; i++) {
    tick(g, hold(1e6, -1e6))
    const p = d.point(h)
    assert(length3(last, p) < 0.16)
    if (g.branch.target) assert(length3(hand(g.actor), g.branch.end) < reach + 0.25)
    last = p
  }
  tick(g)
  assert(!g.branch.direct)
  const live = d.active.get(shale)?.body
  if (live) {
    assert(length3(live.linvel(), { x: 0, y: 0, z: 0 }) < 5)
    assert(length3(live.angvel(), { x: 0, y: 0, z: 0 }) < 2.5)
  }
  tick(g, {}, 600)
  assert(!d.active.size)
  d.dispose()
})

test('the first windfall slides both ways, saves its track position and sweeps the leading end', () => {
  const g = walkAt({ x: LOG.x - 0.12, z: LOG.z + 1.46, first: false, yaw: 0, pitch: -0.32 })
  const at = (game, u) => {
    const { pick, pixel } = screen(game)
    const [x, y] = pixel(windPoint(game, u, true))
    const hold = pick(x, y)
    assert.equal(hold?.target.id, WIND)
    return (dx = 0, dy = 0) => ({ grip: hold.sample(x + dx, y + dy) })
  }
  const grip = at(g, 0.34)
  drag(g, grip, 270, 0, 48, 54)
  assert(g.log.offset > 3)
  drag(g, grip, 40, 0, 48, 54)
  assert(g.log.offset > 0 && g.log.offset < 0.6)
  tick(g, {}, 40)
  const again = at(g, 0.2)
  drag(g, again, 620, 0, 90, 85)
  tick(g, {}, 45)
  assert.equal(g.log.offset, travel)
  const moved = reload(g)
  assert.equal(moved.log.offset, travel)
  const next = walkAt(
    { x: LOG.x, z: LOG.z, first: false, yaw: Math.PI * 0.5, pitch: -0.32 },
    moved.snapshot(),
  )
  const pull = at(next, 0.05)
  for (let i = 0; i < 100; i++) {
    tick(next, pull(0, Math.min(i * 7, 170)))
    assert(gap(next.actor, logBody(next.log.offset)) >= radius - 0.0001)
  }
  assert(next.log.blocked)
  assert(next.log.offset < travel - 0.5)
  for (const game of [g, moved, next]) game.contacts.bodies.dispose()
})

test('a sideways flick throws only a caught light piece, once, at a capped speed', () => {
  for (const id of [binding, shale])
    for (const sign of [-1, 1]) {
      const g = bank()
      const d = g.contacts.bodies
      const hold = screen(g, 390, 844).select(id)
      drag(g, hold, 0, 0, 8, 7)
      assert(g.branch.caught && !d.changed.has(id))
      const p = d.point(plan.byId.get(id))
      tick(g, { cancelReach: true, flick: 12 * sign })
      const v = d.active.get(id).body.linvel()
      const sideways = v.x * Math.cos(g.view.yaw) + v.z * Math.sin(g.view.yaw)
      assert(sideways * sign > 4 && v.y > 0 && Math.hypot(v.x, v.y, v.z) < 7.4)
      assert(!g.branch.direct && !g.branch.target)
      tick(g, { cancelReach: true, flick: -sign }, 16)
      assert((d.point(plan.byId.get(id)).x - p.x) * sign > 0.4)
      assert.equal(g.cues.filter((c) => c.kind === 'toss').length, 1)
      tick(g, {}, 530)
      assert(d.changed.has(id) && !d.changed.has(timber))
      assert(!g.story.peel && d.reach.passage === undefined)
      const restored = reload(g)
      assert.deepEqual(restored.snapshot().changes, g.snapshot().changes)
      d.dispose()
      restored.contacts.bodies.dispose()
    }
})

test('a quiet drop, invalid flick, early release or heavy target never gets a launch impulse', () => {
  for (const [id, force, ticks] of [
    [binding, undefined, 15],
    [shale, NaN, 15],
    [binding, Infinity, 15],
    [binding, 1, 1],
    [timber, -1, 15],
  ]) {
    const g = bank()
    const d = g.contacts.bodies
    const hold = screen(g).select(id)
    for (let n = 0; n < ticks; n++) tick(g, hold())
    assert(g.branch.direct)
    tick(g, { cancelReach: true, flick: force })
    tick(g, {}, 48)
    assert(!d.changed.has(id) && !d.active.has(id))
    assert(!g.cues.some((c) => c.kind === 'toss') && !g.branch.target && !g.story.peel)
    d.dispose()
  }
})

test('one flick between frames waits for the moving fork to catch and leaves the view alone', () => {
  const g = bank()
  const { pixel, pick } = screen(g, 390, 844)
  const [x, y] = pixel(g.contacts.bodies.point(plan.byId.get(binding)))
  const input = new Gestures()
  const view = { ...g.view }
  input.down(8, x, y, 0, () => ({ drag: pick(x, y) }))
  input.move(8, x - 66, y + 3, 67)
  input.up(8, x - 97, y + 4, 81)
  for (let i = 0; i < 26; i++) {
    const out = rest()
    input.sample(g, out, 103 + (i * 1000) / 60)
    if (out.flick) assert(g.branch.caught && g.branch.target.id === binding)
    tick(g, out)
  }
  assert(!input.active && !g.branch.busy)
  assert(g.contacts.bodies.changed.has(binding))
  assert.equal(g.cues.filter((c) => c.kind === 'toss').length, 1)
  assert.deepEqual(g.view, view)
  g.contacts.bodies.dispose()
})

test('reel and lateral drag share one physical attachment, release clears depth and a throw is bounded', () => {
  const g = bank(),
    d = g.contacts.bodies,
    h = plan.byId.get(binding)
  const hold = screen(g).select(binding)
  drag(g, hold, 0, -90)
  const before = d.point(h)
  const view = { ...g.view }
  tick(g, { ...hold(0, -90), reel: -1.6 })
  for (let n = 0; n < 60; n++) tick(g, hold(0, -90))
  const near = d.point(h)
  assert(distance(near, g.actor) < distance(before, g.actor) - 0.7)
  assert.deepEqual(g.view, view)
  tick(g, { ...hold(0, -90), reel: -10000 })
  for (let n = 0; n < 60; n++) tick(g, hold(0, -90))
  assert(g.branch.distanceGoal >= 1.039)
  const close = d.point(h)
  tick(g, { ...hold(0, -90), reel: 10000 })
  for (let n = 1; n <= 75; n++) {
    const prior = d.point(h)
    tick(g, hold(Math.min(n, 40), -90))
    assert(length3(d.point(h), prior) < 0.29)
    assert(length3(hand(g.actor), g.branch.end) <= reach + 0.1)
  }
  assert(g.branch.caught && distance(d.point(h), g.actor) > distance(close, g.actor) + 0.85)
  assert(g.branch.distanceGoal < reach)
  assert.deepEqual(g.view, view)
  tick(g, { ...hold(40, -90), toss: 1 })
  assert(!g.branch.target && !g.branch.direct && !g.branch.distanceGoal)
  assert(g.drain().some((c) => c.kind === 'throw'))
  const v = d.active.get(binding).body.linvel()
  assert(v.x > 0 && v.y > 0 && Math.hypot(v.x, v.y, v.z) <= 8.21)
  tick(g, {}, 120)
  assert(!g.story.peel && d.changed.has(binding))
  d.dispose()
})
