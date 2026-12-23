import { createCreekAudio } from './creek-audio.mjs'
import { distance, clamp, random } from '../game/math'
import type { Adventure, Feedback } from '../game/adventure'
import { renderTake, sampleRate } from './palette'
import { FoleyDirector, type Note } from './foley'
import { flowing, phase } from '../game/chapter'
import { middle, bankDistance } from '../world/basin'
import { sites } from '../world/landmarks'
import type { Resident, Wildlife } from '../wildlife/ecology'
import { foley } from '../wildlife/foley'
import { location } from '../game/route'
import { Music } from './music'
import { musicCues } from './musicRelease'
import { MusicDirector } from './musicDirector'
import { AcousticFeedback, FeedbackGate } from './progressFeedback'

export class Soundscape {
  private context?: AudioContext
  private output?: GainNode
  private sound?: ReturnType<typeof createCreekAudio>
  private scratch?: AudioBuffer
  private rand = random(9814)
  private level = 0.73
  private time = 0
  private nextKnock = 0
  private foleyDirector = new FoleyDirector()
  private takes = new Map<string, AudioBuffer>()
  private live = new Map<Note['channel'], { source: AudioBufferSourceNode; gain: GainNode; at: number }>()
  private lastFoley = -1
  private heard = new WeakMap<Resident, number>()
  private playing = false
  private score?: Music
  private musicEnabled = true
  private musicLevel = 1
  private scene: 'title' | 'story' | 'game' = 'title'
  private director = new MusicDirector()
  private feedback = new FeedbackGate()
  private accents?: AcousticFeedback
  private game?: Adventure
  private scoreState = ''
  private effects = new Set<AudioScheduledSourceNode>()
  private suspendTimer?: ReturnType<typeof setTimeout>
  private flowEmphasisUntil = 0
  private waterPan = 0
  private introDrip = false
  get engaged() { return !!this.context }
  get musicAvailable() { return musicCues.length > 0 }
  attachGame(game: Adventure) {
    if (game === this.game) return
    this.game = game
    this.director.reset(); this.scoreState = ''
    this.feedback.reset(game.story, game.mask)
  }
  setMusicEnabled(value: boolean) {
    if (this.musicEnabled === value) return
    this.musicEnabled = value; this.score?.setEnabled(value)
  }
  musicVolume(value: number) { this.musicLevel = clamp(value); this.score?.volume(this.musicLevel) }
  setScene(value: 'title' | 'story' | 'game') {
    if (value === this.scene) return
    this.scene = value
    this.sound?.setVolume(value === 'story' ? 0 : 1)
    this.score?.setGameplay(value === 'game')
    if (value === 'story') { this.introDrip = true; this.score?.quiet(); return }
    this.selectScore()
    if (this.active && this.musicEnabled) void this.score?.play()
  }
  private selectScore() {
    if (!this.score || this.scene === 'story') return
    const game = this.game
    const state = this.scene === 'title' ? 'menu' : game ? this.director.update({ phase: phase(game.story), location: location(game.actor),
      obstacle: game.branch.caught || game.traverse.hanging || (game.windfall && game.actor.grip > .5),
      waterCleared: flowing(game.story), seedProgress: game.story.seed === 'planted' ? 2 : game.story.seed === 'held' ? 1 : 0,
      discoveryBits: game.mask }, this.context?.currentTime ?? 0) : 'exploration'
    if (state !== this.scoreState) {
      this.scoreState = state
      const cue = musicCues.find(c => c.context === state)
      if (cue) void this.score.request(cue.id)
    }
  }
  duckMusicForVoice(seconds: number) { this.score?.duck(seconds) }
  intro(seconds: number) { if (this.scene === 'story') this.sound?.setVolume(seconds < 3 ? 0 : .45) }
  progress(game: Adventure, events: readonly Feedback[]) {
    this.attachGame(game)
    const accent = this.feedback.collect(game.story, game.mask, events)
    if (!accent || !this.active || !this.context) return
    this.accents?.milestone(accent === 'water', this.waterPan)
    this.score?.duck(accent === 'water' ? 2.2 : 1.5)
    if (accent === 'water') this.flowEmphasisUntil = this.context.currentTime + 1.5
  }
  private track<T extends AudioScheduledSourceNode>(source: T): T {
    this.effects.add(source)
    source.onended = () => { this.effects.delete(source) }
    return source
  }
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
    this.accents = new AcousticFeedback(ctx, output)
    if (musicCues.length) {
      const lowMemory = matchMedia('(pointer: coarse), (max-width: 600px)').matches
      this.score = new Music(ctx, output, musicCues, lowMemory)
      this.score.setEnabled(this.musicEnabled)
      this.score.volume(this.musicLevel)
      this.score.setGameplay(this.scene === 'game')
      this.selectScore()
    }
    const noise = (this.scratch = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate))
    const a = noise.getChannelData(0)
    for (let i = 0; i < a.length; i++) a[i] = 2 * this.rand() - 1
  }
  private selection = 0
  private previewAt = -1
  /** A single hollow wood tap from a deliberate choice. Leave the creek
   * stopped, and do not dispatch a gameplay cue or an objective sound. */
  async greeting(id: Note['hero'], volume: number) {
    if (!volume) return
    clearTimeout(this.suspendTimer)
    const selection = ++this.selection
    try {
      if (!this.context) this.build()
      const ctx = this.context!
      if (ctx.state !== 'running') await ctx.resume()
      if (selection !== this.selection || ctx.currentTime - this.previewAt < 0.15) return
      this.previewAt = ctx.currentTime
      const gain = this.output!.gain
      if (!this.playing) {
        gain.cancelScheduledValues(ctx.currentTime)
        gain.setTargetAtTime(clamp(volume) * 0.82, ctx.currentTime, 0.012)
        this.suspendTimer = setTimeout(() => {
          if (!this.playing && ctx.state === 'running') void ctx.suspend().catch(() => {})
        }, 700)
      } else this.score?.duck(.45)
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
    clearTimeout(this.suspendTimer)
    this.selection++
    this.level = level
    if (!level) {
      this.pause()
      return
    }
    if (!this.context) this.build()
    this.playing = true
    this.volume(level)
    this.sound!.setVolume(this.scene === 'story' ? 0 : 1)
    await this.sound!.start()
    if (this.playing && this.scene === 'story' && this.introDrip) {
      this.introDrip = false
      this.tone(920, 470, .12, .038, -.08)
      this.hiss(1800, .052, .018, -.08, .015)
    }
    if (this.playing && this.musicEnabled && this.scene !== 'story') void this.score?.play()
  }
  volume(v: number) {
    this.level = clamp(v)
    if (!this.output || !this.context) return
    const gain = this.output.gain, now = this.context.currentTime
    // Anchor every change to the audio clock. A rapid resume must cancel a
    // pending release, and pause must reach zero before the context sleeps.
    if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now)
    else {
      const current = gain.value
      gain.cancelScheduledValues(now)
      gain.setValueAtTime(current, now)
    }
    if (this.playing && this.level) gain.setTargetAtTime(this.level, now, 0.044)
    else gain.linearRampToValueAtTime(0, now + 0.036)
  }
  pause() {
    this.selection++
    this.playing = false
    this.volume(this.level)
    this.sound?.stop()
    this.score?.pause()
    this.accents?.stop()
    for (const source of this.effects) { try { source.stop() } catch {} }
    this.effects.clear()
    clearTimeout(this.suspendTimer)
    this.suspendTimer = setTimeout(() => {
      if (!this.playing && this.context?.state === 'running') void this.context.suspend().catch(() => {})
    }, 225)
    for (const part of this.live.values()) { try { part.source.stop(this.context!.currentTime + 0.025) } catch {} }
    this.live.clear()
  }
  update(game: Adventure, rain: number, t: number, wildlife: Wildlife) {
    if (!this.active || !this.sound) {
      this.foleyDirector.silence(game.contacts.bodies.trail)
      return
    }
    if (t - this.time < 0.083) return
    this.time = t
    this.attachGame(game)
    this.selectScore()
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
    for (const note of this.foleyDirector.contacts(
      a.id,
      trail,
      a.x,
      a.z,
      game.view.yaw,
      this.context!.currentTime,
    ))
      this.perform(note)
    const gain = (!game.water ? 0 : rush) / (1 + creek * 0.28)
    const swell = this.context ? Math.max(0, (this.flowEmphasisUntil - this.context.currentTime) / 1.5) : 0
    this.sound.setFlow(Math.round(Math.min(1, gain * (1 + .15 * swell)) * 100) / 100)
    this.waterPan = clamp(Math.cos(game.view.yaw) * dx * 0.39, -1, 1)
    this.sound.setPan(this.waterPan)
    this.sound.setShelter(clamp(1 - rain, 0.0, 0.84))
    this.score?.environment(gain, clamp(1 - rain, 0, .84))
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
    if (note.channel === 'voice') this.score?.duck(buffer.duration / note.rate + .1)
    source.start(now)
  }
  cue(event: Feedback, game: Adventure) {
    if (!this.active || !this.context) return
    const { kind } = event
    const t = this.context.currentTime
    const note = this.foleyDirector.cue(game.actor.id, event, t)
    if (note) this.perform(note)
    if (event.foot || kind === 'jump' || kind === 'flip' || kind === 'throw') return
    const wet = game.water && game.actor.y < 0.05
    const r = this.rand(),
      pan = r - 0.5
    if (kind === 'toss') {
      this.hiss(1530, 0.1, 0.058, pan)
      this.hiss(610, 0.15, 0.049, -pan, 0.036)
      this.tone(204, 92, 0.1, 0.022, -pan)
    } else if (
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
      if (this.feedback.grab(event.at)) this.accents?.grab(pan)
    } else if (kind === 'miss') {
      this.hiss(1120, 0.113, 0.025, 0.2)
    } else if (kind === 'tug' || kind === 'rolled') {
      this.tone(156, 69, 0.21, 0.031, pan)
      this.hiss(317, 0.27, 0.068, pan)
      this.hiss(1620, 0.16, 0.023, pan, 0.037)
    } else if (kind === 'peel' || kind === 'sow' || kind === 'take') {
      // Confirmed completion accents are emitted once by progress().
    } else if (kind === 'flow' || kind.startsWith('rill') || kind === 'bloom' || kind === 'start') {
      if (kind === 'flow' || kind === 'bloom') return
      const count = kind === 'start' ? 2 : 6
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
    const src = this.track(ctx.createBufferSource()),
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
    const o = this.track(ctx.createOscillator())
    o.type = 'sine'
    o.frequency.setValueAtTime(hz, t)
    o.frequency.exponentialRampToValueAtTime(to, t + duration)
    o.connect(g)
    o.start(t)
    o.stop(t + duration)
  }
}
