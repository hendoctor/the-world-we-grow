import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { Rig } from '../src/engine/camera.ts'
import { axisX, throat } from '../src/world/bridge.ts'
import { walkAt } from './bridge-scenes.mjs'

test('the working shoulder keeps Cedar and the alder apart in portrait and landscape without steering aim', () => {
  for (const aspect of [960 / 540, 390 / 844]) {
    for (const [x, z, yaw, pitch] of [
      [3.54, -154.84, -0.096, -0.45],
      [2.32, -154.2, -0.083, -0.44],
      [2.55, -154.8, 0, -0.24],
      [3.5, -153.5, -0.196, -0.3],
    ]) {
      const g = walkAt({ x, z, yaw, pitch, first: false })
      const c = new PerspectiveCamera(54, aspect, 0.065, 945)
      const rig = new Rig(c)
      rig.cut()
      assert.equal(rig.update(g, 1 / 60, 0, false, true), false)
      c.updateMatrixWorld(true)
      const trunk = new Vector3(x, g.actor.y + 1.35, z).project(c)
      const snag = new Vector3(axisX, 0.35, -throat).project(c)
      // Standing on the east bank and wading through the middle require
      // opposite shoulders to reveal the wood.
      const gap = (trunk.x - snag.x) * (x >= axisX + 0.88 ? 1 : -1)
      assert.ok(gap > (aspect < 1 ? 0.26 : 0.1), JSON.stringify({ aspect, trunk, snag, gap }))
      assert.ok(
        Math.abs(trunk.x) < 0.8 && Math.abs(snag.x) < 0.84 && Math.abs(snag.y) < 0.86,
        JSON.stringify({ aspect, trunk, snag }),
      )
      assert.equal(g.view.yaw, yaw)
      assert.equal(g.view.pitch, pitch)
      g.contacts.bodies.dispose()
    }
  }
})
