import assert from 'node:assert/strict'
import test from 'node:test'
import { DoubleSide, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { Rig } from '../src/engine/camera.ts'
import { Adventure } from '../src/game/adventure.ts'
import { bridgeArm } from '../src/game/bridge.ts'
import { Saves } from '../src/game/storage.ts'
import { pickGrip } from '../src/interface/grip.ts'
import { Gestures } from '../src/interface/gestures.ts'
import { Orbit } from '../src/interface/orbit.ts'
import { Input } from '../src/interface/input.ts'
import { REGION } from '../src/world/basin.ts'
import { axisX, workingBank } from '../src/world/bridge.ts'
import { culvert } from '../src/world/creations.ts'
import { culvertPlan } from '../src/world/placements.ts'
import { tick, timber, walkAt } from './bridge-scenes.mjs'
import { land, plan } from './holds.mjs'

// Pull before visiting the orchard, so the compass will point back through the arch.
function releaseAlder() {
  const g = walkAt({ ...workingBank, yaw: -0.068, pitch: -0.35, first: false })
  try {
    const camera = new PerspectiveCamera(55, 1080 / 650, 0.065, 945)
    const rig = new Rig(camera)
    rig.cut()
    rig.update(g, 1, 1, false, false)
    camera.updateMatrixWorld()
    const p = new Vector3().copy(g.contacts.bodies.point(plan.byId.get(timber), 0.81)).project(camera)
    const x = Math.round(540 * (1 + p.x)),
      y = Math.round(325 * (1 - p.y))
    const grip = pickGrip(g, camera, { left: 0, top: 0, width: 1080, height: 650 }, x, y, false)
    assert.equal(grip?.target.id, timber)
    for (let i = 0; i < 59; i++) {
      const f = Math.min(1, i / 52)
      tick(g, { grip: grip.sample(x + 23 * f, y + 152 * f) })
    }
    tick(g, {}, 570)
    assert(g.story.peel && !g.story.brace)
    assert(g.contacts.bodies.reach.passage < axisX)
    const data = new Map()
    const store = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
    assert(new Saves(land, store).write(g.snapshot()))
    const save = new Saves(land, store).read()
    assert(save)
    return save
  } finally {
    g.contacts.bodies.dispose()
  }
}

for (const sprint of [false, true]) {
  test('the guide returns through the released culvert at a ' + (sprint ? 'sprint' : 'walk'), () => {
    const g = new Adventure(land, releaseAlder())
    try {
      const keys = Object.assign(Object.create(Input.prototype), {
        gestures: new Gestures(),
        coast: new Orbit(),
        fingers: new Map(),
        pressed: new Set(),
        x: 0,
        z: 0,
        guide: false,
        pitch: 0,
        yaw: -g.view.yaw,
        clearHover() {},
        indicate() {},
      })
      function hold(ticks, ...codes) {
        keys.held = new Set(codes)
        for (let i = 0; i < ticks; i++) tick(g, keys.sample(g))
      }
      // Keep the original time limits, but release each key at the same
      // physical landmark. A quicker stride can overshoot the narrow lane.
      function walkTo(code, limit, reached) {
        for (let i = 0; i < limit && !reached(); i++) hold(1, code)
        assert(reached(), code + ' missed the approach at ' + [g.actor.x, g.actor.z])
      }
      const lane = g.contacts.bodies.reach.passage
      assert(lane < axisX)
      walkTo('KeyA', 42, () => g.actor.x <= lane)
      assert(Math.abs(g.actor.x - lane) < 0.08)
      walkTo('KeyW', 266, () => g.actor.z < -165)
      assert(g.actor.x < axisX && g.actor.z < -165)
      walkTo('KeyD', 39, () => g.actor.x >= workingBank.x - 0.08)
      hold(40)
      assert(g.actor.x > axisX && g.actor.z < -165)
      assert.equal(g.aim?.id, 'brace')
      keys.guide = true
      hold(700, ...(sprint ? ['KeyW', 'ShiftLeft'] : ['KeyW']))
      assert(g.actor.z >= workingBank.z, 'stuck on the alder at ' + [g.actor.x, g.actor.z])
      assert(g.story.peel && !g.story.brace)
    } finally {
      g.contacts.bodies.dispose()
    }
  })
}

test('both stone faces follow the planned arch and stay inside the grip sweep', () => {
  const stone = new MeshBasicMaterial({ side: DoubleSide }),
    leaf = new MeshBasicMaterial()
  const group = culvert({ stone, leaf })
  try {
    group.updateMatrixWorld(true)
    const masonry = group.children.filter((mesh) => mesh.material === stone)
    const { stones } = culvertPlan()
    for (const side of [-1, 1]) {
      const z = -REGION.dam
      const eye = new Vector3(axisX - 1, 2.42, z + side * 2.24)
      const across = new Vector3(2, 0, 0)
      assert.equal(bridgeArm(eye, across, 0.02), 1)
      const lateral = new Raycaster(eye, across.clone().normalize(), 0, across.length())
      assert.equal(lateral.intersectObjects(masonry, false).length, 0, 'crown crosses an open grip ray')
      for (const [i, block] of stones.entries()) {
        const angle = ((i + 0.5) * Math.PI) / stones.length
        const r = (block.inner + block.outer) / 2
        const start = new Vector3(axisX + r * Math.cos(angle), 0.032 + r * Math.sin(angle), z + side * 5)
        const arm = new Vector3(0, 0, -side * 5)
        const ray = new Raycaster(start, arm.clone().normalize(), 0, arm.length())
        // Two low stones have loose rubble in front. Only the cut faces have constant Z.
        const face = ray.intersectObjects(masonry, false).find(({ object, face: { a, b, c } }) => {
          const p = object.geometry.attributes.position
          return p.getZ(a) === p.getZ(b) && p.getZ(b) === p.getZ(c)
        })
        assert(face, 'missing stone ' + i)
        assert.equal(Math.fround(face.point.z), Math.fround(z + side * block.edge), 'stone ' + i)
        assert(face.distance >= bridgeArm(start, arm, 0) * arm.length(), 'outside the arch sweep')
      }
    }
  } finally {
    group.traverse((o) => o.geometry?.dispose())
    stone.dispose()
    leaf.dispose()
  }
})
