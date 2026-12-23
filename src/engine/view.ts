import * as T from 'three'
import { SunCasters } from './sunCasters'
import { Display } from './display'
import { Photography } from './photography'
import { Rig } from './camera'
import { PatchCull } from './patches'
import { Weather } from './weather'
import { ChapterView } from '../world/chapterView'
import { Wildlife } from '../wildlife/ecology'
import { WildlifeView } from '../wildlife/view'
import { Cedar } from '../actors/cedar'
import { Adventure } from '../game/adventure'
import { smooth } from '../game/math'
import { Basin } from '../world/landmarks'
import { ContactView } from './contactView'
import { Pieces } from '../world/pieces'
import { Woodland } from '../world/woodland'
import { SunAndSky, QUALITY, createLighting, type Tier, type Lighting } from './lighting'
import { materials, selectSurfacePath, type Mats } from './material'
import { Land } from '../world/terrain'
import { Creek } from './creek'
import { START, groundPoint, REDWOOD } from '../world/basin'
import { xy } from './geometry'

export class Viewport {
  readonly basin = new Basin()
  wildlife = new Wildlife(this.basin)
  private readonly animals: WildlifeView
  readonly cedar: Cedar
  game = new Adventure(this.basin)
  readonly woodland: Woodland
  readonly pieces: Pieces
  private readonly response: ContactView
  readonly scene = new T.Scene()
  private warmed = false
  private readonly casters: SunCasters
  private readonly cull = new PatchCull()
  private readonly depthCull = (camera: T.Camera) =>
    this.cull.select(camera, 1, this.land.group, this.woodland.group)
  private readonly mirrorCull = (camera: T.Camera) =>
    this.cull.select(camera, 2, this.land.group, this.woodland.group)
  readonly photo: Photography
  readonly display: Display
  readonly camera = new T.PerspectiveCamera(55, 1, 0.065, 945)
  readonly rig = new Rig(this.camera)
  readonly weather: Weather
  chapter: ChapterView
  readonly sky: SunAndSky
  readonly land: Land
  readonly creek: Creek
  readonly mats: Mats
  readonly renderer: T.WebGLRenderer
  readonly device: string
  auto: Tier
  tier: Tier
  private targetsFor = ''
  private lastPose = -1
  private lastHero?: Adventure['actor']['id']
  ratio = 1
  dt = 1 / 60
  lightOnly: boolean
  metrics = { calls: 0, triangles: 0, passes: 0, totalTriangles: 0, frames: 0, ms: 0, mp: 0 }
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly light: Lighting,
  ) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    })
    if (!gl) throw new Error('WebGL 2 is unavailable. Enable graphics acceleration or try another browser.')
    this.renderer = new T.WebGLRenderer({ canvas, context: gl, alpha: false, antialias: false })
    light.fp.value =
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float') ? 1 : 0
    this.photo = new Photography(light)
    this.renderer.info.autoReset = false
    this.renderer.debug.onShaderError = (gl, program, vs, fs) => {
      const msg = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)].join('\n')
      throw new Error('Shader error. ' + msg)
    }
    const e = gl.getExtension('WEBGL_debug_renderer_info')
    this.device = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    this.lightOnly = /swiftshader|llvmpipe|software/i.test(this.device)
    this.display = new Display(canvas, Boolean(light.fp.value), this.lightOnly)
    this.tier = this.lightOnly ? 'software' : 'light'
    this.auto = this.tier
    this.mats = materials(light)
    this.casters = new SunCasters(this.mats)
    this.weather = new Weather(light)
    this.chapter = new ChapterView(this.mats, light)
    this.scene.add(this.weather.group, this.chapter.group)
    this.land = new Land(this.mats)
    this.cedar = new Cedar(this.mats, this.land.sample)
    this.light.heels.value = this.cedar.roots.heels
    this.scene.add(this.cedar.group)
    this.woodland = new Woodland(this.basin, this.mats)
    this.pieces = new Pieces(this.mats)
    this.response = new ContactView(this.mats, light)
    this.scene.add(this.woodland.group, this.pieces.group, this.response.spray, this.response.leaves.mesh)
    this.sky = new SunAndSky(light)
    this.animals = new WildlifeView(this.land, light)
    this.scene.add(this.animals.group)
    this.creek = new Creek(light)
    this.scene.add(this.sky.sky, this.land.group)
    light.family.value.copy(xy(groundPoint(REDWOOD)))
    const p = groundPoint(START)
    this.camera.position.set(p.x + 4, p.y + 2.05, p.z + 8)
    this.camera.lookAt(p.x - 1, p.y + 1.54, p.z - 2)
    this.resize()
  }
  resize(force = false) {
    const w = Math.max(1, this.canvas.clientWidth),
      h = Math.max(1, this.canvas.clientHeight)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    const budget = QUALITY[this.tier]
    const scale = Math.min(Math.sqrt(budget.pixels / (w * h)), devicePixelRatio) * this.ratio
    this.renderer.setSize(Math.round(w * scale), Math.round(h * scale), false)
    const target = this.tier + '-' + w + '-' + h
    if (force || target !== this.targetsFor) {
      this.targetsFor = target
      selectSurfacePath(this.mats, this.tier === 'software' || this.tier === 'light')
      const anisotropy = this.tier === 'software' || this.tier === 'light' ? 1 : 4
      for (const [name, { value }] of Object.entries(this.light))
        if (
          name.endsWith('Map') &&
          name !== 'foliageMap' &&
          value instanceof T.Texture &&
          value.anisotropy !== anisotropy
        ) {
          value.anisotropy = anisotropy
          value.needsUpdate = true
        }
      this.cedar.economize(this.tier === 'software' || this.tier === 'light')
      this.sky.resize(this.tier)
      this.creek.resize(this.tier, w / h)
    }
    this.photo.resize(this.canvas.width, this.canvas.height, this.tier)
    if (force) this.photo.reset()
    this.metrics.mp = (this.canvas.width * this.canvas.height) / 1e6
  }
  // Three replaces its WebGL registries on restoration. Detach the old
  // registries while the old context is lost, before any new render can
  // attach a second set of disposal handlers to the same geometry. Keep
  // CPU-side attributes, texture sources, actor state and chapter intact.
  releaseContext() {
    const materials = new Set<T.Material>(Object.values(this.mats))
    const textures = new Set<T.Texture>()
    this.scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Line) {
        o.geometry.dispose()
        for (const mat of Array.isArray(o.material) ? o.material : [o.material]) materials.add(mat)
      }
    })
    for (const mat of materials) {
      if (mat instanceof T.MeshBasicMaterial && mat.map) textures.add(mat.map)
      mat.dispose()
    }
    for (const item of Object.values(this.light)) {
      if (item.value instanceof T.Texture && !item.value.isRenderTargetTexture) textures.add(item.value)
    }
    this.animals.release()
    this.sky.dispose()
    this.casters.dispose()
    this.warmed = false
    this.creek.dispose()
    this.photo.releaseContext()
    for (const texture of textures) texture.dispose()
  }
  // First appearance of the nursery uploads the painted sign, timber
  // textures and the largest early building. Pay that cost under the title.
  prepareTrail() {
    const { group, at } = this.chapter.nursery
    this.photo.prepare(this.renderer, group, at.x, at.z)
  }
  setGame(game: Adventure) {
    this.rig.cut()
    this.photo.reset()
    this.game.contacts.bodies.dispose()
    this.game = game
    this.lastHero = undefined
    this.wildlife = new Wildlife(this.basin)
    this.scene.remove(this.chapter.group)
    this.chapter.group.traverse((x) => {
      if (!(x instanceof T.Mesh)) return
      x.geometry.dispose()
      if (x.material instanceof T.MeshBasicMaterial) {
        x.material.map?.dispose()
        x.material.dispose()
      }
    })
    this.chapter = new ChapterView(this.mats, this.light)
    this.scene.add(this.chapter.group)
  }
  render(seconds: number, dt: number, menu: boolean, still: boolean) {
    const point = this.game.actor
    const { sky, creek, camera, renderer: r, scene, tier } = this
    const begin = performance.now()
    this.light.actor.value.set(point.x, point.y, point.z)
    const first = this.rig.update(this.game, dt, seconds, menu, still)
    // A landing within the crown can put the next grip behind a dozen
    // leaf cards, even looking down. Open the space gradually as Cedar
    // leaves the ground. Keep the ground view, branches and shadows.
    const rise = point.y - this.game.contacts.ground(point.x, point.z)
    const radius = 5.05 * smooth(1.75, 4.8, rise)
    const lens = camera.position
    const span = (lens.x - point.x) ** 2 + (lens.y - point.y - 1.6) ** 2 + (lens.z - point.z) ** 2
    this.light.crownRoom.value.set(radius * radius, span, point.y + 1.94)
    // Root tips and animal feet use the same active ribbon triangles.
    this.land.update(point.z, tier)
    // The title has a separate full-resolution portrait stage.
    this.cedar.group.visible = !menu
    if (!menu) this.cedar.update(this.game, seconds, dt, first, still)
    this.chapter.update(this.game, dt, seconds, still, this.land.sample)
    const { wet, wind } = this.weather.update(this.game, dt, tier, still)
    this.animals.draw(this.wildlife, point, camera, tier)
    this.woodland.update(point, tier, this.chapter.hydration)
    this.pieces.update(this.game, tier, still)
    this.response.update(this.game, tier, still)
    this.light.moving.value = +(
      Math.hypot(point.vx, point.vz) > 0.07 ||
      !point.grounded ||
      !!this.game.gesture ||
      this.game.branch.busy ||
      this.game.contacts.bodies.active.size ||
      (point.grip > 0 && point.grip < 1)
    )
    sky.update(seconds, wet, wind, tier)
    if (tier === 'software' && menu) this.light.detail.value = 0.35
    r.info.reset()
    this.weather.group.visible = false
    // Snap the cached sun shadow at contact and after retraction. In
    // the low-cost tier a resting depth map can otherwise last 80 frames.
    // Selecting another guardian in Pause does not move the camera or
    // change the grip. Its silhouette still invalidates both cached views.
    const hero = menu ? undefined : point.id
    const changedHero = hero !== this.lastHero
    this.lastHero = hero
    const pose = (point.grip === 1 ? 1 : 0) + (this.game.branch.caught ? 2 : this.game.branch.busy ? 4 : 0)
    const low = tier === 'software' || tier === 'light'
    // Compile both paths on the first low-cost draw, before a visit.
    // Re-prime on context restoration. No new shader on the first splash.
    if (low && !this.warmed) {
      const strip = this.land.patches.values().next().value
      if (strip) {
        const original = strip.material
        try {
          for (const soil of [this.mats.earth, this.mats.openEarth]) {
            strip.material = soil
            r.compile(strip, camera, scene)
          }
        } finally {
          strip.material = original
        }
        this.photo.prepareContacts(r, camera)
        this.warmed = true
      }
    }
    const updatedDepth = sky.renderDepth(
      r,
      scene,
      tier,
      changedHero || (this.lastPose !== pose && (pose === 0 || point.grip === 1 || this.game.branch.caught)),
      this.depthCull,
      low ? this.casters : undefined,
    )
    this.lastPose = pose
    this.animals.shadows.render(r, this.animals.group, tier)
    const visitors = this.light.herds.value || this.light.pawFilter.value.x
    const soil = low && !visitors ? this.mats.openEarth : this.mats.earth
    for (const strip of this.land.patches.values()) strip.material = soil
    if (changedHero) creek.invalidate()
    creek.reflect(r, scene, camera, tier, this.mirrorCull, updatedDepth)
    this.cull.select(camera, 0, this.land.group, this.woodland.group)
    this.weather.group.visible = true
    const { calls: extra, triangles: more } = r.info.render
    this.photo.extended = this.display.extended
    const { calls, tris } = this.photo.draw(r, scene, camera, dt)
    if (!this.display.submit()) {
      // If presentation failed synchronously, replace the encoded bridge
      // with the SDR transfer before the browser composites this frame.
      this.photo.extended = false
      this.photo.output(r, camera)
    }
    const m = this.metrics
    m.calls = calls - extra
    m.triangles = tris - more
    m.totalTriangles = r.info.render.triangles
    m.passes = extra
    m.ms = performance.now() - begin
    m.frames++
  }
  static async create(canvas: HTMLCanvasElement) {
    return new Viewport(canvas, await createLighting())
  }
}
