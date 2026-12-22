import type { Feedback } from '../game/adventure'
import type { Hero } from '../game/contracts'
import { clamp, random } from '../game/math'
import type { ContactTrail } from '../game/response'
import type { Footprint } from '../game/steps'
import { variations, type Color, type Voice } from './palette'

type Channel = 'voice' | 'sole' | 'brush' | 'water' | 'shore'
export type Note = {
  hero: Hero
  color: Color
  channel: Channel
  take: number
  gain: number
  pan: number
  rate: number
}
const materials = {
  earth: ['dirt', 'dirtLand'],
  moss: ['grass', 'grassLand'],
  stone: ['rock', 'rockLand'],
  boards: ['wood', 'woodLand'],
  timber: ['wood', 'woodLand'],
  water: ['wade', 'waterLand'],
} as const
const lines: Partial<Record<Feedback['kind'], Voice>> = {
  surprise: 'surprise',
  jump: 'jump',
  flip: 'flip',
  grip: 'effort',
  brace: 'effort',
  climb: 'climb',
  mantle: 'climb',
  lift: 'effort',
  peel: 'cheer',
  sow: 'cheer',
  take: 'wonder',
  throw: 'cheer',
  bloom: 'wonder',
  rolled: 'cheer',
}
const loudness: Record<Voice, number> = {
  jump: 0.195,
  flip: 0.204,
  climb: 0.111,
  cheer: 0.146,
  wonder: 0.129,
  effort: 0.082,
  surprise: 0.079,
}
export function terrain(f: Footprint, land: boolean): Color | undefined {
  // The measured surface strike is the one and only wet landing.
  if (f.surface === 'water') return land ? undefined : f.sprint ? 'dash' : 'wade'
  return materials[f.surface][land ? 1 : 0]
}

// One instance per audio output. All cooldowns use the audio clock, including
// when several ticks arrive in one frame. They never suppress a valid air kick.
export class FoleyDirector {
  private rand = random(61411)
  private previous = new Map<string, number>()
  private next = { voice: -1, sole: -1, brush: -1, water: -1, shore: -1 }
  private trail?: ContactTrail
  private wetAt = -1
  private brushAt = -1
  private lastJump = -1
  private lastFlip = -1
  private lastVoice = -1
  private note(hero: Hero, color: Color, channel: Channel, gain: number, pan: number): Note {
    const key = hero + color
    const last = this.previous.get(key)
    let take = Math.floor(this.rand() * (last === undefined ? variations : variations - 1))
    if (last !== undefined && take >= last) take++
    this.previous.set(key, take)
    const rate = 0.976 + 0.048 * this.rand()
    return {
      hero,
      color,
      channel,
      take,
      gain: gain * (0.94 + 0.06 * this.rand()),
      pan: clamp(pan, -0.78, 0.78),
      rate,
    }
  }
  cue(hero: Hero, event: Feedback, t: number): Note | undefined {
    const { kind, foot } = event
    if (foot) {
      if (kind === 'water-in' || kind === 'water-out') {
        if (t < this.next.shore || t < this.next.water) return
        this.next.shore = t + 0.24
        this.next.sole = t + 0.106
        return this.note(
          hero,
          kind === 'water-in' ? 'enter' : 'exit',
          'shore',
          0.077 + 0.075 * clamp(foot.speed / 5),
          0.047,
        )
      }
      const land = kind === 'land'
      if (!land && t < this.next.sole) return
      const color = terrain(foot, land)
      if (!color) return
      this.next.sole = t + (land ? 0.122 : 0.092)
      const wet = foot.surface === 'water'
      const meter = clamp(foot.speed / 7)
      const gain = land
        ? 0.083 + 0.122 * clamp(foot.impact / 7)
        : wet
          ? 0.055 + 0.064 * meter + 0.037 * clamp(foot.depth / 0.36)
          : 0.046 + 0.065 * meter
      return this.note(hero, color, 'sole', gain, foot.side * 0.184)
    }
    const line = lines[kind]
    if (!line) return
    if (line === 'jump' || line === 'flip') {
      if (line === 'jump') {
        if (t - this.lastJump < 0.18) return
        this.lastJump = t
      } else {
        if (t - this.lastFlip < 0.18) return
        this.lastFlip = t
      }
      this.next.sole = t + 0.106
    } else if (t < this.next.voice) return
    if (t === this.lastVoice && line !== 'flip') return
    this.lastVoice = t
    this.next.voice = t + (line === 'effort' || line === 'climb' ? 0.85 : 0.49)
    return this.note(hero, line, 'voice', loudness[line], (this.rand() - 0.5) * 0.16)
  }
  // Silence consumes transients too. Resuming must not replay the
  // surface entry that was already heard, or one crossed while muted.
  silence(trail: ContactTrail) {
    this.trail = trail
    this.wetAt = this.brushAt = trail.now
  }
  // Distance-based wakes drive graphics continuously. Feet are played at
  // gait crossings. Only the launch/entry impulses and plant brush come
  // directly from the trail, at most once each per update.
  contacts(hero: Hero, trail: ContactTrail, x: number, z: number, yaw: number, t: number) {
    const notes: Note[] = []
    if (this.trail !== trail || this.wetAt > trail.now || this.brushAt > trail.now) {
      this.trail = trail
      this.wetAt = this.brushAt = -1
    }
    const pan = (dx: number, dz: number) => dx * Math.cos(yaw) + dz * Math.sin(yaw)
    const hit = trail.audibleWater(this.wetAt)
    if (hit) {
      this.wetAt = hit.at
      if (hit.motion === 'landing' || hit.motion === 'launch') {
        const landing = hit.motion === 'landing'
        this.next.water = t + 0.128
        this.next.sole = t + 0.127
        const side = pan(hit.position.x - x, hit.position.z - z) * 0.72
        notes.push(
          this.note(hero, landing ? 'waterLand' : 'launch', 'water', 0.067 + 0.155 * hit.amplitude, side),
        )
      }
    }
    const stem = trail.plants.at(-1)
    if (stem?.brush && stem.at > this.brushAt && trail.now - stem.at < 0.15) {
      this.brushAt = stem.at
      if (t >= this.next.brush) {
        const { strength, dx, dz } = stem.brush
        this.next.brush = t + 0.173
        const amount = strength * (0.22 + 0.78 * stem.amplitude)
        notes.push(this.note(hero, 'leaves', 'brush', 0.127 * amount, pan(dx, dz)))
      }
    }
    return notes
  }
}
