import assert from 'node:assert/strict'
import test from 'node:test'
import { Adventure } from '../src/game/adventure.ts'
import { Dynamics, maxActive, maxChanges, maxSpeed } from '../src/game/dynamics.ts'
import { hand, length3, purchase, reach } from '../src/game/contacts.ts'
import { rest } from '../src/game/contracts.ts'
import { bodies, spawn, safe, radius } from '../src/game/motion.ts'
import { gap, forward } from '../src/game/collision.ts'
import { distance } from '../src/game/math.ts'
import { isSnapshot, Saves, prefix } from '../src/game/storage.ts'
import { channels } from '../src/game/route.ts'
import { START, inBounds, riverbed, driftwood, crossings, shoals, FARM } from '../src/world/basin.ts'
import { Basin, grove } from '../src/world/landmarks.ts'
import { inventory, centre, mobileStone, span } from '../src/world/inventory.ts'
import { bridgeLog } from '../src/world/bridge.ts'
import { areas, cases, land, checkpoint, plan } from './holds.mjs'

const start = (key, patch = {}) => new Adventure(land, checkpoint({ ...cases.get(key), ...patch }).state)
const tick = (g, cmd = {}, count = 1) => {
  for (let n = 0; n < count; n++)
    g.tick({ route: 'solo', actor: 'cedar', intent: { ...rest(), yaw: g.view.yaw, ...cmd } })
}
const held = { reach: true },
  tug = { reach: true, brace: true }
const walk = (g) => ({ ...held, move: forward(g.view.yaw) })
const free = (g, delay = 245) => {
  tick(g, { cancelReach: true })
  tick(g, {}, delay)
  assert(!g.traverse.hanging && !g.branch.target && !g.traverse.flex)
  assert.equal(g.actor.grip, 0)
}
const entries = [...plan.byId.values()]
const assertFinite = (g) => {
  for (const v of Object.values(g.actor)) if (typeof v === 'number') assert(Number.isFinite(v))
  assert(inBounds(g.actor.x, g.actor.z))
  for (const { p, q } of g.contacts.bodies.changed.values()) {
    assert(Object.values(p).concat(Object.values(q)).every(Number.isFinite))
    assert(inBounds(p.x, p.z))
    assert(p.y >= riverbed(p.x, p.z) - 0.122)
    assert(Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1) < 0.003)
  }
}

test('the complete inventory follows placed scenery, respects world limits and has no wildlife or story IDs', () => {
  const other = inventory(new Basin())
  assert.deepEqual([...plan.byId.keys()], [...other.byId.keys()])
  assert.equal(entries.length, 11127)
  assert.equal(plan.links.get(bridgeLog).length, 4)
  assert.equal(entries.filter((h) => h.lodged).length, 1)
  const field = entries.filter((h) => h.kind === 'field')
  assert.equal(field.length, 1307)
  assert.equal(field.filter((h) => h.mass).length, 1260)
  assert.equal(plan.byTree.size, land.trees.filter((t) => t.species !== 'shrub' && inBounds(t.x, t.z)).length)
  assert.equal(plan.byWall.size, land.barriers.filter((w) => w.tag !== 'fallen').length)
  assert.equal(entries.filter((h) => h.kind === 'drift').length, driftwood.length)
  assert.equal(entries.filter((h) => h.kind === 'step').length, crossings.flatMap((c) => c.stones).length)
  assert.equal(
    entries.filter((h) => h.kind === 'cobble').length,
    [...shoals.values()].flat().filter(mobileStone).length,
  )
  assert.equal(new Set(areas.map((k) => cases.get(k).region)).size, 11)
  for (const h of entries) {
    assert(h.r > 0 && h.mass >= 0 && h.force > 0)
    assert.equal(h.mass === 0, h.force === Infinity)
    assert(!/animal|wildlife|quest|channel|seedling|sow|brace|peel|take/.test(h.id))
    assert(!h.host || h.host.species !== 'shrub')
    assert(span(h) < 13)
    for (const p of [h.a, h.b]) assert(plan.query(p, 0.01).includes(h), h.id + ' grid endpoint')
    for (const id of h.supports ?? []) assert(plan.links.get(id).includes(h))
  }
  for (const region of new Set(areas.map((k) => cases.get(k).region))) {
    assert(
      new Set(
        areas
          .map((k) => cases.get(k))
          .filter((s) => s.region === region)
          .map((s) => s.id),
      ).size >= 2,
    )
  }
})
test('an unmarked grip has a finite chain length, cannot be spoofed and releases on a lost input chord', () => {
  const g = start('fern')
  assert(!g.branch.focus(g, 123456789))
  const hold = g.branch.focus(g)
  assert(hold?.anchor && length3(hand(g.actor), hold.point) <= reach)
  tick(g, { reachPressed: true, reach: true })
  tick(g, {}, 105)
  assert.equal(g.traverse.mode, 'hang')
  assert.equal(g.branch.toggled, true)
  g.view.yaw += 0.11
  tick(g, { move: forward(g.view.yaw) }, 35)
  assert.equal(g.traverse.mode, 'climb')
  const y = g.actor.y
  g.releaseControls()
  tick(g, {}, 105)
  assert(g.actor.grounded && g.actor.y < y)
  assert(!g.branch.busy && !g.traverse.hanging)
  g.actor = spawn({ x: hold.point.x, z: hold.point.z + 7 })
  assert.notEqual(g.branch.focus(g)?.id, hold.id)
  assertFinite(g)
})
test('a bark grip shimmies, descends and releases in both views without rewriting the camera', () => {
  for (const first of [false, true]) {
    const g = start('fern', { first })
    tick(g, held, 90)
    const before = { ...g.actor }
    tick(g, { ...held, move: { x: 1, z: 0 } }, 24)
    assert(distance(before, g.actor) > 0.31)
    tick(g, walk(g), 40)
    const high = g.actor.y
    tick(g, { ...held, move: { x: 0, z: 1 } }, 25)
    assert(g.actor.y < high - 0.6)
    tick(g, { reachPressed: true, reach: true })
    tick(g, {}, 140)
    assert.equal(g.view.first, first)
    assert(g.actor.grounded && !g.branch.busy)
  }
})
test('a steep bank grips at its actual height, ordinary level ground never fractures', () => {
  const g = start('bank')
  const t = g.branch.focus(g).anchor
  assert.equal(t.h.kind, 'bank')
  assert.equal(t.h.material, 'earth')
  assert(Math.abs(t.point.y - riverbed(t.point.x, t.point.z) - 0.067) < 0.0001)
  const before = g.actor.y
  tick(g, held, 95)
  tick(g, { ...held, jump: true })
  tick(g, held, 80)
  assert(g.drain().some((e) => e.kind === 'mantle'))
  assert(g.actor.grounded && g.actor.y > before + 0.9)
  assert.equal(g.contacts.bodies.changed.size, 0)
  const empty = new Adventure(land)
  empty.start()
  empty.view.yaw = -0.4
  empty.view.pitch = -0.19
  tick(empty, tug, 110)
  assert.equal(empty.contacts.bodies.changed.size, 0)
})
test('the actual farmhouse sash, wall and arch reject grips on empty air', () => {
  const g = start('farm')
  const h = g.branch.focus(g).anchor.h
  const trial = { h, normal: { x: 0, z: -1 }, y: 7.3, u: (FARM.x + 0.84 - h.a.x) / (h.b.x - h.a.x) }
  const target = g.contacts.refresh(trial)
  assert(Math.abs(target.x - FARM.x - 1.12) < 0.001) // wooden jamb
  const arch = start('arch')
  const t = arch.branch.focus(arch).anchor
  t.y = -0.3
  const stone = arch.contacts.refresh(t)
  assert(stone.y > 2.14)
  const from = { x: FARM.x + 1.41, z: FARM.z - 4, y: 7.4 }
  assert(!g.contacts.clear(from, { ...from, z: FARM.z }, 0))
})

test('all sampled interrupted mantles settle clear of solids, preserve height on reload and have a v4-safe point', () => {
  let tested = 0
  for (const key of ['fir', 'bough', 'bench', 'arch', 'farm', 'crown', 'alder', 'fern']) {
    const scene = cases.get(key)
    let length = 1
    for (let frame = 0; frame <= length; frame += 2) {
      const g = start(key)
      for (let i = 0; i < 490 && !g.traverse.mantling; i++) {
        tick(g, i >= 102 && scene.action !== 'pullup' ? walk(g) : { ...held, jump: i === 102 })
      }
      assert(g.traverse.mantling, key)
      length = g.traverse.ascent.route.length
      tick(g, held, frame)
      const at = g.actor.y
      if (frame % 4 === 0) g.releaseControls()
      else tick(g, { cancelReach: true })
      tick(g, {}, 142)
      assertFinite(g)
      const a = g.actor
      const shapes = g.contacts.barriers(a, bodies(land, a, 0, 3))
      assert(a.grounded && a.y < at + 0.35 && a.y >= g.contacts.ground(a.x, a.z) - 0.041, key + frame)
      assert(
        shapes.every((c) => gap(a, c) >= radius - 0.039),
        key + ' drop frame ' + frame,
      )
      const save = g.snapshot(),
        resumed = new Adventure(land, save)
      assert(isSnapshot(save, land))
      assert(safe(land, save.point, save.offset))
      assert(Math.abs(resumed.actor.y - a.y) < 0.03, key + ' reload frame ' + frame)
      assert(!resumed.branch.busy)
      tested++
    }
  }
  console.log('Cancelled mantle samples', tested)
  assert(tested >= 180)
})
test('higher leverage frees a post, both mortises fall, reset keeps the chapter and clears journals', () => {
  const low = start('fence', { pitch: -0.55 }),
    g = start('fence')
  tick(low, tug, 96)
  assert.equal(low.traverse.mode, 'stuck')
  assert(low.traverse.flex && low.traverse.effort < 1)
  assert.equal(low.contacts.bodies.changed.size, 0)
  const old = g.snapshot()
  const target = g.branch.focus(g).anchor.h
  tick(g, tug, 100)
  const dyn = g.contacts.bodies
  assert.equal(dyn.changed.size, 3)
  for (const r of plan.links.get(target.id)) assert(dyn.changed.has(r.id))
  assert(g.drain().some((e) => e.kind === 'splinter'))
  free(g)
  assert(!dyn.active.size)
  const save = g.snapshot(),
    again = new Adventure(land, save)
  assert.deepEqual(again.snapshot().changes, save.changes)
  again.restoreScenery()
  const after = again.snapshot()
  assert(!after.changes)
  assert.deepEqual([after.chapter, after.links, after.mask], [old.chapter, old.links, old.mask])
  assert(!again.branch.busy && safe(land, again.actor, after.offset))
  dyn.clear()
})
test('a deliberate contact push rolls the other two members, then high-drag sleep parks the pile deterministically', () => {
  function run() {
    const g = start('chain')
    const dyn = g.contacts.bodies
    tick(g, tug, 65)
    assert.equal(dyn.changed.size, 1)
    tick(g, { ...walk(g), brace: true }, 119)
    assert.equal(g.traverse.mode, 'push')
    free(g, 580)
    const times = g
      .drain()
      .filter((e) => e.kind === 'tumble')
      .map((e) => e.at)
    assert(new Set(times).size >= 3)
    assert(dyn.maxAwake >= 3 && dyn.changed.size === 3)
    assert(!dyn.active.size && !dyn.falling.size)
    // The nine-second motion limit and the three-second empty world
    // retirement are separate budgets. Verify both and no drift in between.
    const parked = g.snapshot().changes
    tick(g, {}, 181)
    assert(!dyn.world)
    assert.deepEqual(g.snapshot().changes, parked)
    assert(g.bursts.length <= 4)
    assertFinite(g)
    return g.snapshot().changes
  }
  const rows = run()
  assert.deepEqual(run(), rows)
  assert.deepEqual(new Dynamics(plan, rows.slice().reverse()).save(), rows)
})
test('a fast timber impact can wake its neighbour even on a CCD step with no force event', () => {
  // Hold times cover the late reversals that previously rolled over a
  // sleeping neighbour at 4.39 m/s without disturbing it.
  for (const ticks of [39, 65, 105, 117, 125, 137]) {
    const g = start('chain')
    tick(g, { brace: true }, 26)
    tick(g, tug, ticks)
    assert(g.contacts.bodies.changed.size <= 1)
    tick(g, { ...walk(g), brace: true }, 120)
    assert(g.contacts.bodies.changed.size >= 2, 'no contact after ' + ticks + ' ticks')
    assertFinite(g)
    g.contacts.bodies.clear()
  }
})

test('break, carry, push, drop, heavy refusal, occlusion and material limits', () => {
  const light = start('tips')
  tick(light, held, 76)
  assert.equal(light.traverse.mode, 'stuck')
  assert(light.traverse.flex)
  tick(light, tug, 95)
  assert.equal(light.traverse.mode, 'drag')
  tick(light, { ...tug, jump: true })
  tick(light, tug, 120)
  const dyn = light.contacts.bodies
  const snag = light.branch.target.anchor.h
  assert.equal(light.traverse.mode, 'lift')
  assert(dyn.point(snag).y > light.actor.y + 0.48)
  tick(light, { ...tug, jump: true })
  assert.equal(light.traverse.mode, 'drag')
  tick(light, { ...walk(light), brace: true }, 46)
  assert.equal(light.traverse.mode, 'push')
  free(light)
  assertFinite(light)
  dyn.clear()
  const heavy = start('heavy')
  tick(heavy, tug, 100)
  tick(heavy, { ...tug, jump: true })
  tick(heavy, tug, 35)
  assert.equal(heavy.traverse.mode, 'heavy')
  assert(!heavy.traverse.lifted)
  free(heavy)
  heavy.contacts.bodies.clear()
  assert(purchase.water < purchase.stone && purchase.stone < purchase.moss && purchase.moss < purchase.earth)
  const stone = start('stone')
  assert.equal(stone.contacts.substrate(stone.actor, stone.water, stone.actor.y), 'moss')
  tick(stone, held, 74)
  assert.equal(stone.traverse.mode, 'stuck')
  tick(stone, tug, 95)
  assert.equal(stone.traverse.mode, 'drag')
  assertFinite(stone)
  const id = cases.get('stone').id
  free(stone)
  const at = centre(plan.byId.get(id))
  assert(stone.contacts.ground(at.x, at.z) < land.floor(at.x, at.z) - 0.12, 'no ghost in the old footprint')
  assertFinite(stone)
  stone.contacts.bodies.clear()
  const wet = start('gravel')
  assert.equal(wet.contacts.substrate(wet.actor, wet.water, wet.actor.y), 'water')
  tick(wet, tug, 93)
  assert.equal(wet.traverse.mode, 'drag')
  free(wet)
  assertFinite(wet)
  wet.contacts.bodies.clear()
})
test('three carried loads cross local world rebuilds, save in motion and settle on release', () => {
  for (const key of ['field', 'limb', 'tips']) {
    const g = start(key)
    const dyn = g.contacts.bodies
    const id = cases.get(key).id
    const h = plan.byId.get(id)
    tick(g, tug, 86)
    tick(g, { ...tug, jump: true })
    tick(g, held, 34)
    const origin = { ...g.actor }
    let live = dyn.world,
      rebuilds = 0
    assert(live)
    let mid
    for (let frame = 0; frame < 560; frame++) {
      tick(g, { ...held, move: forward(0) })
      assert.equal(g.traverse.mode, 'lift')
      assert(dyn.active.has(id) && distance(g.actor, dyn.point(h)) < 2.4)
      if (dyn.world !== live) {
        live = dyn.world
        rebuilds++
      }
      if (frame === 305) mid = g.snapshot()
      if (frame % 20 === 0) assertFinite(g)
    }
    assert(rebuilds >= 2 && distance(g.actor, origin) > 11)
    assert(isSnapshot(mid, land))
    assert(mid.changes.find((r) => r[0] === id)?.[8] === 1)
    free(g, 754)
    const restored = new Adventure(land, mid)
    assert(!restored.branch.target && !restored.traverse.hanging)
    tick(restored, {}, 754)
    for (const test of [g, restored]) {
      const d = test.contacts.bodies
      assert(d.changed.has(id) && !d.active.size && !d.falling.has(id) && !d.world)
      // The carried piece must settle. A different limb disturbed at the
      // start may be parked outside the simulation radius until a return.
      for (const other of d.falling) assert(distance(test.actor, d.changed.get(other).p) > 9)
      assert.equal(test.snapshot().changes.find((r) => r[0] === id)[8], 0)
      assertFinite(test)
      d.clear()
    }
  }
})

test('far motion freezes to an awake save flag, then falls and settles on return without an impulse burst', () => {
  const g = start('limb')
  tick(g, tug, 60)
  tick(g, { ...tug, jump: true })
  tick(g, tug, 70)
  const dyn = g.contacts.bodies
  const before = { x: g.actor.x, z: g.actor.z }
  const id = cases.get('limb').id
  g.releaseControls()
  g.actor = spawn(START)
  tick(g, {}, 200)
  assert(!dyn.active.size && dyn.falling.has(id))
  const save = g.snapshot()
  assert(save.changes.find((row) => row[0] === id)[8])
  const again = new Adventure(land, save)
  tick(again, {}, 160)
  assert(!again.contacts.bodies.active.size)
  again.actor = spawn(before)
  tick(again, {}, 10)
  assert(again.contacts.bodies.active.has(id))
  tick(again, {}, 625)
  assert(!again.contacts.bodies.active.size)
  assertFinite(again)
  dyn.clear()
  again.contacts.bodies.clear()
})

test('untrusted optional state is discarded locally and leaves the legacy checkpoint intact', () => {
  const g = start('fence')
  tick(g, tug, 86)
  free(g)
  const save = g.snapshot(),
    row = save.changes[0]
  const bad = {
    ...save,
    perch: { x: 1e12, y: -999, z: 0 },
    changes: [
      null,
      {},
      ['fake', ...row.slice(1)],
      [...row.slice(0, 8), 2],
      [row[0], 0, 99999999, 0, 0, 0, 0, 1000, 0],
      [row[0], 0, 2000, 0, 0, 1, 0, 2000, 0],
      [cases.get('farm').id, ...row.slice(1)],
      [row[0], false, -18, 0, 1, 2, 3, 1000, 0],
      row,
      row,
    ],
  }
  assert(isSnapshot(bad, land))
  const again = new Adventure(land, bad)
  assert(!again.snapshot().perch)
  assert.deepEqual(again.snapshot().changes, [row])
  assert.deepEqual(again.snapshot().chapter, save.chapter)
  g.contacts.bodies.clear()
  again.contacts.bodies.clear()
})
test('deferred pile stress stays within the rigid-body and burst budgets, including a full journal', () => {
  const limb = entries.filter((h) => h.mass && h.kind !== 'post' && h.kind !== 'rail' && h.a.z < -220)
  const row = (h, p, live = 0) => [
    h.id,
    ...[p.x, p.y, p.z].map((v) => Math.round(v * 1000)),
    0,
    0,
    0,
    1000,
    live,
  ]
  const moving = limb.filter((h) => h.kind === 'limb').slice(0, 24)
  const pile = moving.map((h, i) => {
    const x = START.x + 1.25 * (i % 6) - 3.4,
      z = START.z + Math.floor(i / 6) * 1.3 - 2
    return row(h, { x, y: riverbed(x, z) + 1.9, z }, 1)
  })
  const g = new Adventure(land)
  g.start()
  const stress = new Adventure(land, { ...g.snapshot(), changes: pile })
  const dyn = stress.contacts.bodies
  for (let i = 0; i < 1000; i++) {
    tick(stress)
    assert(dyn.active.size <= maxActive && stress.bursts.length <= 4)
    for (const { body } of dyn.active.values()) {
      const v = body.linvel()
      assert(Math.hypot(v.x, v.y, v.z) < maxSpeed + 0.00003)
    }
    if (i % 30 === 0) assertFinite(stress)
  }
  assert.equal(dyn.maxAwake, maxActive)
  assert(!dyn.active.size)
  assertFinite(stress)
  dyn.clear()
  const full = limb.slice(0, maxChanges).map((h) => {
    const p = centre(h)
    return row(h, { ...p, y: riverbed(p.x, p.z) + h.r })
  })
  const pop = (changes) => {
    const initial = start('fence')
    const g = new Adventure(land, { ...initial.snapshot(), changes })
    assert.equal(g.contacts.bodies.changed.size, maxChanges)
    tick(g, tug, 82)
    free(g)
    const zap = g.snapshot()
    assert(JSON.stringify(zap).length < 20000)
    assert.equal(zap.changes.length, maxChanges)
    assert(zap.changes.some((r) => r[0] === cases.get('fence').id))
    assert.equal(zap.changes.filter((r) => r[0].startsWith('rail/')).length, 2)
    g.contacts.bodies.clear()
    return zap.changes
  }
  assert.deepEqual(pop(full), pop(full.slice().reverse()))
})

test('two full slots can hold all channels, a planted seed and 128 changed pieces after a torn write', () => {
  // Stress the existing 40,000-character v4 reader with the largest accepted
  // number of path points, long surface IDs and full rotation components.
  const base = start('farm').snapshot()
  const paths = channels.map(({ pos }, i) =>
    Array.from({ length: 60 }, (_, k) => {
      const ratio = k / 59
      return { x: pos.x + (grove[i].x - pos.x) * ratio, z: pos.z + (grove[i].z - pos.z) * ratio }
    }),
  )
  const changes = entries
    .filter((h) => h.mass)
    .sort((a, b) => b.id.length - a.id.length)
    .slice(0, maxChanges)
    .map((h) => {
      const p = centre(h)
      return [
        h.id,
        Math.round(1000 * p.x),
        Math.round(1000 * (riverbed(p.x, p.z) + 0.72)),
        Math.round(1000 * p.z),
        -500,
        500,
        -500,
        500,
        0,
      ]
    })
  const state = JSON.parse(
    JSON.stringify({
      ...base,
      chapter: {
        ...base.chapter,
        farm: true,
        heard: true,
        brace: true,
        peel: true,
        seed: 'planted',
        last: 'shelter',
      },
      links: { paths, drawing: -1 },
      mask: 7,
      changes,
    }),
  )
  const full = new Adventure(land, state).snapshot()
  assert(isSnapshot(full, land))
  assert.equal(full.changes.length, maxChanges)
  assert.deepEqual(full.links, state.links)
  const slots = new Map()
  const store = { getItem: (k) => slots.get(k) ?? null, setItem: (k, v) => slots.set(k, v) }
  const writer = new Saves(land, store)
  assert(writer.write(full))
  const latest = { ...full, view: { ...full.view, first: !full.view.first } }
  assert(writer.write(latest))
  assert.equal(slots.size, 2)
  const size = Math.max(...Array.from(slots.values(), (v) => v.length))
  console.log('Longest dense test slot', size, 'characters')
  assert(size < 40000)
  assert.deepEqual(new Saves(land, store).read(), latest)
  const key = prefix + 'b'
  store.setItem(key, store.getItem(key).slice(0, -12))
  const fallback = new Saves(land, store)
  const saved = fallback.read()
  assert.deepEqual(saved, full)
  const g = new Adventure(land, saved)
  assert(g.done)
  assert.deepEqual(g.contacts.bodies.save(), full.changes)
  g.restoreScenery()
  const clean = g.snapshot()
  assert(!clean.perch && clean.offset === 0)
  // Reset moves the old jam to the bank when the chapter is already open.
  assert.deepEqual(
    clean.changes.map((row) => row[0]),
    [bridgeLog, ...plan.links.get(bridgeLog).map((h) => h.id)].sort(),
  )
  const reopened = new Adventure(land, clean)
  reopened.contacts.bodies.sampleBridge({ x: 1.72, z: -159 }, true)
  assert.notEqual(reopened.contacts.bodies.reach.passage, undefined)
  assert.equal(clean.mask, 7)
  assert.deepEqual(clean.links, state.links)
  assert.deepEqual(clean.chapter, state.chapter)
  assert(fallback.write(clean))
  assert.deepEqual(new Saves(land, store).read(), clean)
})

test('a crowded journal releases the whole fence group or changes nothing', () => {
  const start = checkpoint(cases.get('fence')).state
  const a = spawn(start.point)
  const post = plan.byId.get(cases.get('fence').id)
  const group = [post, ...plan.links.get(post.id)]
  const stones = entries.filter((h) => h.kind === 'field' && h.mass && h.a.z < -200).slice(0, maxChanges)
  for (let distant = 0; distant <= group.length + 1; distant++) {
    const rows = stones.map((h, i) => {
      // Fill the local island with protected, parked pieces. Only distant
      // independent changes are eligible for eviction.
      const x = i < distant ? h.a.x : a.x + 6 + (i % 9)
      const z = i < distant ? h.a.z : a.z + Math.floor(i / 9) - 7
      return [
        h.id,
        Math.round(x * 1000),
        Math.round((riverbed(x, z) + h.r) * 1000),
        Math.round(z * 1000),
        0,
        0,
        0,
        1000,
        0,
      ]
    })
    const dyn = new Dynamics(plan, rows)
    const before = dyn.save()
    assert.equal(before.length, maxChanges)
    const released = dyn.pull(a, post, 0.92, a, 1300, false, true)
    const expected = distant >= group.length
    assert.equal(released, expected)
    assert.equal(dyn.changed.size, maxChanges)
    assert.equal(dyn.active.size, expected ? group.length : 0)
    for (const h of group) assert.equal(dyn.changed.has(h.id), expected)
    if (!expected) {
      assert.deepEqual(dyn.save(), before)
      assert.equal(dyn.impacts.length, 0)
    }
    dyn.clear()
  }
})

test('the nursery, ladder and culvert give grips to actual v4 geometry and preserve the story', () => {
  const walls = entries.filter((h) => h.stacks)
  assert.equal(walls.length, 12)
  assert.equal(walls.flatMap((h) => h.stacks).length, 48)
  assert.equal(entries.filter((h) => h.id.startsWith('orchard/')).length, 56)
  assert.equal(entries.filter((h) => h.kind === 'rubble').length, 51)
  assert.equal(entries.filter((h) => h.kind === 'rubble' && h.mass).length, 41)
  for (const key of ['ladder', 'rubble', 'shelf', 'fruit', 'chimney', 'archroot']) {
    const g = start(key)
    const initial = g.snapshot().chapter
    tick(g, {}, 50)
    const scene = cases.get(key)
    assert.equal(g.branch.focus(g)?.id, scene.id)
    tick(g, key === 'rubble' ? tug : held, 102)
    if (key === 'rubble') {
      assert.equal(g.traverse.mode, 'drag')
      tick(g, { ...tug, jump: true })
      tick(g, tug, 72)
      assert.equal(g.traverse.mode, 'lift')
      assert(g.contacts.bodies.changed.has(scene.id))
    } else if (key === 'ladder') {
      assert.equal(g.traverse.mode, 'hang')
      tick(g, walk(g), 11)
      assert.equal(g.traverse.mode, 'climb')
      tick(g, walk(g), 68)
      assert.equal(g.traverse.mode, 'blocked')
      assert(g.actor.y < 7.1, 'no vault through ceiling')
    } else {
      for (let n = 0; n < 290; n++) {
        tick(g, scene.action === 'pullup' ? { ...held, jump: n === 0 } : walk(g))
        if (g.drain().some((e) => e.kind === 'mantle')) break
      }
      assert(g.actor.grounded && g.snapshot().perch, key + ' reached the top')
    }
    assert.deepEqual(g.story, initial)
    free(g)
    assertFinite(g)
    g.contacts.bodies.clear()
  }
})

// These are the actual production springs, collision sweep and camera.
// Probe the hand-off between the upward climb and a sideways crown swing.
test('fifteen climb routes keep the lens clear in both views and screen shapes', async () => {
  const { Rig } = await import('../src/engine/camera.ts')
  const { PerspectiveCamera } = await import('three')
  let worst = 0,
    frames = 0
  for (const key of [
    'farm',
    'alder',
    'arch',
    'archroot',
    'fern',
    'crown',
    'bough',
    'ladder',
    'apple',
    'fruit',
    'chimney',
    'bank',
    'shelf',
    'fir',
    'ash',
  ]) {
    for (const first of [true, false])
      for (const aspect of [16 / 9, 390 / 844]) {
        const scene = cases.get(key)
        const g = start(key, { first })
        const camera = new PerspectiveCamera(55, aspect, 0.065, 945)
        const rig = new Rig(camera)
        rig.cut()
        let previous,
          clung = false,
          crest = false
        for (let i = 0; i < 430; i++) {
          tick(g, i < 104 ? held : { ...walk(g), jump: i === 104 && scene.action === 'pullup' })
          rig.update(g, 1 / 60, i / 60, false, false)
          const delta = previous?.distanceTo(camera.position) ?? 0
          worst = Math.max(worst, delta)
          assert(delta < (first ? 0.21 : 0.5), key + ' ' + i + ' ' + delta)
          assert(Math.abs(rig.contact.roll) <= 0.0201)
          const { x, y, z } = camera.position
          assert(y >= g.contacts.ground(x, z) + 0.264 && y >= 0.27)
          previous = camera.position.clone()
          if (g.traverse.mode === 'hang') clung = true
          if (g.traverse.mantling) crest = true
          frames++
          if (i > 168 && g.traverse.mode === 'idle') break
        }
        assert(clung, key)
        if (scene.action !== 'release') assert(crest, key)
      }
  }
  console.log('Lens frames', frames, 'largest displacement', worst.toFixed(4), 'm')
})

test('the same woodland rocks support feet and carry between low and high detail', async () => {
  const { fieldstones } = await import('../src/world/fieldstones.ts')
  const field = entries.filter((h) => h.kind === 'field')
  const cellMap = new Map()
  for (const h of field) {
    const cx = Math.floor(h.a.x / 12),
      cz = Math.floor(h.a.z / 12)
    const id = cx + '/' + cz
    if (!cellMap.has(id)) {
      const low = fieldstones(cx, cz, false),
        high = fieldstones(cx, cz, true)
      assert.deepEqual(
        low.filter((p) => p.rx >= 0.173),
        high.filter((p) => p.rx >= 0.173),
      )
      cellMap.set(id, high)
    }
    assert.deepEqual(
      h.stone,
      cellMap.get(id).find((p) => p.x === h.a.x && p.z === h.a.z),
    )
  }
  const g = start('field')
  const h = g.branch.focus(g)?.anchor?.h
  assert.equal(h.mass, 25)
  tick(g, held, 71)
  tick(g, { ...held, jump: true })
  tick(g, held, 100)
  assert.equal(g.traverse.mode, 'lift')
  assert(g.contacts.bodies.point(h).y > g.actor.y + 0.7)
  free(g, 610)
  const w = new Adventure(land, g.snapshot())
  assert.deepEqual(w.snapshot().changes, g.snapshot().changes)
  g.contacts.bodies.clear()
  const found = start('footing')
  tick(found, held, 114)
  tick(found, { ...held, jump: true })
  tick(found, held, 68)
  assert(found.snapshot().perch)
  assert.equal(found.contacts.substrate(found.actor, found.water, found.actor.y), 'stone')
})

test('hardware tap timing takes precedence over the number of ticks submitted in one slow frame', () => {
  const g = start('field')
  tick(g, held, 28)
  tick(g, { reachRelease: 'tap' })
  tick(g, {}, 100)
  assert(g.branch.toggled)
  assert.equal(g.traverse.mode, 'drag')
  tick(g, { reach: true, reachPressed: true })
  tick(g, { reachRelease: 'tap' })
  assert(!g.branch.toggled && !g.traverse.hanging)
  g.contacts.bodies.clear()
  const short = start('fern')
  tick(short, held, 5)
  tick(short, { reachRelease: 'hold' })
  tick(short, {}, 90)
  assert(!short.branch.toggled && !short.branch.target && !short.traverse.hanging)
  const batch = start('fern')
  tick(batch, { reachPressed: true, reach: true, reachRelease: 'hold' })
  tick(batch, {}, 90)
  assert(!batch.branch.toggled && !batch.branch.target && !batch.traverse.hanging)
})

test('a local height field matches streambed vertices and triangle interiors after each recenter', async () => {
  const { default: R } = await import('@dimforge/rapier3d-compat')
  const game = new Adventure(land)
  game.start()
  const d = game.contacts.bodies
  let worst = 0,
    count = 0
  for (const [u, v] of [
    [START.x, START.z],
    [10, -46],
    [-32, -110],
    [1, -154],
    [-12, -317],
    [14, -539],
  ]) {
    const x = Math.round(u),
      z = Math.round(v)
    d.prepare({ ...game.actor, x, z, y: riverbed(x, z) })
    let field
    d.world.forEachCollider((c) => {
      if (c.shapeType() === R.ShapeType.HeightField) field = c
    })
    assert(field)
    const sample = (x, z) => 60 - field.castRay(new R.Ray({ x, y: 60, z }, { x: 0, y: -1, z: 0 }), 90, true)
    for (let i = 1; i < 64; i++)
      for (let j = 1; j < 64; j++) {
        const ax = x + i * 0.5 - 16,
          az = z + j * 0.5 - 16
        const y = riverbed(ax, az)
        const inside = 0.5 * y + 0.25 * riverbed(ax + 0.5, az) + 0.25 * riverbed(ax, az + 0.5)
        worst = Math.max(
          worst,
          Math.abs(sample(ax, az) - y),
          Math.abs(sample(ax + 0.125, az + 0.125) - inside),
        )
        count += 2
      }
  }
  d.clear()
  console.log('Terrain collider samples', count, 'maximum error', worst, 'm')
  assert.equal(count, 47628)
  assert(worst < 0.00002)
})
