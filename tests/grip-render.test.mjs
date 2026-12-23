import assert from 'node:assert/strict'
import test from 'node:test'
import { Line3, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three'
import { Cedar } from '../src/actors/cedar.ts'
import { Rig } from '../src/engine/camera.ts'
import { STEP } from '../src/game/contracts.ts'
import { beat } from '../src/game/grapple.ts'
import { pickGrip } from '../src/interface/grip.ts'
import { workingBank } from '../src/world/bridge.ts'
import { tick, timber, walkAt } from './bridge-scenes.mjs'
import { plan } from './holds.mjs'

const alder = plan.byId.get(timber)
function cast(t, hero) {
  const g = walkAt({ ...workingBank, yaw: -0.068, pitch: -0.35, first: false })
  g.actor.id = hero
  t.after(() => g.contacts.bodies.dispose())
  const box = { left: 0, top: 0, width: 1080, height: 650 }
  const camera = new PerspectiveCamera(50, box.width / box.height, 0.01, 200)
  const rig = new Rig(camera)
  rig.cut()
  rig.update(g, 1, 1, false, false)
  camera.updateMatrixWorld()
  const p = new Vector3().copy(g.contacts.bodies.point(alder, 0.8)).project(camera)
  const x = Math.round(((1 + p.x) * box.width) / 2)
  const y = Math.round(((1 - p.y) * box.height) / 2)
  const grip = pickGrip(g, camera, box, x, y, false)
  assert.equal(grip?.target.id, timber)
  const drag = (u = 0) => ({ grip: grip.sample(x + 166 * u, y + 92 * u) })
  const mat = new MeshBasicMaterial()
  const cedar = new Cedar({ bark: mat, leaf: mat, glow: mat, plain: mat })
  t.after(() => {
    cedar.group.traverse((o) => o.geometry?.dispose())
    mat.dispose()
  })
  const skin = cedar.group.children.find((o) => o.isMesh && !o.frustumCulled)
  // LiveWood packs the 13 shaft rings, then five rings for each finger.
  // Average only unique vertices, excluding the duplicate at the bark seam.
  const ring = (offset, count) => {
    const p = new Vector3()
    for (let i = 0; i < count; i++)
      p.add(new Vector3().fromBufferAttribute(skin.geometry.attributes.position, offset + i))
    return p.divideScalar(count)
  }
  function render(first = false, game = g) {
    cedar.update(game, game.ticks * STEP, STEP, first)
    const shaft = Array.from({ length: 13 }, (_, i) => ring(i * 11, 10))
    const fingers = Array.from({ length: 3 }, (_, i) =>
      Array.from({ length: 5 }, (_, j) => ring(13 * 11 + i * 35 + j * 7, 6)),
    )
    return { shaft, fingers, wrist: cedar.hand.quaternion.clone(), spray: cedar.hand.position.clone() }
  }
  return { g, cedar, drag, render }
}

function offShaft(shaft, p) {
  return Math.min(
    ...shaft.slice(1).map((end, i) => {
      const line = new Line3(shaft[i], end)
      return p.distanceTo(line.closestPointToPoint(p, true, new Vector3()))
    }),
  )
}

for (const hero of ['cedar', 'redwood']) {
  test(hero + ' keeps a reflection after restoration and a stable hand through recoil', (t) => {
    const { g, cedar, drag, render } = cast(t, hero)
    render()
    const material = cedar.trunk.children[0].material
    assert.match(material.fragmentShader, /reflectPass>.5 && P.y<-.015/)
    assert(!/P.y\s*<\s*waterLine/.test(material.fragmentShader))
    const body = cedar.trunk
    for (let i = 0; i < 25; i++) {
      tick(g, drag(i / 28))
      if (i === 15) g.view.first = true
      if (i === 16) cedar.economize(true)
      render(g.view.first)
      assert.equal(cedar.trunk, body)
      assert(cedar.trunk.children.every(o => o.layers.isEnabled(1) && o.layers.isEnabled(2)))
    }
    assert(g.branch.direct && g.branch.caught)
    g.releaseControls()
    for (let i = 0; i < 46; i++) {
      tick(g, {})
      render(true)
      if (g.actor.extension || g.branch.busy || g.actor.throwTime) assert.equal(cedar.trunk, body)
    }
    assert.notEqual(cedar.trunk, body)
    assert.equal(cedar.trunk.children[0].material.userData.simple, true)
  })

  test(hero + ' closes three attached fingers around the moving alder and retracts on release', (t) => {
    const { g, cedar, drag, render } = cast(t, hero)
    const bodies = g.contacts.bodies
    const start = new Vector3().copy(bodies.point(alder, 0.8))
    const closure = [[], []]
    const worst = [0, 0, 0, 0]
    let released
    // The desktop pull from direct-grip.test.mjs, then a real pointer lift.
    const held = 1 + 36 + 24
    for (let i = 0; i < held + beat.draw + beat.settle; i++) {
      tick(g, i < held ? drag(Math.min(1, i / 36)) : {})
      const b = g.branch
      if (i === held - 1) assert(b.direct && b.caught && g.traverse.mode === 'drag')
      if (i === held) {
        assert(!b.target && !b.direct && b.phase === 'return')
        released = cedar.tip.clone()
      }
      const before = g.snapshot()
      for (const first of [false, true]) {
        const { shaft, fingers, spray } = render(first)
        assert(shaft[12].distanceTo(cedar.tip) < 0.00002)
        const joints = [...fingers.map((f) => f[0]), spray]
        for (const [k, p] of joints.entries()) worst[k] = Math.max(worst[k], offShaft(shaft, p))
        if (!b.caught) continue
        assert(b.direct && b.target.id === timber)
        assert(cedar.tip.distanceTo(bodies.point(alder, b.target.anchor.u)) < 0.00002)
        if (b.age > beat.load) continue
        // Check how the three tips hug the live log independently of their bases.
        const axis = new Vector3().subVectors(bodies.point(alder, 1), bodies.point(alder, 0)).normalize()
        const near = shaft[0].clone().sub(cedar.tip).projectOnPlane(axis).normalize()
        const over = new Vector3().crossVectors(near, axis)
        const tips = fingers.map((f) => f[4].clone().sub(cedar.tip))
        for (const p of tips) {
          const r = p.clone().projectOnPlane(axis).length()
          assert(r > alder.r - 0.01 && r < alder.r + 0.06, 'tips follow the cylindrical bark')
        }
        const [left, right, lower] = tips.map((p) => p.dot(over))
        assert(left * lower < -0.01 && right * lower < -0.01, 'the lower twig opposes both upper ones')
        assert(Math.abs(tips[0].dot(axis) - tips[1].dot(axis)) > 0.15)
        closure[Number(first)].push(tips.map((p) => p.dot(near)))
      }
      assert.deepEqual(g.snapshot(), before)
    }
    for (const samples of closure) {
      assert(samples.length >= 3)
      for (let k = 0; k < 3; k++) {
        for (let i = 1; i < samples.length; i++) assert(samples[i][k] < samples[i - 1][k])
        assert(samples[0][k] - samples.at(-1)[k] > 0.15, 'each twig curls behind the log')
      }
    }
    assert(start.distanceTo(bodies.point(alder, 0.8)) > 0.4)
    assert.equal(g.branch.phase, 'idle')
    assert.equal(g.actor.extension, 0)
    assert(cedar.tip.distanceTo(released) > 0.2)
    for (const f of render().fingers) assert(f[4].distanceTo(cedar.tip) < 0.2, 'idle reach restored')
    assert(Math.max(...worst) < 0.00002, 'off-shaft metres for three bases and wrist spray: ' + worst)
  })

  test(hero + ' end-on alder alignment fades the wrap without a wrist flip or a finger jump', (t) => {
    const { g, drag, render } = cast(t, hero)
    for (let i = 0; i < 20; i++) tick(g, drag())
    assert(g.branch.direct && g.branch.caught && g.branch.age >= beat.load)
    const { h, u } = g.branch.target.anchor
    const { shaft } = render()
    const end = shaft[12]
    const along = shaft[0].clone().sub(end).normalize()
    const axis = along.clone()
    const up = new Vector3(0, 1, 0)
    const length = new Vector3().copy(h.a).distanceTo(h.b)
    // Render-only sweep of the log about the actual picked point. Nothing is
    // written to the simulation or stepped while we isolate this singularity.
    const before = g.snapshot()
    const probe = Object.create(g)
    probe.contacts = Object.create(g.contacts)
    probe.contacts.bodies = Object.create(g.contacts.bodies)
    probe.contacts.bodies.point = (member, v = 0.5) =>
      member.id === timber
        ? end.clone().addScaledVector(axis, (v - u) * length)
        : g.contacts.bodies.point(member, v)

    let prev
    for (let i = -100; i <= 100; i++) {
      axis.copy(along).applyAxisAngle(up, i * 0.002)
      const pose = render(false, probe)
      if (prev) assert(prev.wrist.angleTo(pose.wrist) < 0.05, 'wrist twisted at ' + i)
      for (const [k, finger] of pose.fingers.entries()) {
        const span = finger[4].distanceTo(end)
        if (Math.abs(i) === 100) assert(span > 0.25, 'wrapped on either side of end-on')
        if (i === 0) assert(span < 0.15, 'unwrapped at end-on')
        if (prev)
          for (const [j, p] of finger.entries())
            assert(p.distanceTo(prev.fingers[k][j]) < 0.04, 'finger jumped at ' + i)
      }
      prev = pose
    }
    assert.deepEqual(g.snapshot(), before)
  })
}
