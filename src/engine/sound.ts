import { createCreekAudio } from './creek-audio.mjs'
import { distance, clamp, random } from '../game/math'
import type { Adventure, Feedback } from '../game/adventure'
import { renderTake, sampleRate } from './palette'
import { FoleyDirector, type Note } from './foley'
import { flowing } from '../game/chapter'
import { middle, bankDistance } from '../world/basin'
import { sites } from '../world/landmarks'
import type { Resident, Wildlife } from '../wildlife/ecology'
import { foley } from '../wildlife/foley'

export class Soundscape {
  private context?: AudioContext
  private output?: GainNode
  private sound?: ReturnType<typeof createCreekAudio>
  private scratch?: AudioBuffer
  private rand = random(9814)
  private level = 0.73
  private time = 0
  private nextKnock = 0
  private director = new FoleyDirector()
  private takes = new Map<string, AudioBuffer>()
  private live = new Map<Note['channel'], { source: AudioBufferSourceNode; gain: GainNode; at: number }>()
  private lastFoley = -1
  private heard = new WeakMap<Resident, number>()
  private playing = false
  get active() {
    return this.context?.state === 'running' && this.playing && this.level > 0
  }
  private build() {
    const ctx = (this.context = new AudioContext())
    const output = (this.output = ctx.createGain())
    output.gain.value = 0
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -13
    compressor.ratio.value = 4
    output.connect(compressor).connect(ctx.destination)
    this.sound = createCreekAudio({ context: ctx, destination: output })
    const noise = (this.scratch = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate))
    const a = noise.getChannelData(0)
    for (let i = 0; i < a.length; i++) a[i] = 2 * this.rand() - 1
  }
  private selection = 0
  private previewAt = -1
  /** A single hollow wood tap from a deliberate choice. Leave the creek
   * stopped, and do not dispatch a gameplay cue or an objective sound. */
  async greeting(id: Note['hero'], volume: number) {
    if (!volume || this.playing) return
    const selection = ++this.selection
    try {
      if (!this.context) this.build()
      const ctx = this.context!
      if (ctx.state !== 'running') await ctx.resume()
      if (selection !== this.selection || this.playing || ctx.currentTime - this.previewAt < 0.15) return
      this.previewAt = ctx.currentTime
      const gain = this.output!.gain
      gain.cancelScheduledValues(ctx.currentTime)
      gain.setTargetAtTime(clamp(volume) * 0.82, ctx.currentTime, 0.012)
      const f = id === 'cedar' ? 612 : 407
      const pan = id === 'cedar' ? -0.21 : 0.21
      this.tone(f * 1.045, f, 0.22, 0.105, pan, 0.018)
      this.tone(f * 0.505, f * 0.49, 0.16, 0.088, pan, 0.012)
      this.tone(f * 2.65, f * 2.46, 0.082, 0.028, pan, 0.01)
      this.hiss(1600, 0.085, 0.018, pan, 0.008)
    } catch {
      /* Silent selection is always available. */
    }
  }
  async play(level = this.level) {
    this.selection++
    this.level = level
    if (!level) {
      this.pause()
      return
    }
    if (!this.context) this.build()
    this.playing = true
    this.volume(level)
    await this.sound!.start()
  }
  volume(v: number) {
    this.level = clamp(v)
    if (this.output && this.context)
      this.output.gain.setTargetAtTime(this.playing ? this.level : 0, this.context.currentTime, 0.044)
  }
  pause() {
    this.selection++
    this.playing = false
    this.volume(this.level)
    this.sound?.stop()
    for (const part of this.live.values()) part.source.stop(this.context!.currentTime + 0.025)
    this.live.clear()
  }
  update(game: Adventure, rain: number, t: number, wildlife: Wildlife) {
    if (!this.active || !this.sound) {
      this.director.silence(game.contacts.bodies.trail)
      return
    }
    if (t - this.time < 0.083) return
    this.time = t
    const a = game.actor
    for (const row of wildlife.residents) {
      const { animal, lastTouch } = row
      // Do not replay a queue of old footfalls after pausing or missing
      // frames. Only the newest nearby step can be heard.
      if (lastTouch < 0 || this.heard.get(row) === lastTouch) continue
      this.heard.set(row, lastTouch)
      if (animal.age - lastTouch > 0.15) continue
      const f = foley(animal, a, game.view.yaw, row.perceived.sight)
      if (!f) continue
      const { hz, span, gain, pan } = f
      this.hiss(hz * (0.85 + 0.33 * this.rand()), span, gain, pan)
      this.hiss(2860 + 880 * this.rand(), span * 1.17, gain * 0.335, pan, 0.022)
    }
    const s = -a.z
    const dx = middle(s) - a.x
    const creek = Math.max(0, bankDistance(a.x, a.z))
    const open = flowing(game.story)
    const { trail, reach } = game.contacts.bodies
    const local = reach ? clamp((13 - Math.abs(s - reach.field.channel.throat)) / 7) : 0
    const rush =
      (open ? 1 : 0.31) * (1 - local) +
      (0.19 + 0.77 * (reach?.field.flux ?? 0) + 0.24 * (reach?.surge ?? 0)) * local
    for (const note of this.director.contacts(
      a.id,
      trail,
      a.x,
      a.z,
      game.view.yaw,
      this.context!.currentTime,
    ))
      this.perform(note)
    const gain = (!game.water ? 0 : rush) / (1 + creek * 0.28)
    this.sound.setFlow(Math.round(gain * 100) / 100)
    this.sound.setPan(clamp(Math.cos(game.view.yaw) * dx * 0.39, -1, 1))
    this.sound.setShelter(clamp(1 - rain, 0.0, 0.84))
    if ((reach?.field.flux ?? (open ? 1 : 0)) < 0.45 && distance(a, sites.peel) < 22 && this.nextKnock < t) {
      const amount = 0.13 / (1 + 0.3 * distance(a, sites.peel))
      this.tone(380, 209, 0.1, amount, Math.sign(dx) * 0.53)
      this.tone(310, 170, 0.09, amount * 0.55, Math.sign(dx) * 0.53, 0.26)
      this.nextKnock = t + 2.6 + 1.9 * this.rand()
    }
  }
  // Cache only used takes. A new kick replaces the previous vowel with
  // a short fade, while material, foliage and creek sounds stay independent.
  private perform(note: Note) {
    const ctx = this.context!,
      key = note.hero + note.color + note.take
    let buffer = this.takes.get(key)
    if (!buffer) {
      const pcm = renderTake(note.hero, note.color, note.take)
      buffer = ctx.createBuffer(1, pcm.length, sampleRate)
      buffer.getChannelData(0).set(pcm)
      this.takes.set(key, buffer)
    }
    const now = ctx.currentTime
    const old = this.live.get(note.channel)
    if (old) {
      const fade = old.at === now ? 0 : 0.024
      old.gain.gain.setValueAtTime(old.gain.gain.value, now)
      old.gain.gain.linearRampToValueAtTime(0, now + fade)
      old.source.stop(now + fade)
    }
    const source = ctx.createBufferSource(),
      gain = ctx.createGain(),
      pan = ctx.createStereoPanner()
    gain.gain.setValueAtTime(note.gain, now)
    source.buffer = buffer
    source.playbackRate.value = note.rate
    pan.pan.value = note.pan
    source.connect(gain).connect(pan).connect(this.output!)
    this.live.set(note.channel, { source, gain, at: now })
    source.onended = () => {
      if (this.live.get(note.channel)?.source === source) this.live.delete(note.channel)
      source.disconnect()
      gain.disconnect()
      pan.disconnect()
    }
    source.start(now)
  }
  cue(event: Feedback, game: Adventure) {
    if (!this.active || !this.context) return
    const { kind } = event
    const t = this.context.currentTime
    const note = this.director.cue(game.actor.id, event, t)
    if (note) this.perform(note)
    if (event.foot || kind === 'jump' || kind === 'flip' || kind === 'throw') return
    const wet = game.water && game.actor.y < 0.05
    const r = this.rand(),
      pan = r - 0.5
    if (
      kind === 'clatter' ||
      kind === 'grind' ||
      kind === 'stone-grip' ||
      kind === 'tumble' ||
      kind === 'splinter' ||
      kind === 'splash' ||
      kind === 'creak' ||
      kind === 'climb' ||
      kind === 'mantle' ||
      kind === 'lift'
    ) {
      if (t - this.lastFoley < 0.074 && kind !== 'splinter') return
      this.lastFoley = t
      if (kind === 'clatter' || kind === 'grind' || kind === 'stone-grip') {
        this.tone(490 + r * 103, 260, 0.093, 0.048, pan)
        this.hiss(1640, 0.119, 0.064, pan)
        this.tone(306, 189, 0.106, 0.032, -pan, 0.093)
      } else if (kind === 'splash') {
        this.hiss(530, 0.27, 0.079, pan)
        this.hiss(3070, 0.19, 0.058, -pan, 0.04)
        this.tone(235, 479, 0.109, 0.026, pan, 0.093)
      } else if (kind === 'splinter') {
        this.hiss(3850, 0.057, 0.082, pan)
        this.tone(280 + r * 90, 97, 0.124, 0.065, pan, 0.021)
        this.hiss(1290, 0.133, 0.068, -pan, 0.036)
        this.hiss(366, 0.217, 0.041, pan, 0.119)
      } else if (kind === 'climb' || kind === 'mantle') {
        this.hiss(950, 0.11, 0.049, pan)
        this.hiss(1830, 0.076, 0.018, -pan, 0.025)
        this.tone(kind === 'mantle' ? 128 : 158, 65, 0.14, 0.044, pan, 0.038)
      } else {
        this.tone(134 + 27 * r, kind === 'lift' ? 233 : 84, 0.24, 0.044, pan)
        this.hiss(510, 0.226, 0.062, pan, 0.027)
        this.tone(237 + 13 * r, 161, 0.112, 0.026, -pan, 0.042)
      }
    } else if (kind === 'grip' || kind === 'brace') {
      // Damped, close contact. No sampled effects or bright reward chimes.
      this.hiss(wet ? 870 : 445, 0.18, 0.066, pan)
      this.tone(103 + r * 12, 53, 0.124, 0.032, pan, 0.012)
      this.hiss(wet ? 1780 : 1080, 0.107, 0.032, -pan, 0.049)
    } else if (kind === 'coil') {
      this.hiss(360, 0.095, 0.034, 0.19)
    } else if (kind === 'reach-out') {
      this.hiss(1650, 0.148, 0.039, 0.33)
      this.hiss(2540, 0.116, 0.021, 0.12, 0.046)
    } else if (kind === 'catch') {
      this.tone(224 + r * 37, 135, 0.087, 0.045, 0.14)
      this.hiss(747, 0.108, 0.074, 0.12)
      this.hiss(350, 0.21, 0.049, -0.04, 0.078)
    } else if (kind === 'miss') {
      this.hiss(1120, 0.113, 0.025, 0.2)
    } else if (kind === 'tug' || kind === 'rolled') {
      this.tone(156, 69, 0.21, 0.031, pan)
      this.hiss(317, 0.27, 0.068, pan)
      this.hiss(1620, 0.16, 0.023, pan, 0.037)
    } else if (kind === 'peel' || kind === 'sow' || kind === 'take') {
      for (let i = 0; i < 3; i++) this.hiss(1340 + i * 1200, 0.27, 0.046 - i * 0.009, pan, 0.11 * i)
    } else if (kind === 'flow' || kind.startsWith('rill') || kind === 'bloom' || kind === 'start') {
      const count = kind === 'flow' ? 16 : kind === 'start' ? 2 : 6
      for (let i = 0; i < count; i++) {
        const n = 470 + 1300 * this.rand()
        this.tone(n, n * 1.42, 0.032 + this.rand() * 0.071, 0.028, (i / count - 0.5) * 1.6, i * 0.063)
      }
    } else if (kind === 'farm') {
      this.hiss(780, 0.08, 0.064, -0.42)
      this.tone(426, 177, 0.12, 0.032, -0.41, 0.043)
    }
  }
  private envelope(pan: number, duration: number, gain: number, delay: number) {
    const ctx = this.context!,
      t = ctx.currentTime + delay
    const g = ctx.createGain(),
      p = ctx.createStereoPanner()
    p.pan.value = pan
    g.gain.setValueAtTime(0.00001, t)
    g.gain.linearRampToValueAtTime(gain, t + duration * 0.083)
    g.gain.exponentialRampToValueAtTime(0.00001, t + duration)
    g.connect(p).connect(this.output!)
    return { ctx, g, t }
  }
  private hiss(freq: number, duration: number, gain: number, pan: number, delay = 0) {
    const { ctx, g, t } = this.envelope(pan, duration, gain, delay)
    const src = ctx.createBufferSource(),
      f = ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.value = freq
    f.Q.value = 0.74
    src.buffer = this.scratch!
    src.connect(f).connect(g)
    src.start(t, this.rand() * 1.37, duration)
  }
  private tone(hz: number, to: number, duration: number, gain: number, pan: number, delay = 0) {
    const { ctx, g, t } = this.envelope(pan, duration, gain, delay)
    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.setValueAtTime(hz, t)
    o.frequency.exponentialRampToValueAtTime(to, t + duration)
    o.connect(g)
    o.start(t)
    o.stop(t + duration)
  }
}
