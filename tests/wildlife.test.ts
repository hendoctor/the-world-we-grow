import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { STEP } from '../src/game/contracts'
import { distance, direction, random } from '../src/game/math'
import { spawn } from '../src/game/motion'
import { bankDistance, onPath, riverbed } from '../src/world/basin'
import { Basin, plant } from '../src/world/landmarks'
import { Land } from '../src/world/terrain'
import type { Mats } from '../src/engine/material'
import { foley } from '../src/wildlife/foley'
import { guardHair } from '../src/wildlife/coat'
import { detailAt } from '../src/wildlife/view'
import { exposure, Resident, Wildlife } from '../src/wildlife/ecology'
import { rhythm, weight } from '../src/wildlife/gait'
import { fadedAt, listenAt, personal, ranges, sprint, stroll } from '../src/wildlife/habitat'
import { skin } from '../src/wildlife/model'
import { Skeleton } from '../src/wildlife/rig'
import { anatomy, joint, kinds, restAnimal, type Activity } from '../src/wildlife/species'
import { Tracks } from '../src/wildlife/tracks'

const basin = new Basin()
const observer = (x: number, z: number) => spawn({ x, z })
const close = (a: number, b: number, tolerance = 0.00001) =>
  assert(Math.abs(a - b) < tolerance, a + ' <> ' + b)

test('Four original indexed skins at three resolutions, with UVs, pigmentation and finite bone weights', () => {
  const profile = []
  for (const kind of kinds) {
    const counts = []
    for (const level of [0, 1, 2] as const) {
      const geom = skin(kind, level)
      const n = geom.getAttribute('position').count
      for (const [attr, a] of Object.entries(geom.attributes)) {
        assert.equal(a.count, n, attr)
        assert(a.array.every(Number.isFinite), attr)
      }
      const e = geom.getIndex()
      assert(e && e.count % 3 === 0 && e.array.every((v) => v >= 0 && v < n))
      counts.push(e.count / 3)
      const links = geom.getAttribute('boneLink')
      const tags = new Set()
      for (let i = 0; i < n; i++) {
        for (const link of [links.getX(i), links.getY(i)]) {
          assert(Number.isInteger(link) && link < joint.count && link >= 0)
          tags.add(link)
        }
        assert(links.getZ(i) >= 0 && links.getZ(i) <= 1)
      }
      assert(tags.size >= 25)
      const pigment = geom.getAttribute('pigment')
      assert(Array.from(pigment.array).some((q) => q >= 2))
      geom.dispose()
    }
    assert(counts[0] < 2500 && counts[1] < 5900 && counts[2] < 18000)
    assert(counts[0] < counts[1] && counts[1] < counts[2])
    profile.push({ kind, triangles: counts })
    assert.equal(detailAt(kind, 1, 'software', -1), 0)
    assert.equal(detailAt(kind, 1, 'light', -1), 1)
    assert.equal(detailAt(kind, 1, 'fine', -1), 2)
    assert.equal(detailAt(kind, 61, 'fine', 2), 0)
  }
  const a = guardHair(),
    b = guardHair()
  assert.deepEqual(a.image.data, b.image.data)
  assert.equal(a.image.width * a.image.height, 65536)
  assert(new Set(a.image.data).size > 200)
  a.dispose()
  b.dispose()
  console.log('Model budgets', JSON.stringify(profile))
})

test('Planted paws keep their world anchors through walking, trotting and flight on a grade', () => {
  const rise = 0.166
  let held = 0,
    matrices = 0,
    airborne = 0,
    maxScale = 0
  for (const kind of kinds) {
    for (const speed of [0, stroll[kind], sprint[kind] * 0.5, sprint[kind]]) {
      const a = restAnimal(kind, { x: 0, z: 0 }, Math.PI / 2, 7, 0.22)
      const rig = new Skeleton((x) => rise * x)
      a.speed = speed
      a.alert = +(speed > stroll[kind])
      if (kind === 'fox' && a.alert) a.crouch = 0.56
      for (let i = 0; i < 120; i++) rhythm(a, STEP)
      let previous: { fixed: boolean; point: T.Vector3 }[] = []
      let flight = 0,
        move = 0
      for (let i = 0; i < 186; i++) {
        a.age += STEP
        rhythm(a, STEP)
        a.x += speed * STEP
        a.y = rise * a.x
        rig.pose(a)
        for (const m of rig.matrices) {
          assert(m.elements.every(Number.isFinite))
          matrices++
        }
        previous = rig.feet.map((f, k) => {
          const point = new T.Vector3(f.x, f.target.y + a.y, f.z)
          if (f.support) {
            close(f.target.y, f.ground)
            assert(point.y >= rise * f.x - 0.0001)
            if (previous[k]?.fixed) {
              close(previous[k].point.distanceTo(point), 0)
              held++
            }
          } else {
            assert(f.target.y >= f.ground)
            move++
          }
          for (let b = 0; b < 3; b++) {
            const stretch = rig.matrices[joint.leg + k * 4 + b].determinant()
            assert(stretch > 0.92 && stretch < 1.08, kind + ' ' + speed + ' stretch ' + stretch)
            maxScale = Math.max(maxScale, stretch)
          }
          return { fixed: f.fixed, point }
        })
        if (!rig.feet.some((f) => f.support)) flight++
        assert(weight(a).lift >= 0)
      }
      assert.equal(speed === 0, move === 0)
      if (kind === 'bear') assert.equal(flight, 0)
      if (speed === sprint[kind] && kind !== 'bear') assert(flight > 0)
      airborne += flight
    }
  }
  assert(held > 4400)
  console.log('Stance audit', JSON.stringify({ held, matrices, airborne, maxScale }))
})

test('At every terrain quality, the foot sampler agrees with triangle interiors on both banks', () => {
  const mat = new T.MeshBasicMaterial()
  const terrain = new Land({ earth: mat, far: mat, city: mat } as unknown as Mats)
  const dice = random(752)
  let count = 0
  for (const tier of ['software', 'light', 'balanced', 'fine'] as const) {
    terrain.update(-128.74, tier)
    for (const mesh of terrain.patches.values()) {
      const positions = mesh.geometry.getAttribute('position')
      const idx = mesh.geometry.getIndex()!
      for (let k = 0; k < 71; k++) {
        const i = 3 * Math.floor((dice() * idx.count) / 3)
        const vertices = [0, 1, 2].map((j) => new T.Vector3().fromBufferAttribute(positions, idx.getX(i + j)))
        const p = vertices[0].lerp(vertices[1], 0.291).lerp(vertices[2], 0.537)
        close(terrain.sample(p.x, p.z), p.y, 0.00005)
        count++
      }
    }
  }
  close(terrain.sample(1, 882), riverbed(1, 882))
  console.log('Terrain points checked', count)
})

test('A trunk blocks sight, brush softens the signal and a moving approach carries through cover', () => {
  const a = restAnimal('deer', { x: 9, z: -8 }, 0)
  a.y = basin.floor(a.x, a.z)
  const o = observer(a.x, a.z - 6.5)
  const b = { x: a.x, z: a.z - 3 }
  const trunk = plant(b, 11, 'fir', 15),
    shrub = plant(b, 3.18, 'shrub', 17)
  const see = exposure(basin, [], a, o)
  const hide = exposure(basin, [trunk], a, o)
  const muffled = exposure(basin, [shrub], a, o)
  assert.equal(see.sight, 1)
  assert.equal(hide.sight, 0)
  assert(muffled.sight > 0 && muffled.sight < 1)
  assert(hide.intensity < muffled.intensity && muffled.intensity < see.intensity)
  const noisy = exposure(basin, [trunk], a, { ...o, vz: 2.9 })
  assert(noisy.heard > 0.24 && noisy.approach > 0.9 && noisy.safe > see.safe)
  const lookingAway = exposure(basin, [], { ...a, kind: 'fox', yaw: Math.PI }, o)
  const lookingAt = exposure(basin, [], { ...a, kind: 'fox' }, o)
  assert(lookingAway.intensity < lookingAt.intensity * 0.5)
})

test('Arrival wakes the resident deterministically, without moving Cedar or depending on a save', () => {
  const a = new Wildlife(basin),
    b = new Wildlife(basin)
  const start = onPath(0)
  const staticTree = Object.freeze(observer(start.x, start.z))
  for (let n = 0; n < 300; n++) {
    a.tick(staticTree, STEP)
    b.tick(staticTree, STEP)
  }
  assert.deepEqual(
    a.residents.map((r) => r.animal),
    b.residents.map((r) => r.animal),
  )
  for (const row of a.residents) {
    const d = distance(staticTree, row.site.home)
    assert.equal(row.animal.age > 0, d < fadedAt[row.site.kind] + 6)
  }
  const first = a.residents[0]
  const past = { ...first.animal }
  for (let i = 0; i < 600; i++) a.tick(observer(start.x, -466), STEP)
  assert.deepEqual(first.animal, past)
  a.tick(staticTree, STEP)
  assert(distance(first.animal, past) <= sprint.deer * STEP + 0.00001)
})

test('Time spent still lets residents go back to ordinary activity', () => {
  const row = new Resident(basin, ranges[0]),
    a = row.animal
  const d = personal.deer * 1.25
  const o = observer(a.x, a.z - d)
  const activities = new Set<Activity>()
  for (let i = 0; i < 2000; i++) {
    row.tick(o, STEP)
    activities.add(a.mode)
  }
  assert(activities.has('watch'))
  assert(activities.has('browse') || activities.has('wander'))
  assert(!activities.has('withdraw'))
  assert.notEqual(a.mode, 'watch')
})

test('Ten home ranges yield to an approach, reach dry cover and remain clear of roots and structures', () => {
  const report = []
  for (const site of ranges) {
    const row = new Resident(basin, site),
      a = row.animal
    const k = site.kind,
      dist = personal[k],
      notice = listenAt[k]
    const initialAction = a.mode
    const u = Math.sin(site.heading),
      v = -Math.cos(site.heading)
    let alert = -1,
      flight = -1,
      peak = 0,
      still = 0,
      longestPause = 0,
      arrival = -1,
      freeze = 0
    assert(row.map.shelter(a.x, a.z) >= 0)
    for (let i = 0; i < 27 / STEP; i++) {
      const time = i * STEP,
        step = Math.max(0.49 * dist, notice * 1.01 - time * 2)
      const speed = step <= 0.49 * dist ? 0 : 2
      const o = observer(site.home.x + step * u, site.home.z + step * v)
      o.vx = -speed * u
      o.vz = -speed * v
      const before = { x: a.x, z: a.z }
      row.tick(o, STEP)
      assert(row.map.open(before, a))
      assert(distance(before, a) <= sprint[k] * STEP + 0.000001)
      assert(bankDistance(a.x, a.z) > 0.391)
      assert(a.y > 0)
      close(a.y, basin.floor(a.x, a.z))
      for (const tree of basin.cylinders(a.x, a.z)) {
        assert(distance(a, tree) > tree.r + anatomy[k].radius)
      }
      if (a.mode === 'watch' || a.mode === 'freeze') {
        if (alert < 0) alert = time
        if (k === 'rabbit') {
          assert.equal(a.speed, 0)
          freeze = Math.max(freeze, a.still)
        }
      }
      if (a.mode === 'withdraw') {
        if (flight < 0) flight = time
        peak = Math.max(peak, a.speed)
        still = a.speed < 0.07 ? still + STEP : 0
        longestPause = Math.max(still, longestPause)
      }
      if (a.mode === 'shelter') {
        arrival = time
        break
      }
    }
    assert(alert > 0 && flight > alert && arrival > flight, 'observe, withdraw, shelter at ' + site.name)
    assert(longestPause < 1.21)
    if (k === 'fox') assert.equal(initialAction, 'listen')
    if (k === 'bear') assert(peak < 2.1)
    if (k === 'rabbit') assert(freeze > 0.95)
    close(peak, sprint[k], 0.063)
    assert(distance(a, site.home) > dist * 0.88)
    const cover = row.map.shelter(a.x, a.z)
    assert(cover > 0.31)
    report.push({ mark: a.mark, alert, flight, arrival, cover, peak })
  }
  console.log(
    'Habitat approaches',
    JSON.stringify(report, (_, q) => (typeof q === 'number' ? +q.toFixed(3) : q)),
  )
})

test('A 30 Hz reproduction on Pine ledge negotiates the obstructed turn without repeated aborted escapes', () => {
  const site = ranges.find((r) => r.mark === 51)!
  const row = new Resident(basin, site)
  let prior: Activity | undefined
  let flights = 0,
    best = 0,
    moved = 0
  const pace = 2.85
  for (let i = 0; (i * pace) / 30 < 255; i++) {
    const s = (i * pace) / 30,
      at = onPath(s),
      next = onPath(s + 0.1)
    const o = observer(at.x, at.z)
    o.vx = ((next.x - at.x) * pace) / 0.1
    o.vz = -pace
    row.tick(o, 1 / 30)
    const a = row.animal
    if (a.mode === 'withdraw') {
      if (prior !== 'withdraw') {
        flights++
        moved = 0
      }
      moved += a.speed / 30
    } else if (prior === 'withdraw') {
      best = Math.max(best, moved)
      assert(moved > 2, 'premature retreat at ' + s)
    }
    prior = a.mode
  }
  assert(flights >= 1 && flights <= 2 && best > 10)
})

test('Reachable paths never cut diagonally through a blocked corner or a wet cell', () => {
  const rand = random(41827)
  let crossings = 0
  for (const site of ranges) {
    const m = new Tracks(site)
    let at = site.home
    for (let i = 0; i < 25; i++) {
      const dir = Math.PI * 2 * rand(),
        offset = personal[site.kind] * (0.53 + rand())
      const visitor = { x: at.x + Math.sin(dir) * offset, z: at.z + Math.cos(dir) * offset }
      const path = m.path(at, visitor, i % 2 === 0, i % 2 === 1, rand)
      for (const point of path) {
        assert(m.open(at, point))
        assert(m.shelter(point.x, point.z) >= 0)
        for (let step = 0; step < 51; step++) {
          const t = step / 50
          const x = at.x * (1 - t) + point.x * t,
            z = at.z * (1 - t) + point.z * t
          assert(m.shelter(x, z) >= 0 && bankDistance(x, z) > 0)
        }
        crossings++
        at = point
      }
    }
  }
  assert(crossings > 185)
  console.log('Checked path segments', crossings)
})

test('The normal trail has spaced sightings without quest triggers, teleports or instant despawns', () => {
  const group = new Wildlife(basin)
  const checks = group.residents.map(() => ({ close: Infinity, seen: 0, react: 0, flight: 0 }))
  const pace = 1.57
  let maxVisible = 0
  for (let i = 0; i * pace * STEP < 533; i++) {
    const s = i * pace * STEP,
      p = onPath(s),
      next = onPath(s + 0.1)
    const o = observer(p.x, p.z)
    o.vx = ((next.x - p.x) * pace) / 0.1
    o.vz = -pace
    const yaw = direction(p, next)
    group.tick(o, STEP)
    let visible = 0
    for (const [j, row] of group.residents.entries()) {
      const a = row.animal,
        m = checks[j]
      const d = distance(a, o)
      m.close = Math.min(m.close, d)
      if (d > fadedAt[a.kind] * 0.7) continue
      visible++
      if (a.mode === 'watch' || a.mode === 'freeze') m.react += STEP
      if (a.mode === 'withdraw') m.flight += STEP
      if (
        i % 6 === 0 &&
        Math.cos(direction(o, a) - yaw) > 0.75 &&
        exposure(basin, row.trees, a, o).sight > 0.24
      )
        m.seen += 6 * STEP
    }
    maxVisible = Math.max(maxVisible, visible)
  }
  assert(maxVisible <= 4)
  const near = new Set<string>(),
    watched = new Set<string>()
  for (const [i, c] of checks.entries()) {
    const k = ranges[i].kind
    if (c.seen > 0.62) near.add(k)
    if (c.react > 0.2) watched.add(k)
    if (k === 'bear') assert(c.close > 8)
  }
  console.log(
    'Ordinary trail range and sight lines',
    JSON.stringify(checks, (_, q) => (typeof q === 'number' ? +q.toFixed(2) : q)),
  )
  for (const k of kinds) assert(near.has(k), k)
  for (const k of ['rabbit', 'fox', 'deer']) assert(watched.has(k), k)
})

test('Quiet step sounds move with the listener, soften behind cover and never play from afar', () => {
  const origin = { x: 0, z: 0 }
  for (const k of kinds) {
    const a = restAnimal(k, { x: 1, z: 0 }, 0)
    assert.equal(foley(a, origin, 0, 1), null)
    a.speed = sprint[k]
    const open = foley(a, origin, 0, 1)!
    const back = foley(a, origin, Math.PI, 1)!
    const brush = foley(a, origin, 0, 0)!
    assert(open.pan > 0 && back.pan < 0)
    assert(open.gain > brush.gain && open.hz > brush.hz)
    assert(open.gain < 0.047 && open.span < 0.2)
    assert.equal(foley(a, { x: 21, z: 0 }, 0, 1), null)
  }
})
