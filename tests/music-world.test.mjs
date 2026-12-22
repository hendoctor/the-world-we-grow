import test from 'node:test'
import assert from 'node:assert/strict'
import { Soundscape } from '../src/engine/sound.ts'
import { MusicDirector } from '../src/engine/musicDirector.ts'
import { musicCues } from '../src/engine/musicRelease.ts'
import { Adventure } from '../src/game/adventure.ts'
import { location } from '../src/game/route.ts'
import { cases, checkpoint, land } from './holds.mjs'
import { tick } from './bridge-scenes.mjs'

const regions = ['field','fir','ford','fence','ladder','arch','fern','step','ash','bank','archroot']
const id = context => musicCues.find(c => c.context === context).id

for (const hero of ['cedar','redwood'])
  test(hero + ' receives the forest score through the actual Soundscape in every playable region', () => {
    const visited = new Set()
    for (const site of regions) {
      const g = new Adventure(land, checkpoint(cases.get(site)).state, hero)
      const sound = new Soundscape(), requested = []
      // Observe selection without creating an audio device in the node runner.
      sound.score = { request: cue => { requested.push(cue); return Promise.resolve() }, setGameplay() {} }
      sound.context = { currentTime: 0, state: 'suspended' }
      sound.attachGame(g)
      sound.setScene('game')
      assert.deepEqual(requested, [id('exploration')], site)
      visited.add(location(g.actor))
      tick(g, { move: { x: Math.sin(g.view.yaw), z: -Math.cos(g.view.yaw) } }, 24)
      sound.context.currentTime = .4
      sound.selectScore()
      assert.equal(requested.length, 1, 'A short walk restarted the score at ' + site)
      assert.equal(g.actor.id, hero)
      g.contacts.bodies.dispose()
    }
    assert.equal(visited.size, 11)
  })

test('discovery and sustained challenges select all four forest cues throughout the map', () => {
  const director = new MusicDirector(), heard = new Set()
  let now = 0
  const situation = { phase:'listen', location:'Rain meadow', obstacle:false, waterCleared:false, seedProgress:0, discoveryBits:0 }
  heard.add(director.update(situation, now))
  for (const site of regions.slice(1)) {
    const place = cases.get(site).region
    now += 24
    director.update({ ...situation, location:place }, now)
    heard.add(director.update({ ...situation, location:place }, now + 2))
    heard.add(director.update({ ...situation, location:place }, now + 22))
    director.update({ ...situation, location:place, obstacle:true }, now + 42)
    heard.add(director.update({ ...situation, location:place, obstacle:true }, now + 44))
    heard.add(director.update({ ...situation, location:place }, now + 64))
    situation.location = place
    now += 64
  }
  heard.add(director.update({ ...situation, phase:'carry', waterCleared:true }, now + 24))
  assert.deepEqual([...heard].sort(), ['challenge','discovery','exploration','restoration'])
  assert(musicCues.every(c => c.loopSeconds === 72 && c.barSeconds === 2 && c.fadeSeconds === 8))
})
