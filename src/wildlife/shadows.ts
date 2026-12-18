import * as T from 'three'
import type { Lighting, Tier } from '../engine/lighting'

// Slow canopy updates are fine while Cedar watches a clearing. Moving
// animals need their own current silhouette even when the viewer is still.
// The second camera only draws the nearby skinned meshes on layer three.
const textureSize: Record<Tier, number> = { fine: 1024, balanced: 640, light: 384, software: 192 }
export class WildlifeShadows {
  private target?: T.WebGLRenderTarget
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 96.1)
  private dummy = new T.DepthTexture(1, 1, T.UnsignedIntType)
  private box = new T.Box3()
  private centre = new T.Vector3()
  private size = new T.Vector3()
  constructor(private light: Lighting) {
    this.camera.layers.set(3)
    this.dummy.compareFunction = T.LessEqualCompare
    this.dummy.needsUpdate = true
    this.light.pawDepth.value = this.dummy
  }
  clear() {
    this.box.makeEmpty()
  }
  include(mesh: T.Object3D) {
    this.box.expandByPoint(mesh.position)
    mesh.layers.enable(3)
  }
  render(r: T.WebGLRenderer, group: T.Group, tier: Tier) {
    const l = this.light
    const width = textureSize[tier]
    l.pawDepth.value = this.dummy
    l.pawFilter.value.set(0, 0, 0, 0)
    if (this.target && this.target.width !== width) {
      this.target.dispose()
      this.target = undefined
    }
    if (this.box.isEmpty()) return
    if (!this.target) {
      const texture = new T.DepthTexture(width, width, T.UnsignedIntType)
      texture.compareFunction = T.LessEqualCompare
      texture.magFilter = texture.minFilter = T.LinearFilter
      this.target = new T.WebGLRenderTarget(width, width, { depthTexture: texture })
    }
    // Include the entire rack and stride of the largest resident even
    // when just one animal is visible. Leave a small margin for filtering.
    const p = this.box.getCenter(this.centre)
    const half = Math.ceil((this.box.getSize(this.size).length() * 0.5 + 2.68) * 4) * 0.25
    const camera = this.camera
    camera.position.copy(p).addScaledVector(l.sun.value, 48)
    camera.lookAt(p)
    camera.left = camera.bottom = -half
    camera.right = camera.top = half
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    l.pawProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    l.depthPass.value = 1
    try {
      r.setRenderTarget(this.target)
      r.render(group, camera)
    } finally {
      r.setRenderTarget(null)
      l.depthPass.value = 0
    }
    l.pawDepth.value = this.target.depthTexture
    const light = tier === 'light' || tier === 'software'
    l.pawFilter.value.set(1 / width, (2 * half) / width, light ? 10 : 17, light ? 14 : 21)
  }
  release() {
    this.target?.dispose()
    this.dummy.dispose()
  }
}

export const wildlifeShadow = /*glsl*/ `
uniform highp sampler2DShadow pawDepth;
uniform mat4 pawProj;
uniform vec4 pawFilter;
float pawShade(vec3 p){
  if(pawFilter.x==0.)return 1.;
  float d=distance(actor.xz,p.xz);
  if(d>pawFilter.w)return 1.;
  vec3 q=(pawProj*vec4(p,1.)).xyz*.5+.5;
  if(max(abs(q.x-.5),abs(q.y-.5))>.498||q.z<=0.||q.z>=1.)return 1.;
  q.z-=(.006+1.16*pawFilter.y)/96.;
  float visibility=texture(pawDepth,q);
  if(detail>.62&&reflectPass<.5){
    vec2 a=vec2(.84,.48)*max(pawFilter.x,pawFilter.x*.009/pawFilter.y);
    vec2 b=vec2(a.y,-a.x);
    visibility=.24*visibility+.19*(texture(pawDepth,q+vec3(a,0.))+texture(pawDepth,q-vec3(a,0.))+
                 texture(pawDepth,q+vec3(b,0.))+texture(pawDepth,q-vec3(b,0.)));
  }
  return mix(visibility,1.,smoothstep(pawFilter.z,pawFilter.w,d));
}
`
