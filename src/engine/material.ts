import * as T from 'three'
import { wildlifeShadow } from '../wildlife/shadows'
import { leaves } from './leaves'
import { common, type Lighting } from './lighting'

type Style = 'EARTH' | 'BARK' | 'STONE' | 'PLAIN' | 'DISTANT' | 'CITY' | 'STEM' | 'GLOW' | 'PLANK'

export const surfaceVert = /* glsl */ `
attribute vec3 color;
attribute vec4 aux;
uniform float clock,breeze;
uniform vec3 actor;
varying vec3 p,n,tc;
varying vec2 st;
varying vec4 data;
void main(){
  vec4 world=modelMatrix*vec4(position,1.);
  data=aux;
  tc=color;
  st=uv;
  n=mat3(modelMatrix)*normal;
  #if defined(BARK) || defined(STEM)
    float flutter=sin(world.x*.7+clock*1.56+world.z*.47)*.39+sin(world.z*.42+clock*1.17)*.61;
    world.xz+=vec2(1.,.45)*flutter*aux.w*breeze;
  #endif
  p=world.xyz;
  gl_Position=projectionMatrix*viewMatrix*world;
}
`

// Soft, short-range ambient visibility for the torso and four separate
// moving contact pads. Applied only to the terrain beneath nearby visitors.
// Low sun still uses the real shadow map for their long, moving shadows.
const imprint = /*glsl*/ `
#if defined(EARTH)
#ifndef ROOTS_ONLY
${wildlifeShadow}
uniform vec4 prints[18];
uniform int herds;
#endif
uniform vec4 heels[6];
// Short tapered occlusion at each weight-bearing contact. Avoid the
// per-root loop on soil farther than a root span from Cedar.
float rootShade(vec2 p) {
  vec2 delta=p-actor.xz;
  if(dot(delta,delta)>4.84)return 0.;
  float shadow=0.;
  for(int i=0;i<6;i++){
    vec4 axis=heels[i];
    float length2=dot(axis.zw,axis.zw);
    vec2 d=p-axis.xy;
    float s=clamp(dot(d,axis.zw)/max(.0001,length2),-1.,1.);
    d-=axis.zw*s;
    float occlusion=sat(1.-dot(d,d)*(27.+7.*s));
    shadow=max(shadow,occlusion*occlusion*smoothstep(.0003,.011,length2));
  }
  return .59*shadow;
}
float contacts(vec2 p) {
  #ifdef ROOTS_ONLY
  return rootShade(p);
  #else
  float dim=0.;
  for(int i=0;i<3;i++){
    if(i>=herds)break;
    int start=i*6;
    vec4 body=prints[start];
    vec2 delta=(p-body.xy)*body.z;
    float bound=dot(delta,delta);
    if(bound>2.65)continue;
    vec3 axes=prints[start+1].xyz;
    float x=dot(delta,axes.xy);
    float z=dot(delta,vec2(axes.y,-axes.x))*axes.z;
    float envelope=sat(1.-x*x-z*z);
    float grain=body.w*envelope*envelope;
    float paw=0.;
    for(int j=2;j<6;j++){
      vec4 pad=prints[start+j];
      vec2 dist=p-pad.xy;
      float presence=sat(1.-dot(dist,dist)*pad.z);
      paw=max(paw,pad.w*presence*presence);
    }
    dim=max(dim,grain+(1.-grain)*paw);
  }
  return max(dim,rootShade(p));
  #endif
}
#endif
`
const frag =
  common +
  imprint +
  /* glsl */ `
uniform sampler2D barkMap,barkNormalMap,rockMap,rockNormalMap,pathMap,wetMap,wetNormalMap,foliageMap;
uniform sampler2D boardMap,plankNormalMap,paintMap,gravelMap,gravelNormalMap,humusMap;
varying vec3 p,n,tc;
varying vec2 st;
varying vec4 data;

vec3 perturb(vec3 N,vec3 P,vec2 uv,vec3 map,float bump){
  vec3 q0=dFdx(P),q1=dFdy(P);
  vec2 st0=dFdx(uv),st1=dFdy(uv);
  vec3 q1perp=cross(q1,N),q0perp=cross(N,q0);
  vec3 T=q1perp*st0.x+q0perp*st1.x;
  vec3 B=q1perp*st0.y+q0perp*st1.y;
  float inv=inversesqrt(max(max(dot(T,T),dot(B,B)),1.e-9));
  return normalize(N+((map.x-.5)*T+(map.y-.5)*B)*bump*inv);
}
vec3 specularBRDF(vec3 N,vec3 V,float rough,float f0){
  // GGX distribution, height-correlated visibility, Schlick dielectric term.
  vec3 H=normalize(V+sun);
  float nh=sat(dot(N,H)),lh=sat(dot(sun,H)),nv=max(.001,dot(N,V)),nl=max(.001,dot(N,sun));
  float a2=sq(sq(rough));
  float t=(nh*a2-nh)*nh+1.;
  float D=a2/max(.000012,t*t);
  float visibility=.5/max(.01,nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
  float fres=f0+(1.-f0)*pow(1.-lh,5.);
  return vec3(min(6.,D*visibility*fres));
}
void main(){
  // Stems are solid and stop the boom. Only leaf tips may fade near the lens.
  if(depthPass>.5){gl_FragColor=vec4(1.);return;}
  if(reflectPass>.5&&p.y<-.015)discard;
  vec3 V=cameraPosition-p;
  float dist=length(V);
  V/=max(.0001,dist);
  vec3 N=normalize(n);
  #if !defined(EARTH)
    if(dot(V,N)<0.)N=-N;
  #endif
  vec3 geom=N,albedo=tc;
  float ao=1.,rough=.73,film=.0;
  float water=max(flow*(1.-smoothstep(waterLine-.5,waterLine+.5,-p.z)),1.-smoothstep(159.8,161.,-p.z));
  float close=1.-smoothstep(9.,29.,dist);
  float nearby=reflectPass>.5?.0:close;
  float hearth=1.-smoothstep(5.,17.,length(p.xz-family.xz));
  float edge=(1.-smoothstep(-.06,.32,p.y))*water;
  float wet=mix(.15,.89,rain);
  #if defined(EARTH)
    vec2 coord=p.xz;
    vec4 micro=n4(p.xz*.83);
    float s=micro.r-.5;
    float dirt=1.-smoothstep(.56,1.41,abs(data.x)+s*.45+.27*(micro.a-.5));
    float bank=1.-smoothstep(.31,1.47,data.y+.52*s);
    float steep=1.-smoothstep(.49,.79,geom.y);
    vec2 position= p.xz-FarmPoint.xz;
    float track=(1.-smoothstep(.6,1.74,abs(position.y)+s*.62))*smoothstep(4.,7.,position.x)*(1.-smoothstep(20.,25.,position.x));
    dirt=max(track,dirt);
    vec2 fieldUv=mat2(.91,.415,-.415,.91)*coord*.265;
    vec2 gravelUV=coord*.57;
    vec3 field=texture2D(pathMap,fieldUv).rgb;
    float pine=smoothstep(.26,.63,.37*data.z+.37*micro.g+.29*micro.b+.23*(field.g-.51));
    vec3 cover=mix(vec3(.84,.91,.57),vec3(.56,.73,.45),pine);
    cover=mix(cover,vec3(.58,.89,.45),hearth*healing);
    vec3 humus=texture2D(humusMap,coord*.416).rgb;
    vec3 gravel=texture2D(gravelMap,gravelUV).rgb;
    vec3 mud=texture2D(wetMap,coord*.436).rgb;
    albedo=mix(field*cover,humus*vec3(.84,.78,.61),.12+.55*smoothstep(.27,.93,micro.b));
    albedo=mix(albedo,mix(humus,field*vec3(.98,.93,.88),.24+.39*micro.g),dirt);
    float pebbles=smoothstep(.2,.77,.53*micro.g+.45*gravel.r+.16+.24*s);
    vec3 shore=mix(mud*.93,gravel*vec3(.91,.97,.96),pebbles);
    albedo=mix(albedo,shore,max(bank,steep));
    albedo*=tc*(.99-.22*edge-.069*wet);
    if(nearby>.01&&detail>.31){
      vec3 soilNormal=texture2D(wetNormalMap,coord*.436).rgb;
      vec3 gravelNormal=texture2D(gravelNormalMap,gravelUV).rgb;
      N=perturb(N,p,coord,mix(soilNormal,gravelNormal,bank*pebbles),1.47*nearby);
    }
    film=max(edge,wet*(dirt*.46+bank*.62));
    rough=mix(.88,.33,film);
    float feet=1.-smoothstep(.08,1.,length(actor.xz-p.xz));
    ao=1.-.63*feet*(1.-smoothstep(.07,.67,actor.y-p.y));
    ao*=.84+.16*max(dirt,bank);
    float shadeBelow=contacts(p.xz);
    ao*=1.-.53*shadeBelow;
    albedo*=1.-.345*shadeBelow;
  #elif defined(BARK) || defined(STEM)
    vec3 t=texture2D(barkMap,st).rgb;
    vec3 base=tc*t*1.68;
    #ifdef STEM
      // Lichen collects predominantly on the shaded side at the root flare.
      vec4 grains=n4(p.xz*1.7+p.y*.86);
      float growth=smoothstep(.52,.86,grains.g*.42+.45*t.g+.33*(.5-.5*geom.x)+.19*geom.y);
      base=mix(base,vec3(.78,.91,.49)*(.24+.74*t.g),growth*.86);
      base=mix(base,vec3(.93,.75,.52)*(.73+.72*t.r),sat(data.x));
    #else
      base*=vec3(1.05,1.025,.94);
    #endif
    albedo=base;
    if(nearby>.01)N=perturb(N,p,st,texture2D(barkNormalMap,st).xyz,2.32*nearby);
    film=.05+wet*.23+.33*edge;
    rough=.78-.36*film;
    ao=.61+.38*smoothstep(.06,.47,t.g);
  #elif defined(STONE)
    vec2 uv=(p.xz+p.yy*vec2(.49,.81))*.63;
    vec3 stone=texture2D(rockMap,uv).rgb;
    vec3 mud=texture2D(wetMap,p.xz*.4+p.yy*.25).rgb;
    vec3 organic=texture2D(pathMap,p.xz*.59+p.yy*.16).rgb;
    float plant=smoothstep(.54,.79,N.y*.61+mud.g*.57+.24*(n4(p.xz*2.).a-.5))*(1.-edge*.88);
    albedo=mix(stone*tc*1.22,organic*vec3(.74,.94,.42),plant);
    albedo*=.92-.25*edge-.06*wet;
    if(nearby>.01)N=perturb(N,p,uv,texture2D(rockNormalMap,uv).xyz,1.93*nearby);
    film=(.13+.74*edge+.27*wet)*(1.-plant*.88);
    rough=mix(.72,.22,sat(film));
    ao=.84+.15*N.y;
  #elif defined(PLANK)
    float key=data.x;
    vec3 local=p-FarmPoint;
    bool side=abs(geom.x)>.55;
    vec2 plan=side?local.zy:local.xy;
    if(abs(geom.y)>.56)plan=local.xz;
    vec2 uv=(key<1.5||key>3.5)?plan:plan.yx;
    uv*=vec2(.523,.486);
    uv+=vec2(tc.r*.31,tc.b*11.3);
    vec3 t=texture2D(boardMap,uv).rgb;
    float luma=dot(t,vec3(.26,.59,.15));
    float exterior=step(2.5,key)*step(key,3.5);
    float trim=step(.76,tc.g);
    vec3 paint=texture2D(paintMap,uv).rgb;
    float paintWeight=max(exterior,trim)*(1.-smoothstep(.52,.7,1.-luma-.28*paint.g));
    albedo=tc*mix(t*2.27,paint*1.63,paintWeight);
    albedo*=.78+.25*smoothstep(.11,.43,luma);
    if(detail>.31)N=perturb(N,p,uv,texture2D(plankNormalMap,uv).xyz,1.52);
    rough=.64+.17*(1.-luma);
    ao=.63+.37*smoothstep(.0,.36,abs(local.y));
    if(abs(geom.y)>.67)ao=.78+.22*smoothstep(.01,.126,abs(local.z+3.));
    film=.17*exterior;
  #elif defined(CITY)
    gl_FragColor=vec4(packLight(fogged(fromSRGB(albedo)*(.9+.36*N.z+.15*N.y),p,dist*.41)),1.);return;
  #elif defined(DISTANT)
    gl_FragColor=vec4(packLight(fogged(fromSRGB(albedo),p,dist*.67)),1.);return;
  #elif defined(GLOW)
    // Amber resin embedded in Cedar catches light without the flat glow of
    // a quest marker. A small warm contribution keeps it legible in shade.
    float intensity=1.67+.12*sin(clock*2.8+data.x);
    if(data.y>.5){
      intensity=.245+.023*sin(clock*1.85+p.y*3.)+.36*sat(dot(N,sun))*shadow(p,.65);
    }
    gl_FragColor=vec4(packLight(fogged(fromSRGB(albedo)*intensity,p,dist)),1.);return;
  #else
    rough=.66;
    albedo*=.85+.24*noise(p.xz*7.+p.y);
  #endif
  albedo=fromSRGB(clamp(albedo,.0,.985));
  float facing=dot(geom,sun), shade=shadow(p+geom*.016,facing);
  #if defined(EARTH) && !defined(ROOTS_ONLY)
    shade=min(shade,pawShade(p));
  #endif
  vec4 gi=indirect(p+geom*.14,N);
  vec3 env=bounced(N,gi);
  #ifdef STEM
    env+=vec3(.087,.098,.11)*sat(data.x)*(1.-smoothstep(.35,1.15,p.y));
  #endif
  float ndl=sat(dot(N,sun))*smoothstep(-.21,.08,facing);
  float nv=sat(dot(N,V));
  float fres=.033+.957*pow(1.-nv,5.);
  vec3 direct=sunFlux()*shade*ndl;
  vec3 spec=vec3(0.);
  if(detail>.31&&reflectPass<.5){
    spec=specularBRDF(N,V,mix(rough,.8,1.-nearby),.037);
    spec*=.79+.24*film;
    spec*=1.-.91*water*(1.-smoothstep(-.125,.01,p.y));
  }
  vec3 c=albedo*(env*ao+direct*.97)+spec*direct;
  c+=env*fres*(.19+.68*film)*ao;
  if(water>.01&&p.y<0.){
    float caustic=1.-sat(abs(noise(p.xz*3.8+clock*.31)+noise(p.xz*6.+clock*vec2(.21,.41))-1.)*11.);
    c*=1.+.31*sq(caustic)*shade;
  }
  gl_FragColor=vec4(packLight(fogged(c,p,dist)),1.);
}
`
// The low-power route evaluates the probe and the haze on the mesh.
// It still uses the sun depth buffer and true world-space materials.
// ONE receive sample per fragment, with no derivative normal solve or GGX.
const efficientVertex =
  common +
  /* glsl */ `
attribute vec3 color;
attribute vec4 aux;
varying vec3 p,sky,beam,veil,tint;
varying vec4 shadowUV;
varying vec3 coord;
void main(){
  vec4 world=modelMatrix*vec4(position,1.);
  vec3 N=normalize(mat3(modelMatrix)*normal);
  #if defined(BARK) || defined(STEM)
    float flutter=sin(world.x*.7+clock*1.56+world.z*.47)*.39+sin(world.z*.42+clock*1.17)*.61;
    world.xz+=vec2(1.,.45)*flutter*aux.w*breeze;
  #endif
  p=world.xyz;
  gl_Position=projectionMatrix*viewMatrix*world;
  coord=vec3(uv,aux.x);
  tint=color;
  sky=beam=veil=vec3(0.);
  shadowUV=vec4(0.);
  if(depthPass>.5)return;
  vec3 V=cameraPosition-p;
  float dist=length(V);
  V/=max(.0001,dist);
  #ifndef EARTH
  if(dot(V,N)<0.)N=-N;
  #else
  coord=aux.xyz;
  #endif
  float ndl=max(0.,dot(N,sun));
  vec4 ir=indirect(p+N*.11,N);
  float mist=max(0.,dist-.77)*(.0045+.0039*rain)*air;
  float tr=exp(-mist*(.46+.87*min(1.55,mist)));
  sky=bounced(N,ir)*tr;
  #ifdef STEM
    sky+=vec3(.087,.098,.11)*sat(aux.x)*(1.-smoothstep(.35,1.15,p.y))*tr;
  #endif
  beam=sunFlux()*(ndl*tr);
  veil=haze(-V)*(1.-tr);
  vec3 q=(sunProj*vec4(p+N*.021,1.)).xyz*.5+.5;
  q.z-=(.012+sunRange/sunSize*(.52+1.44*(1.-ndl)))/156.;
  shadowUV=vec4(q,1.-smoothstep(.415,.5,max(abs(q.x-.5),abs(q.y-.5))));
  #ifdef STONE
  coord.z=N.y;
  #endif
  #ifdef PLANK
  coord.xy=abs(N.y)>.56?p.xz:abs(N.x)>.56?p.zy:p.xy;
  #endif
}
`
const efficientFragment =
  common +
  imprint +
  /* glsl */ `
uniform sampler2D boardMap,paintMap,barkMap,gravelMap,rockMap,pathMap,humusMap;
varying vec3 p,sky,beam,veil,tint;
varying vec4 shadowUV;
varying vec3 coord;
void main(){
  if(depthPass>.5){gl_FragColor=vec4(1.);return;}
  if(reflectPass>.5&&p.y<-.015)discard;
  vec3 albedo=tint;
  float ao=1.;
  #if defined(EARTH)
    float dirt=1.-smoothstep(.48,1.52,abs(coord.x));
    float bank=1.-smoothstep(.26,1.48,coord.y);
    vec3 field=texture2D(pathMap,p.xz*.235).rgb;
    vec3 soil=texture2D(humusMap,p.xz*.437).rgb;
    vec3 top=mix(field*vec3(.64,.8,.43),soil,.29+.71*dirt);
    top=mix(top,texture2D(gravelMap,p.xz*.52).rgb,bank);
    albedo*=top*(.79+.21*smoothstep(-.11,.29,p.y));
    vec2 local=p.xz-actor.xz;
    float r2=dot(local,local);
    #ifdef ROOTS_ONLY
    if(r2<4.84)albedo*=1.-.45*contacts(p.xz);
    #else
    if(r2<196.&&(r2<4.84||herds>0))albedo*=1.-.45*contacts(p.xz);
    #endif
    if(r2<1.)ao=1.-.72*(1.-smoothstep(.03,1.,sqrt(r2)))*(1.-smoothstep(.1,.54,actor.y-p.y));
  #elif defined(STEM)||defined(BARK)
    vec3 grain=texture2D(barkMap,coord.xy).rgb;
    albedo*=grain*1.61;
    #ifdef STEM
      albedo=mix(albedo,vec3(.93,.75,.52)*(.73+.72*grain.r),sat(coord.z));
    #endif
  #elif defined(STONE)
    vec3 stone=texture2D(rockMap,(p.xz+p.yy*vec2(.49,.81))*.64).rgb;
    albedo*=stone*mix(vec3(.91),vec3(.72,1.08,.38),smoothstep(.38,.73,coord.z+stone.g*.47-.24)*smoothstep(.06,.29,p.y));
  #elif defined(PLANK)
    vec2 st=coord.z<1.5?coord.xy:coord.yx;
    albedo*=coord.z>2.5&&coord.z<3.5?texture2D(paintMap,st*.48).rgb*1.66:texture2D(boardMap,st*.49).rgb*2.09;
  #endif
  float visibility=shadowUV.w>.001?mix(.78,sunTest(shadowUV.xyz),shadowUV.w):.78;
  #if defined(EARTH) && !defined(ROOTS_ONLY)
    visibility=min(visibility,pawShade(p));
  #endif
  gl_FragColor=vec4(packLight(veil+fromSRGB(min(vec3(1.),albedo))*(sky*ao+visibility*beam)),1.);
}
`
export function selectSurfacePath(mats: Mats, efficient: boolean) {
  for (const m of [mats.earth, mats.openEarth, mats.bark, mats.stone, mats.plain, mats.plank, mats.stem]) {
    const next = efficient ? efficientVertex : surfaceVert
    if (m.vertexShader === next) continue
    m.vertexShader = next
    m.fragmentShader = efficient ? efficientFragment : frag
    m.needsUpdate = true
  }
}
export function materials(l: Lighting) {
  const make = (s: Style) =>
    new T.ShaderMaterial({
      uniforms: l,
      vertexShader: surfaceVert,
      fragmentShader: frag,
      defines: { [s]: 1 },
      side: s === 'EARTH' ? T.FrontSide : T.DoubleSide,
    })
  // Keep the root occlusion and sunlight. The second material omits
  // the paw sampler and 18 uniform pads only when neither is active.
  const openEarth = make('EARTH')
  openEarth.defines.ROOTS_ONLY = 1
  return {
    earth: make('EARTH'),
    openEarth,
    bark: make('BARK'),
    stone: make('STONE'),
    plank: make('PLANK'),
    leaf: leaves(l),
    canopy: leaves(l, true),
    stem: make('STEM'),
    city: make('CITY'),
    plain: make('PLAIN'),
    far: make('DISTANT'),
    glow: make('GLOW'),
  }
}
export type Mats = ReturnType<typeof materials>
