import * as T from 'three'
import { QUALITY, type Tier, type Lighting } from './lighting'
import { v } from './geometry'
import { middle, width, bankDistance, REGION, crossings, shoals } from '../world/basin'

// The river runs north (increasing station s = -z). Cache its centre,
// gradient, width and stationary ripples in channel coordinates. Foam is
// seeded by rocks that break the surface, then advected downstream.
export function courseTextures() {
  const rows = 3072,
    cols = 192,
    dz = 768 / rows
  const course = new Uint16Array(rows * 4),
    foam = new Uint8Array(rows * cols * 4)
  for (let i = 0; i < rows * cols; i++) {
    foam[4 * i + 1] = 128
    foam[4 * i + 2] = 128
    foam[4 * i + 3] = 255
  }
  const R = T.DataUtils.toHalfFloat
  for (let i = 0; i < rows; i++) {
    const s = (i + 0.5) * dz - 96
    course.set(
      [
        R(middle(s)),
        R(width(s)),
        R((middle(s + 0.24) - middle(s - 0.24)) / 0.48),
        R((width(s + 0.24) - width(s - 0.24)) / 0.48),
      ],
      4 * i,
    )
  }
  for (const stones of [...shoals.values(), ...crossings.map((c) => c.stones)])
    for (const rock of stones) {
      if (rock.y + rock.h < -0.14 || rock.y > 0.23 || rock.rx < 0.13) continue
      const k = Math.floor((-rock.z + 96) / dz)
      for (let y = k - 5; y <= k + 12; y++) {
        const s = (y + 0.5) * dz - 96
        const v = (s + rock.z) / rock.rz
        if (v < -1.78 || v > 6.5) continue
        const x0 = ((rock.x - middle(-rock.z)) * width(s)) / width(-rock.z)
        for (let x = 0; x < cols; x++) {
          const u = (((x + 0.5) / cols) * 24 - 12 - x0) / rock.rx
          const rho = Math.hypot(v, u)
          const ridge = Math.exp(-((rho - 1.03) ** 2) * 11) * (0.64 - 0.24 * Math.tanh(v))
          const wake = v < 0.07 ? 0 : Math.exp(-((Math.abs(u) - 0.69 - v * 0.19) ** 2) * 5.2 - v * 0.58)
          const f = Math.min(1, Math.max(ridge, wake * 1.14) * Math.min(1, rock.rx * 2.3))
          const index = 4 * (y * cols + x)
          if (index < 0 || index >= foam.length) continue
          if (f * 255 > foam[index]) {
            foam[index] = Math.round(255 * f)
            foam[index + 1] = Math.round(128 + 105 * Math.tanh(u * 2.6) * f)
            foam[index + 2] = Math.round(128 + 87 * Math.tanh(v) * f)
          }
        }
      }
    }
  const data = new T.DataTexture(course, 1, rows, T.RGBAFormat, T.HalfFloatType)
  const ink = new T.DataTexture(foam, cols, rows, T.RGBAFormat)
  for (const map of [data, ink]) {
    map.magFilter = map.minFilter = T.LinearFilter
    map.needsUpdate = true
  }
  return { course: { value: data }, whitewater: { value: ink } }
}

// Plane intersection and occlusion are resolved against the real scene
// depth buffer. This also gives a physical bed distance for absorption.
// Inputs include the pre-water, linear colour and depth along this ray.
export const stream = /* glsl */ `
uniform mat4 mirrorProj;
uniform sampler2D course,whitewater,reflection,waveMap;
uniform float pool;
uniform sampler2D reachFlow;
uniform vec4 reachRange;
uniform vec2 pulse;
uniform vec4 rings[6],strokes[6];
uniform float rippleCount;
// Shared by the full and software paths. The field is read in curved
// channel coordinates. Replace old baked wakes within this patch.
vec4 localFlow(float s,float u,float halfWidth,float baked){
  vec4 base=vec4(.8,0.,baked,0.);
  if(reachRange.w<.5||s<=reachRange.x||s>=reachRange.y)return base;
  float v=(s-reachRange.x)/(reachRange.y-reachRange.x);
  float band=u/halfWidth;
  float w=(1.-smoothstep(.96,1.04,abs(band)))*smoothstep(0.,.07,min(v,1.-v));
  vec4 f=texture2D(reachFlow,vec2(.5+.5*band,v));
  float push=pulse.y*(1.-smoothstep(0.,1.81,abs(s-pulse.x)))*(1.-f.a);
  return mix(base,vec4(f.r*2.4*(1.+.69*push),(f.g*255.-128.)/127.,sat(f.b+.61*push),f.a),w);
}
// Two overlapping advected wave phases. Shifting an obstacle at minute
// twenty never multiplies the change in speed by twenty minutes of clock.
vec3 streaks(float s,float u,vec4 current){
  if(reachRange.w<.5||s<=reachRange.x||s>=reachRange.y)return vec3(0.);
  float edge=smoothstep(0.,1.56,min(s-reachRange.x,reachRange.y-s));
  vec2 drift=current.yx;
  vec2 uv=vec2(u,s);
  float q=fract(.5*clock);
  float r=fract(.5*clock+.5);
  vec2 a=uv-drift*(q*2.-1.);
  vec2 b=uv-drift*(r*2.-1.);
  vec3 churn=mix(n4(a*vec2(21.,6.)).rgb,n4(b*vec2(21.,6.)).rgb,abs(q*2.-1.));
  float froth=smoothstep(.45,.78,.61*churn.x+.39*churn.y);
  float head=smoothstep(.54,1.23,current.x);
  // A separated current leaves a thin turbulent shear layer on either
  // shoulder. Low-speed, uniformly sheltered water stays smooth.
  float shear=smoothstep(.20,.58,current.z)*smoothstep(.37,.76,current.x);
  float edgeFlow=mix(.34,1.,smoothstep(.12,.49,current.x));
  float threads=pow(sat(.5+.46*sin(u*16.+2.*sin(u*4.8+s*.67)+churn.b*2.)),3.);
  float roughness=.013+.083*current.z+.036*head+.035*shear;
  float whiten=(.004+.14*froth)*current.z*edgeFlow +
    shear*(.014+.26*froth)*(.17+.88*threads)+head*threads*(.01+.11*froth);
  // Air collects in a narrow seam on the upstream edge of the wood.
  // Shelter spreads much farther downstream than the breaking line.
  float seam=smoothstep(.68,.92,current.w)*smoothstep(.26,.68,current.z);
  float frothy=seam*(.046+.38*smoothstep(.43,.77,churn.r));
  // Flecks collect where the live field slows before a submerged face.
  // Suppress them in the calm lee and carry them off as speed returns.
  float catchment=smoothstep(.13,.44,current.z)*(1.-smoothstep(.21,.46,current.x));
  catchment*=1.-smoothstep(.31,.63,current.w);
  frothy+=catchment*(.025+.57*smoothstep(.46,.82,churn.r*.67+churn.b*.33));
  float crest=pulse.y*(1.-smoothstep(.04,.47,abs(s-pulse.x+.15*churn.b+.12*sin(4.7*u))))*(1.-current.w);
  return vec3((churn.xy-.5)*(roughness+.12*crest),whiten+frothy+crest*(.064+.39*churn.r))*edge;
}
// Stamp world-space rings and a widening V at each actual contact.
// XY = slope contribution, Z = crest foam. No clock-driven idle splash.
vec4 contactWake(vec2 p){
  if(rippleCount<.5||dot(p-actor.xz,p-actor.xz)>81.)return vec4(0.);
  vec4 wave=vec4(0.);
  // Break the ring into short reflected crests. Fetch the eddies once
  // per surface fragment. The contact centres themselves ride the flow.
  vec4 eddy=n4(vec2(p.x*5.61,(p.y+.43*clock)*6.03))-.5;
  float grain=eddy.x+.63*eddy.y;
  float broken=smoothstep(-.23,.39,eddy.z+.47*eddy.y);
  for(int i=0;i<6;i++) {
    if(float(i)>=rippleCount)break;
    vec4 c=rings[i],f=strokes[i];
    vec2 d=p-c.xy;
    if(dot(d,d)>f.z*f.z*3.1)continue;
    float t=c.z, amp=c.w, fade=(1.-t)*(1.-.44*t);
    float radius=.205+f.z*(1.48*t-.48*t*t);
    d+=eddy.xy*(.037+.109*amp+.077*t);
    float len=length(d);
    float position=(len-radius+.073*grain*amp)/(.041+.052*amp);
    float lip=1.-smoothstep(.04,1.07,abs(position));
    float inner=1.-smoothstep(.05,.89,abs(position+1.76));
    vec2 off=d/max(len,.085);
    float ring=lip+.24*inner;
    float back=-dot(f.xy,d);
    vec2 perp=vec2(-f.y,f.x);
    float side=dot(d,perp);
    float arm=(abs(side)-.235-.48*back+.092*grain)/(.035+.094*amp);
    float trail=smoothstep(-.1,.15,back)*(1.-smoothstep(.36,f.z*1.57,back))*(1.-f.w);
    float wake=(1.-smoothstep(.04,1.22,abs(arm)))*trail;
    float hollow=(1.-smoothstep(.12,.95,abs(arm+1.62)))*trail;
    float rim=ring*(.18+.72*f.w)+wake*(.47+.56*amp);
    float crest=fade*(.27+.73*broken);
    wave.xy+=((lip-inner*.62)*off+perp*sign(side)*(wake-.31*hollow))*fade*(.126+.22*amp)*(.82+.41*broken);
    wave.z+=rim*(.17+amp*.99)*crest;
    wave.w+=(inner*.61+hollow)*fade*(.31+.46*amp);
  }
  return clamp(wave,vec4(-.55,-.55,0.,0.),vec4(.55,.55,1.,1.));
}
// Aerated water retains a fraction of the skylight under the bridge. The
// shaded trough immediately behind the crest keeps a wake legible in glare.
vec3 aerate(vec3 water,vec4 impulse,float streak,float light,float fleck){
  vec3 shadowed=water*(1.-.36*impulse.w);
  vec3 bubbles=mix(vec3(.40,.49,.51),vec3(.81,.87,.82),light);
  float cap=impulse.z*(.24+.79*smoothstep(.14,.83,fleck));
  return mix(shadowed,bubbles,sat(streak*.79+cap));
}
float ring(vec2 uv){
  vec2 cell=floor(uv), q=fract(uv)-.5;
  float id=hash21(cell);
  q+=.34*(vec2(id,hash21(cell+2.))-.5);
  float age=fract(id*47.+clock*1.4);
  float d=length(q)-age*.34;
  return exp(-3800.*d*d)*(1.-age)*step(id,rain*.82);
}
float channelWet(float s,float u,float halfWidth){
  if(s<=160.)return 1.;
  float w=max(1.-smoothstep(160.,161.,s),flow*(1.-smoothstep(waterLine-.48,waterLine+.48,s)));
  float trickle=0.;
  if(reachRange.w>.5&&s>160.&&s<171.5){
    float band=halfWidth*mix(1.45,.29+.85*reachRange.z,smoothstep(160.,163.75,s))*sat((171.5-s)/2.5);
    float bank=abs(u)+.029*sin(3.32*s+u)+.047*cos(s*2.07-1.89*u);
    trickle=1.-smoothstep(band-.18,band+.11,bank);
  }
  return max(w,max(trickle,pool*step(abs(u),.55)*step(s,171.)));
}
float waterContact(vec3 ray,float depth,out vec4 band){
  band=vec4(0.);
  if(ray.y>-.0001||cameraPosition.y<=.001)return depth;
  float t=-cameraPosition.y/ray.y;
  if(t>=depth||t>155.)return depth;
  vec2 p=cameraPosition.xz+t*ray.xz;
  vec2 channel=texture2D(course,vec2(.5,(96.-p.y)/768.)).rg;
  float u=p.x-channel.x;
  if(abs(u)>channel.y+.77)return depth;
  float wet=channelWet(-p.y,u,channel.y);
  if(wet<.03)return depth;
  band=vec4(-p.y,u,channel.y,wet);
  return t;
}
float planeHit(vec3 ray,float depth){
  vec4 band;
  return waterContact(ray,depth,band);
}
vec3 waterSurface(vec3 ray,vec2 uv,float depth,float t,vec3 backdrop){
  vec3 p=cameraPosition+ray*t;
  vec3 V=normalize(-ray);
  float len=length(ray),dist=len*t,s=-p.z;
  float centerUV=(s+96.)/768.;
  vec4 track=texture2D(course,vec2(.5,centerUV));
  float u=p.x-track.r,band=u/track.g;
  float bank=smoothstep(.46,1.01,abs(band));
  float speed=mix(1.,.56,bank)*mix(.85,1.18,flow)*mix(1.,.42,smoothstep(152.,161.,s)*(1.-flow));
  vec3 foamField=texture2D(whitewater,vec2((u+12.)/24.,centerUV)).rgb;
  vec4 current=localFlow(s,u,track.g,foamField.x);
  vec3 strands=streaks(s,u,current);
  vec4 ripple=contactWake(p.xz);
  float wake=current.z*((reachRange.w>.5&&s>reachRange.x&&s<reachRange.y)?mix(.31,.74,smoothstep(.21,1.34,current.x)):1.);
  speed*=.22+.975*current.x;
  // Positive station s points downstream. Advect a channel label between
  // banks, bend it around each obstacle, then add smaller travelling waves.
  // Mixing wave trains of distinct speeds avoids unbounded shear over time.
  float along=s-clock*.54;
  float lateral=mix(u,4.6*band,.71);
  vec2 diversion=(foamField.gb-vec2(.50196))*vec2(-.74,-.46);
  if(reachRange.w>.5&&s>reachRange.x&&s<reachRange.y)
    diversion=vec2(-current.y,.27*current.a);
  float eddy=sin(.63*along+1.34*u-clock*.26)*.13;
  vec2 phase=vec2(lateral+eddy,along)+diversion;
  vec4 l0=texture2D(waveMap,phase*vec2(.089,.126));
  vec2 small=vec2(mix(u,lateral,.53),s-clock*.39)+diversion;
  vec4 l1=texture2D(waveMap,small*vec2(.17,.229)+l0.xy*.031);
  vec2 finer=vec2(u+.061*sin(s*2.),s-clock*.72)+diversion;
  vec4 l2=texture2D(waveMap,finer*vec2(.385,.42)+l1.xy*.037);
  vec2 drift=(l0.xy-.5)*.96+(l1.xy-.5)*.73+(l2.xy-.5)*.55;
  float curl=sin((s-clock*.69)*15.4+l0.z*3.2+u*4.1);
  drift.y+=curl*(.041+.25*wake);
  vec2 tangent=normalize(vec2(track.b+band*track.a,-1.));
  vec2 slope=mat2(-tangent.y,tangent.x,tangent.x,tangent.y)*drift;
  slope*=vec2(.081,.112)*(.49+.58*speed+1.79*wake);
  float drop=0.;
  if(dist<24.){
    if(rain>.06)drop=ring(p.xz*1.8);
    slope+=vec2(.079,.103)*drop;
  }
  slope+=strands.xy+ripple.xy;
  vec3 N=normalize(vec3(slope.x,1.,slope.y));
  float scatter=sat(dot(N,V));
  float thickness=max(0.,(depth-t)*len);
  float fres=.022+.978*pow(1.-scatter,5.);
  float lit=shadow(p,.29);
  vec3 reflected=reflect(-V,N);
  vec4 h=mirrorProj*vec4(p,1.);
  vec2 lookup=h.xy/h.w*.5+.5;
  vec2 offset=vec2(dot(vec3(slope.x,0.,slope.y),basis[0]),N.x*.11+N.z*.76);
  lookup+=offset*vec2(.405,.546)*(.29+.71*sat(1.-dist*.029));
  float edge=smoothstep(.455,.499,max(abs(lookup.x-.5),abs(lookup.y-.5)));
  vec3 mirrored=unpackLight(texture2D(reflection,clamp(lookup,.002,.998)).rgb);
  mirrored=mix(mirrored,haze(reflected)*.86,edge);
  // Project a Snell-law ray to the estimated bottom. Reject rays crossing
  // foreground geometry and coast back to the undisturbed sample there.
  vec3 trans=backdrop;
  vec3 inside=refract(-V,N,.75019);
  if(detail>.30&&thickness>.008){
    float down=min(1.26,max(0.,thickness*V.y));
    vec3 delta=transpose(basis)*(p-cameraPosition+inside*down/max(.25,-inside.y));
    vec2 at=.5-.5*delta.xy/(delta.z*aperture);
    at=mix(uv,at,.52);
    vec2 ruv=clamp(at,.001,.999);
    float rz=opaqueDepth(ruv);
    float gate=1.-smoothstep(.43,.5,max(abs(at.x-.5),abs(at.y-.5)));
    if(rz>t+.001&&gate>.0){
      trans=mix(backdrop,unpackLight(texture2D(source,ruv).rgb),gate);
      thickness=mix(thickness,min(thickness,1.76*(rz-t)*len),gate);
    }
  }
  vec3 extinction=exp(-vec3(.874,.57,.691)*min(5.,thickness));
  vec3 body=vec3(.026,.055,.048)*(.35+.75*lit);
  vec3 under=trans*extinction+body*(1.-extinction);
  float spec=sat(dot(reflected,sun));
  float spread=.213*pow(spec,218.)+1.38*pow(spec,1578.)+14.6*pow(spec,7310.);
  float surface=sat(fres+.096+.21*smoothstep(.15,2.44,thickness));
  vec3 result=mix(under,mirrored,surface)+sunFlux()*spread*lit;
  float turbulence=1.-smoothstep(.006,.17,thickness);
  float pattern=l1.z*.42+l2.z*.34+.16*l0.z+.08*l2.w;
  float bubbles=texture2D(waveMap,finer*vec2(.74,.49)+l1.xy*.28).a;
  float crest=smoothstep(.42,.73,pattern+.093*curl+.089*bubbles);
  float foam=crest*(wake*(.57+.51*bubbles)+turbulence*.117+drop*.32);
  foam+=.26*smoothstep(.77,.92,pattern)*(.116+.73*wake)*speed;
  float front=flow*(1.-smoothstep(.01,.64,abs(s-waterLine)));
  result=mix(result,vec3(.81,.86,.8)*(.18+.28*lit*sunFlux()),sat(foam+front*l2.r*.53));
  result=aerate(result,ripple,strands.z,lit,bubbles);
  return mix(backdrop,result,smoothstep(0.,.026,thickness)*channelWet(s,u,track.g));
}
`

export class Creek {
  private rt!: T.WebGLRenderTarget
  private mirror = new T.PerspectiveCamera()
  private frame = 0
  private last = v(0, 1e4, 0)
  private lastAim = v()
  constructor(private l: Lighting) {
    this.mirror.layers.set(2)
  }
  resize(t: Tier, aspect: number) {
    this.rt?.dispose()
    const n = QUALITY[t].mirror
    const w = aspect < 1 ? Math.max(t === 'software' ? 80 : 126, Math.round(n * aspect)) : n,
      h = aspect < 1 ? n : Math.max(t === 'software' ? 80 : 108, Math.round(n / aspect))
    this.rt = new T.WebGLRenderTarget(w, h, { type: this.l.fp.value ? T.HalfFloatType : T.UnsignedByteType })
    this.l.reflection.value = this.rt.texture
    this.frame = 0
  }
  invalidate() {
    this.frame = 0
  }
  reflect(
    renderer: T.WebGLRenderer,
    scene: T.Scene,
    cam: T.PerspectiveCamera,
    tier: Tier,
    cull: (mirror: T.Camera) => void,
    updatedDepth = false,
  ) {
    this.frame++
    const p = cam.position,
      d = cam.getWorldDirection(v())
    const dry = -p.z > REGION.dam + 40 && !this.l.flow.value
    const shore = bankDistance(p.x, p.z)
    const economical = tier === 'light' || tier === 'software'
    // Reflection coordinates use the original mirror's world transform.
    // Reuse that image on a depth-refresh frame unless the view cut away.
    const turn = this.lastAim.dot(d)
    const drift = this.last.distanceToSquared(p)
    if (this.frame > 1 && economical) {
      if (dry || shore > 30) return
      if (updatedDepth && turn > 0.94 && drift < 16) return
    }
    const stale =
      this.frame === 1 ||
      drift > (tier === 'software' ? 6.25 : tier === 'light' ? 3.24 : 1.34) ||
      turn < (economical ? 0.977 : 0.994)
    if (
      !stale &&
      (dry ||
        shore > 23 ||
        this.frame % (tier === 'fine' ? 2 : tier === 'balanced' ? 3 : tier === 'light' ? 7 : 13))
    )
      return
    if (this.frame > 1 && shore > 12 && Math.sign(p.x - middle(-p.z)) * d.x > 0.42) return
    this.last.copy(p)
    this.lastAim.copy(d)
    const c = this.mirror
    c.fov = cam.fov + 8
    c.aspect = cam.aspect
    c.near = 0.064
    c.far = cam.far
    c.position.set(p.x, -p.y, p.z)
    c.up.set(0, 1, 0).applyQuaternion(cam.quaternion)
    c.up.y *= -1
    c.lookAt(c.position.clone().add(v(d.x, -d.y, d.z)))
    c.updateProjectionMatrix()
    c.updateMatrixWorld(true)
    this.l.mirrorProj.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)
    cull(c)
    this.l.reflectPass.value = 1
    renderer.setRenderTarget(this.rt)
    renderer.render(scene, c)
    renderer.setRenderTarget(null)
    this.l.reflectPass.value = 0
  }
  dispose() {
    this.rt.dispose()
  }
}
