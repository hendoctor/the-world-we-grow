import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { PatchCull } from '../src/engine/patches'

test('rearward strips skip raster but return for a turn, water and sun layers stay independent', () => {
  const main = new T.PerspectiveCamera(50, 16 / 9, 0.065, 945)
  const mirror = main.clone()
  mirror.lookAt(0, 0, 1)
  const bank = new T.Group(),
    woods = new T.Group()
  const patch = new T.Mesh(new T.BoxGeometry(350, 7, 16).translate(0, 0, 24))
  patch.layers.enable(1)
  patch.layers.enable(2)
  const ferns = new T.Mesh(new T.BoxGeometry(10, 1, 10).translate(0, -1, -20))
  const distant = new T.Mesh(new T.BoxGeometry(0.5, 3, 1).translate(9, 0, -4))
  distant.userData.crownWidth = 8
  bank.add(patch)
  woods.add(ferns, distant)
  const cull = new PatchCull()
  cull.select(main, 0, bank, woods)
  cull.select(mirror, 2, bank, woods)
  assert(!patch.layers.isEnabled(0))
  assert(patch.layers.isEnabled(2))
  assert(patch.layers.isEnabled(1))
  assert.equal(ferns.layers.mask, 1)
  assert(distant.layers.isEnabled(0), 'rotating crowns can reach inside the frustum')
  main.lookAt(0, 0, 1)
  mirror.lookAt(0, 0, -1)
  cull.select(mirror, 2, bank, woods)
  cull.select(main, 0, bank, woods)
  assert.equal(patch.layers.mask, 3)
  assert.equal(ferns.layers.mask, 0)
  main.lookAt(0, 0, -1)
  cull.select(main, 0, bank, woods)
  assert.equal(ferns.layers.mask, 1)
})
