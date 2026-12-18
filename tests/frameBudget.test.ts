import test from 'node:test'
import assert from 'node:assert/strict'
import { FrameBudget } from '../src/engine/frameBudget'

const feed = (b: FrameBudget, n: number, ms: number, idle = false) => {
  let changes = 0
  for (let i = 0; i < n; i++) changes += Number(b.sample(ms, idle))
  return changes
}
test('unknown driver starts in light, stops a sustained stall in five rendered frames', () => {
  const b = new FrameBudget()
  assert.equal(b.tier, 'light')
  assert.equal(feed(b, 5, 231), 1)
  assert.equal(b.tier, 'software')
  assert.equal(b.pixels, 108000)
  assert.equal(feed(b, 60, 210), 0)
  b.resume()
  assert.equal(feed(b, 1800, 16, true), 2)
  assert.equal(b.tier, 'software')
  assert.equal(b.pixels, 249000)
})
test('camera hiccups, resumed frames and isolated spikes do not drop detail', () => {
  const b = new FrameBudget()
  for (let i = 0; i < 12; i++) {
    b.resume()
    assert.equal(feed(b, 2, 1000), 0)
    assert.equal(feed(b, 26, 16.7), 0)
    assert.equal(feed(b, 1, 81), 0)
  }
  assert.equal(b.pixels, 370000)
  assert.equal(feed(b, 72, 33.3), 2)
  assert.equal(b.pixels, 164000)
})
test('spare capacity increases resolution between actions and stops at the cap', () => {
  const b = new FrameBudget()
  assert.equal(feed(b, 480, 16.7), 0)
  assert.equal(feed(b, 500, 16.7, true), 2)
  assert.equal(b.pixels, 750000)
  assert.equal(b.ratio(390, 844, 1, 750000), 1)
  assert.equal(b.ratio(1920, 1080, 2, 750000), 1)
  const software = new FrameBudget(true)
  assert.equal(feed(software, 500, 16.7, true), 1)
  assert.equal(software.tier, 'software')
  assert.equal(software.ratio(320, 320, 1, 750000), 1)
  assert.equal(software.ratio(390, 844, 3, 750000), Math.sqrt(249000 / 750000))
})

test('sustained over-budget windows trim only the render surface, with a quiet recovery', () => {
  const b = new FrameBudget()
  feed(b, 5, 180)
  assert.equal(b.pixels, 108000)
  assert.equal(feed(b, 74, 50), 1)
  assert.equal(b.pixels, 81600)
  assert.equal(b.tier, 'software')
  assert.equal(Math.round(960 * b.ratio(960, 540, 1, 750000)), 381)
  assert.equal(Math.round(540 * b.ratio(960, 540, 1, 750000)), 214)
  assert.equal(feed(b, 480, 16.67), 0)
  b.resume()
  assert.equal(feed(b, 180, 16.67, true), 0)
  assert.equal(feed(b, 32, 16.67, true), 1)
  assert.equal(b.pixels, 108000)
})
test('fast and interrupted stretches at the lowest standard level retain its detail', () => {
  const b = new FrameBudget()
  feed(b, 5, 180)
  for (let i = 0; i < 6; i++) {
    b.resume()
    assert.equal(feed(b, 50, 51), 0)
    assert.equal(feed(b, 24, 33.4), 0)
  }
  assert.equal(b.pixels, 108000)
})
