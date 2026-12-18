import { Batch, v, at, tint, rgb, radial, type RGB } from '../engine/geometry'
import { random, TAU } from '../game/math'
import { FARM, floor } from './basin'
import { end as X, side as Z, type Opening, rear, front, west, east, sill, plate, windows } from './housePlan'

// A hand-built potting room. The same batches feed the offline bounce bake,
// the real-time shadow pass, the water camera and the play camera.
export function farmhouse() {
  const wood = new Batch(),
    stone = new Batch(),
    things = new Batch(),
    ivy = new Batch()
  const r = random(246311),
    root = v(FARM.x, floor(FARM.x, FARM.z), FARM.z)
  const paint = rgb(0xb5b39e),
    ash = rgb(0x927c64),
    oak = rgb(0xa68a69),
    dark = rgb(0x675341),
    chalk = rgb(0xd7d7c7),
    sage = rgb(0x637267),
    iron = rgb(0x383531),
    clay = rgb(0xca7247),
    slate = rgb(0x80695b),
    straw = rgb(0xb2976c)
  const P = (x: number, y: number, z: number) => at(root, x, y, z)
  const plank = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: RGB,
    flag = 0,
    angle = 0,
    tilt = 0,
  ) => wood.box(P(x, y, z), w, h, d, tint(c, 0.86 + r() * 0.24), angle, flag, tilt)
  const nail = (x: number, y: number, z: number) => things.box(P(x, y, z), 0.021, 0.021, 0.01, iron)
  // Worn floorboards and the stone course below. Underside of the trim
  // conceals the small seam with the common walk surface at the doors.
  stone.box(P(0, -0.28, 0), X * 2 + 0.36, 0.54, Z * 2 + 0.32, rgb(0xb6ac96))
  for (let i = 0; i < 41; i++) {
    const x = (i - 20) * 0.219
    const zb = -1.94 + 3.8 * r()
    for (let [lo, hi] of [
      [-Z - 0.09, zb],
      [zb, Z + 0.09],
    ]) {
      plank(x, 0.004 + r() * 0.005, (lo + hi) * 0.5, 0.215, 0.061, hi - lo - 0.006, oak, 1)
    }
  }
  // The walls are physical plank runs around openings, including the
  // exterior face, so slanting sun can enter only through actual gaps.
  function wall(axis: 'x' | 'z', side: number, openings: Opening[]) {
    const xwall = axis === 'x',
      extent = xwall ? Z : X,
      d = (xwall ? X : Z) * side
    function board(
      u: number,
      y: number,
      w: number,
      h: number,
      depth: number,
      dz: number,
      c: RGB,
      flag: number,
    ) {
      if (xwall) plank(d + dz * side, y, u, depth, h, w, c, flag)
      else plank(u, y, d + dz * side, w, h, depth, c, flag)
    }
    const steps = [0, plate, ...openings.flatMap((o) => [o[2], o[3]])].sort((a, b) => a - b)
    for (let k = 0; k + 1 < steps.length; k++) {
      const y0 = steps[k],
        y1 = steps[k + 1],
        height = y1 - y0
      if (height <= 0) continue
      const n = Math.ceil(height / 0.205)
      for (let i = 0; i < n; i++) {
        const y = y0 + ((i + 0.5) * height) / n
        const cuts = [
          -extent,
          ...openings.filter((o) => y > o[2] && y < o[3]).flatMap((o) => o.slice(0, 2)),
          extent,
        ]
        for (let j = 0; j < cuts.length; j += 2) {
          const lo = cuts[j],
            hi = cuts[j + 1],
            mid = (lo + hi) * 0.5
          if (hi - lo < 0.005) continue
          board(mid, y, hi - lo, height / n + 0.001, 0.108, 0, ash, 2)
          if (r() > 0.038 || y < 0.7)
            board(mid, y - 0.005, hi - lo - 0.001, height / n - 0.008, 0.04, 0.076 + r() * 0.011, paint, 3)
        }
      }
    }
    for (const [a, b, y0, y1] of openings) {
      const mid = (a + b) * 0.5,
        w = b - a,
        door = y0 === 0
      for (const x of [a - 0.046, b + 0.046]) {
        board(x, (y1 + y0) * 0.5, 0.126, y1 - y0 + 0.18, 0.32, 0, door ? ash : chalk, 4)
        board(x, (y1 + y0) * 0.5, 0.18, y1 - y0 + 0.2, 0.045, 0.17, door ? sage : paint, 4)
      }
      board(mid, y1 + 0.066, w + 0.49, 0.163, 0.29, 0, door ? oak : chalk, 2)
      if (door) continue
      board(mid, y0 - 0.059, w + 0.36, 0.124, 0.52, -0.02, chalk, 2)
      board(mid, y0 - 0.193, w + 0.19, 0.132, 0.184, -0.067, paint, 2)
      // Odd missing pieces make each sash different. No opaque fake glass.
      board(mid, (y0 + y1) / 2, 0.065, y1 - y0, 0.12, 0, ash, 4)
      for (let k = 1; k <= 2; k++) {
        const y = y0 + ((y1 - y0) * k) / 3
        board(mid, y, w, 0.044, 0.082, 0.01, ash, 2)
        for (let sign of [-1, 1]) {
          if (r() < 0.18 && k === 2) continue
          board(mid + w * sign * 0.247, y - (y1 - y0) / 6, 0.031, (y1 - y0) / 3, 0.044, 0.021, ash, 4)
        }
      }
      if (r() > 0.32)
        for (let sign of [-1, 1]) {
          if ((axis === 'z' && side === -1) || r() > 0.55) continue
          const offset = mid + sign * (w * 0.5 + 0.34)
          for (let i = 0; i < 4; i++)
            board(offset + (i - 1.5) * 0.102, (y0 + y1) / 2, 0.1, y1 - y0 - 0.06, 0.066, 0.16, sage, 4)
          for (let i of [-0.36, 0.36])
            board(offset, (y0 + y1) / 2 + i * (y1 - y0), 0.46, 0.109, 0.062, 0.22, sage, 2)
        }
    }
    for (const x of [-extent + 0.07, extent - 0.07, ...openings.flatMap((o) => [o[0] - 0.17, o[1] + 0.17])]) {
      board(x, plate / 2, 0.102, plate, 0.115, -0.111, oak, 4)
    }
    board(0, plate, extent * 2 + 0.36, 0.24, 0.32, 0, dark, 2)
    if (xwall)
      for (let j = 0; j < 10; j++)
        board(0, plate + 0.12 + j * 0.178, (10 - j) * 0.625, 0.181, 0.14, 0, ash, 2)
  }
  wall('z', -1, rear)
  wall('z', 1, front)
  wall('x', -1, west)
  wall('x', 1, east)
  // A partly stripped roof, open rafters and one collapsed patch above
  // the potting bench. No floating ceiling between rafters and sky.
  const rise = 0.58,
    slope = Math.atan(rise),
    ridge = plate + rise * (Z + 0.13)
  for (let i = 0; i <= 10; i++) {
    const x = (i - 5) * 0.91
    for (let s of [-1, 1]) {
      plank(x, ridge - 0.19 - rise * 1.76, s * 1.76, 0.137, 0.177, 4.1, oak, 1, 0, s * slope)
      if (i % 3 === 0) plank(x, plate + 0.11, 0, 0.153, 0.158, 6.81, dark, 1)
    }
  }
  for (let s of [-1, 1]) {
    for (let i = 0; i < 16; i++) {
      const z = (i + 0.5) * 0.224
      for (let j = 0; j < 4; j++) {
        if (s > 0 && j === 0 && i > 3 && i < 12 && r() < 0.73) continue
        if (s < 0 && j === 3 && i < 6 && i !== 1) continue
        const x = (j - 1.5) * 2.425
        plank(x, ridge - rise * z, s * z, 2.42, 0.091, 0.254, dark, 2, 0, s * slope)
        plank(
          x,
          ridge + 0.06 - rise * z,
          s * (z + 0.026),
          2.422,
          0.049,
          0.283,
          slate,
          3,
          0,
          s * slope + 0.044,
        )
      }
    }
    plank(0, ridge - 0.227 - rise * 3.42, s * 3.56, 9.72, 0.29, 0.106, sage, 2)
  }
  for (let x of [-4.82, 4.82])
    for (let s of [-1, 1])
      plank(x, ridge - 0.096 - rise * 1.79, s * 1.79, 0.12, 0.22, 4.29, paint, 1, 0, s * slope)
  plank(0, ridge + 0.085, 0, 9.87, 0.197, 0.24, sage, 2)
  // Fieldstone chimney. Its stack is up against the outside of the wall.
  for (let j = 0; j < 27; j++) {
    const x = -4.72 + Math.sin(j * 0.53) * 0.012
    for (let s of [-1, 1]) {
      stone.box(
        P(x, 0.12 + 0.246 * j, 1.98 + s * 0.224),
        0.7 + r() * 0.04,
        0.242,
        0.439 + r() * 0.016,
        tint(rgb(0xa58166), 0.82 + r() * 0.3),
      )
    }
  }
  stone.box(P(-4.72, 6.71, 1.98), 0.93, 0.179, 1.08, rgb(0xa79681))
  // Crates with battens, half a stool and a long bench by the west window.
  const pot = (x: number, y: number, z: number, h: number) => {
    const c = tint(clay, 0.68 + r() * 0.45),
      radius = h * 0.64
    const lip = P(x, y + h, z)
    things.pole(P(x, y, z), lip, 0.72 * radius, radius, c, 12)
    things.pole(at(lip, 0, -0.17 * h, 0), lip, 1.13 * radius, 1.12 * radius, tint(c, 1.14), 12)
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12,
        b = ((i + 1) * TAU) / 12
      things.face(
        radial(lip, radius * 1.12, a, 0),
        radial(lip, radius * 1.12, b, 0),
        radial(lip, radius * 0.91, b, 0),
        radial(lip, radius * 0.91, a, 0),
        c,
      )
      const v1 = radial(lip, radius * 0.91, b, 0),
        v2 = radial(lip, radius * 0.91, a, 0)
      const d1 = radial(lip, radius * 0.88, b, -0.21 * h),
        d2 = radial(lip, radius * 0.88, a, -0.21 * h)
      things.face(v1, d1, d2, v2, tint(c, 0.54))
      things.face(d1, d2, at(lip, 0, -0.2 * h, 0), at(lip, 0, -0.2 * h, 0), rgb(0x48382b))
    }
  }
  for (let i = 0; i < 3; i++) {
    plank(-3.98 + (i - 1) * 0.255, 0.965, -0.1, 0.248, 0.102, 3.72, oak, 1)
    plank(-3.98 + (i - 1) * 0.255, 0.233, -0.1, 0.248, 0.062, 3.71, ash, 1)
  }
  for (let x of [-4.245, -3.68]) for (let z of [-1.82, 1.57]) plank(x, 0.46, z, 0.088, 0.933, 0.092, dark, 4)
  for (let i = 0; i < 9; i++) pot(-4.22 + r() * 0.45, 1.017, -1.67 + i * 0.39, 0.13 + r() * 0.18)
  for (let i = 0; i < 5; i++) pot(-3.93 + r() * 0.12, 0.264, -1.42 + i * 0.51, 0.26 + r() * 0.16)
  for (let i = 0; i < 3; i++) {
    const x = [-3.24, 2.23, 3.39][i],
      z = 2.39 + r() * 0.06
    for (let k of [-1, 1]) {
      for (let j of [-1, 1]) plank(x + k * 0.45, 0.39, z + j * 0.321, 0.08, 0.709, 0.071, dark, 4)
      for (let n = 0; n < 4; n++) {
        plank(x, 0.149 + n * 0.166, z + k * 0.371, 0.971, 0.152, 0.041, ash, 2)
        plank(x + k * 0.498, 0.149 + n * 0.166, z, 0.038, 0.146, 0.68, ash, 2)
      }
    }
    for (let k of [-1, 1]) for (let n = 0; n < 4; n++) nail(x + k * 0.44, 0.149 + n * 0.166, z - 0.4)
    plank(x, 0.657, z, 0.941, 0.048, 0.632, dark, 2)
    for (let j = 0; j < 7; j++)
      pot(x - 0.376 + 0.124 * j, 0.691, z + 0.073 * (r() - 0.5), 0.082 + r() * 0.049)
  }
  // A dropped wooden ladder and loose boards, all inside the bench footprint.
  for (let x of [-3.99, -3.53]) plank(x, 1.546, 2.43, 0.068, 3.118, 0.086, ash, 4, 0, 0.2)
  for (let j = 0; j < 9; j++) plank(-3.76, 0.27 + j * 0.327, 2.1 + j * 0.066, 0.59, 0.042, 0.109, oak, 2)
  for (let i = 0; i < 21; i++) {
    const h = 0.2 + r() * 0.96,
      x = -3.1 + r() * 0.98,
      z = -2.86 + r() * 0.47
    plank(x, 0.053 + i * 0.002, z, h, 0.022, 0.042 + r() * 0.11, straw, 2, r() * 0.37)
  }
  for (let i = 0; i < 127; i++) {
    const x = (r() - 0.5) * 8.53,
      z = (i % 2 ? -1 : 1) * (2.85 - 2.71 * r() ** 3)
    const p = P(x, 0.042 + r() * 0.012, z),
      a = r() * TAU,
      c = tint(straw, 0.7 + r() * 0.4)
    const w = 0.019 + r() * 0.043
    things.face(
      radial(p, w * 1.67, a, 0),
      radial(p, w * 0.78, a + 1.57, 0.012),
      radial(p, w * 1.28, a + 3.14, 0.004),
      radial(p, w * 0.84, a + 4.71, 0.008),
      c,
    )
  }
  for (let i = 0; i < 42; i++) {
    const x = (r() - 0.5) * 8.56,
      z = i < 28 ? -2.732 : 2.829
    const a = i * 2.398,
      len = 0.19 + r() ** 2 * 1.6
    const from = P(x, plate - 0.106, z),
      to = at(from, 0.19 * Math.sin(a), -len, -0.074)
    wood.pole(from, to, 0.012, 0.003, sage, 4)
    for (let j = 0; j < 6; j++) {
      const stem = from.clone().lerp(to, 0.04 + j / 6),
        angle = a + j * 1.99
      ivy.card(
        stem,
        radial(stem, 0.164, angle, -0.197),
        v(0.12 * Math.sin(angle), 0.01, -0.12 * Math.cos(angle)),
        7,
        tint(rgb(0x708336), 0.68 + r() * 0.58),
        0.008,
      )
    }
  }
  // The roof has been open for seasons. Ferns have taken two of the
  // clay pots. A rusted watering can and a loose coil sit on the bench.
  const umber = rgb(0x815033),
    zinc = rgb(0x758887),
    patina = rgb(0x557568)
  const fern = (o: ReturnType<typeof P>, height: number) => {
    for (let i = 0; i < 12; i++) {
      const a = i * 2.399 + r() * 0.41
      const end = radial(o, height * (0.31 + r() * 0.55), a, height * (0.28 + 0.72 * r()))
      ivy.card(
        o,
        end,
        v(-0.085 * Math.sin(a), 0.067 * (r() - 0.5), 0.085 * Math.cos(a)),
        13,
        tint(rgb(0x86b448), 0.83 + 0.26 * r()),
        0.012,
      )
    }
  }
  fern(P(-3.98, 1.17, -0.88), 0.54)
  fern(P(-3.88, 1.16, 1.07), 0.37)
  const bottom = P(2.74, 0.069, 1.67),
    can = at(bottom, 0, 0.36, 0)
  things.pole(bottom, can, 0.201, 0.173, zinc, 19)
  for (const y of [0, 0.085, 0.263, 0.347])
    things.pole(
      at(bottom, 0, y, 0),
      at(bottom, 0, y + 0.014, 0),
      0.21 - 0.079 * y,
      0.208 - 0.079 * y,
      y === 0 ? umber : patina,
      19,
    )
  things.pole(at(can, 0, -0.012, 0), at(can, 0, -0.001, 0), 0.177, 0.175, iron, 19)
  const spout = at(can, -0.58, 0.122, -0.15)
  things.pole(at(bottom, -0.12, 0.07, 0), spout, 0.055, 0.024, patina, 12)
  things.pole(spout, at(spout, -0.076, 0.064, -0.02), 0.036, 0.079, zinc, 12)
  let before = at(can, -0.163, -0.07, 0)
  for (let i = 1; i <= 17; i++) {
    const a = (i * Math.PI) / 17
    const p = at(can, -Math.cos(a) * 0.166, -0.07 + Math.sin(a) * 0.34, 0)
    things.pole(before, p, 0.017, 0.017, zinc)
    before = p
  }
  for (let i = 0; i < 97; i++) {
    const a = i * 2.3917,
      q = r(),
      w = 0.007 + 0.022 * q
    const p = P(2.52 + Math.cos(a) * q * 0.57, 0.048, 1.89 + Math.sin(a) * q * 0.45)
    things.rock(p, w, 0.55 * w, 0.72 * w, r() * 6, tint(umber, 0.5 + 0.28 * r()), 4, 2)
  }
  // A seed flat still holds a plant on the deep sill. The alignment of
  // the leaves, clay rim and shade comes from the actual sun camera.
  pot(-0.74, sill + 0.004, -2.865, 0.181)
  fern(P(-0.74, sill + 0.156, -2.865), 0.323)
  pot(3.714, sill + 0.004, -2.856, 0.133)
  things.pole(P(3.685, sill + 0.108, -2.85), P(3.653, sill + 0.408, -2.863), 0.014, 0.007, straw, 5)
  for (let y of [0.21, 0.25, 0.285, 0.38]) {
    const p = P(3.68 - 0.07 * y, sill + y, -2.86)
    ivy.card(p, radial(p, 0.114, y * 61, 0.095), v(-0.045, 0.036, 0.027), 7, rgb(0x8e9d45), 0.006)
  }
  // Irregular flecks of lichens and crumbled soil along the sills.
  for (const x of windows)
    for (let i = 0; i < 37; i++) {
      const w = 0.007 + 0.037 * r() ** 2,
        u = x + (r() - 0.5) * 2.09,
        a = r() * TAU
      const p = P(u, sill + 0.005, -2.936 + r() * 0.19)
      const c = tint(i % 4 === 0 ? umber : i % 2 ? ash : rgb(0x8e914d), r() * 0.49 + 0.53)
      things.face(
        radial(p, w * 2, a, 0),
        radial(p, w * 0.63, a + 1.57, 0.006),
        radial(p, w * 0.83, a + 3.13, 0.003),
        radial(p, w * 0.56, a + 4.63, 0.005),
        c,
      )
    }
  // An old terracotta pot fell beside the potting bench. One piece
  // retains the rolled lip. Its soil spilled under the lower shelf.
  const center = P(-3.282, 0.071, -1.29)
  for (let i = 0; i < 97; i++) {
    const a = i * 2.399,
      t = 0.46 * r() ** 1.6,
      w = 0.009 + r() * 0.032
    const p = radial(center, t, a, -0.031 + 0.018 * (1 - t * 2) * r())
    things.rock(p, w, 0.78 * w, w * 0.87, i, tint(umber, 0.36 + 0.42 * r()), 4, 2)
  }
  for (let i = 0; i < 11; i++) {
    const a = i * 2.399,
      o = radial(center, 0.056 + 0.294 * r(), a, -0.026)
    const size = 0.066 + r() * 0.13
    const p1 = radial(o, size, a - 0.023, 0.001),
      p2 = radial(o, size * 0.97, a + 0.679, 0.029)
    things.face(o, p1, p2, radial(o, 0.05, a + 1.57, 0.026), tint(clay, 0.72 + 0.47 * r()))
    if (i % 3 === 0) things.pole(p1, p2, 0.014, 0.015, tint(clay, 0.89), 6)
  }
  // Fallen, curling leaves reach a little farther into the room every year.
  for (let i = 0; i < 97; i++) {
    const x = (r() - 0.5) * 8.04,
      z = -2.83 + 2.65 * r() ** 2,
      a = TAU * r()
    const root = P(x, 0.049 + r() * 0.014, z),
      l = 0.033 + 0.137 * r()
    const centre = radial(root, l * 0.49, a, l * 0.18)
    const color = tint([rgb(0xd39129), rgb(0x99713e), rgb(0x756732)][i % 3], 0.5 + 0.66 * r())
    for (const sign of [-1, 1]) {
      things.face(
        root,
        radial(centre, 0.31 * l, a + sign * 1.57, -0.12 * l),
        radial(root, l, a, 0.058 * l),
        centre,
        color,
      )
    }
  }
  return { wood, stone, things, ivy }
}
