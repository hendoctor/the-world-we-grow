import * as T from 'three'
import { Figure } from '../actors/figure'
import { heroes, type Hero } from '../game/contracts'
import { names } from '../game/route'
import { el } from './input'
import './characters.css'

export const heroKey = 'world-we-grow:local:character:1'
export function remembered(store?: Pick<Storage, 'getItem'>): Hero {
  try {
    return (store ?? localStorage).getItem(heroKey) === 'redwood' ? 'redwood' : 'cedar'
  } catch {
    return 'cedar'
  }
}

/** The pair is a separate transparent menu scene. It is released on entry
 * to the walk. No extra canvas or post-processing pass during gameplay. */
export class Characters {
  hero = remembered()
  private readonly canvas = el<HTMLCanvasElement>('portraits')
  private readonly select = el<HTMLSelectElement>('character')
  private readonly scene = new T.Scene()
  private readonly camera = new T.OrthographicCamera(-1.83, 1.83, 1.643, -1.643, 0.1, 42)
  private renderer?: T.WebGLRenderer
  private models: Figure[] = []
  private last = -10
  private disabled = false
  constructor(private readonly selectHero: (id: Hero) => void) {
    this.camera.position.set(0, 2.24, -10)
    this.camera.lookAt(0, 1.49, 0)
    for (const hero of heroes) {
      const button = el('choose-' + hero)
      button.onclick = () => this.choose(hero)
      button.onkeydown = (e) => {
        if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.code)) return
        e.preventDefault()
        const id =
          e.code === 'Home' ? 'cedar' : e.code === 'End' ? 'redwood' : hero === 'cedar' ? 'redwood' : 'cedar'
        this.choose(id)
        el('choose-' + id).focus()
      }
    }
    this.select.onchange = () => this.choose(this.select.value === 'redwood' ? 'redwood' : 'cedar')
    this.choose(this.hero, false)
  }
  private choose(hero: Hero, persist = true) {
    this.hero = hero
    this.select.value = hero
    for (const id of heroes) {
      const button = el('choose-' + id)
      button.setAttribute('aria-checked', String(hero === id))
      button.tabIndex = hero === id ? 0 : -1
    }
    el('characters').dataset.hero = hero
    this.last = -10
    this.selectHero(hero)
    if (persist)
      try {
        localStorage.setItem(heroKey, hero)
      } catch {}
  }
  label(resume: boolean) {
    const text = resume ? 'Continue' : 'Begin'
    const button = el('begin')
    button.textContent = text
    button.setAttribute('aria-label', text + ' as ' + names[this.hero])
    el('new-walk').hidden = !resume
  }
  draw(t: number, still: boolean, software: boolean) {
    if (this.disabled || !this.canvas.clientHeight) return
    if (!this.renderer) {
      const gl = this.canvas.getContext('webgl2', {
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      })
      if (!gl) {
        this.disabled = true
        el('characters').classList.add('text-only')
        return
      }
      this.renderer = new T.WebGLRenderer({ canvas: this.canvas, context: gl, alpha: true, antialias: true })
      this.renderer.setClearColor(0, 0)
      const detail = !software || this.canvas.clientHeight > 290
      for (const hero of heroes) {
        const f = new Figure(hero, detail)
        this.models.push(f)
        const base = new T.Group()
        base.position.x = hero === 'cedar' ? 0.811 : -0.746
        base.add(f.group)
        this.scene.add(base)
      }
      this.canvas.addEventListener('webglcontextrestored', () => (this.last = -10))
    }
    const scale = Math.min(devicePixelRatio, software ? 1.34 : 2, 940 / this.canvas.clientHeight)
    const w = Math.round(this.canvas.clientWidth * scale),
      h = Math.round(this.canvas.clientHeight * scale)
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.renderer.setSize(w, h, false)
      this.last = -10
    }
    if (this.last > 0 && (still || software || t - this.last < 1 / 30)) return
    for (const f of this.models) {
      const chosen = f.id === this.hero
      f.pose(software ? 0.46 : t, 1 / 30, still, undefined, undefined, chosen)
      f.material.uniforms.life.value *= chosen ? 1.1 : 0.81
      f.group.position.y += chosen ? 0.022 : 0
    }
    this.renderer.render(this.scene, this.camera)
    this.last = t
  }
  enter() {
    if (!this.renderer) return
    for (const f of this.models) f.dispose()
    this.models = []
    this.scene.clear()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.width = this.canvas.height = 1
    this.renderer = undefined
    this.disabled = true
  }
}
