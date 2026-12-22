import { el } from './input'
import { clamp } from '../game/math'
import type { OutputPreference } from '../engine/display'
import type { Tier } from '../engine/lighting'

export interface Preferences {
  volume: number
  music: boolean
  musicVolume: number
  menuMotion: boolean
  look: number
  quality: 'auto' | Tier
  steady: boolean
  haptics: boolean
  display: OutputPreference
  exposure: number
  adaptation: boolean
  captions: boolean
  large: boolean
  guide: boolean
  touchMode: boolean
  classicButtons: boolean
  metrics: boolean
}
const checks = [
  'music',
  'menuMotion',
  'steady',
  'haptics',
  'captions',
  'large',
  'guide',
  'touchMode',
  'classicButtons',
  'metrics',
  'adaptation',
] as const
const key = 'world-we-grow:local:preferences:creek-draft-2'
const previousKey = 'world-we-grow:local:preferences:1'
export function settings() {
  const prefs: Preferences = {
    volume: 70,
    music: true,
    musicVolume: 100,
    menuMotion: true,
    look: 100,
    quality: 'auto',
    display: 'auto',
    exposure: 0,
    adaptation: true,
    steady: matchMedia('(prefers-reduced-motion: reduce)').matches,
    haptics: false,
    guide: false,
    captions: false,
    touchMode: matchMedia('(pointer: coarse)').matches,
    classicButtons: false,
    large: false,
    metrics: false,
  }
  try {
    const obj = JSON.parse(localStorage.getItem(key) ?? localStorage.getItem(previousKey) ?? '{}')
    for (let field of checks) if (typeof obj[field] === 'boolean') prefs[field] = obj[field]
    if (['auto', 'fine', 'balanced', 'light'].includes(obj.quality)) prefs.quality = obj.quality
    if (obj.display === 'sdr') prefs.display = 'sdr'
    if (Number.isFinite(obj.exposure)) prefs.exposure = clamp(obj.exposure, -1.5, 1.5)
    if (Number.isFinite(obj.volume)) prefs.volume = clamp(obj.volume, 0, 100)
    if (Number.isFinite(obj.musicVolume)) prefs.musicVolume = clamp(obj.musicVolume, 0, 100)
    if (Number.isFinite(obj.look)) prefs.look = clamp(obj.look, 30, 180)
  } catch {}
  return prefs
}
export function sync(p: Preferences) {
  for (let field of checks) el<HTMLInputElement>(field).checked = p[field]
  el('menu-motion').textContent = p.menuMotion && !p.steady ? 'Pause background' : 'Background paused'
  el('menu-motion').setAttribute('aria-pressed', String(!p.menuMotion || p.steady))
  el<HTMLInputElement>('volume').value = String(p.volume)
  el<HTMLInputElement>('musicVolume').value = String(p.musicVolume)
  el<HTMLInputElement>('look').value = String(p.look)
  el<HTMLSelectElement>('quality').value = p.quality
  el<HTMLSelectElement>('display').value = p.display
  el<HTMLInputElement>('exposure').value = String(p.exposure)
  const stops = (p.exposure > 0 ? '+' : '') + p.exposure.toFixed(2) + ' EV'
  el<HTMLInputElement>('exposure').setAttribute('aria-valuetext', stops)
  el('stops').textContent = stops
  document.body.classList.toggle('large', p.large)
  document.body.classList.toggle('mobile', p.touchMode)
  document.body.classList.toggle('gestures', p.touchMode && !p.classicButtons)
  el('touch').hidden = !p.touchMode
  el('thumb').hidden = !p.classicButtons
  el('classic-option').hidden = !p.touchMode
  el('haptic-option').hidden = !p.touchMode || typeof navigator.vibrate !== 'function'
  el('stats').hidden = !p.metrics
  for (let id of ['title-sound', 'guardian-audio', 'audio']) {
    el(id)
      .querySelector('use')!
      .setAttribute('href', p.volume ? '#sound' : '#mute')
    el(id).setAttribute('aria-label', p.volume ? 'Mute sound' : 'Enable sound')
  }
  try {
    localStorage.setItem(key, JSON.stringify(p))
  } catch {}
}
export function listen(p: Preferences, change: (k: keyof Preferences) => void) {
  for (let field of checks) {
    const box = el<HTMLInputElement>(field)
    box.oninput = () => {
      p[field] = box.checked
      change(field)
    }
  }
  const quality = el<HTMLSelectElement>('quality')
  quality.onchange = () => {
    p.quality = quality.value as Tier
    change('quality')
  }
  const display = el<HTMLSelectElement>('display')
  display.onchange = () => {
    p.display = display.value === 'sdr' ? 'sdr' : 'auto'
    change('display')
  }
  for (let field of ['volume', 'musicVolume', 'look', 'exposure'] as const) {
    const slider = el<HTMLInputElement>(field)
    slider.oninput = () => {
      p[field] = slider.valueAsNumber
      change(field)
    }
  }
}
