export interface MusicCue {
  id: string
  context: 'menu' | 'exploration' | 'discovery' | 'challenge' | 'restoration'
  loopSeconds: number
  barSeconds: number
  fadeSeconds: number
  guardSeconds: number
  sources: readonly { url: string; type: string }[]
}
interface Voice {
  id: string
  source: AudioBufferSourceNode
  gain: GainNode
}

export function loopBuffer(context: BaseAudioContext, decoded: AudioBuffer, cue: MusicCue) {
  const start = Math.round(cue.guardSeconds * decoded.sampleRate)
  const length = Math.round(cue.loopSeconds * decoded.sampleRate)
  if (decoded.numberOfChannels !== 2 || length < 1 || decoded.length < start + length)
    throw new Error('Incomplete music decode')
  const buffer = context.createBuffer(2, length, decoded.sampleRate)
  for (let c = 0; c < 2; c++) buffer.copyToChannel(decoded.getChannelData(c).subarray(start, start + length), c)
  return buffer
}

export function phaseAt(time: number, epoch: number, period: number) {
  return (((time - epoch) % period) + period) % period
}

/** Schedule against the audio clock, preserving harmonic phase and exact ends. */
export function crossfade(
  context: BaseAudioContext,
  outgoing: Voice,
  buffer: AudioBuffer,
  cue: MusicCue,
  when: number,
  phase: number,
  destination: AudioNode,
) {
  const source = context.createBufferSource(), gain = context.createGain()
  source.buffer = buffer
  source.loop = true
  source.loopStart = 0
  source.loopEnd = cue.loopSeconds
  source.connect(gain).connect(destination)
  const a = new Float32Array(1025), b = new Float32Array(1025)
  for (let i = 0; i < a.length; i++) {
    const angle = (Math.PI * i) / (2 * (a.length - 1))
    a[i] = Math.cos(angle)
    b[i] = Math.sin(angle)
  }
  a[0] = b[b.length - 1] = 1
  b[0] = a[a.length - 1] = 0
  gain.gain.setValueAtTime(0, context.currentTime)
  outgoing.gain.gain.cancelScheduledValues(when)
  outgoing.gain.gain.setValueCurveAtTime(a, when, cue.fadeSeconds)
  gain.gain.setValueCurveAtTime(b, when, cue.fadeSeconds)
  source.start(when, phase)
  outgoing.source.stop(when + cue.fadeSeconds)
  return { id: cue.id, source, gain }
}

/** Optional music shares Soundscape's context and master volume/SFX lifecycle. */
export class Music {
  private readonly bus: GainNode
  private readonly colour: BiquadFilterNode
  private readonly decoder: BaseAudioContext
  private readonly cache = new Map<string, AudioBuffer>()
  private readonly loads = new Map<string, Promise<AudioBuffer>>()
  private readonly aborts = new Set<AbortController>()
  private current?: Voice
  private incoming?: Voice
  private queued?: string
  private starting?: Promise<void>
  private epoch = 0
  private enabled = true
  private paused = true
  private gameplay = false
  private disposed = false
  private generation = 0
  private retry?: ReturnType<typeof setTimeout>
  private failures = 0
  private duckUntil = 0
  private level = 1
  private nearWater = false
  private colourAt = 0

  constructor(
    private readonly context: AudioContext,
    destination: AudioNode,
    private readonly cues: readonly MusicCue[],
    lowMemory = false,
  ) {
    this.bus = context.createGain()
    this.bus.gain.value = 0
    this.colour = context.createBiquadFilter()
    this.colour.type = 'highshelf'; this.colour.frequency.value = 3600
    this.bus.connect(this.colour).connect(destination)
    // A 24kHz buffer halves retained mobile PCM. The hardware context performs
    // playback resampling; duration, bar and fade sample counts remain exact.
    this.decoder = lowMemory && typeof OfflineAudioContext !== 'undefined'
      ? new OfflineAudioContext(2, 1, 24000) : context
    const first = cues[0]
    if (first && cues.some(c => c.loopSeconds !== first.loopSeconds || c.barSeconds !== first.barSeconds || c.fadeSeconds !== first.fadeSeconds))
      throw new Error('Music cues must share a transport')
  }
  private gain() {
    const now = this.context.currentTime
    this.bus.gain.cancelScheduledValues(now)
    const base = this.enabled && !this.paused ? (this.gameplay ? (this.nearWater ? .76 : .85) : 1) : 0
    this.bus.gain.setTargetAtTime(base * this.level * (now < this.duckUntil ? 0.72 : 1), now, 0.04)
    if (now < this.duckUntil) this.bus.gain.setTargetAtTime(base * this.level, this.duckUntil, 0.2)
  }
  setEnabled(value: boolean) {
    this.enabled = value
    this.gain()
    if (!value) this.cancelLoads()
    else if (!this.paused) void this.play()
  }
  setGameplay(value: boolean) { this.gameplay = value; this.gain() }
  volume(value: number) { this.level = Math.max(0, Math.min(1, value)); this.gain() }
  /** The story's first close drip has no score. Release the title resources. */
  quiet() {
    this.pause(); this.cancelLoads(); this.queued = undefined
    const voices = [this.current, this.incoming]
    this.current = this.incoming = undefined
    for (const voice of voices) if (voice) {
      voice.source.onended = null
      try { voice.source.stop(this.context.currentTime + .16) } catch {}
      voice.source.onended = () => { voice.source.disconnect(); voice.gain.disconnect() }
    }
    this.cache.clear()
  }
  duck(seconds = 1.6) { this.duckUntil = Math.max(this.duckUntil, this.context.currentTime + seconds); this.gain() }
  /** Local acoustic colour never changes the harmonic transport or starts a cue. */
  environment(water: number, shelter: number) {
    const now = this.context.currentTime
    const next = this.nearWater ? water > .17 : water > .32
    if (next !== this.nearWater && now - this.colourAt > 3) {
      this.nearWater = next; this.colourAt = now; this.gain()
    }
    this.colour.gain.setTargetAtTime(-1.5 * Math.min(1, Math.max(0, shelter)), now, 1.2)
  }
  private evict() {
    const held = new Set([this.current?.id, this.incoming?.id])
    for (const id of this.cache.keys()) if (this.cache.size > 2 && !held.has(id)) this.cache.delete(id)
  }
  private async load(cue: MusicCue) {
    if (this.cache.has(cue.id)) return this.cache.get(cue.id)!
    if (this.loads.has(cue.id)) return this.loads.get(cue.id)!
    const controller = new AbortController()
    this.aborts.add(controller)
    const task = (async () => {
      const playable = typeof document === 'undefined' ? undefined : document.createElement('audio')
      const sources = [...cue.sources].sort((a, b) => Number(!!playable?.canPlayType(b.type)) - Number(!!playable?.canPlayType(a.type)))
      for (const file of sources) {
        try {
          const response = await fetch(file.url, { signal: controller.signal })
          if (!response.ok) throw new Error('Music unavailable')
          const decoded = await this.decoder.decodeAudioData(await response.arrayBuffer())
          if (controller.signal.aborted || this.disposed) throw new DOMException('Cancelled', 'AbortError')
          const buffer = loopBuffer(this.context, decoded, cue)
          this.cache.set(cue.id, buffer)
          this.evict()
          return buffer
        } catch (error) {
          if (controller.signal.aborted) throw error
        }
      }
      throw new Error('No supported music source')
    })()
    this.loads.set(cue.id, task)
    try { return await task }
    finally { this.loads.delete(cue.id); this.aborts.delete(controller) }
  }
  private clearRetry() {
    if (this.retry !== undefined) clearTimeout(this.retry)
    this.retry = undefined
    this.failures = 0
  }
  private retryCue(generation: number) {
    // The director only reports changes. Recover a transient failure without
    // asking for another gesture, then stop after 10, 20 and 40 second waits.
    if (generation !== this.generation || this.disposed || this.paused || !this.enabled ||
        this.retry !== undefined || this.failures >= 3) return
    this.retry = setTimeout(() => {
      this.retry = undefined
      if (generation === this.generation && !this.disposed && !this.paused && this.enabled) void this.play()
    }, 10000 * 2 ** this.failures++)
  }
  private cancelLoads() {
    this.clearRetry()
    this.generation++
    for (const controller of this.aborts) controller.abort()
  }
  /** Context resume is performed synchronously by Soundscape's gesture handler. */
  async play(): Promise<void> {
    this.paused = false
    this.gain()
    if (this.disposed || !this.enabled || !this.cues.length || this.retry !== undefined) return
    if (this.current) {
      if (this.queued) void this.request(this.queued)
      return
    }
    if (this.starting) { await this.starting; if (!this.current && !this.paused && this.enabled) return this.play(); return }
    const generation = this.generation
    this.starting = (async () => {
      try {
        const cue = this.cues.find(c => c.id === this.queued)
          ?? this.cues.find(c => c.context === (this.gameplay ? 'exploration' : 'menu'))
          ?? this.cues[0]
        const buffer = await this.load(cue)
        if (this.paused || !this.enabled || this.disposed || generation !== this.generation || this.current) return
        const source = this.context.createBufferSource(), gain = this.context.createGain()
        source.buffer = buffer
        source.loop = true
        source.loopStart = 0
        source.loopEnd = cue.loopSeconds
        source.connect(gain).connect(this.bus)
        const when = this.context.currentTime + 0.04
        gain.gain.setValueAtTime(0, when)
        gain.gain.linearRampToValueAtTime(1, when + .35)
        source.start(when)
        this.clearRetry()
        this.epoch = when
        this.current = { id: cue.id, source, gain }
        const queued = this.queued
        this.queued = undefined
        if (queued && queued !== cue.id) void this.request(queued)
      } catch {
        this.retryCue(generation)
      }
    })()
    try { await this.starting } finally { this.starting = undefined }
  }
  pause() {
    this.clearRetry()
    this.paused = true
    this.gain()
    // Preserve the playing voice and transport through context suspension.
    // Pending first decodes may finish, but never start while paused.
  }
  async request(id: string) {
    if (this.disposed) return
    if (this.queued !== id) this.clearRetry()
    this.queued = id
    if (this.paused || !this.enabled || this.retry !== undefined) return
    if (!this.current) {
      if (!this.starting) await this.play()
      return
    }
    if (this.incoming) { if (id === this.incoming.id) this.queued = undefined; return }
    // Returning to the current cue also supersedes any in-flight replacement.
    const generation = ++this.generation
    if (id === this.current.id) { this.queued = undefined; return }
    const cue = this.cues.find(c => c.id === id)
    if (!cue) return
    try {
      const buffer = await this.load(cue)
      if (generation !== this.generation || this.disposed || this.paused || !this.enabled || this.queued !== id) return
      const now = this.context.currentTime
      const when = this.epoch + Math.ceil((now + 0.08 - this.epoch) / cue.barSeconds) * cue.barSeconds
      const outgoing = this.current
      this.incoming = crossfade(this.context, outgoing, buffer, cue, when, phaseAt(when, this.epoch, cue.loopSeconds), this.bus)
      this.clearRetry()
      this.queued = undefined
      outgoing.source.onended = () => {
        outgoing.source.disconnect(); outgoing.gain.disconnect()
        if (this.disposed) return
        this.current = this.incoming
        this.incoming = undefined
        this.evict()
        const queued = this.queued
        this.queued = undefined
        if (queued && queued !== this.current?.id) void this.request(queued)
      }
    } catch {
      // Keep the current loop playing while the replacement is unavailable.
      this.retryCue(generation)
    }
  }
  dispose() {
    this.disposed = true
    this.cancelLoads()
    for (const voice of [this.current, this.incoming]) if (voice) {
      try { voice.source.stop() } catch {}
      voice.source.disconnect(); voice.gain.disconnect()
    }
    this.current = this.incoming = undefined
    this.cache.clear()
    this.bus.disconnect()
    this.colour.disconnect()
  }
}
