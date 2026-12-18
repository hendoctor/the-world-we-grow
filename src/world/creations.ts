import * as T from 'three'
import { farmhouse } from './farmhouse'
import { Batch, v, at, rgb, tint, xy } from '../engine/geometry'
import { random, type XZ } from '../game/math'
import type { Mats } from '../engine/material'
import { REGION, floor, groundPoint, atCreek, FARM } from './basin'
import { roadway, sites, fallen } from './landmarks'
import { culvertPlan, fruitTrees, trays } from './placements'

const WOOD = rgb(0x987556),
  wet = rgb(0x6a715c),
  STONE = rgb(0xaaa797)
export const base = (pt: XZ, dy = 0) => xy(groundPoint(pt, dy))

export function culvert(m: Mats) {
  const group = new T.Group(),
    b = new Batch(),
    wall = new Batch(),
    leaf = new Batch()
  const { r, stones, rubble } = culvertPlan()
  const x = roadway,
    z = -REGION.dam
  const arch = (rad: number, a: number, d: number) =>
    v(x + rad * Math.cos(a), 0.032 + rad * Math.sin(a), z + d)
  for (let i = 0; i < 23; i++) {
    const f = Math.PI / 23,
      a = i * f + 0.002,
      a1 = a + f - 0.004
    const { shade, outer, inner, edge } = stones[i]
    const color = tint(rgb(0xa6987d), shade)
    for (let side of [-1, 1]) {
      const d = side * edge
      b.face(arch(inner, a, d), arch(outer, a, d), arch(outer, a1, d), arch(inner, a1, d), color)
      b.face(
        arch(outer, a, side * 1.83),
        arch(outer, a, d),
        arch(outer, a1, d),
        arch(outer, a1, side * 1.83),
        color,
      )
      const l = arch(outer, a, side * 2.02)
      wall.face(
        l,
        arch(outer, a1, side * 2.02),
        v(arch(outer, a1, side * 2).x, 3.06, z + side * 2.01),
        v(l.x, 3.06, z + side * 2.01),
        wet,
      )
    }
    b.face(
      arch(inner, a, -edge),
      arch(inner, a, edge),
      arch(inner, a1, edge),
      arch(inner, a1, -edge),
      tint(color, 0.71),
    )
  }
  for (let side of [-1, 1]) {
    const y = 1.16
    b.box(v(x + 3.47 * side, y, z), 1.71, 3.74, 3.94, STONE)
    b.box(v(x + 2.56 * side, -0.26, z), 0.92, 0.58, 4.4, STONE)
    for (let i = 0; i < 3; i++)
      b.box(v(x + side * (4.5 + i * 0.54), 1.29 - 0.2 * i, z + 0.19), 0.59, 3.14 - i * 0.38, 3.91, STONE)
  }
  for (const stone of rubble)
    if (stone.rx >= 0.5)
      b.rock(stone, stone.rx, stone.h, stone.rz, stone.seed, tint(STONE, stone.shade), 7, 5)
  b.box(v(x, 3.033, z), 8.88, 0.25, 4.26, STONE)
  for (let side of [-1, 1]) {
    for (let i = 0; i < 14; i++) {
      const xx = x - 4.49 + i * 0.695
      b.box(v(xx, 3.31, z + side * 1.89), 0.671, 0.31, 0.54, tint(STONE, 0.7 + 0.52 * r()))
      for (let k = 0; k < 4; k++) {
        const foot = v(xx + 0.4 * r(), 3.43, z + side * 2.18)
        const len = r() * 1.2
        leaf.card(
          foot,
          at(foot, 0.24 * r(), -len, side * 0.04),
          v(0.11 + 0.17 * r(), 0, 0),
          7,
          tint(rgb(0x86ab4d), 0.71 + r() * 0.53),
          0.043,
        )
      }
    }
  }
  for (let i = 0; i < 41; i++) {
    const f = atCreek(REGION.dam - 1.97 - r() * 5, -1.06 + r() * 0.36)
    const p = base(f, 0.12)
    leaf.card(p, at(p, r() * 0.21, 0.52 + 0.89 * r(), 0.1), v(0.42, 0, 0.114), 4, rgb(0xa4b65d), 0.093)
  }
  group.add(b.mesh(m.stone), wall.mesh(m.stone), leaf.mesh(m.leaf))
  return group
}

export function logModel(m: Mats) {
  const b = new Batch(),
    p = new Batch(),
    l = new Batch(),
    group = new T.Group(),
    r = random(734)
  const start = base(fallen.a, 0.29),
    end = base(fallen.b, 0.29)
  const knots = []
  const radii = []
  for (let i = 0; i <= 15; i++) {
    const q = start.clone().lerp(end, i / 15)
    q.y = 0.33 + floor(q.x, q.z)
    knots.push(q)
    radii.push(0.37 - (0.08 * i) / 15)
    if (i === 0 || i === 15) {
      const x = i ? 1 : -1
      for (let s = 0; s < 4; s++)
        p.rock(
          at(q, x * s * 0.008, 0, 0),
          0.022,
          0.317 - s * 0.066,
          0.317 - s * 0.066,
          0.02,
          s % 2 ? rgb(0xb78f5e) : rgb(0xc6a172),
          8,
          6,
        )
    }
    if (i === 0 || i === 15 || i === 3 || i === 9) {
      const dz = (r() - 0.5) * 1.35
      b.limb([q, at(q, 0.37, 0.41, dz), at(q, 0.78, 0.5, dz + 0.05)], [0.142, 0.065, 0.018], WOOD, 7)
    }
    for (let j = 0; j < 3; j++) {
      const ff = at(q, 0.18 * r(), r() * 0.14 + 0.206, (r() - 0.5) * 0.43)
      l.card(ff, at(ff, r() * 0.09, 0.14 + 0.23 * r(), 0.04), v(0.17, 0.01, 0.06), 1, rgb(0x729341), 0.013)
    }
  }
  b.limb(knots, radii, rgb(0x96674a), 12, 8)
  group.add(p.mesh(m.plain), l.mesh(m.leaf), b.mesh(m.bark))
  return group
}

export function blockage(m: Mats) {
  const r = random(925)
  const branch = new Batch(),
    stone = new Batch(),
    straw = new Batch(),
    fork = new Batch()
  const limb = base(sites.brace, 0.59)

  branch.limb(
    [at(limb, -1, 0.1, 0.3), limb, at(limb, 1.34, -0.38, -0.24), at(limb, 4.46, -0.77, -0.32)],
    [0.125, 0.286, 0.205, 0.144],
    WOOD,
    10,
    4,
  )
  branch.limb(
    [at(limb, 1.34, -0.38, -0.24), at(limb, 2.63, -0.29, -0.88), at(limb, 3.2, -0.16, -1.77)],
    [0.19, 0.117, 0.067],
    WOOD,
    7,
  )
  branch.limb([limb, at(limb, -0.71, 0.1, -0.28), at(limb, -1.9, 0.17, -0.41)], [0.19, 0.076, 0.022], WOOD, 7)
  stone.rock(at(limb, -0.65, -0.59, 0.25), 0.64, 0.39, 0.68, 3, rgb(0xbcaa76), 11, 6)
  // A weathered limb hinges at the landward knot. The flat stone slides
  // beneath the joint and the distal fork clears the surface of the ditch.
  const pivot = at(limb, -1.9, 0.17, -0.41)
  const lever = new T.Group(),
    lichen = new Batch()
  for (let k = 0; k < 22; k++) {
    const p = at(limb, 1 + r() * 0.42, -0.22 + r() * 0.09, -0.31 + r() * 0.38)
    lichen.card(
      p,
      at(p, 0.11, 0.11 + r() * 0.28, 0.04),
      v(Math.cos(k) * 0.17, 0, Math.sin(k) * 0.17),
      1,
      rgb(0x91a252),
      0.045,
    )
  }
  const bark = branch.mesh(m.bark),
    fern = lichen.mesh(m.leaf)
  for (const mesh of [bark, fern]) mesh.geometry.translate(-pivot.x, -pivot.y, -pivot.z)
  lever.add(bark, fern)
  lever.position.copy(pivot)
  straw.limb(
    [v(-0.38, 0.016, 0.1), v(0, 0.015, 0), v(0.36, 0.027, -0.07)],
    [0.019, 0.021, 0.007],
    rgb(0xffdb76),
    6,
  )
  straw.rock(v(0.33, 0.022, -0.066), 0.066, 0.027, 0.035, 1, rgb(0xf5b64b), 6, 3)
  const f = base(sites.take)
  for (let k = 0; k < 9; k++) {
    const b = at(f, r() * 0.66 - 0.35, -0.17, r() * 0.55 - 0.21)
    fork.limb(
      [b, at(b, 0, 0.76, 0.04), at(b, 0.43 * r() - 0.22, 1.34 + r() * 0.3, 0.08)],
      [0.031, 0.022, 0.012],
      rgb(0x829a32),
      5,
    )
  }
  return {
    branch: lever,
    stone: stone.mesh(m.stone),
    straw: straw.mesh(m.glow),
    fork: fork.mesh(m.plain),
  }
}

function placard(p: T.Vector3) {
  const c = document.createElement('canvas')
  c.width = 192
  c.height = 128
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#b3996f'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.strokeStyle = '#634f31'
  ctx.lineWidth = 5
  ctx.strokeRect(8, 8, 176, 112)
  ctx.font = 'bold 96px serif'
  ctx.fillStyle = '#49361d'
  ctx.textAlign = 'center'
  ctx.fillText('47', 96, 99)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  const sign = new T.Mesh(
    new T.PlaneGeometry(0.73, 0.5),
    new T.MeshBasicMaterial({ map: tex, side: T.DoubleSide }),
  )
  sign.position.copy(p)
  return sign
}
export function nursery(m: Mats) {
  const farm = new T.Group(),
    boards = new Batch(),
    house = new Batch(),
    leaf = new Batch(),
    fruit = new Batch()
  const p = base(FARM)
  const coal = rgb(0x3a3b35)
  const scene = farmhouse()
  farm.add(
    scene.wood.mesh(m.plank),
    scene.stone.mesh(m.stone),
    scene.things.mesh(m.plain),
    scene.ivy.mesh(m.leaf),
  )
  // The last automated batch filled a crooked orchard with nursery trays.
  let sign: T.Mesh | undefined
  for (const pt of trays) {
    const { i, j, n } = pt
    const t = base(pt, 0.035)
    house.box(at(t, 0, 0.085 * n, 0), 1.41, 0.17 * n, 0.99, coal)
    for (let k = 0; k < n; k++) house.box(at(t, 0, k * 0.17 + 0.17, 0), 1.48, 0.035, 1.057, rgb(0x55615a))
    house.box(at(t, 0, n * 0.17 + 0.021, 0), 1.26, 0.037, 0.84, rgb(0x221c15))
    if (j % 4 === 2 && i === 5) {
      sign ??= placard(t)
      const item = sign.clone()
      item.position.copy(at(t, 0.762, 0.35, 0))
      item.rotation.y = 1.57
      farm.add(item)
    }
  }
  const conveyor = base({ x: p.x + 10, z: p.z + 12.3 })
  house.box(at(conveyor, 0, 1, 0), 6.31, 0.16, 1.6, rgb(0x2c3833))
  for (let k = -4; k <= 4; k++) boards.box(at(conveyor, k * 0.71, 0.52, 0.32), 0.1, 1.21, 0.09, WOOD)
  const tray = new Batch()
  tray.box(at(conveyor, 2.34, 1.19, 0), 1.39, 0.24, 1.08, rgb(0x536052))
  const trayMesh = tray.mesh(m.plain)
  farm.add(trayMesh)
  for (const tree of fruitTrees) {
    const p = xy(tree.root)
    boards.limb([p, at(p, -0.19, 1.71, 0.18), at(p, 0.33, 3, 0.11)], [0.25, 0.19, 0.075], WOOD, 7)
    for (const fork of tree.forks) {
      const tip = xy(fork.tip)
      boards.pole(xy(tree.elbow), tip, 0.122, 0.042, WOOD, 7)
      for (let l = 0; l < 4; l++)
        leaf.card(
          tip.clone().lerp(at(p, 0, 2, 0), 0.45),
          at(tip, fork.leaves[l][0], fork.leaves[l][1], fork.leaves[l][2]),
          v(Math.cos(l * 1.6), 0.32, Math.sin(l * 1.6)),
          7,
          rgb(0x94ae4d),
          0.09,
        )
      fruit.rock(at(tip, 0, -0.21, 0), 0.13, 0.12, 0.13, 2, rgb(0xba4c2b), 5, 4)
    }
  }
  farm.add(boards.mesh(m.bark), house.mesh(m.plain), leaf.mesh(m.leaf), fruit.mesh(m.plain))
  return { farm, tray: trayMesh }
}
