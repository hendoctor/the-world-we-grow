import test from 'node:test'
import assert from 'node:assert/strict'
import { Adventure } from '../src/game/adventure'
import { Basin, grove, sites } from '../src/world/landmarks'
import { rest } from '../src/game/contracts'
import { channels } from '../src/game/route'
import { isSnapshot } from '../src/game/storage'
import { spawn } from '../src/game/motion'
import type { XZ } from '../src/game/math'

function permutations<T>(items: T[]): T[][] {
  if (items.length === 0) return [[]]
  return items.flatMap((first, i) =>
    permutations(items.filter((_, j) => i !== j)).map((other) => [first, ...other]),
  )
}

test('both stream orders and all 24 seed and channel orders survive a restore after every action', () => {
  const land = new Basin()
  let count = 0
  for (const repairs of permutations([sites.brace, sites.peel])) {
    let repaired: ReturnType<Adventure['snapshot']> | undefined
    for (const sequence of permutations([-1, 0, 1, 2])) {
      let game = new Adventure(land)
      game.start()
      const interact = (point: XZ, tap = true) => {
        if (point === sites.peel && tap) {
          // Rise on the right bank, angle toward the washed end and pull.
          game.actor = spawn({ x: 3.54, z: -154.84 }, -0.096)
          game.view = { yaw: -0.096, pitch: -0.45, first: false }
          for (let t = 0; t < 725; t++)
            game.tick({
              route: 'solo',
              actor: 'cedar',
              intent: {
                ...rest(),
                yaw: -0.096,
                brace: t >= 23 && t < 235,
                reach: t >= 47 && t < 235,
                cancelReach: t === 235,
              },
            })
          assert(game.story.peel)
          assert.notEqual(game.contacts.bodies.reach?.passage, undefined)
        } else {
          game.actor = spawn(point)
          game.tick({ route: 'solo', actor: 'cedar', intent: { ...rest(), tap } })
        }
        const snap = JSON.parse(JSON.stringify(game.snapshot()))
        assert.ok(isSnapshot(snap, land))
        game = new Adventure(land, snap)
        assert.deepEqual(game.snapshot(), snap)
      }
      // Reuse only the verified snapshot for this order. Each of the
      // 24 permutations still resumes and validates every subsequent step.
      if (!repaired) {
        repairs.forEach((p) => interact(p))
        repaired = game.snapshot()
      } else game = new Adventure(land, structuredClone(repaired))
      for (const i of sequence) {
        if (i === -1) interact(sites.take)
        else {
          interact(channels[i].pos)
          assert.equal(game.links.drawing, i)
          interact(sites.sow)
          assert.equal(game.links.drawing, i)
          assert(!game.done)
          // Stand beside the tree so the saved position clears the trunk collider.
          interact({ ...grove[i], x: grove[i].x + 1.5 })
          assert(game.mask & (1 << i))
          assert.equal(game.links.drawing, -1)
        }
      }
      assert.equal(game.mask, 7)
      assert.equal(game.story.seed, 'held')
      interact(sites.sow)
      assert(game.done)
      assert.equal(game.story.weather, 'still')
      assert.equal(game.aim, undefined)
      const cycle = [sites.take, sites.peel, sites.brace, sites.sow]
      const stages = ['gather', 'shower', 'drain', 'still']
      cycle.forEach((point, i) => {
        interact(point, false)
        assert.equal(game.story.weather, stages[i])
        interact(point, false)
        assert.equal(game.story.weather, stages[i])
        assert.equal(game.story.seed, 'planted')
        assert(game.done)
      })
      count++
    }
  }
  assert.equal(count, 48)
})
