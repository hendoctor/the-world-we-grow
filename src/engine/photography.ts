import * as T from 'three'
import { type Lighting, type Tier, common } from './lighting'
import { courseTextures, stream } from './creek'

// Surface colour stays scene-linear through the opaque, reflection, water,
// and light-scattering passes. Exposure follows measured scene luminance on
// the GPU. Colour rendering and display transfer happen only at the end.
const vertex = /* glsl */ `
varying vec2 uvScreen;
void main(){uvScreen=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}
`
const setup =
  common +
  /* glsl */ `
uniform sampler2D source,zbuffer,previousEV,exposureMap,atmosphere;
uniform vec2 aperture,invSize,clipZ;
uniform mat3 basis;
uniform float delta,cut,correction,autoMeter,extended;
varying vec2 uvScreen;
float opaqueDepth(vec2 uv){
  float z=texture2D(zbuffer,uv).x;
  return 1./mix(clipZ.x,clipZ.y,z);
}
float luma(vec3 col){return dot(col,vec3(.2126,.7152,.0722));}
vec3 rayDirection(vec2 uv){return basis*vec3((uv*2.-1.)*aperture,-1.);}
`
const meter =
  setup +
  /* glsl */ `
void main(){
  float weight=0.,sum=0.;
  for(int i=0;i<80;i++){
    vec2 uv=vec2((float(i%10)+.5)*.1,(float(i/10)+.5)*.125);
    float y=luma(unpackLight(texture2D(source,uv).rgb));
    float w=1.-smoothstep(.11,.81,length(uv-vec2(.5,.48)));
    sum+=w*log2(clamp(y,.001,1.97));weight+=w;
  }
  float ev=clamp(-2.82-sum/weight*.806,-.72,2.37);
  float old=texture2D(previousEV,vec2(.5)).x*4.-1.;
  float blend=1.-exp(-delta*(old<ev?.93:2.44));
  ev=mix(old,ev,cut>.5?1.:blend);
  gl_FragColor=vec4((ev+1.)*.25,0.,0.,1.);
}
`
// Integrate illumination at real positions along the view ray, testing
// against the snapped shadow map. Shorten at the first visible surface.
const rays =
  setup +
  stream +
  /* glsl */ `
void main(){
  vec2 uv=uvScreen;
  vec3 ray=rayDirection(uv);
  float depth=planeHit(ray,opaqueDepth(uv))*length(ray);
  vec3 dir=normalize(ray);
  float alignment=max(0.,dot(dir,sun));
  float path=min(31.,depth);
  float jitter=fract(52.982*.999*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float accum=0.;
  int count=detail>.91?26:detail>.61?15:7;
  float inv=1./float(count);
  float phase=.15+.82*pow(alignment,4.)+1.17*pow(alignment,31.);
  vec3 origin=(sunProj*vec4(cameraPosition,1.)).xyz*.5+.5;
  vec3 stepVec=(sunProj*vec4(dir,0.)).xyz*.5*path;
  for(int i=0;i<26;i++){
    if(i>=count)break;
    float f=(float(i)+jitter)*inv;
    vec3 q=origin+stepVec*f;
    float outFade=smoothstep(.41,.5,max(abs(q.x-.5),abs(q.y-.5)));
    float light=(1.-outFade)*sunTest(q);
    accum+=light*(1.-f*path*.017);
  }
  float indoor=enclosure(cameraPosition);
  float density=mix(.0024,.0094,indoor);
  float energy=accum*inv*density*path*phase*(1.-.24*rain);
  gl_FragColor=vec4(min(energy*3.,1.),min(depth/34.,1.),0.,1.);
}
`
const finish =
  setup +
  stream +
  /* glsl */ `
float reachAt(vec2 point,float center,float r){
  float dd=center-opaqueDepth(point);
  return smoothstep(.012+.002*center,.15*r,dd)*(1.-smoothstep(.46*r,1.5*r,dd));
}
float contact(vec2 uv,float d){
  if(d>29.||detail<.55)return 1.;
  float darkness=0.;
  for(int i=0;i<5;i++){
    float a=float(i)*2.39996;
    float r=.12+.105*float(i);
    vec2 ofs=vec2(cos(a),sin(a))*r*.29/(aperture*d);
    float a1=reachAt(uv+ofs,d,r),a2=reachAt(uv-ofs,d,r);
    darkness+=a1+a2+.63*min(a1,a2);
  }
  return 1.-min(.49,darkness*.078)*(1.-smoothstep(13.,29.,d));
}
vec3 airLight(vec2 uv,float d){
  if(detail<.38)return vec3(0.);
  vec2 size=invSize*1.33;
  float light=0.,wt=.0,depth=min(1.,d/34.);
  for(int i=0;i<4;i++){
    vec2 off=vec2((i&1)==0?-1.:1.,i<2?-1.:1.)*size;
    vec2 value=texture2D(atmosphere,uv+off).rg;
    float w=.004+exp(-abs(depth-value.g)*81.);
    wt+=w;light+=value.r*w;
  }
  float fade=1.-smoothstep(.014,.17,max(0.,texture2D(atmosphere,uv).g-depth));
  return vec3(1.,.765,.513)*light/(wt*3.)*fade;
}
vec3 filmic(vec3 c){
  // Neutral shoulder, with modest highlight desaturation. Exposure has
  // already been chosen by the meter before this colour transform.
  c=max(vec3(0.),c);
  float bright=max(c.x,max(c.y,c.z));
  vec3 outColor=c*(2.18*c+.116)/(c*(2.11*c+.69)+.178);
  outColor=mix(outColor,vec3(luma(outColor)),.056+.086*smoothstep(.7,5.7,bright));
  if(extended>.5){
    // Invertible transfer for the WebGPU presentation canvas. Extended
    // highlights keep perceptual headroom across the UNORM bridge.
    vec3 high=max(c-.69,0.);
    outColor+=2.57*high/(high+3.8);
    return pow(clamp(outColor/3.67,0.,1.),vec3(.454545));
  }
  vec3 low=outColor*12.92, high=1.055*pow(max(vec3(0.),outColor),vec3(.4166667))-.055;
  return mix(low,high,step(.0031308,outColor));
}
vec3 sampleScene(vec2 uv){return unpackLight(texture2D(source,uv).rgb);}
vec3 antialias(vec2 uv,vec3 c){
  if(detail<.59)return c;
  vec2 d=invSize*.61;
  vec3 a=sampleScene(uv-vec2(d.x,0.)),b=sampleScene(uv+vec2(d.x,0.));
  vec3 e=sampleScene(uv-vec2(0.,d.y)),f=sampleScene(uv+vec2(0.,d.y));
  float mid=luma(c),gap=abs(luma(a)-luma(b))+abs(luma(e)-luma(f));
  float blend=smoothstep(.042,.38,gap/(mid+.11));
  return mix(c,(a+b+e+f)*.25,.39*blend);
}
void main(){
  vec2 uv=uvScreen;
  vec3 ray=rayDirection(uv);
  float z=opaqueDepth(uv);
  vec3 base=sampleScene(uv);
  float t=planeHit(ray,z);
  vec3 linear=t<z?waterSurface(ray,uv,z,t,base):antialias(uv,base)*contact(uv,z);
  linear+=airLight(uv,t*length(ray));
  float expEV=texture2D(exposureMap,vec2(.5)).x*4.-1.;
  vec3 display=filmic(linear*exp2(correction+mix(.65,expEV,autoMeter)));
  gl_FragColor=vec4(display,1.);
}
`
const leanFinish =
  setup +
  stream +
  /* glsl */ `
void main(){
  vec2 uv=uvScreen;
  vec3 ray=rayDirection(uv);
  vec4 band;
  float z=opaqueDepth(uv),t=waterContact(ray,z,band);
  vec3 base=unpackLight(texture2D(source,uv).rgb);
  if(t<z){
    vec3 p=cameraPosition+ray*t;
    float s=band.x,u=band.y;
    vec4 w=n4(vec2(u*2.45,(s-clock*.56)*1.83));
    vec4 ripple=n4(vec2(u*8.7,(s-clock*.44)*5.6));
    float wake=texture2D(whitewater,vec2((u+12.)/24.,(s+96.)/768.)).r;
    vec4 current=localFlow(s,u,band.z,wake);
    vec3 strands=streaks(s,u,current);
    #ifdef QUIET
    vec4 impact=vec4(0.);
    #else
    vec4 impact=contactWake(p.xz);
    #endif
    wake=current.z;
    if(reachRange.w>.5&&s>reachRange.x&&s<reachRange.y)
      wake*=mix(.16,.52,smoothstep(.21,1.34,current.x));
    vec2 slope=(w.xy+ripple.zw-1.)*(.021+.057*current.x+.154*wake)+strands.xy+impact.xy;
    vec3 N=normalize(vec3(slope.x,1.,slope.y));
    vec3 V=normalize(-ray);
    float fres=.34+.66*pow(1.-sat(dot(N,V)),5.);
    vec4 h=mirrorProj*vec4(p,1.);
    vec2 lookup=h.xy/h.w*.5+.5+slope*vec2(.16,.31);
    vec3 reflected=unpackLight(texture2D(reflection,clamp(lookup,.002,.998)).rgb);
    float edge=smoothstep(.451,.499,max(abs(lookup.x-.5),abs(lookup.y-.5)));
    reflected=mix(reflected,vec3(.35,.51,.62),edge);
    float thick=max(0.,z-t);
    vec3 through=mix(vec3(.019,.047,.041),base,exp(-vec3(.8,.62,.77)*thick));
    float spec=sat(dot(sun,reflect(-V,N)));
    float lit=shadow(p,.29);
    vec3 result=mix(through,reflected,fres)+sunFlux()*lit*(1.7*pow(spec,467.));
    float cream=wake*smoothstep(.45,.77,.53*w.x+.47*ripple.x);
    result=mix(result,vec3(.79,.83,.81)*(.24+.68*lit),sat(cream));
    result=aerate(result,impact,strands.z,lit,ripple.r);
    base=mix(base,result,smoothstep(0.,.036,thick)*band.w);
  }
  float ev=texture2D(exposureMap,vec2(.5)).x*4.-1.;
  vec3 c=max(vec3(0.),base*exp2(correction+mix(.65,ev,autoMeter)));
  c=c*(2.18*c+.116)/(c*(2.11*c+.69)+.178);
  gl_FragColor=vec4(pow(c,vec3(.455)),1.);
}
`
function panel(fragmentShader: string, uniforms: Record<string, T.IUniform>) {
  const triangle = new T.BufferGeometry()
  triangle.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const m = new T.Mesh(
    triangle,
    new T.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader,
      uniforms,
      depthWrite: false,
      depthTest: false,
    }),
  )
  m.frustumCulled = false
  return m
}

export class Photography {
  private main: T.WebGLRenderTarget
  private shafts: T.WebGLRenderTarget
  private screens: T.WebGLRenderTarget[]
  private final: T.Mesh
  private lean: T.Mesh
  private quiet: T.Mesh
  private eco = false
  private dust: T.Mesh
  private meter: T.Mesh
  private frame = 0
  private u = {
    source: { value: null as T.Texture | null },
    zbuffer: { value: null as T.Texture | null },
    previousEV: { value: null as T.Texture | null },
    exposureMap: { value: null as T.Texture | null },
    atmosphere: { value: null as T.Texture | null },
    basis: { value: new T.Matrix3() },
    aperture: { value: new T.Vector2() },
    invSize: { value: new T.Vector2() },
    clipZ: { value: new T.Vector2() },
    delta: { value: 0 },
    cut: { value: 1 },
    correction: { value: 0 },
    autoMeter: { value: 1 },
    extended: { value: 0 },
  }
  constructor(readonly l: Lighting) {
    const settings = { type: l.fp.value ? T.HalfFloatType : T.UnsignedByteType }
    this.main = new T.WebGLRenderTarget(2, 2, {
      ...settings,
      depthTexture: new T.DepthTexture(2, 2, T.UnsignedIntType),
    })
    this.shafts = new T.WebGLRenderTarget(1, 1, { ...settings, depthBuffer: false })
    this.screens = [0, 1].map(() => new T.WebGLRenderTarget(1, 1, { ...settings, depthBuffer: false }))
    const uniforms = { ...l, ...this.u, ...courseTextures() }
    this.meter = panel(meter, uniforms)
    this.dust = panel(rays, uniforms)
    this.final = panel(finish, uniforms)
    this.lean = panel(leanFinish, uniforms)
    this.quiet = panel(leanFinish, uniforms)
    ;(this.quiet.material as T.ShaderMaterial).defines.QUIET = 1
  }
  setControls(ev: number, adapt: boolean) {
    this.u.correction.value = ev
    this.u.autoMeter.value = +adapt
  }
  set extended(on: boolean) {
    this.u.extended.value = +on
  }
  get extended() {
    return !!this.u.extended.value
  }
  resize(w: number, h: number, tier: Tier) {
    this.eco = tier === 'software' || tier === 'light'
    this.main.setSize(w, h)
    const scale = tier === 'fine' ? 0.47 : tier === 'balanced' ? 0.36 : tier === 'light' ? 0.26 : 0
    this.shafts.setSize(Math.max(1, Math.ceil(w * scale)), Math.max(1, Math.ceil(h * scale)))
    this.u.invSize.value.set(1 / w, 1 / h)
  }
  reset() {
    this.frame = 0
  }
  releaseContext() {
    for (const target of [this.main, this.shafts, ...this.screens]) target.dispose()
    for (const mesh of [this.meter, this.dust, this.final, this.lean, this.quiet]) {
      mesh.geometry.dispose()
      ;(mesh.material as T.ShaderMaterial).dispose()
    }
    this.reset()
  }
  /** Prime uploads after presentation. The next draw clears this target
   * before any exposure, post-processing or display pass reads it again. */
  prepare(renderer: T.WebGLRenderer, group: T.Object3D, x: number, z: number) {
    const camera = new T.PerspectiveCamera(62, 1.5, 0.12, 120)
    camera.position.set(x, 12, z + 39)
    camera.lookAt(x, 6, z)
    const previous = renderer.getRenderTarget(),
      rect = this.main.viewport.clone(),
      visible = group.visible
    try {
      group.visible = true
      this.main.viewport.set(0, 0, 18, 12)
      renderer.setRenderTarget(this.main)
      renderer.render(group, camera)
    } finally {
      group.visible = visible
      this.main.viewport.copy(rect)
      renderer.setRenderTarget(previous)
    }
  }
  prepareContacts(renderer: T.WebGLRenderer, camera: T.Camera) {
    renderer.compile(this.lean, camera)
    renderer.compile(this.quiet, camera)
  }
  output(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) {
    // Both programs share the live stream field, foam and exposure.
    // Switching before drawing the first ring avoids losing a contact.
    const surface = this.l.rippleCount.value ? this.lean : this.quiet
    renderer.render(this.eco && !this.extended ? surface : this.final, camera)
  }
  draw(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, dt: number) {
    const u = this.u
    renderer.setRenderTarget(this.main)
    renderer.render(scene, camera)
    const calls = renderer.info.render.calls,
      tris = renderer.info.render.triangles
    u.source.value = this.main.texture
    u.zbuffer.value = this.main.depthTexture
    u.basis.value.setFromMatrix4(camera.matrixWorld)
    const half = Math.tan((camera.fov * Math.PI) / 360)
    u.aperture.value.set(half * camera.aspect, half)
    u.clipZ.value.set(1 / camera.near, 1 / camera.far)
    u.cut.value = +(this.frame === 0)
    u.delta.value = dt
    const target = this.screens[this.frame % 2]
    u.previousEV.value = this.screens[1 - (this.frame % 2)].texture
    renderer.setRenderTarget(target)
    renderer.render(this.meter, camera)
    u.exposureMap.value = target.texture
    if ((!this.eco || this.extended) && this.l.detail.value > 0.38) {
      renderer.setRenderTarget(this.shafts)
      renderer.render(this.dust, camera)
    }
    u.atmosphere.value = this.shafts.texture
    renderer.setRenderTarget(null)
    this.output(renderer, camera)
    this.frame++
    return { calls, tris }
  }
}
