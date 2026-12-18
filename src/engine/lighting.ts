import * as T from 'three'
import type { SunCasters } from './sunCasters'
import { contactUniforms } from './contactView'
import { probes } from './probes'
import { random, mix } from '../game/math'

export type Tier = 'fine' | 'balanced' | 'light' | 'software'
export const QUALITY = {
  fine: {
    pixels: 2359296,
    mirror: 720,
    shadow: 2048,
    range: 145,
    near: 34,
    plants: 27,
    branches: 1,
    distance: 1,
  },
  balanced: {
    pixels: 1120000,
    mirror: 440,
    shadow: 1280,
    range: 114,
    near: 26,
    plants: 20,
    branches: 0.81,
    distance: 0.84,
  },
  light: {
    pixels: 750000,
    mirror: 192,
    shadow: 768,
    range: 95,
    near: 20,
    plants: 16,
    branches: 0.54,
    distance: 0.73,
  },
  software: {
    pixels: 750000,
    mirror: 128,
    shadow: 384,
    range: 75,
    near: 16,
    plants: 11,
    branches: 0.34,
    distance: 0.66,
  },
}
export function noiseMap() {
  const rng = random(847)
  const s = 256,
    a = new Uint8Array(s * s * 4)
  for (let i = 0; i < a.length; i++) a[i] = Math.floor(rng() * 256)
  const t = new T.DataTexture(a, s, s, T.RGBAFormat)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

async function surfaceTextures() {
  const loader = new T.TextureLoader()
  const files = {
    foliage: 'canopy',
    bark: 'pine_bark_diff',
    barkNormal: 'pine_bark_nor_gl',
    rock: 'mossy_rock_diff',
    rockNormal: 'mossy_rock_nor_gl',
    path: 'grass_path_2_diff',
    wet: 'brown_mud_03_diff',
    wetNormal: 'brown_mud_03_nor_gl',
    board: 'weathered_planks',
    plankNormal: 'weathered_planks_normal',
    paint: 'distressed_painted_planks',
    gravel: 'dry_river_pebbles',
    gravelNormal: 'dry_river_pebbles_normal',
    humus: 'forest_ground_04',
  }
  const maps: Record<string, { value: T.Texture }> = {}
  await Promise.all(
    Object.entries(files).map(async ([key, file]) => {
      const map = await loader.loadAsync('/materials/' + file + '.webp').catch((error) => {
        if (key !== 'bark' && key !== 'barkNormal') throw error
        // Keep animated limbs visible on failed wood decodes. The surface
        // shader expects untagged sRGB samples and a tangent-space normal.
        const pixel = key === 'bark' ? [121, 106, 91, 255] : [128, 128, 255, 255]
        const fallback = new T.DataTexture(new Uint8Array(pixel), 1, 1)
        fallback.needsUpdate = true
        return fallback
      })
      map.wrapS = map.wrapT = T.RepeatWrapping
      map.anisotropy = key === 'foliage' ? 1 : 4
      maps[key + 'Map'] = { value: map }
    }),
  )
  return maps
}

export async function createLighting() {
  const base = {
    ...contactUniforms(),
    clock: { value: 0 },
    rain: { value: 0.1 },
    breeze: { value: 1.0 },
    wetness: { value: 0.78 },
    sun: { value: new T.Vector3(-0.315, 0.282, -0.906).normalize() },
    fogNear: { value: new T.Color().setRGB(0.53, 0.66, 0.68) },
    fogFar: { value: new T.Color().setRGB(0.95, 0.81, 0.66) },
    actor: { value: new T.Vector3() },
    heels: { value: Array.from({ length: 6 }, () => new T.Vector4()) },
    prints: { value: Array.from({ length: 18 }, () => new T.Vector4()) },
    herds: { value: 0 },
    pawDepth: { value: null as T.Texture | null },
    pawProj: { value: new T.Matrix4() },
    pawFilter: { value: new T.Vector4(0, 0, 0, 0) },
    detail: { value: 1 },
    sunProj: { value: new T.Matrix4() },
    sunDepth: { value: null as T.Texture | null },
    sunSize: { value: 1024 },
    depthPass: { value: 0 },
    reflectPass: { value: 0 },
    mirrorProj: { value: new T.Matrix4() },
    reflection: { value: null as T.Texture | null },
    noiseTex: { value: noiseMap() },
    waterLine: { value: 0 },
    flow: { value: 0 },
    pool: { value: 0 },
    family: { value: new T.Vector3() },
    healing: { value: 0 },
    crownRoom: { value: new T.Vector3() },
    sunRange: { value: 56 },
    fp: { value: 1 },
    moving: { value: 0 },
    air: { value: 1 },
  }
  const [maps, fields] = await Promise.all([surfaceTextures(), probes()])
  return { ...base, ...maps, ...fields }
}
export type Lighting = Awaited<ReturnType<typeof createLighting>>

export const common = /* glsl */ `
uniform float clock,rain,wetness,breeze,detail,reflectPass,depthPass,waterLine,flow,sunSize,healing,air;
uniform vec3 sun,fogNear,fogFar,actor,family;
uniform float sunRange,fp;
uniform sampler2D noiseTex,dome;
uniform highp sampler2DShadow sunDepth;
uniform highp sampler3D watershed,windowRoom;
const vec3 SunWatts=vec3(3.88,2.80,1.64);
const vec3 FarmPoint=vec3(-26.62682,5.6,-116.);
uniform mat4 sunProj;
float sat(float n){return clamp(n,0.,1.);}
float sq(float v){return v*v;}
float lineOfSight(vec3 p){
  vec3 axis=actor+vec3(0.,1.58,0.)-cameraPosition;
  vec3 ray=p-cameraPosition;
  float t=clamp(dot(ray,axis)/max(.01,dot(axis,axis)),0.,1.);
  float lateral=length(ray-axis*t);
  float nearLens=smoothstep(.4,1.18,length(ray));
  float nearActor=smoothstep(.77,1.,t);
  return nearLens*max(nearActor,smoothstep(.52+.72*t,1.42+1.07*t,lateral));
}
float hash21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
vec4 n4(vec2 v){return texture2D(noiseTex,(v+.5)/256.);}
float noise(vec2 v){return n4(v).r;}
float fbm(vec2 p){
  return .54*noise(p)+.27*noise(p*2.05+18.)+.13*noise(p*4.1+3.)+.06*noise(p*8.2);
}
// Shader inputs other than texture data are linear unless explicitly decoded.
// fp=0 is the compact normalized fallback. The square-root encoding trades
// a little highlight headroom for smooth penumbra gradients on RGBA8.
vec3 fromSRGB(vec3 u){return u*(u*(u*.305306011+.682171111)+.012522878);}
vec3 packLight(vec3 c){return fp>.5?c:sqrt(max(c,vec3(0.))*.25);}
vec3 unpackLight(vec3 c){return fp>.5?c:4.*c*c;}
vec3 haze(vec3 d){
  float s=max(dot(sun,d),0.);
  vec3 sky=mix(vec3(.255,.349,.432),vec3(1.15,.925,.627),pow(s,4.3));
  return mix(sky,vec3(.36,.439,.48),rain*.74);
}
vec3 fogged(vec3 col,vec3 p,float dist){
  vec3 d=normalize(p-cameraPosition);
  float m=max(dist-.7,0.)*(.00391+.0039*rain)*air;
  float low=.76+.31*(1.-smoothstep(2.,13.,p.y));
  float f=1.-exp(-m*(.45+.72*min(1.6,m))*low);
  return mix(col,haze(d),min(f,.997));
}
vec3 sunFlux(){return SunWatts*(1.-.67*rain);}
float enclosure(vec3 pos){
  vec3 delta=abs(pos-FarmPoint-vec3(0.,2.65,0.));
  return 1.-smoothstep(-.117,.054,max(max(delta.x-4.4,delta.z-3.),delta.y-2.76));
}
vec4 indirect(vec3 point,vec3 normal){
  vec3 p=vec3((point.x+80.)/160.,(point.z+630.)/688.,(point.y+1.28)/24.);
  vec4 value=texture(watershed,p);
  value.rgb*=value.rgb;
  vec3 room=point-FarmPoint;
  if(abs(room.x)<4.65&&abs(room.z)<3.23&&room.y<5.62){
    // A fixed half-texel gutter prevents bleeding between the four
    // stacked direction volumes at the floor and the rafters.
    vec3 slot=vec3(room.x/8.48+.5,room.z/5.68+.5,clamp((room.y-.09)/4.98,.027778,.972222)*.25);
    vec4 field=texture(windowRoom,slot);
    field.rgb*=field.rgb;
    if(detail>.41){
      mat3 moments=mat3(texture(windowRoom,slot+vec3(0.,0.,.25)).rgb,
                       texture(windowRoom,slot+vec3(0.,0.,.50)).rgb,
                       texture(windowRoom,slot+vec3(0.,0.,.75)).rgb);
      vec3 cosine=(moments*normal-vec3(dot(normal,vec3(.50196078))))*2.008;
      field.rgb*=clamp(vec3(1.)+1.68*cosine,.24,2.69);
    }
    value=mix(value,field,enclosure(point));
  }
  return value;
}
vec3 bounced(vec3 n,vec4 ir){
  float open=ir.w;
  vec3 skyBlue=mix(vec3(1.09,.92,.71),vec3(.90,1.055,1.19),.5+.5*n.y);
  return (.0084+ir.rgb*(1.045+.73*n.y*max(.26,open)))*skyBlue;
}
float sunTest(vec3 uvw){
  return texture(sunDepth,uvw);
}
float shadow(vec3 pos,float ndl){
  vec3 q=(sunProj*vec4(pos,1.)).xyz*.5+.5;
  float edge=max(abs(.5-q.x),abs(.5-q.y));
  if(edge>.5||q.z<0.||q.z>1.)return .86;
  float texel=1./sunSize;
  // A slope-dependent world bias stays constant when the patch moves.
  q.z-=(.017+sunRange*texel*(.44+1.46*(1.-abs(ndl))))/156.;
  float visibility = sunTest(q);
  if(detail>.62&&reflectPass<.5){
    vec2 a=vec2(.81,.47)*texel;
    vec2 b=vec2(a.y,-a.x);
    visibility=.24*visibility+.19*(sunTest(q+vec3(a,0.))+sunTest(q-vec3(a,0.))+
                  sunTest(q+vec3(b,0.))+sunTest(q-vec3(b,0.)));
  }
  return mix(visibility,.86,smoothstep(.421,.499,edge));
}
vec3 skyColor(vec3 d){
  float phi=atan(d.x,-d.z)-atan(sun.x,-sun.z);
  vec2 uv=vec2(.6001+phi*.15915494,(.5-(asin(clamp(d.y,-1.,1.))+.048)*.31830989)*1.6);
  vec3 env=exp2(texture2D(dome,uv).rgb*20.-5.);
  float s=sat(dot(d,sun));
  // Finite solar disk separate from the sky, so interpolation across a
  // hot texel can't turn the sun into a square.
  env=min(env,vec3(4.7,4.45,4.1))*vec3(1.28,1.10,.94);
  env+=vec3(6.1,4.84,3.24)*pow(s,550.)+vec3(64.,49.,30.)*smoothstep(.999953,.999992,s);
  env=mix(env,haze(d),rain*.57);
  return mix(haze(d),env,smoothstep(-.11,.058,d.y));
}
`

export class SunAndSky {
  sky: T.Mesh
  private frame = -1
  // A sampler2DShadow needs a real comparison texture even when the
  // depth-only branch returns before any fetch. A null uniform can
  // otherwise bind Three's uninitialised colour fallback in WebGL.
  private dummy = new T.DepthTexture(1, 1, T.UnsignedIntType)
  private target!: T.WebGLRenderTarget
  private sunCam = new T.OrthographicCamera(-29, 29, 29, -29, 0.1, 160)
  private anchor = new T.Vector3(0, -500, 0)
  constructor(readonly lights: Lighting) {
    this.dummy.compareFunction = T.LessEqualCompare
    this.dummy.needsUpdate = true
    this.sky = new T.Mesh(
      new T.SphereGeometry(690, 32, 14),
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        uniforms: lights,
        vertexShader: `varying vec3 dir;
        void main(){dir=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}`,
        fragmentShader:
          common +
          `varying vec3 dir;
        void main(){gl_FragColor=vec4(packLight(skyColor(normalize(dir))),1.);}`,
      }),
    )
    this.sky.layers.enable(2)
    this.sunCam.layers.set(1)
    this.sky.frustumCulled = false
    this.sky.renderOrder = 500
  }
  resize(t: Tier) {
    this.target?.dispose()
    const size = QUALITY[t].shadow
    this.target = new T.WebGLRenderTarget(size, size, {
      depthTexture: new T.DepthTexture(size, size, T.UnsignedIntType),
    })
    const depth = this.target.depthTexture!
    depth.compareFunction = T.LessEqualCompare
    depth.magFilter = depth.minFilter = T.LinearFilter
    const radius = t === 'fine' ? 28 : t === 'balanced' ? 24 : t === 'light' ? 22 : 18
    this.lights.sunRange.value = radius * 2
    Object.assign(this.sunCam, { left: -radius, right: radius, top: radius, bottom: -radius })
    this.sunCam.updateProjectionMatrix()
    this.lights.sunSize.value = size
    this.lights.sunDepth.value = this.target.depthTexture
    this.frame = -1
  }
  update(seconds: number, wet: number, wind: number, tier: Tier) {
    const l = this.lights
    l.clock.value = seconds
    l.rain.value = wet
    l.breeze.value = wind
    l.detail.value = tier === 'fine' ? 1 : tier === 'balanced' ? 0.72 : tier === 'light' ? 0.42 : 0.25
    l.air.value = tier === 'light' ? 1.12 : tier === 'software' ? 1.18 : 1
    l.fogNear.value.setRGB(mix(0.514, 0.48, wet), mix(0.661, 0.602, wet), mix(0.685, 0.628, wet))
    l.fogFar.value.setRGB(mix(0.993, 0.748, wet), mix(0.822, 0.774, wet), mix(0.674, 0.765, wet))
  }
  renderDepth(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    tier: Tier,
    force = false,
    select?: (camera: T.Camera) => void,
    casters?: SunCasters,
  ) {
    const l = this.lights,
      p = l.actor.value
    // Refresh the patch only as contact moves. Fronds have their own wind.
    const delta = p.distanceToSquared(this.anchor)
    const stride = tier === 'fine' ? 2 : tier === 'balanced' ? 4 : tier === 'light' ? 11 : 18
    if (!force && this.frame >= 0) {
      const moving = delta > 0.001 || l.moving.value > 0.5
      if (
        ++this.frame % (moving ? stride : stride * 5) &&
        delta < (tier === 'software' ? 5.8 : tier === 'light' ? 2.25 : 0.21)
      )
        return false
    }
    this.frame = Math.max(0, this.frame)
    const cam = this.sunCam
    this.anchor.copy(p)
    cam.position.copy(p).addScaledVector(l.sun.value, 85)
    cam.lookAt(p)
    // Anchor the directional depth texels in world space. Motion then
    // moves the coverage boundary rather than crawling over every branch.
    const u = new T.Vector3(1, 0, 0).applyQuaternion(cam.quaternion)
    const v = new T.Vector3(0, 1, 0).applyQuaternion(cam.quaternion)
    const grid = l.sunRange.value / l.sunSize.value
    const snap = (x: number) => Math.round(x / grid) * grid - x
    cam.position.addScaledVector(u, snap(u.dot(p))).addScaledVector(v, snap(v.dot(p)))
    cam.updateMatrixWorld(true)
    l.sunProj.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    this.sky.visible = false
    l.depthPass.value = 1
    // Never bind the texture we are writing.
    l.sunDepth.value = this.dummy
    const previous = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(this.target)
      select?.(cam)
      if (casters) casters.draw(renderer, scene, cam)
      else renderer.render(scene, cam)
    } finally {
      renderer.setRenderTarget(previous)
      l.sunDepth.value = this.target.depthTexture
      l.depthPass.value = 0
      this.sky.visible = true
    }
    return true
  }
  dispose() {
    this.target.dispose()
    this.dummy.dispose()
  }
}
