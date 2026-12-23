import { workingBank, guideSlope, type BridgeReach } from '../world/bridge'
import { bridgeTop } from './bridge'
import { houseExit, houseBounds } from '../world/housePlan'
import type { XZ } from './math'
import { distance } from './math'
import { sites, grove, roadway } from '../world/landmarks'
import { onBank, onPath, middle, REGION, FARM, LOG } from '../world/basin'
import type { Tap, Save, Chapter, Site, Actor } from './chapter'
import { available, flowing } from './chapter'
import raw from './chapter.json'

export const chapter = raw as unknown as Chapter
export const chapterName = chapter.title
export const intro = [
  'When the valley dried up, the people disappeared.',
  'Their AI kept filling the fields with things nobody needed.',
  'The rain has come back. My family’s roots are still dry.',
]
export const names = { cedar: 'Cedar', redwood: 'Redwood' } as const
export function companion(id: keyof typeof names) {
  return id === 'cedar' ? names.redwood : names.cedar
}
export function lineFor(id: Actor, line: string) {
  return line.replace('{hero}', names[id])
}
export const voices = {
  first: '{hero}, can you hear the creek? It’s gone quiet here.',
  farm: 'All those trays. Every one marked for the same delivery.',
  brace: 'That stone will hold the branch up now.',
  peel: 'That’s better. Look how the water slips past the stones.',
  flow: 'I hear it, {hero}. Water under the road!',
  take: 'There’s room for one more in our grove.',
  guide: 'My roots can feel yours again.',
  home: 'Right here, in the hollow by the old redwood.',
  sow: 'You and me, {hero}. And now, one more.',
} as const
// Short exchanges are tied to places on this walk. They never block input.
export const exchanges = [
  [32, 'Cedar', 'The city lights finally went out. I can see the stars again.'],
  [79, 'Redwood', 'Do you see the old apple trees? The ditch begins just beyond them.'],
  [202, 'Cedar', 'I remember this sound. You used to hold a branch over me when it rained.'],
  [248, 'Redwood', 'When you were a seed, this creek carried you right to my roots.'],
  [302, 'companion', 'Look where the water slows. Something’s caught in the reeds.'],
  [376, 'hero', 'Hold on, little seed. I know a good place for you.'],
] as const

export function speaker(id: Actor, who: (typeof exchanges)[number][1]) {
  return who === 'hero' ? names[id] : who === 'companion' ? companion(id) : who
}

export type Channel = 'rill0' | 'rill1' | 'rill2'
export type Verb = Tap | Channel
export interface Goal {
  id: Verb
  name: string
  prompt: string
  action: 'brace' | 'reach' | 'plant'
  pos: XZ
  range: number
  objective: string
  hint: string
}
const task = (id: Tap, name: string, action: Goal['action'], objective: string, hint: string): Goal => ({
  id,
  name,
  pos: id === 'peel' ? workingBank : sites[id],
  range: id === 'peel' ? 0.32 : id === 'sow' ? 2.7 : 3.28,
  action,
  objective,
  hint,
  prompt: chapter.actions[id].prompt,
})
const waters: Goal[] = [
  task(
    'peel',
    'Old culvert',
    'reach',
    'Follow the creek to the arch',
    'Follow the creek to the stone arch. From the bank, drag the alder by its free end.',
  ),
  task(
    'brace',
    'Orchard ditch',
    'brace',
    'Lift the fallen fork',
    'Cross the shallows to the orchard. Brace your roots at the flat stone beneath the forked branch.',
  ),
]
export const bend = task(
  'take',
  'Reed bend',
  'reach',
  'Find the winged seed',
  'Follow the current downstream. A pale seed is caught in the reeds on the right bank.',
)
export const home = task(
  'sow',
  'Old redwood hollow',
  'plant',
  'Plant beside the old redwood',
  'Find the crescent of wet soil under the arch of the old redwood’s roots.',
)
export const channels: Goal[] = grove.map((_, i) => ({
  id: ('rill' + i) as Channel,
  name: ['Ash clearing', 'Alder shallows', 'The family grove'][i],
  pos: onBank([416, 458, 507][i], 0.45, i === 1 ? -1 : 1),
  range: 3.2,
  prompt: 'Guide water to the ' + ['ash', 'alder', 'grove'][i],
  action: 'brace',
  objective: ['Water the ash', 'Reach the far bank', 'Bring the creek home'][i],
  hint: [
    'Brace at the root by the water. It runs uphill to a thirsty ash.',
    'Wade across or use the stepping stones. Brace where the alder’s root meets the creek.',
    'On the right bank, find the last dry root below the old redwood and guide the water up to the grove.',
  ][i],
}))
export const goals = [...waters, bend, ...channels, home]

export function choices(s: Save, mask: number, player: Actor = 'cedar') {
  const taps = available(s, player, player)
  if (!flowing(s)) return waters.filter((g) => taps.includes(g.id as Tap))
  if (s.seed === 'planted') return []
  const dry = channels.filter((_, i) => !(mask & (1 << i)))
  return [...(s.seed === 'waiting' ? [bend] : []), ...dry, ...(s.seed === 'held' && mask === 7 ? [home] : [])]
}
export function nearestGoal(s: Save, mask: number, p: XZ, near = true, player: Actor = 'cedar') {
  const c = choices(s, mask, player)
  const sorted = c
    .filter((g) => distance(g.pos, p) < (near ? g.range : 23))
    .sort((a, b) => distance(p, a.pos) - distance(p, b.pos))
  return sorted[0] ?? (near ? undefined : c[0])
}
export const visits: Record<Site, XZ> = {
  furrow: sites.brace,
  pipe: sites.peel,
  bend: sites.take,
  shelter: sites.sow,
}
export function location(p: XZ) {
  let s = -p.z
  if (houseBounds(p, 1.5)) return 'Orchard farmhouse'
  if (distance(p, FARM) < 24) return 'The nursery'
  if (s < 42) return 'Rain meadow'
  if (s < 94) return 'The windfall'
  if (s < 140) return 'Orchard ditch'
  if (s < 192) return 'Old culvert'
  if (s < 265) return 'Fern wood'
  if (s < 366) return 'Reed bend'
  if (s < 465) return 'Ash clearing'
  if (s < 504) return 'Alder shallows'
  return 'Old redwood hollow'
}

// An optional compass follows the accessible side of the stream, including
// the earth ramp over the culvert. The guide can steer while forward is held.
export function lead(p: XZ, goal: Goal, reach?: BridgeReach): XZ {
  const exit = houseExit(p)
  if (exit) return exit
  const s = -p.z,
    target = -goal.pos.z
  // Align to the opening on the creek side before crossing the windfall.
  // Looking twelve metres ahead on this particular bend can put the player
  // against the uphill end even after the timber has been moved.
  if (target > REGION.log + 5 && s >= REGION.log - 16 && s < REGION.log + 2.6)
    return { x: LOG.x - 0.13, z: -REGION.log + (s < REGION.log - 3 ? 1.54 : -4.1) }
  // Leave the deck by the right bank before resuming downstream guidance.
  // The two routes occupy the same plan coordinates at different heights.
  const deck = bridgeTop(p.x, p.z)
  if (Number.isFinite(deck) && 'y' in p && typeof p.y === 'number' && p.y >= deck - 0.24)
    return { x: roadway + 6.4, z: -REGION.dam }
  // From the low channel stay on the bed until the far spring of the
  // arch is behind us. Cutting across a steep stone wing traps the guide.
  const across = Math.sign(target - REGION.dam)
  // The side-step clearance test describes the approach from the inlet.
  // On the way back to the orchard keep the surveyed through-lane. A
  // nearer gap at the outlet may end at the diagonal tip of the alder.
  const passage = across > 0 ? reach?.guideLane(p.x, p.z) : reach?.passage
  const progress = (s - REGION.dam) * across
  if (
    Math.abs(target - REGION.dam) > 5 &&
    progress > (passage === undefined ? -7.5 : -8.4) &&
    progress < 3.25 &&
    Math.abs(p.x - roadway) < 3.15
  ) {
    // When the far end still crosses the approach, line up with the
    // side gap first. A diagonal straight at the arch catches the beam.
    if (passage !== undefined && Math.abs(passage - roadway) > 0.6 && progress < -5.25) {
      const side = Math.abs(p.x - passage)
      if (side > 0.08) return { x: passage, z: p.z - across * guideSlope * side }
    }
    return { x: passage ?? roadway, z: -REGION.dam + (progress < -3.25 ? 3.05 : -4.2) * across }
  }
  if (Math.min(s, target) < REGION.dam && Math.max(s, target) > REGION.dam) {
    if (Math.abs(s - REGION.dam) < 8 && p.x < middle(s) + 4)
      return onPath(REGION.dam + Math.sign(REGION.dam - s) * 3)
  }
  if (Math.abs(target - s) < 17) return goal.pos
  const ahead = s + Math.sign(target - s) * 12
  const left = goal.pos.x < middle(target)
  if (left && target < 160 && s < 160 && s > 85) return onBank(ahead, 3.2, -1)
  if (left && Math.abs(target - s) < 40) return onBank(ahead, 1.3, -1)
  return onPath(ahead)
}
