/** Measured against the production rigs, surface and clock. No DOM hooks. */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Vector3,
  type BufferAttribute,
  type InterleavedBufferAttribute,
} from 'three'
import { Adventure } from '../src/game/adventure'
import { rest, type Intent } from '../src/game/contracts'
import { distance, direction, type XZ } from '../src/game/math'
import { gap } from '../src/game/collision'
import { spawn, safe, logBody } from '../src/game/motion'
import { reachLimit } from '../src/game/grapple'
import { Cedar } from '../src/actors/cedar'
import { Rig, clearArm } from '../src/engine/camera'
import { LiveWood } from '../src/engine/liveWood'
import { Roots } from '../src/engine/roots'
import type { Mats } from '../src/engine/material'
import { Land } from '../src/world/terrain'
import { Basin } from '../src/world/landmarks'
import { floor, onPath, START, shoals, driftwood, crossings, raisedSurface } from '../src/world/basin'
import { farmLocal, houseBounds, houseSolids } from '../src/world/housePlan'
const world = new Basin()
const start = (p: XZ = START) => {
  const g = new Adventure(world)
  g.start()
  g.actor = spawn(p)
  g.drain()
  return g
}
const tick = (g: Adventure, input: Partial<Intent> = {}) => {
  g.tick({ route: 'solo', actor: 'cedar', intent: { ...rest(), yaw: g.view.yaw, ...input } })
}
const material = new MeshBasicMaterial({ side: DoubleSide })
const mats = {
  earth: material,
  plain: material,
  bark: material,
  leaf: material,
  stone: material,
  glow: material,
  distant: material,
  city: material,
} as unknown as Mats
const centre = (vertices: BufferAttribute | InterleavedBufferAttribute, start: number, sides: number) => {
  const p = new Vector3()
  for (let j = 0; j < sides; j++) p.add(new Vector3().fromBufferAttribute(vertices, start + j))
  return p.divideScalar(sides)
}

test('walking, braking and reversing at a sprint always leave three supports and no heel skating between transfers', () => {
  let frames = 0,
    low = 6,
    high = 0,
    slip = 0,
    landings = 0
  const wood = new LiveWood(),
    roots = new Roots(wood, material)
  const skin = wood.make(material)
  const positions = skin.geometry.getAttribute('position')
  for (const sprint of [false, true]) {
    const g = start(),
      a = g.actor
    const before: (Vector3 | undefined)[] = []
    for (let t = 0; t < 360; t++) {
      const move =
        t < 96
          ? { x: 0, z: -1 }
          : t < 145
            ? { x: 0.83, z: -0.56 }
            : t < 184
              ? { x: -0.45, z: 1 }
              : t < 234
                ? { x: -1, z: -0.5 }
                : t < 270
                  ? { x: 0.5, z: -1 }
                  : rest().move
      tick(g, { sprint, move })
      roots.step(g)
      const body = new Vector3(a.x, a.y, a.z)
      roots.update(g, body, 1, 1 / 60, false)
      assert(a.grounded)
      let planted = 0
      // Nine centreline rings, two five-ring rootlets. Read out the
      // deformed bark rather than reusing the controller's target height.
      for (let i = 0; i < 6; i++) {
        const heel = centre(positions, i * 150 + 60, 9)
        high = Math.max(high, distance(heel, a))
        const above = heel.y - floor(heel.x, heel.z)
        if (Math.abs(above - 0.034) < 1e-4) {
          if (before[i]) slip = Math.max(slip, heel.distanceTo(before[i]!))
          else landings++
          const pad = roots.heels[i]
          assert(Math.hypot(pad.x - heel.x, pad.y - heel.z) < 0.0001)
          before[i] = heel
          planted++
        } else {
          assert(above > 0.034)
          before[i] = undefined
        }
      }
      low = Math.min(low, planted)
      if (t > 340) assert.equal(planted, 6)
      frames++
    }
  }
  console.log(
    'Gait',
    JSON.stringify({ frames, minimumSupports: low, landings, maxRadius: high, maxPlantedSlip: slip }),
  )
  assert(low >= 3 && landings > 130 && slip < 0.0001 && high < 1.24)
  skin.geometry.dispose()
})

test('the same 60 Hz steps give identical wooden roots at 8, 10, 20, 30, 60 and 120 rendered fps', () => {
  const reference: Float32Array[] = []
  for (const fps of [60, 8, 10, 20, 30, 120]) {
    const g = start(),
      a = g.actor,
      wood = new LiveWood(),
      roots = new Roots(wood, material)
    const skin = wood.make(material)
    const positions = skin.geometry.getAttribute('position')
    for (let j = 0; j <= fps * 5; j++) {
      while (g.ticks < Math.floor((j * 60) / fps + 1e-7)) {
        const t = g.ticks
        tick(g, {
          move: t < 202 ? { x: Math.sin(0.023 * t), z: -Math.cos(0.023 * t) } : rest().move,
          sprint: t < 191,
          brace: t >= 212 && t < 249,
          jump: t === 105,
        })
        roots.step(g)
      }
      roots.update(g, new Vector3(a.x, a.y, a.z), 1, 1 / fps, false)
      if (fps === 60) reference.push(new Float32Array(positions.array))
      else assert.deepEqual(positions.array, reference[g.ticks])
    }
    skin.geometry.dispose()
  }
})

test('actual skin seats the full set of heels, toes and rootlets on rendered banks, stone, shoals and timber', () => {
  const stream = Array.from(shoals.values())
    .flat()
    .filter((p) => p.rx > 0.37 && p.z > -64 && p.z < 0 && safe(world, p, 0))
  const points = [
    START,
    onPath(6, 2.5),
    onPath(7.65),
    onPath(31.79),
    onPath(32.17),
    onPath(288.5),
    ...crossings[0].stones.slice(1, 6),
    ...stream.slice(0, 6),
    ...driftwood.map(({ a, b }) => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 })),
  ]
  const ray = new Raycaster()
  let probes = 0,
    stone = 0,
    worst = 0,
    sets = 0
  for (const tier of ['software', 'light', 'balanced', 'fine'] as const) {
    const land = new Land(mats)
    const wood = new LiveWood(),
      roots = new Roots(wood, material, land.sample),
      skin = wood.make(material)
    const positions = skin.geometry.getAttribute('position')
    for (const p of points) {
      land.update(p.z, tier)
      const g = start(p)
      for (let i = 0; i < 19; i++) {
        tick(g, { brace: true })
        roots.step(g)
      }
      const a = g.actor
      assert(a.grip === 1, JSON.stringify({ p, after: [a.x, a.y, a.z, a.grip], safe: safe(world, p, 0) }))
      assert(a.y - floor(a.x, a.z) < 0.34)
      roots.update(g, new Vector3(a.x, a.y - 0.125, a.z), 1, 1 / 60, false)
      for (let i = 0; i < 6; i++)
        for (const [offset, sides, depth] of [
          [60, 9, 0.004],
          [80, 9, 0.108],
          [114, 5, 0.104],
          [144, 5, 0.104],
        ]) {
          const tip = centre(positions, i * 150 + offset, sides)
          const patch = land.patches.get(Math.floor(-tip.z / 32))!
          ray.set(new Vector3(tip.x, 100, tip.z), new Vector3(0, -1, 0))
          const hit = ray.intersectObject(patch)[0]
          assert(hit)
          const bed = hit.point.y
          const h = raisedSurface(tip.x, tip.z, bed)
          if (h > bed + 0.01) stone++
          const hard = h > bed + 0.015 || houseBounds(tip, 0.13)
          const inset = hard ? (offset === 60 ? -0.031 : offset === 80 ? -0.012 : -0.011) : depth
          if (hard) assert(tip.y > h, 'hard surfaces must stop a growing root')
          worst = Math.max(worst, Math.abs(h - tip.y - inset))
          probes++
        }
      sets++
    }
    land.group.traverse((obj) => {
      if (obj instanceof Mesh) obj.geometry.dispose()
    })
    skin.geometry.dispose()
  }
  console.log(
    'Loaded root probes',
    JSON.stringify({ sets, probes, raisedContacts: stone, maxDepthError: worst }),
  )
  assert(stone >= 80 && probes >= 1500 && worst < 0.0002)
})

test('each real fork is reachable from the trail and stays aligned on both lenses in all aspects and Comfort', () => {
  const cedar = new Cedar(mats)
  let checks = 0,
    catches = 0,
    alignment = 0,
    maxProjected = 0
  for (const aspect of [16 / 9, 390 / 844, 844 / 390, 4 / 3])
    for (const first of [false, true])
      for (const steady of [false, true])
        for (let j = 0; j < 4; j++) {
          const g = start(),
            b = g.branch.boughs[j]
          assert.deepEqual(
            g.branch.boughs.map((q) => q.id),
            [1741, 45792, 88554, 17032],
          )
          const p = onPath(-b.base.z - 4.65, j === 1 ? 0.78 : j === 3 ? -0.48 : 0)
          const yaw = direction(p, b.tip) - (first ? 0.09 : aspect < 1 ? 0.23 : 0.46)
          assert(safe(world, p, 0))
          g.actor = spawn(p, yaw)
          g.view = { yaw, pitch: first ? -0.083 : -0.23, first }
          assert.equal(g.branch.focus(g)?.id, b.id)
          assert.equal(reachLimit(g, b.tip), 1)
          const cam = new PerspectiveCamera(55, aspect, 0.065, 945),
            rig = new Rig(cam)
          rig.cut()
          for (let i = 0; i < 106; i++) {
            const inside = rig.update(g, 1 / 60, i / 60, false, steady)
            cam.updateMatrixWorld(true)
            cedar.update(g, i / 60, 1 / 60, inside, steady)
            const pt = new Vector3()
              .copy(b.rest)
              .addScaledVector(
                new Vector3().copy(b.delta),
                steady ? Math.min(1, Math.max(0, b.load)) : b.load,
              )
            if (i === 0)
              assert.equal(
                clearArm(g, cam.position, pt.clone().sub(cam.position), 0.052),
                1,
                'leaf visible ' + b.id + ' ' + first + ' ' + aspect,
              )
            const screen = pt.clone().project(cam)
            maxProjected = Math.max(maxProjected, Math.abs(screen.x), Math.abs(screen.y))
            assert(screen.z > 0 && screen.z < 1 && Math.abs(screen.x) < 0.93 && Math.abs(screen.y) < 0.91)
            if (i >= 18 && i <= 60) {
              assert.equal(g.branch.target?.id, b.id)
              assert(g.branch.caught)
              alignment = Math.max(alignment, pt.distanceTo(cedar.tip))
            }
            assert(distance(p, g.actor) < 1e-6 && !g.log.linked && g.log.offset === 0)
            tick(g, {
              reach: i < 60,
              aimWidth: first ? Math.atan(1 / cam.projectionMatrix.elements[0]) : undefined,
            })
            checks++
          }
          assert.equal(g.branch.phase, 'idle')
          assert.equal(b.load, 0)
          catches++
        }
  console.log('Fork projection', JSON.stringify({ catches, checks, maxProjected, alignment }))
  assert(catches === 64 && alignment < 0.0001)
})

test('sprints around the farmhouse, trunk lines and the windfall keep both moving lenses clear through turns and V', () => {
  let samples = 0,
    blocked = 0,
    swaps = 0
  for (const aspect of [16 / 9, 390 / 844])
    for (const p of [
      farmLocal(0, 0),
      farmLocal(1.2, 2),
      farmLocal(-2, 0.6),
      onPath(7.65),
      onPath(59.3),
      onPath(247.33),
    ])
      for (const flip of [-1, 1]) {
        assert(safe(world, p, 0))
        const g = start(p)
        const camera = new PerspectiveCamera(55, aspect, 0.065, 945),
          rig = new Rig(camera)
        rig.cut()
        for (let i = 0; i < 300; i++) {
          if (i % 59 === 29) {
            g.releaseControls()
            g.view.first = !g.view.first
            swaps++
          }
          const yaw = (i * 0.042 + 0.7) * flip
          g.view.yaw = yaw
          g.view.pitch = -0.24 + 0.31 * Math.sin(0.061 * i)
          tick(g, { sprint: true, move: { x: Math.sin(yaw), z: -Math.cos(yaw) }, jump: i === 80 })
          rig.update(g, 1 / 60, i / 60, false, false)
          const e = camera.position
          assert(e.y >= floor(e.x, e.z) + 0.26 && e.y >= 0.27)
          if (houseBounds(e, 0.63))
            for (const w of houseSolids)
              if (e.y < 5.6 + w.height + 0.08)
                assert(gap(e, { a: w.a, b: w.b, id: w.tag, radius: w.r }) > 0.16)
          for (const c of world.cylinders(e.x, e.z))
            if (e.y > c.base - 0.12 && e.y < c.base + c.height + 0.06) assert(distance(e, c) > c.r + 0.16)
          const log = logBody(g.log.offset)
          if (e.y < Math.min(floor(log.a.x, log.a.z), floor(log.b.x, log.b.z)) + 0.65)
            assert(gap(e, log) > 0.15)
          if (rig.contact.blocked) blocked++
          samples++
        }
      }
  console.log('Lens clearance', JSON.stringify({ samples, blocked, swaps }))
  assert(samples === 7200 && blocked > 500 && swaps === 120)
})

test('an intervening tree hides the alder marker from the follow lens even when Cedar has a clear reach', () => {
  const g = start()
  const b = g.branch.boughs[3]
  const cam = new PerspectiveCamera(55, 16 / 9, 0.065, 945),
    rig = new Rig(cam)
  for (const shift of [0, -0.48]) {
    const p = onPath(-b.base.z - 4.65, shift),
      yaw = direction(p, b.tip) - 0.46
    g.actor = spawn(p, yaw)
    g.view = { yaw, pitch: -0.23, first: false }
    rig.cut()
    rig.update(g, 1 / 60, 0, false, false)
    assert.equal(g.branch.focus(g)?.id, b.id)
    const t = clearArm(g, cam.position, new Vector3().copy(b.tip).sub(cam.position), 0.052)
    assert(shift === 0 ? t < 0.65 : t === 1)
  }
})
