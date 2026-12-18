import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import * as T from 'three'
import type { Mats } from '../src/engine/material'
import { QUALITY, type Tier } from '../src/engine/lighting'
import { Land } from '../src/world/terrain'
import { onPath } from '../src/world/basin'

const mat = new T.MeshBasicMaterial()
function create() {
  return new Land({ earth: mat, city: mat, far: mat } as unknown as Mats)
}
function check(a: Land, s: number, tier: Tier) {
  const cold = create()
  cold.update(-s, tier)
  const c = Math.floor(s / 32)
  const reach = Math.ceil(QUALITY[tier].range / 32) + 1
  assert(a.patches.size <= reach * 2 + 2)
  for (const [i, ref] of cold.patches) {
    const warm = a.patches.get(i)!
    assert(warm && warm.parent === a.group)
    assert.equal(warm.userData.steps, ref.userData.steps)
    assert.equal(warm.userData.lean, ref.userData.lean)
    assert.deepEqual(warm.geometry.getIndex()!.array, ref.geometry.getIndex()!.array)
    for (const key of Object.keys(ref.geometry.attributes)) {
      assert.deepEqual(warm.geometry.getAttribute(key).array, ref.geometry.getAttribute(key).array)
    }
  }
  assert(a.patches.has(c))
  for (let j = -50; j <= 50; j++) {
    const p = onPath(s + j * 0.21, j * 0.18)
    assert.equal(a.sample(p.x, p.z), cold.sample(p.x, p.z))
  }
}

test('A sprint prepares the next complete ribbon and retains the original during a turn back', () => {
  for (const tier of ['software', 'light'] as const) {
    const a = create()
    a.update(-14, tier)
    const near = a.patches.get(-1)!,
      upcoming = a.patches.get(2)!
    let retired = 0
    near.geometry.addEventListener('dispose', () => {
      retired++
    })
    for (let j = 0; j < 46; j++) {
      a.update(-(14 + j * 0.39), tier)
      assert.equal(a.patches.get(-1), near)
      assert.equal(a.patches.get(2), upcoming)
      assert.equal(retired, 0)
    }
    a.update(-32.25, tier)
    assert.notEqual(a.patches.get(2), upcoming)
    assert.equal(retired, 1)
    check(a, 32.25, tier)
    a.update(-31.9, tier)
    assert.equal(a.patches.get(-1), near)
    assert.equal(a.patches.get(2), upcoming)
    check(a, 31.9, tier)
  }
})
test('A cut across several ribbons, a change of density and a negative strip never expose a partial surface', () => {
  const a = create()
  for (const [s, tier] of [
    [89, 'balanced'],
    [88, 'fine'],
    [-0.22, 'software'],
    [0.12, 'software'],
    [159, 'light'],
    [521, 'light'],
    [94, 'software'],
  ] as const) {
    for (let n = 0; n < 5; n++) a.update(-s, tier)
    check(a, s, tier)
  }
})
