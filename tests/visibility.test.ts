import * as T from 'three'
import test from 'node:test'
import assert from 'node:assert/strict'
import { random } from '../src/game/math'
import { PatchCull } from '../src/engine/patches'
import type { Mats } from '../src/engine/material'
import { Land } from '../src/world/terrain'
import { onPath, riverbed } from '../src/world/basin'

test('No triangle removed from a terrain strip intersects the current eye or its reflection', () => {
  const mat = new T.MeshBasicMaterial()
  const land = new Land({ earth: mat, far: mat, city: mat } as unknown as Mats)
  const cull = new PatchCull(),
    empty = new T.Group()
  const volume = new T.Frustum(),
    matrix = new T.Matrix4()
  const box = new T.Box3(),
    v = new T.Vector3()
  const dice = random(125812)
  let total = 0,
    trimmed = 0,
    views = 0
  const ratios = [16 / 9, 844 / 390, 390 / 844, 4 / 3]
  for (const tier of ['software', 'light', 'balanced', 'fine'] as const) {
    const s = 11 + 490 * dice(),
      p = onPath(s)
    land.update(p.z, tier)
    for (let i = 0; i < 8; i++) {
      const yaw = i * Math.PI * 0.25,
        pitch = dice() * 0.84 - 0.68
      const h = riverbed(p.x, p.z) + (i % 2 ? 1.58 : 2.65)
      for (const pass of [2, 0] as const) {
        const flip = pass === 2 ? -1 : 1
        const cam = new T.PerspectiveCamera((i % 2 ? 61 : 53.6) + (pass ? 8 : 0), ratios[i % 4], 0.064, 1000)
        cam.position.set(p.x, flip * h, p.z)
        cam.up.set(0, flip, 0)
        cam.lookAt(p.x + Math.sin(yaw), flip * (h + Math.tan(pitch)), p.z - Math.cos(yaw))
        cam.updateProjectionMatrix()
        cull.select(cam, pass, land.group, empty)
        volume.setFromProjectionMatrix(matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
        views++
        for (const mesh of land.group.children) {
          assert(mesh instanceof T.Mesh)
          const q = mesh.geometry.getIndex()!,
            pos = mesh.geometry.getAttribute('position')
          const { start, count } = mesh.geometry.drawRange
          const enabled = mesh.layers.isEnabled(pass)
          total += q.count / 3
          if (enabled) {
            assert(start >= 0 && count > 0 && start + count <= q.count)
            assert.equal(start % 3, 0)
            assert.equal(count % 3, 0)
          }
          for (let n = 0; n < q.count; n += 3) {
            if (enabled && n >= start && n < start + count) continue
            box.makeEmpty()
            for (let j = 0; j < 3; j++) box.expandByPoint(v.fromBufferAttribute(pos, q.getX(n + j)))
            assert(!volume.intersectsBox(box), 'Visible terrain dropped in pass ' + pass + ' ' + tier)
            trimmed++
          }
        }
      }
    }
  }
  assert(views === 64 && trimmed > total * 0.35)
  console.log('Off-camera terrain audit', JSON.stringify({ views, total, trimmed }))
})
