import test from 'node:test'
import assert from 'node:assert/strict'
import { Adventure } from '../src/game/adventure.ts'
import { body } from '../src/game/body.ts'
import { heroes, rest } from '../src/game/contracts.ts'
import { spawn } from '../src/game/motion.ts'
import { step, initial, phase } from '../src/game/chapter.ts'
import { chapter, exchanges, speaker, lineFor, voices, names, companion, choices } from '../src/game/route.ts'
import { workingBank, bridgeLog, binding } from '../src/world/bridge.ts'
import { hand, length3, reach } from '../src/game/contacts.ts'
import { Rig } from '../src/engine/camera.ts'
import { PerspectiveCamera } from 'three'
import { record } from './bridge-scenes.mjs'
import { land, plan } from './holds.mjs'

function tick(g, patch = {}, n = 1) {
  for (let i = 0; i < n; i++)
    g.tick({ route: 'solo', actor: g.actor.id, intent: { ...rest(), yaw: g.view.yaw, ...patch } })
}
for (const hero of heroes) {
  test(hero + ' hears the companion, carries the seed and plants at the same old redwood', () => {
    for (const text of [voices.first, voices.flow, voices.sow]) {
      assert(lineFor(hero, text).includes(names[hero]))
      assert(!lineFor(hero, text).includes(companion(hero)))
    }
    const inRange = (at) => speaker(hero, exchanges.find(([station]) => station === at)[1])
    assert.equal(inRange(302), companion(hero))
    assert.equal(inRange(376), names[hero])
    assert.equal(inRange(202), 'Cedar')
    assert.equal(inRange(248), 'Redwood')
    assert.equal(chapter.actions.take.site, 'bend')
    assert.equal(chapter.actions.sow.site, 'shelter')
    assert(chapter.actions.sow.cue.includes('old redwood'))
    assert.deepEqual(choices(initial, 0, hero), choices(initial, 0))
  })
  test(hero + ' has one distinct aerial kick, grounded reset, free steering and a level lens', () => {
    const g = new Adventure(land, undefined, hero)
    g.start()
    const a = g.actor
    const run = { sprint: true, move: { x: 0, z: -1 } }
    tick(g, run, 14)
    tick(g, { ...run, jump: true }, 9)
    assert(a.vy > 0 && a.jumps === 1)
    tick(g, run, 5)
    const incoming = a.vz
    tick(g, { ...run, jump: true })
    assert(a.vy > 6.9 && a.jumps === 2 && a.flip > 0 && Math.abs(incoming - a.vz) < 0.01)
    const renderer = new PerspectiveCamera(50, 1.7, 0.03, 450)
    const rig = new Rig(renderer)
    let prior = 0
    for (let n = 1; n <= 90 && !a.grounded; n++) {
      rig.update(g, 1 / 60, n / 60, false, false)
      assert(Math.abs(rig.contact.roll) < 0.013)
      assert(a.flip >= prior && a.flip <= 1)
      prior = a.flip
      tick(g, { ...run, jump: n % 3 === 1 })
    }
    assert(a.grounded && a.jumps === 0 && !a.flip && prior === 1)
    const events = g
      .drain()
      .map((c) => c.kind)
      .filter((k) => ['jump', 'flip', 'land'].includes(k))
    assert.deepEqual(events, ['jump', 'flip', 'land'])
    tick(g)
    tick(g, { jump: true }, 80)
    assert(a.grounded && g.drain().filter((k) => k.kind === 'jump').length === 1)
    tick(g, { brace: true }, 22)
    tick(g, { jump: true, brace: true })
    assert(a.grounded && a.grip === 1)
    g.recover()
    assert.equal(g.actor.id, hero)
    assert.equal(phase(g.story), 'listen')
    g.contacts.bodies.dispose()
  })

  test(hero + ' can plant the final seed and revisit the grove in the same role', () => {
    const seq = [
      { kind: 'start' },
      ...['brace', 'peel', 'take', 'sow'].map((action) => ({
        kind: 'tap',
        action,
        site: chapter.actions[action].site,
      })),
    ]
    let s = initial
    for (const action of seq) s = step(chapter, s, { ...action, actor: hero }, hero).state
    assert.equal(phase(s), 'roam')
    assert.equal(
      step(chapter, s, { kind: 'enter', site: 'furrow', actor: hero }, hero).state.weather,
      'gather',
    )
  })

  test(hero + ' can plant, lift, reel and release with a clean re-grab', () => {
    const g = new Adventure(
      land,
      record({ ...workingBank, yaw: -0.068, pitch: -0.35, first: false }).state,
      hero,
    )
    tick(g, { plant: true })
    tick(g, {}, 72)
    assert(g.creek.purchase(g.actor) > 0.85)
    const d = g.contacts.bodies,
      h = plan.byId.get(binding)
    const grip = (start = false, y = 1.15) => ({
      id: binding,
      u: 0.5,
      offset: { x: 0.24, y, z: 0.05 },
      start,
    })
    tick(g, { grip: grip(true) })
    tick(g, { grip: grip() }, 56)
    assert(g.branch.caught && !g.actor.grip && g.traverse.mode === 'lift')
    tick(g, { grip: grip(), reel: -1.5 })
    tick(g, { grip: grip() }, 42)
    assert(g.branch.caught && g.branch.distanceGoal < 4)
    const near = length3(hand(g.actor), d.point(h))
    tick(g, { grip: grip(), reel: 3 })
    tick(g, { grip: grip() }, 46)
    const far = length3(hand(g.actor), d.point(h))
    assert(far < reach + 0.06 && far > near + 0.5)
    tick(g)
    assert(!g.branch.target && !g.branch.distanceGoal)
    tick(g, { grip: grip(true, 0) })
    tick(g, { grip: grip(false, 0) }, 16)
    assert(g.branch.caught && g.branch.distanceGoal === undefined)
    tick(g, { cancelReach: true })
    assert(!g.branch.direct && !d.changed.has(bridgeLog) && !g.story.peel)
    d.dispose()
  })
}

test('a larger torso has separate collision dimensions while both fold to the same culvert envelope', () => {
  const [a, b] = heroes.map((id) => spawn({ x: 1, z: -5 }, 0, 0.5, id))
  assert(body(b).top > body(a).top && body(b).radius > body(a).radius)
  for (const h of [a, b]) Object.assign(h, record('approach').state.point, { y: -0.6, z: -160 })
  assert(Math.abs(body(b).half - body(a).half) < 0.001)
})
