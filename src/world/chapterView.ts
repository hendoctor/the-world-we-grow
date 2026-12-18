import * as T from 'three'
import { Batch, v, at, radial, rgb, tint, xy } from '../engine/geometry'
import { TAU, random, damp, clamp, distance, type XZ } from '../game/math'
import type { Mats } from '../engine/material'
import type { Lighting } from '../engine/lighting'
import { REGION, crossings, floor, atCreek, middle, FARM, REDWOOD, LOG } from './basin'
import { sites, fallen, shelterFeet } from './landmarks'
import { logBody } from '../game/motion'
import { channels } from '../game/route'
import { RootRun } from './rootRun'
import { flowing } from '../game/chapter'
import type { Adventure } from '../game/adventure'
import { wingedSeed } from '../actors/cedar'
import { culvert, nursery, logModel, blockage, base } from './creations'

function hollow(m: Mats) {
  const wood = new Batch(),
    earth = new Batch(),
    scratch = new Batch(),
    leaf = new Batch()
  const r = random(584)
  const a = base(REDWOOD),
    b = base(sites.sow)
  // Form a shelter above and behind the seed bed. The footing centres also
  // supply collision, so Cedar can stand in the opening without intersecting it.
  const resin = new Batch()
  for (let side of [-1, 1]) {
    const foot = base(shelterFeet[side === -1 ? 0 : 1], -0.11)
    const arch = [
      at(a, 0.37 * side, 4.72, 0.39),
      at(a, 1.21 * side, 3.38, 1.96),
      at(b, 1.82 * side, 3.87, -2.42),
      at(b, 2.52 * side, 2.96, -1.65),
      at(foot, -0.09 * side, 1.81, -0.2),
      at(foot, 0.13 * side, 0.68, 0.14),
      foot,
    ]
    const smoothArch = new T.CatmullRomCurve3(arch).getPoints(20)
    const radii = smoothArch.map((_, i) => 0.72 - (0.44 * i) / 20 + 0.053 * Math.cos(i * 0.31))
    wood.limb(smoothArch, radii, rgb(0xc48a55), 14, 2.14, 0, 1.62)
    for (let j = 0; j < 5; j++) {
      const slice = smoothArch.map((p, i) =>
        at(
          p,
          (0.37 * j - 0.71) * radii[i],
          0.08 * Math.sin(i * 0.4 + j),
          (0.76 + 0.14 * Math.sin(j * 0.97)) * radii[i],
        ),
      )
      wood.limb(
        slice,
        slice.map((_, i) => 0.067 + 0.021 * Math.sin(i * 0.72 + j)),
        tint(rgb(0xab7048), 0.76 + j * 0.068),
        5,
        0.15,
        0,
        0.86,
      )
      if (j === 2)
        resin.limb(
          slice.map((p) => at(p, 0.035, -0.016, 0.064)),
          slice.map((_, i) => 0.012 + 0.008 * Math.sin(i * 0.63)),
          rgb(0xedb863),
          4,
        )
    }
    for (let i = 0; i < 6; i++) {
      const a = i * 0.69 - 0.91
      const path = [at(foot, 0, 0.84 + r(), 0), at(foot, 0.23 * Math.cos(a), 0.51, 0.23 * Math.sin(a))]
      for (let j = 1; j <= 5; j++) {
        const pt = radial(foot, 0.44 * j, a + 0.16 * Math.sin(j), 0)
        pt.y = floor(pt.x, pt.z) + 0.036 - 0.065 * (j / 5)
        path.push(pt)
      }
      wood.limb(path, [0.16, 0.21, 0.18, 0.103, 0.071, 0.042, 0.01], rgb(0xb77946), 7, i * 0.21)
    }
    for (let j = 0; j < 29; j++) {
      const i = 5 + Math.floor(r() * 9)
      const p = at(smoothArch[i], side * (r() - 0.5) * 0.57, 0.28, r() * 0.64)
      leaf.card(
        p,
        at(p, 0.37 * (r() - 0.5), -0.45 - 0.91 * r(), 0.22),
        v(0.33, 0.11, 0.17),
        7,
        tint(rgb(0x96b05c), 0.74 + 0.46 * r()),
        0.081,
      )
    }
    for (let j = 0; j < 72; j++) {
      const p = radial(foot, 0.48 + r() * 1.18, r() * TAU, 0)
      p.y = floor(p.x, p.z) - 0.058
      const flower = j % 5 === 0
      leaf.card(
        p,
        at(p, 0.12, 0.35 + r() * 0.55, 0.03),
        v(0.38 * Math.cos(j), 0.02, 0.38 * Math.sin(j)),
        flower ? 2 : 1,
        flower ? [1, 1, 1] : rgb(0x8aaf57),
        0.077,
      )
    }
  }
  earth.rock(at(b, 0, -0.062, 0), 0.86, 0.218, 0.74, 6, rgb(0x995b32), 20, 8)
  for (let i = 0; i < 26; i++) {
    const a = -2 + (i / 26) * 4.8,
      p = radial(b, 0.78 + 0.093 * r(), a, 0.034)
    p.y = floor(p.x, p.z) + 0.073
    earth.rock(p, 0.097, 0.12, 0.123, i, rgb(0xcfaa6f), 5, 4)
    if (i % 3 === 0) leaf.card(p, at(p, 0.14, 0.21 + r() * 0.37, 0), v(0.24, 0, 0.091), 2, [1, 1, 0.92], 0.03)
  }
  for (let side of [-1, 1]) {
    const spot = at(b, 0, 0.185, 0.13)
    for (let i = 0; i < 5; i++) {
      const t = i / 5
      const rim = at(spot, side * (0.24 + 0.24 * t), 0.0, -0.45 + 0.19 * t)
      scratch.limb([spot, at(spot, 0.13 * side, 0.019, -0.16), rim], [0.019, 0.012, 0.003], rgb(0xf1bb69), 5)
    }
    for (let k = 0; k < 3; k++) {
      const x = side * (0.5 + 0.11 * k)
      const root = at(b, x, 0.011, side * 0.21)
      wood.limb(
        [at(root, 0.54 * side, 0.032, 0.21), root, at(root, -0.24 * side, 0.08, 0.22)],
        [0.052, 0.038, 0.005],
        rgb(0x9f6b4b),
        6,
      )
    }
  }
  const group = new T.Group(),
    print = scratch.mesh(m.glow)
  group.add(wood.mesh(m.bark), earth.mesh(m.stone), leaf.mesh(m.leaf), resin.mesh(m.glow), print)
  const shoot = new T.Group(),
    twig = new Batch(),
    tips = new Batch(),
    gold = new Batch()
  twig.limb(
    [v(0, 0, 0), v(0.048, 0.22, 0), v(-0.027, 0.48, 0.08), v(-0.05, 0.84, 0), v(0.018, 1.18, 0)],
    [0.063, 0.047, 0.032, 0.024, 0.009],
    rgb(0xd6ad67),
    8,
  )
  for (let i = 0; i < 21; i++) {
    const ang = i * 2.399,
      rad = 0.39 - (0.24 * i) / 21
    const start = v(-0.022, 0.37 + (0.72 * i) / 21, 0.034)
    const end = radial(start, rad, ang, 0.11 + 0.16 * r())
    const half = v(0.27 * Math.sin(ang), 0.11, -0.27 * Math.cos(ang)).multiplyScalar(1 - i / 47)
    twig.pole(start, end, 0.016, 0.003, rgb(0xd5a661), 4)
    tips.card(start, end, half, 6, tint(rgb(0xadc955), 1.09 + 0.23 * r()), 0.046)
    if (i % 3 === 1) gold.rock(end, 0.018, 0.027, 0.019, i, rgb(0xffda78), 6, 3)
  }
  shoot.add(twig.mesh(m.bark), tips.mesh(m.leaf), gold.mesh(m.glow))
  shoot.position.copy(at(b, 0, 0.106, -0.074))
  group.add(shoot)
  return { group, print, shoot }
}

function source(m: Mats, idx: number) {
  const g = new T.Group(),
    root = new Batch(),
    stone = new Batch(),
    leaves = new Batch()
  const p = channels[idx].pos
  const b = base(p)

  const c = rgb(0xaa7741),
    rand = random(898 + idx)
  const z = -p.z
  const flow = atCreek(z)
  for (let i = 0; i < 3; i++) {
    const start = at(b, 0.34 * rand(), -0.023, 0.14 - rand() * 0.7)
    const end = at(start, (flow.x - b.x) * 0.44, 0, 0.12 - rand() * 0.36)
    end.y = floor(end.x, end.z) - 0.07
    root.limb(
      [start, at(start, 0.2, 0.43, 0.12), at(start, 0.13, 0.8, 0.32), end],
      [0.145, 0.121, 0.093, 0.02],
      c,
      8,
    )
  }
  for (let i = 0; i < 8; i++) {
    const q = radial(b, 0.67, (TAU * i) / 8, 0)
    q.y = floor(q.x, q.z) + 0.045
    stone.rock(q, 0.31, 0.2, 0.24, i, rgb(0xa8ad91), 7, 4)
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8
    leaves.card(
      at(b, 0, 0.28, 0),
      radial(b, 0.47, a, 1 + rand() * 0.18),
      v(0.23 * Math.cos(a), 0.1, 0.23 * Math.sin(a)),
      7,
      rgb(0xadc663),
      0.064,
    )
  }
  g.add(stone.mesh(m.stone), root.mesh(m.bark), leaves.mesh(m.leaf))
  return g
}

function markerStones(m: Mats) {
  const g = new T.Group()
  for (const { stones } of crossings) {
    const stone = new Batch(),
      moss = new Batch()
    for (let j = 0; j < stones.length; j++) {
      const p = stones[j],
        u = xy(p)
      stone.rock(u, p.rx, p.h, p.rz, p.seed, rgb(0x908777), 8, 5)
      if (j < 2 || j > 9)
        moss.card(at(u, 0, 0.21, 0), at(u, 0.12, 0.61, 0.21), v(0.31, 0.04, 0.17), 1, rgb(0xadc455), 0.05)
    }
    g.add(stone.mesh(m.stone), moss.mesh(m.leaf))
  }
  return g
}
// The volunteer cedar stakes a second root in the soil. Bark and foliage
// use the same light, wind and contact materials as the rest of the bank.
function volunteer(m: Mats) {
  const plant = new T.Group()
  const needles = new Batch(),
    timber = new Batch(),
    strand = new Batch()
  const seed = rgb(0xc18950),
    tip = rgb(0xc5cb69),
    twig = rgb(0x967953)
  timber.rock(v(0, 0.054, 0), 0.086, 0.125, 0.061, 431, seed, 8, 4)
  const base = v(0.018, 0.11, 0)
  timber.limb(
    [v(0, -0.06, 0), base, v(-0.028, 0.34, 0), v(0.02, 0.73, -0.014)],
    [0.063, 0.041, 0.022, 0.006],
    twig,
    6,
  )
  for (let i = 0; i < 7; i++) {
    const angle = i * 2.39996
    timber.limb(
      [
        base,
        radial(base, 0.12, angle, -0.048),
        radial(base, 0.29 + 0.064 * Math.cos(i), angle + 0.18, -0.18),
      ],
      [0.038, 0.025, 0.006],
      seed,
      5,
    )
  }
  for (let i = 0; i < 15; i++) {
    const angle = i * 2.4,
      base = v(-0.016 + (0.018 * i) / 14, 0.21 + 0.033 * i, 0)
    const q = radial(base, 0.292 - 0.013 * i, angle, 0.12 + 0.08 * Math.cos(i))
    const half = v(Math.sin(angle) * 0.085, 0.04, -Math.cos(angle) * 0.085)
    const col = tint(i > 12 ? tip : rgb(0x92b94b), 0.86 + 0.25 * Math.cos(0.64 * i))
    timber.pole(base, q, 0.017, 0.005, twig, 4)
    needles.card(base, at(q, 0, 0.07, 0), half, 6, col, 0.052)
    needles.card(base, q, at(half, 0, -0.09, 0), 5, col, 0.052)
  }
  plant.add(timber.mesh(m.bark), needles.mesh(m.leaf))
  for (const sign of [-1, 1]) {
    const path = Array.from({ length: 8 }, (_, i) =>
      v(
        sign * (0.047 + 0.035 * Math.sin(i * 1.6)),
        0.063 + 0.073 * Math.sin(i * 0.46) + sign * 0.025 * Math.sin(i * 0.9),
        i / 7,
      ),
    )
    strand.limb(
      path,
      path.map((_, i) => 0.036 + 0.016 * Math.cos(i)),
      rgb(0xca955b),
      5,
    )
  }
  const bond = strand.mesh(m.bark)
  // The bond stretches between the shared root pad and the sapling. The
  // anchor and its connection never pull through the abutments or over water.
  return { plant, bond }
}

export class ChapterView {
  readonly group = new T.Group()
  private volunteer: ReturnType<typeof volunteer>
  private blocker: ReturnType<typeof blockage>
  private farm: ReturnType<typeof nursery>
  private home: ReturnType<typeof hollow>
  private seed: T.Group
  private log: T.Group
  private sites: { at: XZ; objects: T.Object3D[]; radius: number }[] = []
  private ways: RootRun[] = []
  readonly hydration = new Float32Array(channels.length)
  private first = true
  private wake = 0
  private lift = 0
  private flow = -1
  private groundSeed: T.Group
  constructor(
    m: Mats,
    private light: Lighting,
  ) {
    this.volunteer = volunteer(m)
    this.group.add(this.volunteer.plant, this.volunteer.bond)
    this.blocker = blockage(m)
    this.farm = nursery(m)
    this.home = hollow(m)
    this.seed = wingedSeed(m)
    this.groundSeed = wingedSeed(m, true)
    this.log = logModel(m)
    const a = this.blocker
    this.add(sites.peel, [culvert(m)], 108)
    this.add(sites.brace, [a.branch, a.stone], 75)
    this.add(sites.take, [a.fork], 65)
    this.add(FARM, [this.farm.farm], 84)
    this.add(LOG, [this.log], 65)
    this.add(REDWOOD, [this.home.group], 59)
    this.group.add(this.seed, this.groundSeed, a.straw, markerStones(m))
    for (let i = 0; i < channels.length; i++) {
      const run = new RootRun(m)
      this.add(channels[i].pos, [source(m, i)], 51)
      this.group.add(run.group)
      this.ways.push(run)
    }
  }
  get nursery() {
    return { group: this.farm.farm, at: FARM }
  }
  private add(at: XZ, objects: T.Object3D[], radius: number) {
    this.sites.push({ at, objects, radius })
    this.group.add(...objects)
  }
  update(
    game: Adventure,
    dt: number,
    t: number,
    still = false,
    ground: (x: number, z: number) => number = floor,
  ) {
    const a = game.actor,
      s = game.story,
      open = flowing(s),
      init = this.first
    const wet = this.light
    const change = (v: number, target: number, rate = 4.3) =>
      init || still ? target : damp(v, target, rate, dt)
    for (let site of this.sites) {
      const visible = distance(a, site.at) < site.radius
      site.objects.forEach((o) => (o.visible = visible))
    }
    const { plant, bond } = this.volunteer
    const point = game.creek.anchor
    plant.visible = bond.visible = false
    if (point && distance(a, point) < 24) {
      const root = ground(point.x, point.z)
      plant.visible = true
      plant.position.set(point.x, root, point.z)
      plant.scale.setScalar(still ? 1 : 0.14 + 0.86 * game.creek.growth)
      const strength = game.creek.purchase(a) * a.grip
      bond.visible = strength > 0.02 && a.grounded && a.y > 0.022 && Math.abs(a.y - root) < 0.56
      if (bond.visible) {
        bond.position.copy(plant.position)
        bond.lookAt(a.x, a.y, a.z)
        const dx = a.x - point.x,
          dz = a.z - point.z
        bond.scale.set(strength, strength, Math.hypot(dx, a.y - root, dz))
      }
    }
    const mat = this.blocker
    const log = logBody(game.log.offset)
    this.log.position.set(
      log.a.x - fallen.a.x,
      floor(log.a.x, log.a.z) - floor(fallen.a.x, fallen.a.z),
      log.a.z - fallen.a.z,
    )
    this.lift = change(this.lift, s.brace ? 1 : 0, 4.12)
    mat.branch.rotation.z = 0.193 * this.lift + (s.brace || still ? 0 : 0.014 * Math.sin(3 * t))
    mat.stone.position.x = 0.78 * this.lift
    mat.stone.position.y = 0.26 * this.lift
    this.farm.tray.position.y = change(this.farm.tray.position.y, s.farm ? 0 : 0.59, 9)
    if (open && this.flow < 0) this.flow = init ? REGION.max + 130 : REGION.dam
    if (open) {
      this.flow = still ? REGION.max + 130 : Math.min(REGION.max + 130, this.flow + dt * 18)
      wet.waterLine.value = this.flow
      wet.flow.value = 1
      wet.pool.value = 0
    } else {
      this.flow = -1
      wet.waterLine.value = 0
      wet.flow.value = 0
      wet.pool.value = s.brace || s.peel ? 1 : 0
    }
    const stem = open ? Math.min(-sites.take.z, this.flow) : REGION.dam - 4 + Math.cos(t * 1.34) * 0.65
    mat.straw.position.set(middle(stem) + 0.85 * Math.sin(t * 1.34), 0.026, -stem)
    mat.straw.rotation.y = open ? t * 1.34 : 1.03 + 0.54 * Math.sin(t * 0.89)
    mat.straw.visible = distance(a, mat.straw.position) < 35 && stem < -sites.take.z
    this.seed.position.copy(base(sites.take, 1.31 + 0.055 * Math.cos(t * 3.2)))
    this.seed.rotation.y = 0.51 * Math.sin(t)
    this.seed.rotation.z = 0.081 * Math.cos(t * 1.2)
    this.seed.visible = open && s.seed === 'waiting' && distance(a, sites.take) < 50
    this.home.print.visible = game.done
    this.wake = game.done ? (init || still ? 1 : Math.min(1, this.wake + dt * 0.26)) : 0
    const bloom = clamp((this.wake - 0.14) / 0.86)
    this.home.shoot.visible = bloom > 0
    this.home.shoot.scale.setScalar(0.001 + bloom * bloom * (3 - 2 * bloom))
    this.home.shoot.rotation.z = still ? 0 : Math.sin(t * 1.4) * 0.036
    this.groundSeed.position.copy(base(sites.sow, 0.179))
    this.groundSeed.rotation.x = -1.53
    this.groundSeed.scale.setScalar(0.57)
    this.groundSeed.visible = s.seed === 'planted' && this.wake > 0.206 && distance(a, sites.sow) < 25
    wet.healing.value = change(wet.healing.value, game.mask === 7 ? 1 : 0, 1.4)
    for (let i = 0; i < this.ways.length; i++) {
      this.hydration[i] = this.ways[i].update(
        game.links.paths[i],
        !!(game.mask & (1 << i)),
        dt,
        init || still,
        distance(a, channels[i].pos) < 70,
        ground,
      )
    }
    this.first = false
  }
}
