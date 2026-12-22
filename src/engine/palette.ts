import type { Hero } from '../game/contracts'
import { clamp, mix, random, smooth, TAU } from '../game/math'

// Small original instrument for the two wooden bodies. Everything, including
// the breath, is made here. Render only a take that has actually been heard.
export const sampleRate = 24000
export const variations = 4
export const colors = [
  'dirt',
  'grass',
  'rock',
  'wood',
  'wade',
  'dash',
  'dirtLand',
  'grassLand',
  'rockLand',
  'woodLand',
  'waterLand',
  'enter',
  'exit',
  'launch',
  'leaves',
  'jump',
  'flip',
  'wonder',
  'effort',
  'climb',
  'cheer',
  'surprise',
] as const
export type Color = (typeof colors)[number]
export type Voice = 'jump' | 'flip' | 'wonder' | 'effort' | 'climb' | 'cheer' | 'surprise'

// Start, length, three notes relative to the natural voice, two vowel
// colours (closed oo to open ah), and weight of the aspirated attack.
type Phrase = [number, number, number, number, number, number, number, number]
const calls: Record<Voice, Phrase[][]> = {
  jump: [
    [[0.023, 0.21, 0.72, 1.29, 1.03, 0.13, 0.76, 0.64]],
    [
      [0.012, 0.15, 0.91, 1.19, 0.89, 0.82, 0.32, 0.86],
      [0.14, 0.07, 0.84, 0.82, 0.77, 0.2, 0, 0.22],
    ],
    [[0.043, 0.224, 0.88, 1.14, 1.32, 0.38, 0.14, 0.46]],
    [
      [0.01, 0.058, 0.78, 0.81, 0.79, 0.04, 0.19, 0.3],
      [0.059, 0.19, 0.89, 1.33, 0.94, 0.21, 0.87, 0.68],
    ],
  ],
  flip: [
    [
      [0.006, 0.135, 0.99, 1.48, 1.33, 0.84, 0.45, 0.78],
      [0.146, 0.18, 1.26, 1.55, 1.07, 0.41, 0.07, 0.46],
    ],
    [[0.034, 0.303, 0.81, 1.67, 0.98, 0.12, 0.69, 0.38]],
    [
      [0.012, 0.09, 0.94, 1.15, 1.17, 0.11, 0.44, 0.7],
      [0.091, 0.224, 1.05, 1.34, 1.51, 0.84, 0.05, 0.41],
    ],
    [
      [0.026, 0.246, 1.28, 1.61, 0.78, 0.31, 0.93, 0.99],
      [0.24, 0.136, 0.83, 0.92, 0.73, 0.41, 0.07, 0.23],
    ],
  ],
  wonder: [
    [[0.004, 0.314, 0.87, 0.93, 1.32, 0, 0.24, 0.25]],
    [
      [0, 0.135, 1, 1.21, 1.16, 0.06, 0.36, 0.25],
      [0.16, 0.172, 1.1, 1.34, 1.29, 0.19, 0.07, 0.19],
    ],
    [[0.029, 0.271, 0.75, 1.36, 1.24, 0.16, 0.54, 0.39]],
    [[0.02, 0.379, 0.79, 1.01, 1.39, 0.24, 0.09, 0.17]],
  ],
  effort: [
    [[0.034, 0.202, 0.74, 0.91, 0.7, 0.15, 0.05, 0.58]],
    [[0, 0.17, 1.02, 0.95, 0.68, 0.6, 0.17, 0.78]],
    [[0.012, 0.26, 0.66, 0.95, 0.78, 0.09, 0.34, 0.44]],
    [[0.01, 0.22, 0.79, 0.85, 0.64, 0.32, 0.02, 0.38]],
  ],
  climb: [
    [[0.016, 0.15, 0.8, 1.21, 0.81, 0.3, 0.58, 0.76]],
    [[0.03, 0.19, 0.86, 1.08, 0.76, 0.68, 0.12, 0.52]],
    [[0, 0.154, 0.77, 1.12, 0.94, 0.11, 0.51, 0.84]],
    [[0.011, 0.182, 0.84, 0.95, 1.17, 0.47, 0.12, 0.46]],
  ],
  cheer: [
    [[0.021, 0.294, 0.87, 1.49, 1.21, 0.75, 0.03, 0.33]],
    [
      [0.013, 0.17, 1, 1.32, 1.2, 0.12, 0.74, 0.39],
      [0.176, 0.205, 1.17, 1.44, 1.2, 0.65, 0.09, 0.36],
    ],
    [[0, 0.346, 1.18, 1.51, 0.85, 0.22, 0.62, 0.34]],
    [
      [0.009, 0.099, 0.84, 1.14, 1.06, 0.12, 0.32, 0.22],
      [0.1, 0.279, 1, 1.47, 1.32, 0.41, 0.07, 0.42],
    ],
  ],
  surprise: [
    [[0, 0.133, 1.05, 1.4, 1.32, 0.29, 0.08, 0.88]],
    [[0, 0.12, 0.81, 1.23, 1.17, 0.12, 0.49, 0.8]],
    [[0, 0.162, 0.92, 1.26, 1.11, 0.48, 0.08, 0.67]],
    [[0, 0.127, 1.22, 1.41, 1.07, 0.65, 0.2, 0.8]],
  ],
}

const bodyTone = {
  cedar: { f0: 323, throat: 1.18, bark: 197, time: 0.945, rustle: 1, grain: 0.74 },
  redwood: { f0: 177, throat: 0.96, bark: 109, time: 1.126, rustle: 0.68, grain: 1.13 },
}
const index = (seconds: number) => Math.round(seconds * sampleRate)

export function renderTake(hero: Hero, color: Color, take: number) {
  if (!Number.isInteger(take) || take < 0 || take >= variations) throw new RangeError('Unknown take')
  const red = hero === 'redwood',
    body = bodyTone[hero]
  const rand = random(5417 + take * 93 + colors.indexOf(color) * 741 + (red ? 47049 : 0))
  const time = body.time * [1, 0.86, 1.08, 0.94][take]
  const data = new Float32Array(index(0.74))
  let end = 0
  const layer = (start: number, duration: number, fn: (u: number) => number) => {
    const off = index(start * time),
      count = index(duration * time)
    for (let i = 0; i < count; i++) data[off + i] += fn(i / count)
    end = Math.max(end, off + count)
  }
  const knock = (s: number, d: number, f: number, to: number, level: number, fall = 5) => {
    let phase = 0
    layer(s, d, (u) => {
      phase += (TAU * mix(to, f, (1 - u) ** 3)) / sampleRate
      return level * Math.sin(phase) * Math.min(1, u * 62) * Math.exp(-fall * u) * (1 - u)
    })
  }
  // Tom-tom resonance, split grain, and a short string of smaller impacts.
  const wood = (s: number, g: number, heavy = false) => {
    const f = body.bark * (heavy ? 0.77 : 1) * [1, 0.93, 1.13, 1.02][take]
    const tail = heavy ? 0.274 : 0.156
    knock(s, tail, f * 1.29, f * 0.69, g)
    knock(s + 0.005, tail * 0.72, f * 2.48, f * 2.21, g * 0.42)
    knock(s + 0.001, tail * 0.59, f * 4.32, f * 4.05, g * 0.19)
    knock(
      s + [0.025, 0.041, 0.017, 0.012][take],
      tail * 0.61,
      f * 1.57,
      f * 0.74,
      g * [0.26, 0.41, 0.36, 0.22][take],
    )
  }
  // State-variable bandpass with a sharp leading grain and a papery tail.
  const air = (s: number, d: number, hz: number, g: number, rise = 0.075, damp = 0.84) => {
    let low = 0,
      band = 0
    const speed = 2 * Math.sin((Math.PI * Math.min(hz, 4430)) / sampleRate)
    layer(s, d, (u) => {
      low += speed * band
      const high = rand() * 2 - 1 - low - damp * band
      band += speed * high
      const env = u < rise ? u / rise : ((1 - u) / (1 - rise)) ** 2
      return band * g * env
    })
  }
  const fray = (start: number, d: number, count: number, g: number) => {
    for (let j = 0; j < count; j++)
      air(
        start + rand() * d,
        0.024 + 0.047 * rand(),
        1630 + rand() * 2590,
        g * (0.6 + 0.4 * rand()) * body.rustle,
        0.14,
      )
  }
  const voice = (notes: Phrase[]) => {
    for (const [s, d, begin, mid, last, from, to, breath] of notes) {
      const key = body.f0 * [1, 0.932, 1.038, 0.976][take]
      const offset = rand() * TAU
      // A lightly leaky glottis excites three changing vocal-tract resonances.
      // The larger throat opens more slowly and resolves the vowel later.
      let phase = 0,
        prev = 0,
        noise = 0
      const bands = [0, 0, 0],
        low = [0, 0, 0],
        rates = [0, 0, 0]
      const centre = (f: number) => 2 * Math.sin((Math.PI * f * body.throat) / sampleRate)
      let i = 0
      const delay = 0.013 + 0.03 * breath
      let jitter = 0,
        grain = 0
      layer(s + delay, d * 1.04, (u) => {
        const v = red ? u ** 1.18 : 1 - (1 - u) ** 1.22
        const pitch = v < 0.45 ? mix(begin, mid, smooth(0, 0.45, v)) : mix(mid, last, smooth(0.45, 1, v))
        const open = mix(from, to, smooth(0.12, 0.79, v))
        const amp =
          smooth(0, red ? 0.24 : 0.17, u) * (1 - smooth(0.56, 1, u)) * (0.88 + 0.12 * Math.sin(Math.PI * u))
        noise = 0.85 * noise + 0.15 * (2 * rand() - 1)
        const hz = key * pitch * (1 + 0.013 * Math.sin(offset + u * TAU * 1.73) + 0.046 * noise + jitter)
        phase = (phase + hz / sampleRate) % 1
        if (phase < hz / sampleRate) {
          jitter = 0.71 * jitter + 0.013 * (rand() - 0.5)
          grain = (rand() - 0.5) * 0.13
        }
        const width = 0.54 + 0.19 * (1 - open) + 0.069 * u
        const flow = phase < width ? Math.sin((Math.PI * phase) / width) ** (1.7 + 0.9 * (1 - open)) : 0
        const pulse = ((flow - prev) * sampleRate) / (hz * 5)
        prev = flow
        if ((i++ & 15) === 0) {
          rates[0] = centre(420 + 373 * open)
          rates[1] = centre(991 + 383 * open + 48 * Math.sin(u * 4))
          rates[2] = centre(2450 + 273 * open)
        }
        const sigh = (breath + 0.31) * (0.13 + 0.35 * (1 - amp) + 0.18 * u ** 3)
        const excitation = pulse * (1 + grain) + sigh * (noise + rand() - 0.5)
        let out = 0
        for (let k = 0; k < 3; k++) {
          low[k] += rates[k] * bands[k]
          bands[k] += rates[k] * (excitation - low[k] - (k === 0 ? 0.29 : 0.19) * bands[k])
          out += bands[k] * (k === 0 ? 0.3 : k === 1 ? 0.123 : 0.067)
        }
        return (0.72 * out + 0.135 * pulse + 0.18 * Math.sin(phase * TAU)) * amp * (1 - 0.45 * u ** 3)
      })
      air(s, d * 0.81, 1120 * body.throat, breath * 0.41, 0.175)
      air(s + delay + d * 0.521, d * 0.694, 1389 * body.throat, 0.104 + 0.245 * breath, 0.32)
      air(s + delay + d * 0.55, d * 0.75, 710 * body.throat, 0.124, 0.32)
    }
  }

  if (color in calls) {
    if (color === 'jump') {
      wood(0, 0.51, true)
      air(0.005, 0.163, 592, 0.2)
      fray(0.008, 0.092, 5 + take, 0.094)
    }
    if (color === 'flip') {
      wood(0.004, 0.35)
      air(0, 0.32, 398, 0.234, 0.52)
      air(0.038, 0.249, 1566, 0.103, 0.51)
      fray(0.043, 0.259, 8 + take, 0.086)
      knock(0.064, 0.288, body.bark * 2.4, body.bark, 0.126, 2.4)
    }
    voice(calls[color as Voice][take])
  } else if (color === 'leaves') {
    air(0, 0.218, 1430, 0.17, 0.34)
    fray(0.004, 0.158, 13 + take, 0.29)
    air(0.041, 0.186, 3670, 0.097, 0.27)
    if (red) knock(0.034, 0.146, 288, 221, 0.133)
  } else if (['wade', 'dash', 'enter', 'exit', 'launch', 'waterLand'].includes(color)) {
    const drop = color === 'waterLand'
    const incoming = drop || color === 'enter'
    const brisk = color === 'dash' || color === 'launch'
    const count = (drop ? 54 : incoming ? 32 : brisk ? 24 : 12) + 2 * take
    const d = drop ? 0.36 : incoming ? 0.285 : brisk ? 0.21 : 0.164
    if (color !== 'launch') wood(0.007, drop ? 0.48 : color === 'exit' ? 0.126 : 0.258, drop)
    air(0.003, d, drop ? 452 : brisk ? 1090 : 743, drop ? 0.66 : 0.394, incoming ? 0.105 : 0.22)
    air(0.012, d * 1.09, brisk ? 2520 : 1780, 0.42, 0.25)
    air(0.026, d * 0.82, 3520, 0.111, 0.39)
    if (drop || brisk) air(0.009, d * 0.87, 273, 0.41)
    // A spray accelerates outward. Drips from a lifted foot fall back
    // later and farther apart than a wash of water against the shins.
    for (let j = 0; j < count; j++) {
      const when = (j + rand()) / count
      const delayed = color === 'exit' || color === 'launch'
      const s = 0.008 + (delayed ? 0.026 + 0.247 * when * when : d * 0.74 * when)
      const f = (red ? 307 : 402) * (1 + rand() * 2.2)
      knock(s, 0.018 + rand() * 0.042, f, f * (1.061 + rand() * 0.34), 0.04 + rand() * 0.075, 2.5)
      air(s, 0.016 + rand() * 0.052, 850 + rand() * 2900, 0.126, 0.19, 0.43 + rand() * 0.3)
    }
  } else {
    const land = color.endsWith('Land')
    const material = color.replace('Land', '')
    const g = body.grain
    wood(0.002, 0.43 * g, land)
    air(0.002, 0.137, red ? 327 : 498, 0.383)
    air(0.007, 0.148, 913, 0.226, 0.056)
    if (land) {
      air(0, 0.198, 251, 0.31)
      wood(0.036 + 0.008 * take, 0.36, true)
      fray(0.027, 0.134, 7, 0.082)
    }
    if (material === 'grass') {
      air(0.003, 0.157, 1010, 0.217)
      fray(0.005, 0.114, 8 + take, 0.19)
    } else if (material === 'rock') {
      const f = red ? 578 : 821
      knock(0.002, 0.103, f * 1.39, f * 1.19, 0.365)
      knock(0.007, 0.173, f * 2.27, f * 2.16, 0.139)
      air(0.001, 0.058, 3150, 0.247)
      air(0.022, 0.067, 1740, 0.12)
    } else if (material === 'wood') {
      const f = red ? 213 : 263
      knock(0.003, 0.238, f * 1.081, f, 0.42)
      knock(0.002, 0.171, f * 3.087, f * 3.02, 0.16)
      air(0.004, 0.091, 1530, 0.139)
    } else {
      air(0.007, 0.128, 608, 0.324)
      air(0.019, 0.124, 1970, 0.127)
      for (let n = 0; n < 5 + take; n++)
        air(0.008 + rand() * 0.091, 0.013 + rand() * 0.03, 800 + rand() * 1600, 0.16)
    }
  }
  // Keep headroom for another source and remove discontinuities at trim.
  let peak = 0.001,
    dc = 0
  for (let n = 0; n < end; n++) {
    dc += 0.008 * (data[n] - dc)
    data[n] = (data[n] - dc) * clamp(n / 14) * clamp((end - 1 - n) / 94)
    peak = Math.max(peak, Math.abs(data[n]))
  }
  for (let n = 0; n < end; n++) data[n] *= 0.81 / peak
  return data.slice(0, end)
}
