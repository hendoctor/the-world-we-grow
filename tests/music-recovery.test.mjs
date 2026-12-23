import assert from 'node:assert/strict'
import test from 'node:test'
import { Music } from '../src/engine/music.ts'
import { musicCues } from '../src/engine/musicRelease.ts'

const [forest, discovery, challenge, restoration] = musicCues.map(cue => cue.id)

function player(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const param = {
    cancelScheduledValues() {}, setTargetAtTime() {}, setValueAtTime() {},
    linearRampToValueAtTime() {}, setValueCurveAtTime() {},
  }
  const node = { connect(target) { return target }, disconnect() {}, gain: param, frequency: {} }
  const starts = [], attempts = []
  const ctx = {
    currentTime: 12,
    createBiquadFilter: () => node,
    createGain: () => node,
    createBufferSource: () => ({
      ...node, start() { starts.push(this.buffer.id) }, stop() {},
    }),
    async decodeAudioData(file) {
      if (file.broken) throw Error('Offline')
      return { numberOfChannels: 2, sampleRate: 4, length: 290,
        getChannelData: () => new Float32Array(290).fill(file.index) }
    },
    createBuffer: () => ({ copyToChannel(data) { this.id = musicCues[data[0]].id } }),
  }
  const score = new Music(ctx, node, musicCues)
  const control = {
    score, starts, attempts, broken: true,
    async advance(ms) { t.mock.timers.tick(ms); await new Promise(setImmediate) },
  }
  t.mock.method(globalThis, 'fetch', async url => {
    attempts.push(url)
    const index = musicCues.findIndex(cue => cue.sources.some(file => file.url === url))
    return { ok: !control.broken || url.endsWith('.m4a'), arrayBuffer: async () => ({ index, broken: control.broken }) }
  })
  t.after(() => score.dispose())
  return control
}

test('a failed first cue recovers without input, with one timer across repeated play calls', async t => {
  const p = player(t)
  await p.score.request(forest)
  await Promise.all([p.score.play(), p.score.play(), p.score.play()])
  assert.equal(p.attempts.length, 2)
  p.broken = false
  await p.advance(9999)
  assert.deepEqual(p.starts, [])
  await p.advance(1)
  assert.deepEqual(p.starts, [forest])
  await p.advance(90000)
  assert.equal(p.attempts.length, 3)
})

test('an unavailable score backs off for three retries and wakes on the next chapter cue', async t => {
  const p = player(t)
  await p.score.request(forest)
  await p.score.play()
  for (const [delay, attempts] of [[10000, 4], [20000, 6], [40000, 8]]) {
    await p.advance(delay - 1)
    assert.equal(p.attempts.length, attempts - 2)
    await p.advance(1)
    assert.equal(p.attempts.length, attempts)
  }
  p.broken = false
  await p.advance(900000)
  assert.equal(p.attempts.length, 8)
  await p.score.request(discovery)
  await p.advance(0)
  assert.deepEqual(p.starts, [discovery])
})

test('a failed transition keeps the outgoing loop and resumes at the latest requested cue', async t => {
  const p = player(t)
  p.broken = false
  await p.score.request(forest)
  await p.score.play()
  p.broken = true
  await p.score.request(challenge)
  assert.deepEqual(p.starts, [forest])
  await p.advance(10000)
  assert.equal(p.attempts.length, 5)
  p.broken = false
  await p.advance(20000)
  assert.deepEqual(p.starts, [forest, challenge])
  await p.advance(90000)
  assert.equal(p.attempts.length, 6)
})

test('a paused replacement is remembered even when the director sends no further cues', async t => {
  const p = player(t)
  p.broken = false
  await p.score.request(forest)
  await p.score.play()
  p.broken = true
  await p.score.request(challenge)
  p.score.pause()
  p.broken = false
  await p.advance(30000)
  assert.deepEqual(p.starts, [forest])
  assert.equal(p.attempts.length, 3)
  await p.score.play()
  await p.advance(0)
  assert.deepEqual(p.starts, [forest, challenge])
})

test('a new scene replaces a pending retry immediately and starts only one loop', async t => {
  const p = player(t)
  await p.score.request(forest)
  await p.score.play()
  p.broken = false
  await p.score.request(discovery)
  assert.deepEqual(p.starts, [discovery])
  await p.advance(10000)
  assert.equal(p.attempts.length, 3)
})

test('returning to the current cue invalidates an unfinished transition', async t => {
  const p = player(t)
  p.broken = false
  await p.score.request(forest)
  await p.score.play()
  const transition = p.score.request(discovery)
  await p.score.request(forest)
  await transition
  assert.deepEqual(p.starts, [forest])
})

for (const action of ['pause', 'disable', 'quiet', 'dispose']) {
  test(action + ' stops pending retries and leaves a new scene free to start', async t => {
    const p = player(t)
    await p.score.request(forest)
    await p.score.play()
    if (action === 'disable') p.score.setEnabled(false)
    else p.score[action]()
    p.broken = false
    await p.advance(10000)
    assert.equal(p.attempts.length, 2)
    assert.deepEqual(p.starts, [])
    if (action === 'dispose') return
    await p.score.request(restoration)
    if (action === 'disable') p.score.setEnabled(true)
    else await p.score.play()
    await p.advance(0)
    assert.deepEqual(p.starts, [restoration])
  })
}
