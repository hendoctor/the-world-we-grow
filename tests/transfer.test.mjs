// Recatch a fork above a blocked mantle. Only the initial feet and view are
// supplied. Every climb, release, second cast and landing is simulated.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Adventure } from '../src/game/adventure.ts'
import { rest } from '../src/game/contracts.ts'
import { isSnapshot } from '../src/game/storage.ts'
import { forward } from '../src/game/collision.ts'
import { land, checkpoint, transfer } from './holds.mjs'

function step(g, input = {}) {
  g.tick({ actor: 'cedar', route: 'solo', intent: { ...rest(), yaw: g.view.yaw, ...input } })
}
const hold = { reach: true }
function ready(first, sameFrame = false) {
  const g = new Adventure(land, checkpoint({ ...transfer, first }).state)
  for (let i = 0; i < 138 && g.traverse.mode !== 'hang'; i++) step(g, hold)
  assert.equal(g.traverse.mode, 'hang')
  for (let i = 0; i < 352 && g.traverse.mode !== 'blocked'; i++)
    step(g, { reach: true, move: forward(g.view.yaw) })
  assert.equal(g.traverse.mode, 'blocked')
  for (let i = 0; i < 24; i++) {
    g.view.yaw += (transfer.turn - transfer.yaw) / 24
    g.view.pitch += (transfer.up - transfer.pitch) / 24
    step(g, hold)
  }
  assert.equal(g.branch.target.id, transfer.id)
  assert.equal(g.traverse.mode, 'hang')
  if (sameFrame) return g
  step(g, { reachRelease: 'hold' })
  assert(!g.branch.target && !g.actor.grounded)
  return g
}
test('a second reach can transfer bark to fork during and after retraction in both views', () => {
  let routes = 0
  for (const first of [false, true])
    for (const delay of [0, 1, 3, 5, 8, 10, 12, 13, 16, 20, 24]) {
      const g = ready(first, delay === 0)
      for (let n = 1; n < delay; n++) step(g)
      const shortcut = delay % 2 === 1
      step(g, {
        reachPressed: true,
        reach: true,
        reachRestart: delay === 0,
        ...(shortcut ? { reachRelease: 'tap' } : {}),
      })
      let hung = false,
        up = false
      for (let i = 0; i < 190; i++) {
        step(g, { reach: !shortcut, ...(hung ? { move: forward(g.view.yaw) } : {}) })
        if (g.branch.target) assert.equal(g.branch.target.id, transfer.crown)
        if (g.traverse.mode === 'hang') hung = true
        if (g.traverse.mode === 'mantle') up = true
        if (up && g.actor.grounded) break
      }
      assert(
        hung && up && g.actor.grounded,
        'failed transfer after ' + delay + ' ticks in ' + (first ? 'first' : 'third'),
      )
      const saved = g.snapshot()
      assert(saved.perch && isSnapshot(saved, land))
      assert.deepEqual(new Adventure(land, saved).snapshot(), saved)
      routes++
    }
  console.log('Midair transfer cases', routes)
})
test('a pending aerial reach cannot survive pause, cancel, jump, held release or an invalid aim', () => {
  for (const stop of ['pause', 'cancel', 'jump', 'held', 'turn']) {
    const g = ready(false)
    step(g, { reach: true, reachPressed: true })
    if (stop === 'pause') g.releaseControls()
    if (stop === 'cancel') step(g, { cancelReach: true })
    if (stop === 'jump') step(g, { jump: true })
    if (stop === 'held') step(g, { reachRelease: 'hold' })
    if (stop === 'turn') g.view.yaw += Math.PI
    for (let i = 0; i < 160; i++) {
      step(g)
      if (stop === 'turn') assert.notEqual(g.branch.target?.id, transfer.crown)
      else assert(!g.branch.target)
      if (i > 65 && g.actor.grounded) break
    }
    g.releaseControls()
    for (let i = 0; i < 144 && !g.actor.grounded; i++) step(g)
    assert(g.actor.grounded && !g.branch.target && isSnapshot(g.snapshot(), land))
  }
})
