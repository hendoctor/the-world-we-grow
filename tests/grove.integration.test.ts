import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import type { Lighting } from '../src/engine/lighting'
import { materials } from '../src/engine/material'
import { Adventure } from '../src/game/adventure'
import { rest } from '../src/game/contracts'
import { distance, type XZ } from '../src/game/math'
import { spawn } from '../src/game/motion'
import { channels } from '../src/game/route'
import { isSnapshot } from '../src/game/storage'
import { ChapterView } from '../src/world/chapterView'
import { Basin, grove } from '../src/world/landmarks'
import { RootRun } from '../src/world/rootRun'
import { Land } from '../src/world/terrain'
import { Woodland } from '../src/world/woodland'

const light = {
  waterLine: { value: 0 },
  flow: { value: 0 },
  pool: { value: 0 },
  healing: { value: 0 },
} as Lighting
const mats = materials(light)
function makeChapter() {
  // The unrelated nursery sign draws a number into a 2D canvas.
  const placard = { getContext: () => ({ fillRect() {}, strokeRect() {}, fillText() {} }) }
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => placard },
  })
  try {
    return new ChapterView(mats, light)
  } finally {
    Reflect.deleteProperty(globalThis, 'document')
  }
}
const pathTo = (i: number) => {
  const a = channels[i].pos,
    b = grove[i]
  return [a, { x: a.x, z: a.z - 3 }, { x: (a.x + b.x) / 2, z: a.z - 3 }, b]
}
function meshes(group: T.Group) {
  const out: T.Mesh<T.BufferGeometry>[] = []
  group.traverse((child) => {
    if (child instanceof T.Mesh) out.push(child)
  })
  return out
}
const colors = (mesh: T.Mesh) => mesh.geometry.getAttribute('color') as T.BufferAttribute
const green = (c: T.BufferAttribute, i: number) => c.getY(i) > c.getX(i)

test('water rounds recorded bends, follows the rendered bank and reaches the trunk before leaves change', () => {
  const points = pathTo(0),
    land = new Land(mats)
  for (const tier of ['software', 'light', 'balanced', 'fine'] as const) {
    land.update(grove[0].z, tier)
    const run = new RootRun(mats)
    const tick = (dt: number, done = true) => run.update(points, done, dt, false, true, land.sample)
    assert.equal(tick(0, false), 0)
    assert.equal(run.group.children.length, 2)
    assert(run.group.children.every((child) => child.layers.mask === 1))
    const surface = run.group.getObjectByName('Root run')
    assert(surface instanceof T.Mesh)
    const position = surface.geometry.getAttribute('position'),
      color = colors(surface)
    const used = (surface.geometry.drawRange.count / 24 + 1) * 5
    const centers: XZ[] = []
    for (let i = 2; i < used; i += 5) {
      const x = position.getX(i),
        z = position.getZ(i)
      centers.push({ x, z })
      assert(Math.abs(position.getY(i) - land.sample(x, z) - 0.046) < 0.0001)
      assert(!green(color, i))
    }
    assert(points.every((point) => centers.some((q) => distance(q, point) < 0.0001)))
    assert.equal(tick(0.52), 0)
    assert(green(color, 2))
    assert(!green(color, used - 3))
    assert.equal(tick(0.83), 0)
    assert(green(color, used - 3))
    assert(tick(0.2) > 0)
    assert.equal(tick(3), 1)
    const revision = color.version
    tick(1)
    assert.equal(color.version, revision)
    assert.equal(run.group.getObjectByName('Root run'), surface)
  }
})

test('folded and very long traces stay finite and bounded, and reduced motion snaps to the wet result', () => {
  const run = new RootRun(mats)
  const path = Array.from({ length: 60 }, (_, i) => ({ x: i % 2 ? 40 : -40, z: 1 }))
  path[1] = path[0]
  assert.equal(
    run.update(path, false, 0, false, true, () => 0),
    0,
  )
  assert.equal(
    run.update(path, true, 0, true, true, () => 0),
    1,
  )
  for (const mesh of meshes(run.group)) {
    const pos = mesh.geometry.getAttribute('position')
    assert(pos.count <= 3600 && pos.array.every(Number.isFinite))
  }
  const surface = run.group.getObjectByName('Root run')
  assert(surface instanceof T.Mesh)
  const used = (surface.geometry.drawRange.count / 24 + 1) * 5
  assert(green(colors(surface), used - 3))
  run.update(path.slice(0, 4), false, 0, false, true, () => 0)
  assert.equal(run.group.getObjectByName('Root run'), surface)
  assert(surface.geometry.drawRange.count < (used / 5 - 1) * 24)
  run.update([], false, 0, false, true, () => 0)
  assert.equal(run.group.children.length, 0)
})

test('joining each root hydrates only its existing trunk and leaf vertices, bottom first, including after reload', () => {
  const world = new Basin(),
    chapter = makeChapter()
  const game = new Adventure(world),
    woods = new Woodland(world, mats)
  game.start()
  game.story = { ...game.story, heard: true, farm: true, brace: true, peel: true, seed: 'held' }
  for (let id = 0; id < 3; id++) {
    const p = grove[id]
    game.actor = spawn({ x: p.x + 1.5, z: p.z })
    game.links.drawing = id
    game.links.paths[id] = pathTo(id).slice(0, -1)
    const tick = (dt: number) => {
      chapter.update(game, dt, 0)
      woods.update(p, 'software', chapter.hydration)
    }
    tick(0)
    const before = meshes(woods.group).map((mesh) => ({
      mesh,
      geometry: mesh.geometry,
      points: mesh.geometry.getAttribute('position').array.slice(),
      original: colors(mesh).array.slice(),
      revision: colors(mesh).version,
    }))
    const draws = meshes(chapter.group).length
    game.tick({ route: 'solo', actor: 'cedar', intent: { ...rest(), brace: true } })
    game.releaseControls()
    assert.equal(game.mask, (1 << (id + 1)) - 1)
    assert.equal(game.story.seed, 'held')
    tick(1)
    assert.equal(chapter.hydration[id], 0)
    assert(before.every(({ mesh, revision }) => colors(mesh).version === revision))
    tick(1.62)
    const changed = before.filter(({ mesh, revision }) => colors(mesh).version !== revision)
    assert.equal(changed.length, 2)
    assert(changed.some(({ mesh }) => mesh.material === mats.stem))
    const crown = changed.find(({ mesh }) => mesh.material === mats.canopy)
    assert(crown)
    const c = colors(crown.mesh),
      pos = crown.geometry.getAttribute('position')
    const range = c.updateRanges[0]
    const start = range.start / 3,
      end = start + range.count / 3
    let bottom = start,
      top = start
    for (let i = start; i < end; i++) {
      if (pos.getY(i) < pos.getY(bottom)) bottom = i
      if (pos.getY(i) > pos.getY(top)) top = i
      assert(distance({ x: pos.getX(i), z: pos.getZ(i) }, p) < 5)
    }
    assert(green(c, bottom))
    assert(!green(c, top))
    tick(2)
    assert.equal(chapter.hydration[id], 1)
    assert.equal(meshes(chapter.group).length, draws)
    const after = meshes(woods.group)
    assert.equal(after.length, before.length)
    for (const [i, entry] of before.entries()) {
      assert.equal(after[i], entry.mesh)
      assert.equal(entry.mesh.geometry, entry.geometry)
      assert.deepEqual(entry.geometry.getAttribute('position').array, entry.points)
    }
    for (let i = 0; i < c.count; i++) {
      if (i >= start && i < end) {
        assert(crown.original[i * 3] > crown.original[i * 3 + 1] && green(c, i))
      } else assert.equal(c.getY(i), crown.original[i * 3 + 1])
    }
    const revision = c.version
    tick(2)
    assert.equal(c.version, revision)
    const saved = JSON.parse(JSON.stringify(game.snapshot()))
    assert(isSnapshot(saved, world))
    const restored = makeChapter()
    restored.update(new Adventure(world, saved), 0, 0)
    assert.deepEqual(restored.hydration, chapter.hydration)
    woods.clear()
    woods.update(p, 'software', restored.hydration)
    // Strips are streamed in travel order. Locate the reloaded grove
    // by the original world position rather than by its scene index.
    const rebuilt = meshes(woods.group).find((mesh) => {
      if (mesh.material !== mats.canopy) return false
      const patch = colors(mesh).updateRanges[0]
      if (!patch) return false
      const v = mesh.geometry.getAttribute('position')
      return distance({ x: v.getX(patch.start / 3), z: v.getZ(patch.start / 3) }, p) < 5
    })
    assert(rebuilt)
    const restoredColor = colors(rebuilt)
    const r = restoredColor.updateRanges[0]
    assert.equal(r.count, range.count)
    assert.deepEqual(restoredColor.array.slice(r.start, r.start + r.count), c.array.slice(start * 3, end * 3))
    console.log(channels[id].name, end - start, 'original canopy vertices recoloured')
  }
})
