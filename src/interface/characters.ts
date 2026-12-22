import * as T from 'three'
import { Figure } from '../actors/figure'
import { heroes, type Hero } from '../game/contracts'
import { names } from '../game/route'
import { clamp } from '../game/math'
import { el } from './input'
import { shadeGrove } from './shadeGrove'
import { rootBed } from './rootBed'
import './characters.css'

type Portrait = { figure: Figure; base: T.Group; bed: ReturnType<typeof rootBed> }
type Touch = { id: number; x: number; y: number }
/** A transient selection. Only the host can replace an Adventure. */
export class Characters {
  hero: Hero = 'cedar'
  private readonly picker = el('guardians')
  private readonly pair = el('characters')
  private readonly shade = el<HTMLCanvasElement>('grove-shade')
  private canvas = el<HTMLCanvasElement>('portraits')
  private readonly scene = new T.Scene()
  private readonly camera = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 42)
  private renderer?: T.WebGLRenderer
  private models: Portrait[] = []
  private dirty = true
  private last = -10
  private nextFrame = 0
  private fence?: WebGLSync
  private at = -10
  private fallback = false
  private touch?: Touch
  private blockUntil = 0
  constructor(private readonly audition: (id: Hero) => void) {
    this.camera.position.set(0, 3.12, -10)
    this.camera.lookAt(0, 1.342, 0)
    for (const hero of heroes) {
      const button = el('choose-' + hero)
      button.onclick = (e) => {
        if (e.detail !== 0 && performance.now() < this.blockUntil) return
        this.choose(hero)
      }
      button.onkeydown = (e) => {
        if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.code)) return
        e.preventDefault()
        if (e.repeat) return
        const id =
          e.code === 'Home' ? 'cedar' : e.code === 'End' ? 'redwood' : hero === 'cedar' ? 'redwood' : 'cedar'
        this.choose(id)
        el('choose-' + id).focus({ preventScroll: true })
      }
    }
    this.pair.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return
      if (this.touch || !e.isPrimary) {
        this.touch = undefined
        this.blockUntil = performance.now() + 500
        return
      }
      this.blockUntil = 0
      this.touch = { id: e.pointerId, x: e.clientX, y: e.clientY }
    })
    this.pair.addEventListener('pointerup', (e) => {
      const p = this.touch
      if (!p || p.id !== e.pointerId) return
      this.touch = undefined
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y
      if (Math.hypot(dx, dy) <= 14) return
      // Consume the compatibility click after a swipe or vertical drift.
      this.blockUntil = performance.now() + 460
      if (Math.abs(dx) >= Math.max(38, 1.45 * Math.abs(dy))) this.choose(dx < 0 ? 'cedar' : 'redwood')
    })
    const clear = () => {
      this.touch = undefined
      this.blockUntil = performance.now() + 360
    }
    this.pair.addEventListener('pointercancel', clear)
    window.addEventListener('resize', () => {
      if (this.touch) clear()
      this.dirty = true
    })
    window.addEventListener('blur', clear)
  }
  show(hero: Hero) {
    this.touch = undefined
    this.blockUntil = 0
    this.last = this.at = -10
    this.choose(hero, false)
    el('choose-' + hero).focus({ preventScroll: true })
  }
  private choose(hero: Hero, play = true) {
    this.hero = hero
    for (const id of heroes) {
      const button = el('choose-' + id)
      button.setAttribute('aria-checked', String(hero === id))
      button.tabIndex = hero === id ? 0 : -1
    }
    this.picker.dataset.hero = this.pair.dataset.hero = hero
    el('guardian-begin').setAttribute('aria-label', 'Begin as ' + names[hero])
    this.dirty = true
    if (play) {
      this.at = performance.now() * 0.001
      this.audition(hero)
    }
  }
  private setup(software: boolean) {
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
    })
    if (!gl) {
      this.fallback = true
      this.pair.classList.add('text-only')
      return
    }
    this.renderer = new T.WebGLRenderer({ canvas: this.canvas, context: gl, alpha: true, antialias: true })
    this.renderer.setClearColor(0, 0)
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.fence = undefined
      this.dirty = true
    })
    for (const id of heroes) {
      const figure = new Figure(id, !software)
      const base = new T.Group(),
        bed = rootBed(id)
      base.add(bed, figure.group)
      this.models.push({ figure, base, bed })
      this.scene.add(base)
    }
  }
  draw(t: number, still: boolean, software: boolean) {
    if (this.picker.classList.contains('still') !== still) this.dirty = true
    if (!this.dirty && (still || t < this.nextFrame)) return
    if (!this.canvas.clientHeight) return
    const dt = this.last < 0 ? 1 / 30 : Math.min(0.15, Math.max(0, t - this.last))
    this.picker.classList.toggle('still', still)
    shadeGrove(this.shade, software)
    if (this.fallback) {
      this.dirty = false
      return
    }
    if (!this.renderer) this.setup(software)
    if (!this.renderer) return
    const gl = this.renderer.getContext() as WebGL2RenderingContext
    // Do not build a queue of idle frames while a slow device is drawing.
    // A selection, resize or change to reduced motion always gets priority.
    if (this.fence) {
      if (!this.dirty && gl.clientWaitSync(this.fence, 0, 0) === gl.TIMEOUT_EXPIRED) return
      gl.deleteSync(this.fence)
      this.fence = undefined
    }
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    const scale = Math.min(devicePixelRatio, software ? 1.15 : 2, software ? 960 / w : 1700 / w, 1050 / h)
    const pw = Math.round(w * scale),
      ph = Math.round(h * scale)
    if (pw !== this.canvas.width || ph !== this.canvas.height) this.renderer.setSize(pw, ph, false)
    const aspect = w / h
    const x = Math.max(2.04, aspect * 1.929)
    const camera = this.camera
    camera.left = -x
    camera.right = x
    camera.top = x / aspect
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    const age = clamp((t - this.at) / 1.07)
    const pulse = still ? 0 : Math.sin(Math.PI * age) ** 2
    for (const { figure, base, bed } of this.models) {
      const selected = figure.id === this.hero,
        red = figure.id === 'redwood'
      base.position.x = (red ? -1 : 1) * x * 0.5
      bed.scale.set(Math.min(1.27, x * 0.49), 1, 1.12)
      bed.material.uniforms.life.value = selected ? 1.42 + pulse * 0.61 : 0
      bed.material.uniforms.rain.value = selected ? 0 : 1
      bed.material.uniforms.time.value = still ? 0 : t
      bed.material.uniforms.breeze.value = still ? 0 : 0.63
      figure.pose(t, dt, still, undefined, undefined, selected, selected ? pulse : 0)
      figure.material.uniforms.life.value *= selected ? 1.1 + 0.24 * pulse : 0.72
      if (selected) figure.group.rotateY((red ? 1 : -1) * pulse * 0.097)
    }
    this.renderer.render(this.scene, this.camera)
    if (!still) this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? undefined
    this.last = t
    this.nextFrame = software ? performance.now() * 0.001 + 0.16 : t + 1 / 30
    this.dirty = false
  }
  close() {
    this.touch = undefined
    if (!this.renderer) return
    if (this.fence) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext
      gl.deleteSync(this.fence)
      this.fence = undefined
    }
    for (const { figure, bed } of this.models) {
      figure.dispose()
      bed.material.dispose()
      bed.geometry.dispose()
    }
    this.models = []
    this.scene.clear()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    const fresh = this.canvas.cloneNode(false) as HTMLCanvasElement
    this.canvas.replaceWith(fresh)
    this.canvas = fresh
    this.renderer = undefined
    this.shade.width = this.shade.height = 1
  }
}
