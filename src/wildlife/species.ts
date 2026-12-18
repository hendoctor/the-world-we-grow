import type { Point, XZ } from '../game/math'

export const kinds = ['deer', 'fox', 'bear', 'rabbit'] as const
export type Species = (typeof kinds)[number]
export type Vector = [number, number, number]
export type Pair = [number, number]
// Local +x faces the muzzle, +y up, +z the animal's right flank.
// Joint centres, feet and cranium are in metres, never screen pixels.
export type Limb = {
  // hip/shoulder, stifle/elbow, hock/carpus, ankle and lateral offsets
  chain: [Pair, Pair, Pair, Pair]
  sides: [number, number, number, number]
  toe: number
  lift: number
}
export interface Anatomy {
  name: string
  shoulders: number
  radius: number
  neck: Vector
  throat: number
  head: number
  chin: number
  tilt: number
  rest: number
  tail: [number, number, number]
  eye: Vector
  ear: Vector
  front: Limb
  hind: Limb
  coat: number
  spacing: number
  scale: number
}
export const anatomy: Record<Species, Anatomy> = {
  deer: {
    name: 'White-tailed deer',
    shoulders: 1.04,
    radius: 0.46,
    neck: [0.372, 0.845, 0],
    throat: 0.594,
    head: 0.307,
    chin: 0.07,
    tilt: 0.728,
    rest: -0.466,
    tail: [-0.554, 0.908, 0.244],
    eye: [0.089, 0.026, 0.078],
    ear: [-0.004, 0.095, 0.048],
    front: {
      chain: [
        [0.35, 0.817],
        [0.255, 0.573],
        [0.326, 0.329],
        [0.313, 0.093],
      ],
      sides: [0.122, 0.115, 0.102, 0.104],
      toe: 0.11,
      lift: 0.073,
    },
    hind: {
      chain: [
        [-0.397, 0.866],
        [-0.284, 0.617],
        [-0.493, 0.371],
        [-0.448, 0.088],
      ],
      sides: [0.119, 0.131, 0.109, 0.113],
      toe: 0.108,
      lift: 0.077,
    },
    coat: 0.45,
    spacing: 0.18,
    scale: 1,
  },
  fox: {
    name: 'Red fox',
    shoulders: 0.407,
    radius: 0.26,
    neck: [0.2, 0.327, 0],
    throat: 0.202,
    head: 0.186,
    chin: 0.029,
    tilt: 0.54,
    rest: -0.19,
    tail: [-0.278, 0.335, 0.565],
    eye: [0.063, 0.018, 0.0525],
    ear: [-0.006, 0.064, 0.039],
    front: {
      chain: [
        [0.187, 0.339],
        [0.143, 0.231],
        [0.17, 0.129],
        [0.17, 0.043],
      ],
      sides: [0.064, 0.06, 0.049, 0.045],
      toe: 0.066,
      lift: 0.036,
    },
    hind: {
      chain: [
        [-0.209, 0.33],
        [-0.152, 0.218],
        [-0.286, 0.136],
        [-0.264, 0.042],
      ],
      sides: [0.06, 0.065, 0.054, 0.049],
      toe: 0.067,
      lift: 0.036,
    },
    coat: 0.66,
    spacing: 0.094,
    scale: 0.65,
  },
  bear: {
    name: 'American black bear',
    shoulders: 0.955,
    radius: 0.66,
    neck: [0.463, 0.714, 0],
    throat: 0.451,
    head: 0.36,
    chin: 0.082,
    tilt: 0.235,
    rest: -0.294,
    tail: [-0.699, 0.696, 0.085],
    eye: [0.128, 0.045, 0.124],
    ear: [-0.016, 0.129, 0.098],
    front: {
      chain: [
        [0.391, 0.743],
        [0.293, 0.494],
        [0.422, 0.306],
        [0.404, 0.117],
      ],
      sides: [0.182, 0.192, 0.169, 0.173],
      toe: 0.181,
      lift: 0.079,
    },
    hind: {
      chain: [
        [-0.449, 0.77],
        [-0.354, 0.506],
        [-0.564, 0.29],
        [-0.528, 0.089],
      ],
      sides: [0.19, 0.175, 0.161, 0.159],
      toe: 0.206,
      lift: 0.081,
    },
    coat: 0.85,
    spacing: 0.26,
    scale: 1.23,
  },
  rabbit: {
    name: 'Eastern cottontail',
    shoulders: 0.202,
    radius: 0.17,
    neck: [0.077, 0.133, 0],
    throat: 0.09,
    head: 0.093,
    chin: 0.027,
    tilt: 0.71,
    rest: -0.36,
    tail: [-0.178, 0.091, 0.061],
    eye: [0.034, 0.014, 0.042],
    ear: [-0.015, 0.047, 0.018],
    front: {
      chain: [
        [0.088, 0.145],
        [0.054, 0.089],
        [0.092, 0.048],
        [0.102, 0.029],
      ],
      sides: [0.038, 0.036, 0.032, 0.032],
      toe: 0.045,
      lift: 0.014,
    },
    hind: {
      chain: [
        [-0.108, 0.157],
        [-0.049, 0.071],
        [-0.155, 0.042],
        [-0.063, 0.024],
      ],
      sides: [0.04, 0.052, 0.049, 0.048],
      toe: 0.059,
      lift: 0.021,
    },
    coat: 0.97,
    spacing: 0.06,
    scale: 0.35,
  },
}
export const joint = {
  body: 0,
  neck: 1,
  skull: 2,
  jaw: 3,
  ear: 4,
  eye: 6,
  tail: 8,
  nose: 11,
  leg: 12,
  count: 28,
} as const
export const limb = (m: Anatomy, k: number) => (k < 2 ? m.front : m.hind)
export const side = (k: number) => (k % 2 === 0 ? -1 : 1)
export const mount = (l: Limb, k: number, j: number): Vector => [
  l.chain[j][0],
  l.chain[j][1],
  l.sides[j] * side(k),
]
export type Activity = 'browse' | 'listen' | 'wander' | 'rest' | 'watch' | 'freeze' | 'withdraw' | 'shelter'
export interface Visitor extends Point {
  kind: Species
  mark: number
  yaw: number
  speed: number
  turn: number
  age: number
  phase: number
  motion: number
  gallop: number
  gaze: number
  ears: number
  graze: number
  alert: number
  crouch: number
  seed: number
  still: number
  mode: Activity
}
export interface Presence extends XZ {
  vx: number
  vz: number
  y: number
  grounded: boolean
  impact: number
}
export const restAnimal = (kind: Species, at: XZ, yaw: number, mark = 0, seed = 0): Visitor => ({
  ...at,
  y: 0,
  yaw,
  kind,
  mark,
  seed,
  mode: 'browse',
  speed: 0,
  turn: 0,
  age: 0,
  phase: 0,
  motion: 0,
  gallop: 0,
  gaze: 0,
  ears: 0,
  graze: 0,
  alert: 0,
  crouch: 0,
  still: 0,
})
