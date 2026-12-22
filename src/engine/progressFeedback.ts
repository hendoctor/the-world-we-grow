import type { Feedback } from '../game/adventure'
import type { Save } from '../game/chapter'
import { flowing } from '../game/chapter'

export type ProgressAccent = 'milestone' | 'water' | undefined
/** Audio guards are seeded from a save, never added to or written into it. */
export class FeedbackGate {
  private seen = new Set<string>()
  private mask = 0
  private grabAt = -1
  reset(story: Save, mask: number) {
    this.seen.clear(); this.mask = mask; this.grabAt = -1
    if (story.brace) this.seen.add('brace')
    if (flowing(story)) this.seen.add('water')
    if (story.peel) this.seen.add('peel')
    if (story.seed !== 'waiting') this.seen.add('take')
    if (story.seed === 'planted') this.seen.add('sow')
  }
  grab(at: number) {
    if (at === this.grabAt) return false
    this.grabAt = at
    return true
  }
  collect(story: Save, mask: number, events: readonly Feedback[]): ProgressAccent {
    let accent: ProgressAccent
    const once = (id: string) => { if (this.seen.has(id)) return false; this.seen.add(id); return true }
    for (const { kind } of events) {
      if ((kind === 'peel' || kind === 'flow' || kind === 'brace') && flowing(story) && once('water')) accent = 'water'
      if (kind === 'peel' && story.peel && once('peel') && accent !== 'water') accent = 'milestone'
      if (kind === 'brace' && story.brace && once('brace') && accent !== 'water') accent = 'milestone'
      if (kind === 'take' && story.seed !== 'waiting' && once('take') && accent !== 'water') accent = 'milestone'
      if (kind === 'sow' && story.seed === 'planted' && once('sow') && accent !== 'water') accent = 'milestone'
      if (kind === 'bloom' && (mask & ~this.mask) && accent !== 'water') accent = 'milestone'
    }
    this.mask = mask
    return accent
  }
}

/** Original procedural acoustic-style one-shots; no sampled or voice audio. */
export class AcousticFeedback {
  private cache = new Map<string, AudioBuffer>()
  private voices = new Set<AudioBufferSourceNode>()
  constructor(private readonly ctx: AudioContext, private readonly destination: AudioNode) {}
  private buffer(key: string, note = 0) {
    if (this.cache.has(key)) return this.cache.get(key)!
    const sr = this.ctx.sampleRate, duration = note ? 1.5 : 0.31
    const buffer = this.ctx.createBuffer(1, Math.round(sr * duration), sr), data = buffer.getChannelData(0)
    let seed = 62871 + note * 17, low = 0
    const noise = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2147483648 - 1 }
    for (let i = 0; i < data.length; i++) {
      const t = i / sr, attack = 1 - Math.exp(-t / (note ? 0.003 : 0.0015))
      let y = 0
      if (note) {
        const f = 440 * 2 ** ((note - 69) / 12)
        for (let k = 1; k <= 9; k++) y += Math.sin(2 * Math.PI * f * k * Math.sqrt(1 + .00004 * k * k) * t) * Math.exp(-t * (2.2 + k * 1.7)) / k ** 1.4
      } else {
        low += .16 * (noise() - low)
        y = .35 * low * Math.exp(-t * 35)
        for (const [f, a, decay] of [[166,.55,18],[319,.22,30],[583,.11,45]])
          y += Math.sin(2 * Math.PI * f * (1 - .035 * t) * t) * a * Math.exp(-t * decay)
      }
      data[i] = y * attack * Math.min(1, (duration - t) / .025)
    }
    for (const [delay, amount] of [[.031,.12],[.057,.075],[.091,.04]]) {
      const offset = Math.round(delay * sr)
      for (let i = data.length - 1; i >= offset; i--) data[i] += data[i - offset] * amount
    }
    this.cache.set(key, buffer)
    return buffer
  }
  private play(buffer: AudioBuffer, gain: number, pan: number, delay = 0) {
    const source = this.ctx.createBufferSource(), level = this.ctx.createGain(), p = this.ctx.createStereoPanner()
    source.buffer = buffer; level.gain.value = gain; p.pan.value = pan
    source.connect(level).connect(p).connect(this.destination)
    this.voices.add(source)
    source.onended = () => { this.voices.delete(source); source.disconnect(); level.disconnect(); p.disconnect() }
    source.start(this.ctx.currentTime + delay)
  }
  grab(pan: number) { this.play(this.buffer('grab'), .064, pan) }
  milestone(water: boolean, pan: number) {
    const notes = water ? [62,69,71,74] : [62,66,69]
    notes.forEach((note, i) => this.play(this.buffer('note-' + note, note), (water ? .046 : .037) * (1 - i * .12), pan * .25, i * .19))
  }
  stop() { for (const source of this.voices) { try { source.stop() } catch {} } this.voices.clear() }
}
