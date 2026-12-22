import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Adventure } from '../src/game/adventure.ts'
import { heroes } from '../src/game/contracts.ts'
import { ContactTrail } from '../src/game/response.ts'
import { colors, variations, renderTake, sampleRate } from '../src/engine/palette.ts'
import { FoleyDirector, terrain } from '../src/engine/foley.ts'
import { record, tick } from './bridge-scenes.mjs'
import { land } from './holds.mjs'

function check(hero, kind, take) {
  const data = renderTake(hero, kind, take)
  const peak = data.reduce((x, y) => Math.max(x, Math.abs(y)), 0)
  assert(peak > 0.8 && peak < 0.82, hero + ' ' + kind + ' ' + take + ' peak ' + peak)
  assert.equal(Math.abs(data[0]) + Math.abs(data.at(-1)), 0)
  const rms = Math.sqrt(data.reduce((x, y) => x + y * y, 0) / data.length)
  assert(rms > 0.019 && rms < 0.4, kind + ' rms ' + rms)
  assert(data.length > sampleRate * 0.067 && data.length < sampleRate * 0.74)
  return { length: data.length, id: createHash('sha256').update(data).digest('hex'), rms }
}
test('every take has its own bounded PCM waveform and the jumps have distinct phrase lengths', () => {
  assert(variations >= 4)
  const seen = new Set()
  for (const hero of heroes) {
    const list = {}
    for (const kind of colors) {
      const lengths = new Set()
      for (let k = 0; k < variations; k++) {
        const { id, length } = check(hero, kind, k)
        assert(!seen.has(id), hero + ' ' + kind + ' ' + k + ' duplicates an existing take')
        seen.add(id)
        lengths.add(length)
      }
      if (kind === 'jump' || kind === 'flip') assert(lengths.size >= 4)
      list[kind] = variations
    }
    console.log(hero, 'variation counts', JSON.stringify(list))
  }
  assert.equal(seen.size, heroes.length * colors.length * variations)
})
const sample = (surface, sprint = false) => ({
  side: 1,
  x: 0,
  y: 0,
  z: 0,
  speed: sprint ? 6 : 2.7,
  depth: 0.22,
  impact: 6.1,
  surface,
  sprint,
})
for (const hero of heroes) {
  test(
    hero + ' routes terrain, shorelines and exertions with no adjacent repeats or stacked jump voices',
    () => {
      const d = new FoleyDirector()
      let time = 0
      for (const [key, a, b] of [
        ['earth', 'dirt', 'dirtLand'],
        ['moss', 'grass', 'grassLand'],
        ['stone', 'rock', 'rockLand'],
        ['boards', 'wood', 'woodLand'],
        ['timber', 'wood', 'woodLand'],
        ['water', 'wade', undefined],
      ]) {
        const foot = sample(key)
        assert.equal(terrain(foot, false), a)
        assert.equal(terrain(foot, true), b)
        for (const kind of ['step', 'land']) {
          let last
          for (let n = 0; n < 22; n++) {
            const note = d.cue(hero, { kind, foot }, (time += 0.4))
            assert.equal(note?.color, kind === 'step' ? a : b)
            if (!note) continue
            assert.notEqual(note.take, last)
            assert(note.gain > 0 && note.gain <= 0.21 && Math.abs(note.pan) <= 0.78)
            assert(note.rate >= 0.975 && note.rate <= 1.025)
            last = note.take
          }
        }
      }
      assert.equal(d.cue(hero, { kind: 'step', foot: sample('water', true) }, (time += 0.5))?.color, 'dash')
      assert.equal(d.cue(hero, { kind: 'step', foot: sample('water', true) }, (time += 0.04)), undefined)
      for (const kind of ['water-in', 'water-out']) {
        assert.equal(
          d.cue(hero, { kind, foot: sample('water') }, (time += 0.5))?.color,
          kind === 'water-in' ? 'enter' : 'exit',
        )
        assert.equal(d.cue(hero, { kind, foot: sample('water') }, (time += 0.03)), undefined)
      }
      for (const [kind, voice] of Object.entries({
        jump: 'jump',
        flip: 'flip',
        take: 'wonder',
        grip: 'effort',
        climb: 'climb',
        lift: 'effort',
        throw: 'cheer',
        peel: 'cheer',
        sow: 'cheer',
      })) {
        let last
        const heard = new Set()
        for (let i = 0; i < 32; i++) {
          const note = d.cue(hero, { kind }, (time += 1))
          assert.equal(note?.color, voice)
          assert.notEqual(note.take, last)
          heard.add(note.take)
          last = note.take
          assert.equal(d.cue(hero, { kind }, (time += 0.015)), undefined)
        }
        assert.equal(heard.size, variations)
      }
      assert.equal(d.cue(hero, { kind: 'jump' }, (time += 1)).color, 'jump')
      assert.equal(d.cue(hero, { kind: 'flip' }, (time += 0.13)).color, 'flip')
      assert.equal(d.cue(hero, { kind: 'grip' }, (time += 0.02)), undefined)
      assert.equal(d.cue(hero, { kind: 'flip' }, (time += 0.01)), undefined)
    },
  )
  test(hero + ' sole events follow half-stride crossings and keep the material sampled at contact', () => {
    const g = new Adventure(land, undefined, hero)
    g.start()
    const feet = []
    for (let i = 0; i < 104; i++) {
      const at = Math.floor(g.actor.gait * 2)
      tick(g, { move: { x: 0, z: -1 }, sprint: i > 44 })
      const events = g.drain().filter((e) => e.kind === 'step')
      const next = Math.floor(g.actor.gait * 2)
      assert.equal(events.length, next - at)
      if (events.length) {
        const f = events[0].foot
        assert.equal(f.side, next % 2 ? 1 : -1)
        assert.equal(f.surface, g.contacts.substrate(f, g.water && f.y <= 0.03, f.y))
        assert(Math.hypot(f.x - g.actor.x, f.z - g.actor.z) > 0.15)
        feet.push(f)
      }
    }
    tick(g, {}, 60)
    g.drain()
    tick(g, {}, 120)
    assert(!g.drain().some((e) => e.kind === 'step'))
    assert(feet.length >= 5 && feet.some((e) => e.sprint) && feet.some((e) => !e.sprint))
    assert(feet.every((f, i) => !i || feet[i - 1].side !== f.side))
    g.contacts.bodies.dispose()
  })
  test(
    hero + ' makes one measured wet launch and one wet landing, even after multiple solver ticks in a frame',
    () => {
      const g = new Adventure(land, record('creek').state, hero)
      const d = new FoleyDirector(),
        trail = g.contacts.bodies.trail
      const heard = []
      for (let i = 0; i < 134; i++) {
        tick(g, { move: { x: 0, z: i < 27 ? -1 : 0 }, sprint: i >= 13 && i < 27, jump: i === 29 || i === 44 })
        if (i % 6 !== 5) continue
        const time = i / 60
        for (const e of g.drain()) {
          const note = d.cue(hero, e, time)
          if (note) heard.push(note.color)
        }
        const play = () => d.contacts(hero, trail, g.actor.x, g.actor.z, g.view.yaw, time).map((e) => e.color)
        heard.push(...play())
        assert.deepEqual(play(), [])
      }
      console.log('wet sequence', hero, heard.join(' '))
      for (const k of ['launch', 'jump', 'flip', 'waterLand'])
        assert.equal(heard.filter((e) => e === k).length, 1, k)
      assert(!heard.includes('enter') && !heard.includes('exit'))
      assert(!heard.some((kind) => kind.endsWith('Land') && kind !== 'waterLand'))
      g.contacts.bodies.dispose()
    },
  )
  test(hero + ' emits one panned brush above the terrain and retires old wakes', () => {
    const d = new FoleyDirector(),
      trail = new ContactTrail()
    const p = { x: 2, y: 0.7, z: -6 },
      v = { x: 1, y: 0, z: -2 }
    trail.advance(1)
    const stem = trail.track(p, v, 106, false, false, true, false, false)
    stem.brush = { strength: 0.85, dx: -0.73, dz: 0.151 }
    const foot = d.cue(hero, { kind: 'step', foot: sample('moss') }, 1)
    const notes = d.contacts(hero, trail, 2, -6, 0, 1)
    assert.deepEqual([foot.color, ...notes.map((n) => n.color)], ['grass', 'leaves'])
    assert(notes[0].pan < 0)
    assert.equal(d.contacts(hero, trail, 2, -6, 0, 1.4).length, 0)
    trail.advance(1.15)
    trail.track(p, { ...v, y: -6 }, 108, false, true, false, false, false)
    trail.advance(1.17)
    trail.track(p, { ...v, y: -6.7 }, 108, false, true, true, false, true)
    assert.deepEqual(
      d.contacts(hero, trail, 2, -6, 0, 1.18).map((n) => n.color),
      ['waterLand'],
    )
    trail.advance(1.2)
    trail.track(p, { ...v, y: 5 }, 108, false, true, false, true, false)
    trail.advance(1.53)
    assert.deepEqual(d.contacts(hero, trail, 2, -6, 0, 1.53), [])
  })
}

test('mute consumes contacts and resuming never plays a queued impact', () => {
  const director = new FoleyDirector(),
    trail = new ContactTrail()
  const p = { x: 0, y: 0, z: 0 },
    velocity = { x: 0.75, y: -5, z: 0 }
  trail.advance(0.54)
  trail.track(p, velocity, 90, false, true, true, false, true)
  director.silence(trail)
  assert.deepEqual(director.contacts('cedar', trail, 0, 0, 0, 0.56), [])
  trail.advance(0.58)
  trail.track(p, { ...velocity, y: 6 }, 90, false, true, false, true, false)
  assert.deepEqual(
    director.contacts('cedar', trail, 0, 0, 0, 0.58).map((q) => q.color),
    ['launch'],
  )
  assert.deepEqual(director.contacts('cedar', trail, 0, 0, 0, 0.68), [])
})
