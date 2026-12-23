import assert from 'node:assert/strict'
import test from 'node:test'
import { Soundscape } from '../src/engine/sound.ts'

for (const nativeHold of [true, false]) {
  test('pause reaches exact silence and a quick resume cancels it ' + (nativeHold ? 'with native hold' : 'on older Web Audio'), () => {
    const schedule = []
    const sound = new Soundscape()
    const gain = {
      value: 0.53,
      setTargetAtTime(value, time, tau) { schedule.push(['ease', value, time, tau]) },
      setValueAtTime(value, time) { schedule.push(['set', value, time]) },
      linearRampToValueAtTime(value, time) { schedule.push(['ramp', value, time]) },
      cancelScheduledValues(time) {
        for (let i = schedule.length - 1; i >= 0; i--) if (schedule[i][2] >= time) schedule.splice(i, 1)
      },
    }
    if (nativeHold) gain.cancelAndHoldAtTime = time => {
      gain.cancelScheduledValues(time)
      gain.setValueAtTime(gain.value, time)
    }
    sound.output = { gain }
    sound.context = { currentTime: 4, state: 'suspended' }
    sound.playing = true
    sound.volume(.84)
    assert.deepEqual(schedule.at(-1), ['ease', .84, 4, .044])
    sound.context.currentTime = 4.1
    sound.pause()
    const end = schedule.at(-1)
    assert.equal(end[0], 'ramp')
    assert.equal(end[1], 0)
    assert(end[2] > 4.1 && end[2] <= 4.16, 'release is short and free of a gain discontinuity')
    sound.playing = true
    sound.context.currentTime = 4.11
    sound.volume(.84)
    assert(!schedule.some(([k, v, t]) => t > 4.11 && v === 0))
    assert.deepEqual(schedule.at(-1), ['ease', .84, 4.11, .044])
    clearTimeout(sound.suspendTimer)
  })
}
