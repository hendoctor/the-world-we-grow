import * as T from 'three'
import type { Land } from '../world/terrain'
import { type Lighting, type Tier } from '../engine/lighting'
import { distance, smooth, type XZ } from '../game/math'
import { anatomy, kinds, type Visitor, type Species } from './species'
import { fadedAt } from './habitat'
import { Skeleton } from './rig'
import { guardHair, coatMaterial } from './coat'
import type { Detail } from './loft'
import { skin } from './model'
import { WildlifeShadows } from './shadows'
import type { Wildlife } from './ecology'

export function detailAt(kind: Species, d: number, tier: Tier, old: number): Detail {
  const large = kind === 'deer' || kind === 'bear'
  // Hysteresis prevents several LOD swaps on every stride or camera toggle.
  const near = (large ? 15 : kind === 'fox' ? 9.8 : 6.7) * (old === 2 ? 1.14 : 1)
  const mid = (large ? 35 : kind === 'fox' ? 23 : 14) * (old > 0 ? 1.12 : 1)
  if ((tier === 'fine' && d < near) || (tier === 'balanced' && d < near * 0.69)) return 2
  if (tier === 'software') return 0
  if (tier === 'light') return d < near * 0.87 ? 1 : 0
  return d < mid ? 1 : 0
}
class AnimalMesh {
  rig: Skeleton
  mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  material: T.ShaderMaterial
  factors = new T.Vector4()
  detail = -1
  constructor(a: Visitor, land: Land, l: Lighting, coat: T.DataTexture) {
    this.rig = new Skeleton(land.sample)
    const textureScale = { fox: 1.16, deer: 0.85, bear: 1.61, rabbit: 1.83 }
    this.factors.set(textureScale[a.kind], 1, anatomy[a.kind].shoulders, 0.985 + Math.sin(a.seed) * 0.054)
    this.material = coatMaterial(l, coat, this.rig.matrices, this.factors)
    this.mesh = new T.Mesh(new T.BufferGeometry(), this.material)
    this.mesh.name = anatomy[a.kind].name + ' ' + a.mark
    this.mesh.matrixAutoUpdate = false
  }
}
export class WildlifeView {
  readonly group = new T.Group()
  private models = new Map<number, AnimalMesh>()
  private library = new Map<string, T.BufferGeometry>()
  private fur = guardHair()
  private prepared = -1
  readonly shadows: WildlifeShadows
  constructor(
    private land: Land,
    private lights: Lighting,
  ) {
    this.shadows = new WildlifeShadows(lights)
    this.group.name = 'Residents of the creek'
  }
  private geometry(k: Species, l: Detail) {
    const key = k + l
    if (!this.library.has(key)) this.library.set(key, skin(k, l))
    return this.library.get(key)!
  }
  draw(world: Wildlife, player: XZ, camera: T.PerspectiveCamera, tier: Tier) {
    // Generate a single shared copy per species and enabled LOD while
    // the title or preference screen is up. Do not rebuild at a sighting.
    const limit = tier === 'software' ? 0 : tier === 'light' ? 1 : 2
    for (let i = this.prepared + 1; i <= limit; i++) {
      for (const kind of kinds) this.geometry(kind, i as Detail)
      this.prepared = i
    }
    this.shadows.clear()
    const shadows = this.lights.prints.value
    let count = 0
    for (const { animal: a } of world.residents) {
      let m = this.models.get(a.mark)
      const d = distance(a, player)
      const far = fadedAt[a.kind]
      const light = tier === 'light' || tier === 'software'
      const end = light ? far * 0.747 : far
      if (d >= end) {
        if (m) m.mesh.visible = false
        continue
      }
      if (!m) {
        m = new AnimalMesh(a, this.land, this.lights, this.fur)
        this.models.set(a.mark, m)
        this.group.add(m.mesh)
      }
      const mesh = m.mesh
      const lens = distance(a, camera.position)
      const level = detailAt(a.kind, Math.min(d, lens), tier, m.detail)
      if (level !== m.detail) {
        mesh.geometry = this.geometry(a.kind, level)
        m.detail = level
      }
      mesh.visible = true
      mesh.layers.set(0)

      if (d < (light ? 20 : 37)) mesh.layers.enable(2)
      m.factors.y = 1 - smooth(end * 0.73, end, d)
      const floor = this.land.sample(a.x, a.z)
      mesh.position.set(a.x, floor, a.z)
      mesh.rotation.y = Math.PI * 0.5 - a.yaw
      mesh.updateMatrix()
      if (d < (light ? 18 : 25)) this.shadows.include(mesh)
      m.rig.pose(a, floor)
      if (lens < 23 && count < 3) {
        const fade = 1 - smooth(16, 23, lens)
        const { kind, yaw, x, z } = a
        const sin = Math.sin(yaw),
          cos = -Math.cos(yaw)
        const i = count * 6
        const body = kind === 'deer' ? 0.955 : kind === 'bear' ? 1.161 : kind === 'fox' ? 0.521 : 0.282
        const strength = kind === 'deer' ? 0.29 : kind === 'bear' ? 0.55 : kind === 'fox' ? 0.44 : 0.69
        const air = m.rig.matrices[0].elements[13]
        shadows[i].set(x, z, 1 / body, fade * strength * (1 - 0.61 * smooth(0.0, 0.27, air)))
        shadows[i + 1].set(sin, cos, kind === 'bear' ? 1.44 : kind === 'rabbit' ? 1.52 : 1.76, 0)
        const family = anatomy[kind]
        for (const [k, f] of m.rig.feet.entries()) {
          const toe = k < 2 ? family.front.toe : family.hind.toe
          const rise = Math.max(0, f.target.y - f.ground)
          const pad = (kind === 'bear' ? 1.2 : 1.49) * toe + 0.24 * rise
          shadows[i + 2 + k].set(
            f.x + sin * toe * 0.316,
            f.z + cos * toe * 0.316,
            1 / (pad * pad),
            0.81 * fade * (1 - smooth(0.0, 0.96 * toe, rise)),
          )
        }
        count++
      }
    }
    this.lights.herds.value = count
  }
  release() {
    for (const g of this.library.values()) g.dispose()
    for (const m of this.models.values()) m.material.dispose()
    this.fur.dispose()
    this.shadows.release()
  }
}
