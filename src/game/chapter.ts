// The World We Grow · creek v1. No timers, I/O, global state or avatar simulation.
export type Site = 'furrow' | 'pipe' | 'bend' | 'shelter'
export type Actor = 'cedar' | 'redwood'
export type Tap = 'brace' | 'peel' | 'take' | 'sow'
export type Phase = 'intro' | 'listen' | 'trace' | 'open' | 'carry' | 'plant' | 'roam'
export type Weather = 'still' | 'gather' | 'shower' | 'drain'
type Feedback = { effect: string; caption: string }
type Action<S extends Site, I extends 'enter' | 'tap'> = Feedback & {
  site: S
  input: I
  prompt: string
  cue: string
}
type Beat<P extends Phase> = { phase: P; seconds: number; hint: string }
type Moment<W extends Weather> = { stage: W; cue: string; caption: string; response: string }

export interface Chapter {
  id: 'canopy.creek'
  version: 1
  title: string
  targetMinutes: 10
  intro: readonly { seconds: number; image: string; sound: string; caption: string }[]
  beats: readonly [Beat<'listen'>, Beat<'trace'>, Beat<'open'>, Beat<'carry'>, Beat<'plant'>]
  discoveries: readonly { site: 'furrow'; cue: string }[]
  remaining: { brace: string; peel: string }
  actions: {
    farm: Action<'furrow', 'enter'>
    brace: Action<'furrow', 'tap'>
    peel: Action<'pipe', 'tap'>
    take: Action<'bend', 'tap'>
    sow: Action<'shelter', 'tap'>
  }
  flow: Feedback
  cycle: readonly [Moment<'still'>, Moment<'gather'>, Moment<'shower'>, Moment<'drain'>]
}

export type Command =
  | { kind: 'start'; actor: Actor }
  | { kind: 'enter'; actor: Actor; site: Site }
  | { kind: 'tap'; actor: Actor; site: Site; action: Tap }
export type Effect = 'start' | 'farm' | Tap | 'flow' | Weather
export type Save = Readonly<{
  id: Chapter['id']
  version: 1
  started: boolean
  heard: boolean
  farm: boolean
  brace: boolean
  peel: boolean
  seed: 'waiting' | 'held' | 'planted'
  weather: Weather
  last: Site | null
}>
export type Result = { state: Save; effects: Effect[] }

const sites: Site[] = ['furrow', 'pipe', 'bend', 'shelter']
const weather: Weather[] = ['still', 'gather', 'shower', 'drain']
export const initial: Save = Object.freeze({
  id: 'canopy.creek',
  version: 1,
  started: false,
  heard: false,
  farm: false,
  brace: false,
  peel: false,
  seed: 'waiting',
  weather: 'still',
  last: null,
})

export function flowing(s: Save) {
  return s.brace && s.peel
}
export function phase(s: Save): Phase {
  if (!s.started) return 'intro'
  if (s.seed === 'planted') return 'roam'
  if (s.seed === 'held') return 'plant'
  if (flowing(s)) return 'carry'
  if (s.brace || s.peel || s.farm) return 'open'
  return s.heard ? 'trace' : 'listen'
}

export function hint(c: Chapter, s: Save): string | null {
  const current = phase(s)
  if (current === 'open' && s.peel) return c.remaining.brace
  if (current === 'open' && s.brace) return c.remaining.peel
  return c.beats.find((b) => b.phase === current)?.hint ?? null
}

// Both tasks can be attempted immediately.
// The solo host supplies the player role. The original companion rules
// remain valid for older callers and the serialized chapter stays unchanged.
export function available(s: Save, actor: Actor, player: Actor = 'cedar'): Tap[] {
  if (!s.started || s.seed === 'planted') return []
  if (flowing(s)) return actor === player ? [s.seed === 'held' ? 'sow' : 'take'] : []
  const tasks: Tap[] = []
  if (!s.brace) tasks.push('brace')
  if (!s.peel) tasks.push('peel')
  return tasks
}

export function step(c: Chapter, s: Save, e: Command, player: Actor = 'cedar'): Result {
  const same: Result = { state: s, effects: [] }
  if (e.actor !== 'cedar' && e.actor !== 'redwood') return same
  if (e.kind === 'start') {
    return e.actor !== player || s.started ? same : { state: { ...s, started: true }, effects: ['start'] }
  }
  if (!s.started || !sites.includes(e.site)) return same
  if (e.kind === 'enter') {
    if (s.seed === 'planted') {
      if (e.actor !== player || e.site === s.last) return same
      const next = c.cycle[(weather.indexOf(s.weather) + 1) % c.cycle.length]!.stage
      return { state: { ...s, last: e.site, weather: next }, effects: [next] }
    }
    if (e.site === 'furrow' && !s.farm) return { state: { ...s, farm: true }, effects: ['farm'] }
    if (e.site === 'pipe' && !s.heard) return { state: { ...s, heard: true }, effects: [] }
    return same
  }
  if (
    e.kind !== 'tap' ||
    !available(s, e.actor, player).includes(e.action) ||
    c.actions[e.action].site !== e.site
  )
    return same
  if (e.action === 'take') return { state: { ...s, seed: 'held' }, effects: ['take'] }
  if (e.action === 'sow') return { state: { ...s, seed: 'planted', last: 'shelter' }, effects: ['sow'] }
  const effects: Effect[] = []
  if (!s.farm && e.action === 'brace') effects.push('farm')
  const state: Save =
    e.action === 'brace' ? { ...s, farm: true, brace: true } : { ...s, heard: true, peel: true }
  effects.push(e.action)
  if (flowing(state)) effects.push('flow')
  return { state, effects }
}

// Reject corrupt or incompatible snapshots. The host retains the previous valid one.
export function validSave(value: unknown): value is Save {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const s = value as Save
  if (
    s.id !== initial.id ||
    s.version !== 1 ||
    !weather.includes(s.weather) ||
    ![s.started, s.heard, s.farm, s.brace, s.peel].every((x) => typeof x === 'boolean') ||
    !['waiting', 'held', 'planted'].includes(s.seed)
  )
    return false
  if (!s.started && (s.heard || s.farm)) return false
  if ((s.brace && !s.farm) || (s.peel && !s.heard)) return false
  if (!flowing(s) && s.seed !== 'waiting') return false
  if (s.seed !== 'planted') return s.last === null && s.weather === 'still'
  return s.last !== null && sites.includes(s.last)
}
