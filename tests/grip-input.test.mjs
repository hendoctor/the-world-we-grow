// The event map and pointer IDs are the only DOM pieces needed by Input.
// Drive the ordinary fixed-step command path, including cancellation between ticks.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Input } from '../src/interface/input.ts'
import { rest } from '../src/game/contracts.ts'
import { Adventure } from '../src/game/adventure.ts'
import { record, tick, timber } from './bridge-scenes.mjs'
import { land } from './holds.mjs'
import { reach } from '../src/game/contacts.ts'

class Control extends EventTarget {
  style = {}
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

function setup(t, live, pick) {
  const controls = new Map()
  const control = (id) => {
    if (!controls.has(id)) controls.set(id, new Control())
    return controls.get(id)
  }
  globalThis.window = new EventTarget()
  globalThis.document = { getElementById: control, querySelectorAll: () => [] }
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
  })
  const game = live ?? { view: { yaw: 0, pitch: 0, first: false }, branch: {} }
  const canvas = control('scene')
  const noop = () => {}
  let zoom = 0
  const input = new Input(
    canvas,
    () => 'game',
    () => false,
    noop,
    (k) => (zoom += k),
    () => live?.releaseControls(),
    () => 1,
    pick ??
      ((x, y) => {
        if (x < 200) return
        let start = true
        return {
          sample(px, py) {
            const press = { id: 'piece', u: 0.5, start, offset: { x: px - x, y: y - py, z: 0 } }
            start = false
            return press
          },
        }
      }),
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
    input,
    game,
    canvas,
    zoom: () => zoom,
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

function mouse(canvas, type, x, y, at) {
  const e = Object.assign(new Event(type, { cancelable: true }), {
    pointerType: 'mouse',
    pointerId: 7,
    clientX: x,
    clientY: y,
    button: 0,
    buttons: type === 'pointerup' ? 0 : 1,
  })
  Object.defineProperty(e, 'timeStamp', { value: at })
  canvas.dispatchEvent(e)
}

test('empty space owns its drag across wood, then a click brakes immediately', (t) => {
  const { canvas, sample } = setup(t)
  mouse(canvas, 'pointerdown', 100, 50, 0)
  mouse(canvas, 'pointermove', 100.25, 50, 20)
  assert(Math.abs(sample().yaw - 0.25 * 0.0043) < 1e-9)
  mouse(canvas, 'pointermove', 350, 50, 60)
  const here = sample()
  assert(!here.grip)
  mouse(canvas, 'pointerup', 350, 50, 62)
  const coast = sample().yaw
  assert(coast > here.yaw && coast - here.yaw <= 0.06)
  mouse(canvas, 'pointerdown', 15, 50, 72)
  mouse(canvas, 'pointerup', 15, 50, 80)
  for (let i = 0; i < 40; i++) assert(Math.abs(sample().yaw - coast) < 1e-9)
})

test('a grip never spins the camera, and re-engaging on a target brakes momentum', (t) => {
  const { canvas, sample } = setup(t)
  mouse(canvas, 'pointerdown', 0, 50, 0)
  mouse(canvas, 'pointermove', 120, 50, 50)
  mouse(canvas, 'pointerup', 120, 50, 51)
  const angle = sample().yaw
  mouse(canvas, 'pointerdown', 270, 50, 70)
  mouse(canvas, 'pointermove', 20, 5, 100)
  assert(sample().grip)
  mouse(canvas, 'pointerup', 20, 5, 101)
  for (let i = 0; i < 50; i++) assert(Math.abs(sample().yaw - angle) < 1e-9)
})

test('fine moves, steady view, interrupted drags and touch never coast', (t) => {
  const { canvas, input, sample, game, point } = setup(t)
  let at = 0
  for (const kind of ['fine', 'pause', 'steady', 'lost', 'touch', 'steady']) {
    input.steady = kind === 'steady'
    mouse(canvas, 'pointerdown', 0, 50, at)
    mouse(canvas, 'pointermove', kind === 'fine' ? 2 : 120, kind === 'fine' ? 50 : -600, at + 50)
    if (kind === 'lost' || kind === 'touch') {
      mouse(canvas, 'lostpointercapture', 120, 50, at + 51)
      if (kind === 'touch') {
        point(canvas, 'pointerdown', 8, 0, 0)
        point(canvas, 'pointermove', 8, 100, 0)
        point(canvas, 'pointerup', 8, 100, 0)
      }
    } else mouse(canvas, 'pointerup', 120, -600, at + (kind === 'pause' ? 140 : 51))
    const angle = sample().yaw
    for (let i = 0; i < 40; i++) assert(Math.abs(sample().yaw - angle) < 1e-9, kind)
    assert(game.view.pitch <= 1.05)
    at += 250
  }
})

test('wheel ownership follows a live movable target and never survives release or cancellation', (t) => {
  const { canvas, game, post, sample, zoom } = setup(t)
  sample()
  const wheel = (deltaY, deltaMode = 0) => post(canvas, 'wheel', { deltaY, deltaMode })
  wheel(100)
  assert(Math.abs(zoom() - 0.072) < 1e-9)
  game.branch = { caught: true, target: { anchor: { h: { mass: 10 } } } }
  wheel(-1, 1)
  assert.equal(sample().reel, -32 * 0.0048)
  assert.equal(sample().reel, undefined)
  wheel(0.5)
  assert.equal(sample().reel, 0.0024)
  wheel(1000, 2)
  assert.equal(sample().reel, 1.6)
  wheel(-150)
  post(window, 'blur')
  game.branch = {}
  assert(!sample().reel)
  wheel(-100)
  assert.equal(zoom(), 0)
})

test('four open-ground taps make two edges, one pair never spends both jumps', (t) => {
  const { canvas, stick, point, post, sample } = setup(t)
  let n = 0
  const tap = (x = 30) => {
    point(canvas, 'pointerdown', ++n, x, 50)
    point(canvas, 'pointerup', n, x, 50)
    return sample()
  }
  point(stick, 'pointerdown', 20, 50, 23)
  for (const jump of [false, true, false, true]) {
    const out = tap()
    assert.equal(out.jump, jump)
    assert(out.move.z < 0 && !out.grip)
  }
  assert(!tap().jump)
  post(window, 'pointercancel')
  assert(!tap().jump)
  assert(!tap(220).jump)
  assert(!tap().jump)
  point(canvas, 'pointerdown', ++n, 30, 50)
  point(canvas, 'pointermove', n, 75, 50)
  point(canvas, 'pointerup', n, 30, 50)
  assert(!sample().jump && !tap().jump)
})

test('both a right-button hold and keyboard grab can reel, a fixed anchor still permits zoom', (t) => {
  const { canvas, point, game, post, sample, zoom } = setup(t)
  sample()
  for (const mouse of [true, false]) {
    if (mouse) point(canvas, 'pointerdown', 1, 90, 100, true, 2)
    else post(window, 'keydown', { code: 'KeyE' })
    assert(sample().reach)
    game.branch = { caught: true, target: { anchor: { h: { mass: 9 } } } }
    post(canvas, 'wheel', { deltaY: -2, deltaMode: 1 })
    assert(sample().reel < 0)
    assert.equal(zoom(), 0)
    if (mouse) point(canvas, 'pointerup', 1, 90, 100, true, 2)
    else post(window, 'keyup', { code: 'KeyE' })
    game.branch = {}
    assert(!sample().reach)
  }
  game.branch = { caught: true, target: { anchor: { h: { mass: 0 } } } }
  post(canvas, 'wheel', { deltaY: 5 })
  assert(zoom() > 0 && !sample().reel)
})

for (const hero of ['cedar', 'redwood'])
  for (const source of ['left', 'right', 'key']) {
    test(
      hero + ' reels the actual alder by ' + source + ' with pixel and notch input then gives zoom back',
      (t) => {
        const g = new Adventure(land, record('lodged').state, hero)
        const pick = () => {
          let first = true
          return {
            target: { id: timber },
            sample(x, y) {
              const start = first
              first = false
              return {
                id: timber,
                u: 0.91,
                start,
                offset: { x: (x - 250) * 0.006, z: (y - 120) * 0.006, y: 0 },
              }
            },
          }
        }
        const { canvas, post, sample, point, zoom } = setup(t, g, pick)
        const next = (count = 1) => {
          for (let i = 0; i < count; i++) tick(g, sample())
        }
        const wheel = (deltaY, deltaMode = 0) => post(canvas, 'wheel', { deltaY, deltaMode })
        next(5)
        const yaw = g.view.yaw
        const start =
          source === 'key'
            ? () => post(window, 'keydown', { code: 'KeyE' })
            : () => point(canvas, 'pointerdown', 40, 250, 120, true, source === 'right' ? 2 : 0)
        start()
        next(24)
        assert.equal(g.branch.target?.id, timber)
        assert(g.branch.caught)
        wheel(-0.5)
        next()
        const from = g.branch.distanceGoal
        assert(from > 1.04 && from < reach)
        wheel(-3, 1)
        next(12)
        const near = g.branch.distanceGoal
        assert(near < from - 0.35)
        wheel(120)
        next(20)
        assert(g.branch.distanceGoal > near + 0.48)
        assert.equal(zoom(), 0)
        assert(Math.abs(g.view.yaw - yaw) < 1e-6)
        for (let k = 0; k < 8; k++) {
          wheel(k < 4 ? -640 : 640)
          next(12)
          assert(g.branch.distanceGoal >= 1.04 && g.branch.distanceGoal <= reach - 0.39)
        }
        if (source === 'left') point(canvas, 'pointerup', 40, 250, 120, true)
        else if (source === 'right') post(canvas, 'lostpointercapture', { pointerId: 40 })
        else {
          post(window, 'keyup', { code: 'KeyE' })
          post(window, 'keydown', { code: 'KeyQ' })
        }
        next()
        assert(!g.branch.caught)
        assert.equal(g.branch.distanceGoal, undefined)
        wheel(100)
        assert(zoom() > 0.071)
        assert.equal(sample().reel, undefined)
        g.contacts.bodies.dispose()
      },
    )
  }

for (const hero of ['cedar', 'redwood'])
  test(
    hero + ' can click a real prop between frames and drag, release or cancel without a camera transfer',
    (t) => {
      const g = new Adventure(land, record('lodged').state, hero)
      const pick = () => {
        let start = true
        return {
          target: { id: timber },
          sample(x, y) {
            const result = {
              id: timber,
              u: 0.91,
              start,
              offset: { x: (x - 250) * 0.006, z: (y - 120) * 0.006, y: 0 },
            }
            start = false
            return result
          },
        }
      }
      const { canvas, post, sample, zoom } = setup(t, g, pick)
      const advance = (n = 1) => {
        for (let i = 0; i < n; i++) tick(g, sample())
      }
      const click = (time, duration = 30, dx = 0) => {
        mouse(canvas, 'pointerdown', 250, 120, time)
        if (dx) mouse(canvas, 'pointermove', 250 + dx, 120, time + duration * 0.5)
        mouse(canvas, 'pointerup', 250 + dx, 120, time + duration)
      }
      advance()
      const yaw = g.view.yaw
      click(0, 80)
      advance(20)
      assert(g.branch.caught && g.branch.direct)
      post(canvas, 'wheel', { deltaY: -20, deltaMode: 0 })
      advance()
      assert(g.branch.distanceGoal > 0 && !zoom())
      click(380)
      advance(30)
      assert(!g.branch.caught)
      click(1000, 255)
      advance(20)
      assert(!g.branch.caught)
      click(1500, 50, 68)
      advance(20)
      assert(!g.branch.caught)
      click(2000)
      advance(19)
      assert(g.branch.caught)
      mouse(canvas, 'pointerdown', 250, 120, 2400)
      mouse(canvas, 'pointermove', 291, 144, 2630)
      advance(2)
      assert(g.branch.direct?.moved)
      mouse(canvas, 'pointerup', 291, 144, 2860)
      advance(25)
      assert(!g.branch.caught && Math.abs(g.view.yaw - yaw) < 1e-6)
      click(3320)
      advance(18)
      assert(g.branch.caught)
      post(window, 'blur')
      advance(20)
      assert(!g.branch.caught)
      g.contacts.bodies.dispose()
    },
  )

for (const pointerType of ['touch', 'mouse'])
  test(
    pointerType + ' releases a flick once, even when the entire finish arrives between two frames',
    (t) => {
      const { canvas, game, sample } = setup(t)
      const emit = (type, x, y, at, trail = []) => {
        const e = Object.assign(new Event(type, { cancelable: true }), {
          pointerType,
          pointerId: 8,
          clientX: x,
          clientY: y,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          getCoalescedEvents: () => trail,
        })
        Object.defineProperty(e, 'timeStamp', { value: at })
        canvas.dispatchEvent(e)
      }
      let clock = 0
      const run = (kind, side, expected) => {
        clock += 2000
        game.branch = { caught: true, direct: { moved: true } }
        emit('pointerdown', 250, 220, clock)
        assert(sample().grip.start)
        emit('pointermove', 300, 120, clock + 220)
        assert(sample().grip)
        // Simulate a held piece, then a final 99 px swipe in 38 ms.
        // At low frame rates this can be delivered in one pointermove.
        const points = [
          [4, 0],
          [46, 16],
          [103, 38],
        ].map(([x, dt]) => ({
          clientX: 300 + x * side,
          clientY: 120 + (kind === 'diagonal' ? x : 0),
          timeStamp: clock + 650 + dt * (kind === 'slow' ? 6 : 1),
        }))
        const end = points.at(-1)
        if (kind === 'single') {
          for (const p of points) emit('pointermove', p.clientX, p.clientY, p.timeStamp)
        } else emit('pointermove', end.clientX, end.clientY, end.timeStamp, points)
        emit(
          kind === 'cancel' ? 'pointercancel' : 'pointerup',
          end.clientX,
          end.clientY,
          end.timeStamp + (kind === 'wait' ? 120 : 5),
        )
        const cmd = sample()
        assert.equal(cmd.toss, expected, kind)
        assert.equal(cmd.grip, undefined)
        assert.equal(cmd.yaw, 0)
        assert.equal(sample().toss, undefined)
        assert(!canvas.hasPointerCapture(8))
      }
      run('single', 1, 1)
      run('grouped', 1, 1)
      run('grouped', -1, -1)
      for (const k of ['wait', 'cancel', 'slow', 'diagonal']) run(k, 1, undefined)
    },
  )
