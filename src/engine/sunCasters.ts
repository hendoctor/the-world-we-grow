import * as T from 'three'
import { surfaceVert, type Mats } from './material'

const solid = /* glsl */ `
void main(){gl_FragColor=vec4(1.);}
`

// Same alpha threshold and opaque-card sentinel as the normal leaf pass.
// Depth never opens a sight line through Cedar or a crown.
const cutout = /* glsl */ `
uniform sampler2D foliageMap;
varying vec2 st;
void main(){
  if(st.x>=0. && texture2D(foliageMap,st).a<.306)discard;
  gl_FragColor=vec4(1.);
}
`

/** Sunlight needs only depth. Share the game vertex shaders so branch
 * movement, wind, brush contacts and root tips cast the same silhouette.
 * Only opt in known double-sided materials. Characters with a custom
 * deformation and meshes using material arrays keep their own shader. */
export class SunCasters {
  private readonly replace = new Map<T.Material, T.Material>()
  private readonly meshes: T.Mesh[] = []
  private readonly before: T.Material[] = []
  constructor(m: Mats) {
    const caster = (vertexShader: string, fragmentShader: string, defines = {}) =>
      new T.ShaderMaterial({
        uniforms: m.bark.uniforms,
        defines,
        vertexShader,
        fragmentShader,
        side: T.DoubleSide,
        colorWrite: false,
      })
    const stable = caster(surfaceVert, solid)
    const wood = caster(surfaceVert, solid, { BARK: 1 })
    const leaves = caster(m.leaf.vertexShader, cutout)
    for (const mat of [m.plain, m.stone, m.plank, m.city, m.far, m.glow]) this.replace.set(mat, stable)
    for (const mat of [m.stem, m.bark]) this.replace.set(mat, wood)
    for (const mat of [m.canopy, m.leaf]) this.replace.set(mat, leaves)
  }
  private readonly select = (o: T.Object3D) => {
    if (!(o instanceof T.Mesh) || !o.layers.isEnabled(1) || Array.isArray(o.material)) return
    const caster = this.replace.get(o.material)
    if (!caster) return
    this.meshes.push(o)
    this.before.push(o.material)
    o.material = caster
  }
  draw(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera) {
    try {
      scene.traverseVisible(this.select)
      renderer.render(scene, camera)
    } finally {
      for (let i = 0; i < this.meshes.length; i++) this.meshes[i].material = this.before[i]
      this.meshes.length = this.before.length = 0
    }
  }
  dispose() {
    for (const caster of new Set(this.replace.values())) caster.dispose()
  }
}
