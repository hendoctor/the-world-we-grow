// The event map and pointer IDs are the only DOM pieces needed by Input.
// Drive the ordinary fixed-step command path, including cancellation between ticks.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Input } from '../src/interface/input.ts'
import { rest } from '../src/game/contracts.ts'

class Control extends EventTarget {
  style = {}
  dataset = {}
  classList = { add() {}, remove() {}, toggle() {} }
  captures = new Set()
  getAttribute() {
    return null
  }
  setAttribute() {}
  focus() {}
  querySelector() {
    return this
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 100, height: 100 }
  }
  setPointerCapture(id) {
    this.captures.add(id)
  }
  hasPointerCapture(id) {
    return this.captures.has(id)
  }
  releasePointerCapture(id) {
    this.captures.delete(id)
  }
}

function setup(t) {
  const controls = new Map()
  const control = (id) => {
    if (!controls.has(id)) controls.set(id, new Control())
    return controls.get(id)
  }
  globalThis.window = new EventTarget()
  globalThis.innerWidth = 390
  globalThis.innerHeight = 844
  globalThis.document = { getElementById: control, querySelectorAll: () => [] }
  t.after(() => {
    delete globalThis.innerWidth
    delete globalThis.innerHeight
    delete globalThis.window
    delete globalThis.document
  })
  const game = { view: { yaw: 0, pitch: 0, first: false }, branch: {} }
  const canvas = control('scene')
  const noop = () => {}
  const input = new Input(
    canvas,
    () => 'game',
    () => false,
    noop,
    noop,
    noop,
    () => 1,
    (x, y) => {
      if (x < 200) return
      let start = true
      return {
        target: { id: 'piece' },
        sample(px, py) {
          const press = { id: 'piece', u: 0.5, start, offset: { x: px - x, y: y - py, z: 0 } }
          start = false
          return press
        },
      }
    },
  )
  const post = (target, type, props = {}) =>
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), props))
  const point = (target, type, pointerId, clientX = 250, clientY = 120, mouse = false, button = 0) => {
    post(target, type, {
      pointerType: mouse ? 'mouse' : 'touch',
      pointerId,
      clientX,
      clientY,
      button,
      buttons: mouse ? 1 : 0,
    })
  }
  return {
    canvas,
    input,
    control,
    game,
    stick: control('stick'),
    sample: () => input.sample(game),
    post,
    point,
  }
}

test('a thumb can steer during a grip, and only the owner can move or release the piece', (t) => {
  const { canvas, stick, sample, point } = setup(t)
  point(stick, 'pointerdown', 1, 50, 22)
  point(canvas, 'pointerdown', 2)
  const held = sample()
  assert(held.grip.start && held.move.z < -0.4 && !held.sprint)
  point(canvas, 'pointerdown', 3, 90, 250)
  point(canvas, 'pointermove', 3, 420, 80)
  point(canvas, 'pointerup', 3)
  assert(canvas.hasPointerCapture(2))
  point(canvas, 'pointermove', 2, 320, 80)
  const moved = sample()
  assert(!moved.grip.start)
  assert.deepEqual(moved.grip.offset, { x: 70, y: 40, z: 0 })
  assert.equal(moved.yaw, 0)
  point(canvas, 'pointerup', 2)
  assert(!canvas.hasPointerCapture(2))
  const free = sample()
  assert(!free.grip && free.move.z < -0.4)
  point(stick, 'pointerup', 1)
  point(canvas, 'pointerdown', 4, 80, 240)
  point(canvas, 'pointermove', 4, 110, 240)
  assert(sample().yaw > 0)
})

test('interrupted captures drop the grip, motion and sprint without reusing a stale move', (t) => {
  const { canvas, stick, sample, point, post } = setup(t)
  for (const reason of ['blur', 'pagehide', 'resize', 'pointercancel', 'lostpointercapture', 'revoked']) {
    point(stick, 'pointerdown', 1, 50, -28)
    point(canvas, 'pointerdown', 2)
    assert(sample().grip)
    if (reason === 'revoked') canvas.releasePointerCapture(2)
    else if (reason === 'lostpointercapture') point(canvas, reason, 2)
    else post(window, reason, { pointerId: 2 })
    point(canvas, 'pointermove', 2, 600, 540)
    const off = sample()
    assert(!off.grip && !off.sprint && !canvas.hasPointerCapture(2), reason)
    assert.equal(off.yaw, 0)
    assert.deepEqual(off.move, rest().move)
  }
})

test('releasing the primary mouse button ends a drag even with the secondary button held', (t) => {
  const { canvas, sample, point, post } = setup(t)
  point(canvas, 'pointerdown', 1, 250, 120, true)
  assert(sample().grip)
  post(canvas, 'mousedown', { button: 2, buttons: 3 })
  post(window, 'mouseup', { button: 0, buttons: 2 })
  const free = sample()
  assert(!free.grip && !free.reach && !free.cancelReach && !canvas.hasPointerCapture(1))
  point(canvas, 'pointerdown', 1, 250, 120, true, 2)
  const secondary = sample()
  assert(secondary.reach && !secondary.grip)
  point(canvas, 'pointerup', 1, 250, 120, true, 2)
  assert(!sample().reach)
})

const neutral = () => ({
  ...rest(),
  reachPressed: false,
  reachRelease: undefined,
  hook: undefined,
  cancelReach: false,
})

test('the stick gets its first movement even when the browser targets the scene before capture', (t) => {
  const { canvas, stick, point, sample, input } = setup(t)
  input.gestureMode = true
  point(stick, 'pointerdown', 12, 50, 50)
  point(window, 'pointermove', 12, 50, -20)
  const walking = sample()
  assert(walking.move.z < -0.9 && walking.sprint)
  point(canvas, 'pointerdown', 15)
  point(canvas, 'pointerup', 15)
  point(canvas, 'pointerdown', 16)
  point(canvas, 'pointerup', 16)
  const jump = sample()
  assert(jump.jump && jump.move.z < -0.9 && !jump.grip)
  assert(!sample().jump)
  point(window, 'pointerup', 12)
  assert.deepEqual(sample(), neutral())
})

test('touch gestures cancel the entire chord on resize or lost capture, including pending taps', (t) => {
  const { canvas, stick, point, post, sample, input } = setup(t)
  input.gestureMode = true
  for (const event of [
    'pagehide',
    'blur',
    'resize',
    'orientationchange',
    'pointercancel',
    'lostpointercapture',
  ]) {
    point(stick, 'pointerdown', 1, 50, -20)
    point(canvas, 'pointerdown', 2)
    point(canvas, 'pointermove', 2, 296, 130)
    const held = sample()
    assert(held.grip && !held.sprint && held.move.z < -0.9)
    if (event === 'resize') globalThis.innerHeight -= 42
    if (event === 'lostpointercapture') point(canvas, event, 2)
    else post(window, event, { pointerId: 1 })
    point(canvas, 'pointerup', 2, 332, 133)
    assert(!input.gestures.active && !canvas.hasPointerCapture(2) && !stick.hasPointerCapture(1))
    assert.deepEqual(sample(), neutral())
    point(canvas, 'pointerdown', 2)
    point(canvas, 'pointerup', 2)
    assert(input.gestures.active)
    post(window, 'blur')
    assert(!input.gestures.active)
  }
})

test('touch leaves the navigation edges alone and does not turn a second finger into a camera', (t) => {
  const { canvas, point, sample, input } = setup(t)
  input.gestureMode = true
  for (const [x, y] of [
    [4, 270],
    [382, 50],
    [240, 6],
    [231, 831],
  ]) {
    point(canvas, 'pointerdown', 3, x, y)
    point(canvas, 'pointermove', 3, 101, 432)
    point(canvas, 'pointerup', 3)
    assert(!input.gestures.active)
    assert.deepEqual(sample(), neutral())
  }
  point(canvas, 'pointerdown', 20)
  point(canvas, 'pointerdown', 21, 85, 290)
  point(canvas, 'pointermove', 21, 340, 106)
  point(canvas, 'pointerup', 21, 340, 106)
  assert.equal(sample().yaw, 0)
  point(canvas, 'pointermove', 20, 290, 132)
  const held = sample()
  assert.deepEqual(held.grip.offset, { x: 40, y: -12, z: 0 })
  assert.equal(held.yaw, 0)
  assert(!sample().jump)
})

test('an in-game touch release activates its button once, leaving mouse and keyboard clicks intact', (t) => {
  const { input, control, post, point } = setup(t)
  input.gestureMode = true
  const button = control('menu')
  button.closest = () => button
  button.getBoundingClientRect = () => ({ left: 220, right: 295, top: 80, bottom: 144 })
  let count = 0
  input.bindAction(button, () => count++)
  point(button, 'pointerdown', 8)
  point(button, 'pointerup', 8)
  post(button, 'click', { detail: 1 })
  assert.equal(count, 1)
  post(button, 'click', { detail: 0 })
  assert.equal(count, 2)
  point(button, 'pointerdown', 9)
  point(button, 'pointerup', 9, 61, 41)
  point(button, 'pointerdown', 10)
  post(window, 'blur')
  point(button, 'pointerup', 10)
  assert.equal(count, 2)
  const m = control('audio')
  m.closest = () => m
  input.bindAction(m, () => count++)
  point(m, 'pointerdown', 1, 42, 42, true)
  point(m, 'pointerup', 1, 42, 42, true)
  post(m, 'click', { detail: 1 })
  assert.equal(count, 3)
})

test('a late resize after rotation preserves a fresh tap on the new screen', (t) => {
  const { canvas, point, input, post, sample } = setup(t)
  input.gestureMode = true
  point(canvas, 'pointerdown', 3)
  globalThis.innerHeight = 390
  globalThis.innerWidth = 844
  post(window, 'orientationchange')
  assert(!input.gestures.active)
  point(canvas, 'pointerdown', 4, 462, 202)
  point(canvas, 'pointerup', 4, 462, 202)
  post(window, 'resize')
  assert.equal(input.gestures.preview?.id, 'piece')
  point(canvas, 'pointerdown', 5, 462, 202)
  point(canvas, 'pointerup', 5, 462, 202)
  assert(sample().jump)
})
