import assert from 'node:assert/strict'
import test from 'node:test'
import { Gestures, touchRules } from '../src/interface/gestures.ts'
import { rest } from '../src/game/contracts.ts'

const empty = () => ({})
function rig() {
  const pad = new Gestures()
  const branch = {}
  const game = { branch, actor: { grip: 0 } }
  const down = (t, x = 100, y = 100, pick = empty, id = 1) => pad.down(id, x, y, t, pick)
  const move = (t, x = 100, y = 100, id = 1) => pad.move(id, x, y, t)
  const up = (t, x = 100, y = 100, id = 1) => pad.up(id, x, y, t)
  const select = () => {
    let start = true
    return {
      drag: {
        target: { id: 'stick' },
        sample(x, y) {
          const grip = { id: 'stick', u: 0.6, start, offset: { x: x - 100, y: 100 - y, z: 0 } }
          start = false
          return grip
        },
      },
    }
  }
  const sample = (t) => {
    const result = rest()
    pad.sample(game, result, t)
    if (result.grip?.start) Object.assign(branch, { target: { id: 'stick' }, direct: {}, caught: true })
    if (result.cancelReach) Object.assign(branch, { target: undefined, direct: undefined, caught: false })
    return result
  }
  const latch = () => {
    down(0, 100, 100, select)
    up(55)
    assert(sample(330).grip.start)
  }
  return { pad, branch, down, move, up, select, sample, latch }
}

test('tap previews a valid hold but commits only after the double-tap interval', () => {
  const t = rig()
  t.down(0, 100, 100, t.select)
  assert.equal(t.pad.preview.id, 'stick')
  t.up(65, 103, 106)
  assert(!t.sample(65 + touchRules.doubleMs).grip)
  assert(t.sample(66 + touchRules.doubleMs).grip.start)
  assert(!t.sample(999).grip.start)
  assert(t.pad.latched)
  t.pad.clear()
  t.down(1200)
  t.up(1250)
  assert.deepEqual(t.sample(1900), rest())
})

test('two nearby taps jump once, even across a target, a render stall or a change of finger', () => {
  for (const hit of [true, false])
    for (const frames of [true, false]) {
      const t = rig()
      t.down(10, 100, 100, hit ? t.select : empty)
      t.up(60)
      if (frames) assert.deepEqual(t.sample(251), rest())
      t.down(290, 120, 113, t.select, 44)
      if (frames) assert.deepEqual(t.sample(350), rest())
      t.up(392, 120, 113, 44)
      assert.deepEqual(t.sample(750), { ...rest(), jump: true })
      assert.deepEqual(t.sample(890), rest())
      assert(!t.pad.active)
    }
})

test('a second press held still over a target after an empty tap braces without a jump or grab', () => {
  const t = rig()
  t.down(0)
  t.up(50)
  t.down(120, 100, 100, t.select)
  assert(!t.sample(469).brace)
  assert.equal(t.move(470, 104, 106), undefined)
  assert.deepEqual(t.sample(471), { ...rest(), brace: true, touchBrace: true })
  t.up(600, 104, 106)
  assert.deepEqual(t.sample(610), rest())
})

test('tap then hold or drag immediately keeps the original grip, near or far', () => {
  for (const x of [105, 235]) {
    const t = rig()
    t.down(0, 100, 100, t.select)
    t.up(55)
    t.down(128, x)
    const wait = t.sample(130)
    assert.equal(!!wait.grip, x === 235)
    const rooted = t.sample(490)
    assert(rooted.brace && rooted.grip && !rooted.jump)
    t.move(530, x + 30, 118)
    t.up(700, x + 30, 118)
    assert.deepEqual(t.sample(720).grip.offset, { x: 30, y: -18, z: 0 })
    assert(t.pad.latched)

    const drag = rig()
    drag.down(0, 100, 100, drag.select)
    drag.up(46)
    drag.down(100, x)
    drag.move(148, x + 20, 84)
    drag.up(164, x + 20, 84)
    assert.deepEqual(drag.sample(173).grip.offset, { x: 20, y: 16, z: 0 })
  }
})

test('every stationary press resolves to either a tap or a hold', () => {
  for (const end of [218, 239, 310, touchRules.braceMs - 1, touchRules.braceMs, 912]) {
    const t = rig()
    t.down(0, 100, 100, t.select)
    t.up(end)
    const out = t.sample(1400)
    assert.equal(out.brace, end >= touchRules.braceMs)
    assert.equal(!!out.grip, !out.brace)
  }
})

test('a quick finishing swipe after bracing can release or throw, slow lifting keeps the grip', () => {
  for (const [x, y, ms, toss, drop] of [
    [0, -91, 85, false, true],
    [-95, 4, 73, true, true],
    [0, -85, 610, false, false],
  ]) {
    const t = rig()
    t.latch()
    t.down(420)
    assert(t.sample(1000).brace)
    for (let n = 1; n <= 10; n++) t.move(1400 + (ms * n) / 10, 100 + (x * n) / 10, 100 + (y * n) / 10)
    t.up(1410 + ms, 100 + x, 100 + y)
    const out = t.sample(2400)
    assert.equal(!!out.flick, toss)
    assert.equal(!!out.cancelReach, drop)
    if (!drop) assert.equal(out.grip.offset.y, 85)
    assert(!out.brace && !out.jump)
  }
})

test('holding through a slow frame plants once, while a pan stays a pan', () => {
  const t = rig()
  t.down(0)
  t.up(490)
  assert(t.sample(600).brace)
  assert(!t.sample(620).brace)
  t.down(800)
  assert.equal(t.move(816, 106, 105), undefined)
  assert.deepEqual(t.move(850, 121, 114), { dx: 21, dy: 14 })
  assert.deepEqual(t.move(1280, 90, 75), { dx: -31, dy: -39 })
  t.up(1310, 90, 75)
  assert.deepEqual(t.sample(1500), rest())
  t.down(1550)
  assert(t.sample(1920).brace)
  assert.equal(t.move(2000, 200, 110), undefined)
  t.up(2020, 200, 110)
  assert.deepEqual(t.sample(2040), rest())
})

test('gripped loads can be braced and steered across strokes without snapping back', () => {
  const t = rig()
  t.latch()
  t.down(400, 235, 308)
  assert(t.sample(765).brace)
  t.move(830, 275, 318)
  const rooted = t.sample(850)
  assert(rooted.brace)
  assert.deepEqual(rooted.grip.offset, { x: 40, y: -10, z: 0 })
  t.up(960, 275, 318)
  assert(!t.sample(965).brace)
  t.down(1040, 80, 224)
  t.move(1140, 97, 244)
  t.up(1390, 110, 254)
  assert.deepEqual(t.sample(1450).grip.offset, { x: 70, y: -40, z: 0 })
  assert(t.pad.latched)
})

test('a short upward swipe drops a tapped load without lifting or flinging it', () => {
  const t = rig()
  t.latch()
  t.down(400, 260, 440)
  t.move(425, 265, 414)
  assert.deepEqual(t.sample(437).grip.offset, { x: 0, y: 0, z: 0 })
  t.move(465, 269, 375)
  t.up(485, 286, 366)
  assert.deepEqual(t.sample(490), { ...rest(), cancelReach: true })
  assert.deepEqual(t.sample(590), rest())
})

test('single-stroke grip still lifts on a drag up, releases on lift and never pans', () => {
  const t = rig()
  t.down(30, 100, 100, t.select)
  assert.equal(t.move(96, 99, 35), undefined)
  const active = t.sample(102)
  assert(active.grip.start)
  assert.equal(active.grip.offset.y, 65)
  t.up(190, 99, 35)
  assert.deepEqual(t.sample(210), rest())
})

test('fast final sideways strokes throw once, with direction and strength bounded', () => {
  for (const side of [-1, 1])
    for (const step of [4, 8, 16, 32, 75]) {
      const t = rig()
      t.latch()
      t.down(425)
      for (let dt = step; dt < 82; dt += step) t.move(425 + dt, 100 + side * dt, 101)
      t.up(507, 100 + side * 82, 101)
      const release = t.sample(560)
      assert.equal(Math.sign(release.flick), side)
      assert(Math.abs(release.flick) <= 1 && release.cancelReach)
      assert.deepEqual(t.sample(690), rest())
    }
})

test('a pause, slow drag, small twitch or diagonal pull does not become a throw', () => {
  for (const [dx, dy, move, stop] of [
    [85, 4, 74, 120],
    [85, 2, 280, 10],
    [30, 2, 25, 2],
    [97, 66, 94, 8],
  ]) {
    const t = rig()
    t.latch()
    t.down(400)
    t.move(400 + move, 100 + dx, 100 + dy)
    t.up(400 + move + stop, 100 + dx, 100 + dy)
    const held = t.sample(880)
    assert(held.grip && !held.flick && !held.cancelReach)
  }
})

test('only the action finger drives the load, even while another pointer lifts', () => {
  const t = rig()
  t.latch()
  t.down(500)
  assert(!t.down(505, 120, 50, t.select, 3))
  assert.equal(t.move(530, 190, 12, 3), undefined)
  t.up(565, 182, 20, 3)
  assert.equal(t.pad.owner, 1)
  assert.deepEqual(t.sample(600).grip.offset, { x: 0, y: 0, z: 0 })
  delete t.branch.direct
  assert.deepEqual(t.sample(610), rest())
  assert.equal(t.move(620, 381, 24), undefined)
  t.up(670, 381, 24)
  assert.deepEqual(t.sample(690), rest())
})

test('interrupts clear pending taps, braces, throws, jump requests and owners', () => {
  for (const scenario of ['tap', 'jump', 'hold', 'toss', 'grip']) {
    const t = rig()
    if (scenario === 'tap' || scenario === 'jump') {
      t.down(0, 100, 100, t.select)
      t.up(40)
      if (scenario === 'jump') {
        t.down(112)
        t.up(160)
      }
    } else {
      t.latch()
      t.down(360)
      if (scenario === 'toss') t.up(420, 181, 100)
      if (scenario === 'hold') t.sample(790)
    }
    t.pad.clear()
    t.up(920)
    assert(!t.pad.active)
    assert.deepEqual(t.sample(1100), rest())
  }
})

test('marked holds are checked against current aim before the branch is cast', () => {
  for (const mark of [1741, 'bark']) {
    const t = rig()
    t.branch.focus = () => ({ id: 'other' })
    t.down(10, 100, 100, () => ({ mark }))
    t.up(55)
    assert.deepEqual(t.sample(340), rest())
    t.branch.focus = () => ({ id: mark })
    t.down(400, 100, 100, () => ({ mark }))
    t.up(440)
    assert(t.sample(740).reachPressed)
    t.branch.target = { id: mark }
    t.down(820)
    t.up(900, 108, 25)
    assert(t.sample(950).cancelReach)
  }
})

test('a short upward nudge becomes a lift if held, then a quick final swipe can drop the load', () => {
  const t = rig()
  t.latch()
  t.down(400)
  t.move(480, 105, 72)
  assert.equal(t.sample(487).grip.offset.y, 0)
  assert.equal(t.sample(715).grip.offset.y, 28)
  t.move(930, 155, 76)
  t.move(1270, 150, 57)
  t.move(1310, 154, 10)
  t.up(1320, 154, 10)
  assert.deepEqual(t.sample(1400), { ...rest(), cancelReach: true })
})
test('a pause mid-drag leaves a fresh sideways flick available', () => {
  const t = rig()
  t.latch()
  t.down(400)
  t.move(640, 106, 142)
  t.move(950, 99, 149)
  t.move(985, 47, 151)
  t.up(994, 25, 150)
  const out = t.sample(1120)
  assert(out.cancelReach && out.flick < 0)
})
