import { Orbit } from '../src/interface/orbit.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

function coast(rate, packets, speed) {
  const c = new Orbit()
  c.begin(0)
  for (let i = 1; i <= packets; i++) {
    c.move(speed * 0.15 / packets, 0, 150 * i / packets)
    c.step(0.15 / packets)
  }
  c.release(150)
  let total = 0, previous = 3.6
  for (let i = 0; i < rate; i++) {
    c.step(1 / rate)
    assert(c.yaw >= 0 && c.yaw * rate <= previous + 1e-9)
    previous = c.yaw * rate
    total += c.yaw
  }
  assert.equal(c.yaw, 0)
  return total
}

test('camera momentum follows event time, independent of packet rate and display cadence', () => {
  for (const speed of [0.1, 2.8, 5, 80]) {
    const expected = coast(60, 10, speed)
    assert(expected < 0.35)
    assert(speed <= 1 ? expected === 0 : expected > 0)
    for (const rate of [24, 30, 60, 90, 120, 144]) {
      for (const packets of [1, 3, 9, 41, 150])
        assert(Math.abs(coast(rate, packets, speed) - expected) < 1e-9)
    }
  }
})
