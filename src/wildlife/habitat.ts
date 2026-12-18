import type { Species } from './species'
import type { XZ } from '../game/math'

export interface Range {
  name: string
  kind: Species
  home: XZ
  heading: number
  mark: number
  cell: number
  span: number
}
const site = (name: string, kind: Species, mark: number, x: number, s: number, heading: number): Range => ({
  name,
  kind,
  mark,
  home: { x, z: -s },
  heading,
  cell: kind === 'rabbit' ? 0.425 : kind === 'fox' ? 0.65 : kind === 'deer' ? 0.82 : 1.06,
  span: kind === 'rabbit' ? 16 : kind === 'fox' ? 21 : kind === 'deer' ? 26 : 30,
})
// A small number of residents. Time changes their activities and the
// places they use within these ranges, never the player's chapter.
export const ranges: Range[] = [
  site('Alder bank', 'deer', 11, 7.24, 15.72, 1.45),
  site('Bramble patch', 'rabbit', 21, 5.14, 31.73, -1.68),
  site('Bramble patch', 'rabbit', 22, 6.44, 32.76, -1.19),
  site('Mill bend', 'fox', 31, 24.78, 80.35, -1.24),
  site('Upper orchard', 'bear', 41, -34.56, 135.74, 1.33),
  site('Pine ledge', 'deer', 51, 18.31, 217.61, -1.85),
  site('Dry meadow', 'rabbit', 61, 1.49, 311.3, 1.7),
  site('Dry meadow', 'rabbit', 62, 2.61, 312.18, 0.6),
  site('Alder run', 'fox', 71, -5.54, 371.5, -1.49),
  site('Far bluff', 'bear', 81, -18.2, 488.6, 0.34),
]
export const fadedAt: Record<Species, number> = { deer: 76, rabbit: 37, fox: 58, bear: 83 }
export const personal: Record<Species, number> = { deer: 6.4, rabbit: 2.16, fox: 4.34, bear: 13.6 }
export const listenAt: Record<Species, number> = { deer: 15.6, rabbit: 5.75, fox: 12.5, bear: 25 }
export const sprint: Record<Species, number> = { deer: 4.97, rabbit: 3.28, fox: 3.41, bear: 2.02 }
export const stroll: Record<Species, number> = { deer: 0.745, rabbit: 0.52, fox: 1.04, bear: 0.587 }
