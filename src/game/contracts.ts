import type { Point, XZ } from './math'

export const STEP = 1 / 60
export const WORLD_ID = 'rain-creek' as const
export const CEDAR = 'cedar' as const
export type Action = 'jump' | 'root' | 'reach' | 'plant' | 'look' | 'listen'
/** Local pointer input. A grip selects a material point along one member.
 * The desired translation is relative to that point at press time. */
export interface Grip {
  id: string | number
  u: number
  start: boolean
  offset: Point
}
export interface Intent {
  move: XZ
  yaw: number
  jump: boolean
  brace: boolean
  reach: boolean
  plant: boolean
  sprint: boolean
  tap: boolean
  /** Pressing a projected fork supplies its id. Simulation rechecks the target. */
  hook?: number
  grip?: Grip
  /** Signed fraction of the available throw speed, consumed on release. */
  flick?: number
  /** Continuous touch hold. Do not extend it with a keyboard tap pulse. */
  touchBrace?: boolean
  /** Live horizontal camera half-angle in first person. Never saved. */
  aimWidth?: number
  cancelReach?: boolean
  reachPressed?: boolean
  /** A held grip ended and the next press arrived in the same input sample. */
  reachRestart?: boolean
  /** Physical press duration. Optional for fixed-step replays without a DOM clock. */
  reachRelease?: 'tap' | 'hold'
}
export const rest = (): Intent => ({
  move: { x: 0, z: 0 },
  yaw: 0,
  jump: false,
  brace: false,
  reach: false,
  plant: false,
  sprint: false,
  tap: false,
})
export interface Actor extends Point {
  id: typeof CEDAR
  vx: number
  vy: number
  vz: number
  yaw: number
  grounded: boolean
  gait: number
  sprinting: boolean
  braking: boolean
  grip: number
  extension: number
  strain: number
  coyote: number
  jumpBuffer: number
  impact: number
  growth: number
  growthGoal: number
}
export interface Cylinder extends XZ {
  riverside?: boolean
  r: number
  base: number
  height: number
}
export interface Barrier {
  a: XZ
  b: XZ
  r: number
  height: number
  tag: 'fallen' | 'fence' | 'wall' | 'farm'
}
export interface Surface {
  floor: (x: number, z: number) => number
  cylinders: (x: number, z: number) => readonly Cylinder[]
  barriers: readonly Barrier[]
}
export type View = { yaw: number; pitch: number; first: boolean }
export interface LocalCommand {
  route: 'solo'
  actor: typeof CEDAR
  intent: Intent
}
export interface SharedCommand {
  route: 'shared'
  actor: string
  sequence: number
  world: typeof WORLD_ID
  revision: number
  tick: number
  intent: Intent
}
export type Command = LocalCommand | SharedCommand
