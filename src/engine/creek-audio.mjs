// The World We Grow • generated locally from seeded noise and damped resonances.
const tau = 2 * Math.PI
const clamp = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0))

function makeBed(frames, seed, water) {
  const rate = 18000,
    overlap = 4096
  const buf = new AudioBuffer({ length: frames, sampleRate: rate }),
    a = buf.getChannelData(0)
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296
  let gust = 0,
    wind = 0,
    fast = 0,
    mid = 0,
    slow = 0,
    dc = 0,
    sway = 0,
    wave = 0,
    drift = 0
  // The last overlap samples are a continuation. Fold them over the
  // beginning with equal power so both waveform and filtered tails wrap.
  for (let i = 0; i < frames + overlap; i++) {
    const n = 2 * rand() - 1
    if (i % 504 === 0) {
      drift = rand() - 0.5
      gust = Math.sin(((i * tau) / frames) * 3) * Math.sin(((i * tau) / frames) * 2)
    }
    wind += 0.002 * (gust - wind)
    sway += 0.00062 * (drift - sway)
    wave += 0.00018 * (sway - wave)
    fast += 0.69 * (n - fast)
    mid += 0.19 * (fast - mid)
    slow += 0.041 * (mid - slow)
    dc += 0.012 * (slow - dc)
    const s = water
      ? 0.042 * (fast - mid) + 0.145 * (mid - slow) + 0.39 * (slow - dc)
      : 0.018 * (fast - mid) + 0.049 * (mid - slow) + 0.235 * (slow - dc)
    const sample = s * (0.92 + (water ? 1.6 : 2.6) * wave + 0.42 * sway + (water ? 0.19 : 0.36) * wind)
    if (i < frames) a[i] = sample
    else {
      const j = i - frames,
        u = j / overlap
      a[j] = Math.sqrt(1 - u) * sample + Math.sqrt(u) * a[j]
    }
  }
  // Short, upward-sliding cavities under a diffuse splash. Scatter weak
  // satellites near each impact rather than a steady series of taps.
  function impact(t, hz, amp, decay) {
    const at = Math.floor(t * rate),
      k = (tau * hz) / rate
    let phase = 0,
      air = 0,
      env = 1
    const r = Math.exp(-1 / (decay * rate)),
      gliss = 0.04 + rand() * 0.36
    for (let j = 0; j < 6 * decay * rate; j++) {
      phase += k * (1 + gliss * (1 - env))
      air += 0.72 * (rand() * 2 - 1 - air)
      const cube = env * env * env
      a[(at + j) % frames] += amp * env * (1 - cube * cube) * (Math.sin(phase) + air * (0.38 + env))
      env *= r
    }
  }
  for (let t = 0.11; t < frames / rate; t += (water ? 0.011 : 0.53) * (0.17 + rand() * 2.5)) {
    const f = water ? 325 + 2510 * rand() ** 2 : 930 + 2310 * rand()
    const amp = water ? 0.032 + 0.119 * rand() ** 3 : 0.045 + 0.126 * rand() ** 2
    impact(t, f, amp, 0.0018 + (2 + 4 * rand()) / f)
    if (!water || rand() < 0.21) {
      impact(t + 0.004 + 0.018 * rand(), f * 0.53, amp * 0.62, 0.007)
      impact(t + 0.039 + 0.11 * rand(), f * 0.85, amp * 0.39, 0.004)
    }
  }
  return buf
}

function distant() {
  const buf = new AudioBuffer({ length: 451231, sampleRate: 11025 }),
    a = buf.getChannelData(0)
  // Two quiet, dissimilar phrases beyond the trees.
  function call(at, f, end, length, bend) {
    let phase = 0
    for (let i = 0; i < length * buf.sampleRate; i++) {
      const t = i / buf.sampleRate,
        u = t / length,
        arch = Math.sin(Math.PI * u)
      phase += (tau / buf.sampleRate) * (f + u * (end - f) + arch * bend + 29 * Math.sin(91 * t))
      const y = 0.022 * arch * arch * Math.sin(phase)
      const idx = Math.floor(at * buf.sampleRate) + i
      a[idx] += y
      a[idx + 802] += y * 0.23
      a[idx + 1332] += y * 0.09
    }
  }
  call(5.1, 1990, 2680, 0.151, 310)
  call(5.31, 2750, 1590, 0.265, 170)
  call(26.04, 1540, 1640, 0.35, 380)
  call(26.54, 1510, 1280, 0.22, 145)
  call(26.89, 1490, 1310, 0.14, 110)
  return buf
}

export function createCreekAudio({ context, destination } = {}) {
  let ctx = context ?? destination?.context
  const owned = !ctx
  let pan = 0,
    flow = 0.23,
    shelter = 0.72,
    volume = 0.65
  let running = false,
    dead = false,
    timer,
    master,
    low,
    echo,
    creek,
    grove
  const voices = [],
    beds = []
  const layers = [
    () => makeBed(148703, 73, true),
    () => makeBed(193253, 137, true),
    () => makeBed(269257, 409, false),
    () => makeBed(347813, 271, false),
    distant,
  ]
  // Optional preroll. Synthesize in separate tasks before the gesture,
  // without creating any audio context or requesting audio permission.
  async function preload() {
    while (!dead && !master && beds.length < layers.length) {
      beds.push(layers[beds.length]())
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }
  function prepare() {
    master = ctx.createGain()
    master.gain.value = 0
    master.connect(destination ?? ctx.destination)
    low = ctx.createBiquadFilter()
    low.type = 'lowpass'
    low.Q.value = -4
    low.connect(master)
    creek = ctx.createGain()
    grove = ctx.createGain()
    creek.connect(low)
    grove.connect(low)
    // Short stone return without feedback.
    echo = ctx.createGain()
    const delay = ctx.createDelay(0.1)
    delay.delayTime.value = 0.053
    low.connect(delay).connect(echo).connect(master)
    const voice = (buffer, pan, bus) => {
      const p = ctx.createStereoPanner()
      p.pan.value = pan
      p.connect(bus)
      voices.push({ buffer, p })
    }
    voice(beds[0], -0.6, creek)
    voice(beds[1], 0.42, creek)
    voice(beds[2], -0.87, grove)
    voice(beds[3], 0.88, grove)
    voice(beds[4], -0.34, grove)
    beds.length = 0
    mix(true)
  }
  function mix(init = false) {
    if (!master || dead) return
    const set = (param, v) => (init ? (param.value = v) : param.setTargetAtTime(v, ctx.currentTime, 0.26))
    set(creek.gain, 0.016 + 0.93 * flow)
    set(voices[0].p.pan, -0.21 + 0.78 * pan)
    set(voices[1].p.pan, 0.21 + 0.78 * pan)
    set(voices[4].p.pan, -0.42 - 0.45 * pan)
    set(grove.gain, 0.78 - 0.49 * shelter)
    set(low.frequency, 8100 - 5100 * shelter)
    set(echo.gain, 0.24 * shelter)
  }
  function fade() {
    if (master && !dead) master.gain.setTargetAtTime(running ? 1.5 * volume : 0, ctx.currentTime, 0.043)
  }
  function silence() {
    for (const v of voices) {
      v.source?.stop()
      v.source?.disconnect()
      v.source = null
    }
  }
  return {
    preload,
    async start() {
      if (dead) throw new Error('Creek audio was disposed')
      clearTimeout(timer)
      ctx ??= new (globalThis.AudioContext || globalThis.webkitAudioContext)()
      const ready = ctx.state !== 'running' && !ctx.startRendering ? ctx.resume() : null
      if (!master) {
        while (beds.length < layers.length) beds.push(layers[beds.length]())
        prepare()
      }
      if (!voices[0].source) {
        const t = ctx.currentTime
        for (const v of voices) {
          const s = (v.source = ctx.createBufferSource())
          s.buffer = v.buffer
          s.loop = true
          s.connect(v.p)
          s.start(t)
        }
      }
      running = true
      fade()
      await ready
    },
    setPan(v) {
      if (Math.abs(pan - v) > 0.015) {
        pan = Math.max(-1, Math.min(1, v))
        mix()
      }
    },
    setFlow(v) {
      if (flow !== clamp(v)) {
        flow = clamp(v)
        mix()
      }
    },
    setShelter(v) {
      if (shelter !== clamp(v)) {
        shelter = clamp(v)
        mix()
      }
    },
    setVolume(v) {
      if (volume !== clamp(v)) {
        volume = clamp(v)
        fade()
      }
    },
    stop() {
      if (!running || dead) return
      running = false
      fade()
      timer = setTimeout(() => {
        silence()
        if (owned && ctx?.state === 'running') ctx.suspend().catch(() => {})
      }, 410)
    },
    dispose() {
      if (dead) return
      dead = true
      clearTimeout(timer)
      silence()
      voices.length = beds.length = 0
      master?.disconnect()
      master = low = echo = creek = grove = null
      if (owned && ctx && ctx.state !== 'closed') return ctx.close()
    },
  }
}
