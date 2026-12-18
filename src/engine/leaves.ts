import * as T from 'three'
import { common, type Lighting } from './lighting'

// Many layers of leaves can overlap on a hillside. Project the light once per
// corner, then do a single alpha cutout and one multiply in screen space.
const vertex =
  common +
  /* glsl */ `
attribute vec3 color;
attribute vec4 aux;
uniform vec4 bendOrigins[6],bendForces[6];
varying vec2 st;
varying vec3 tint,veil,directional;
varying vec4 shadowUV;
varying float h;
#ifdef CANOPY
  varying vec4 sight;
#endif
void main(){
  vec4 world=modelMatrix*vec4(position,1.);
  vec3 nn=normalize(mat3(modelMatrix)*normal);
  st=uv;
  float distant=step(.01,abs(aux.z));
  vec2 right=vec2(viewMatrix[0][0],viewMatrix[2][0]);
  world.xz+=right*aux.z;
  if(distant>.5){
    nn=normalize(vec3(sign(aux.z)*right.x,.74,sign(aux.z)*right.y));
  }
  float flutter=.39*sin(world.x*.7+clock*1.56+world.z*.47)+.61*sin(world.z*.42+clock*1.17);
  world.xz+=vec2(1.,.45)*flutter*aux.w*breeze;
  // Pulse history, rather than distance alone, leaves a springing wake.
  // The card bases have zero wind weight and stay pinned to the soil.
  if((aux.x<5.||aux.x==12.||aux.x==13.)&&aux.w>.0001){
    vec2 v=world.xz-actor.xz;
    if(dot(v,v)<16.&&abs(world.y-actor.y)<2.75){
      vec2 bend=vec2(0.);
      for(int i=0;i<6;i++){
        vec4 hit=bendOrigins[i],f=bendForces[i];
        vec2 delta=world.xz-hit.xz;
        if(abs(f.z)<.002 || dot(delta,delta)>=hit.w*hit.w || abs(world.y-hit.y)>2.18)continue;
        float d=length(delta);
        float falloff=1.-smoothstep(.11,hit.w,d);
        bend+=mix(f.xy,delta/max(.08,d),f.w)*f.z*falloff;
      }
      float flex=min(1.,aux.w*30.);
      vec2 contact=v*(1.-smoothstep(.09,.82,length(v)))*.65;
      vec2 push=contact+bend/max(1.,length(bend)*1.91);
      world.xz+=push*flex;
      world.y-=dot(push,push)*.59*flex;
    }
  }
  h=world.y;
  #ifdef CANOPY
    vec3 axis=actor+vec3(0.,1.6,0.)-cameraPosition;
    vec3 delta=world.xyz-cameraPosition;
    float t=dot(delta,axis)/max(.01,dot(axis,axis));
    // A retracted boom has no useful view cylinder. Leave a small
    // aperture around the lens when standing inside a crown.
    sight=dot(axis,axis)<1.44?vec4(delta*.78,0.):vec4(delta-axis*t,t);
    if(depthPass>.5||reflectPass>.5)sight.w=2.;
  #endif
  gl_Position=projectionMatrix*viewMatrix*world;
  tint=veil=directional=vec3(0.);shadowUV=vec4(0.);
  if(depthPass>.5)return;
  vec3 to=world.xyz-cameraPosition;
  float dist=length(to);
  vec3 eye=to/max(.001,dist);
  float s=max(dot(eye,sun),0.);
  float slant=dot(nn,sun);
  float skyward=sat(nn.y);
  vec4 ir=indirect(world.xyz,nn);
  vec3 ambient=bounced(nn,ir);
  vec3 plant=fromSRGB(min(color,1.));
  float muted=dot(plant,vec3(.22,.67,.11));
  plant=mix(plant,vec3(muted),.17)*vec3(1.07,.91,.78);
  bool herb=(aux.x<5.||aux.x==12.||aux.x==13.);
  vec3 scatter=vec3(1.13,1.04,.68)*(.48*max(0.,-slant)+pow(s,6.)*(herb?.69:.37));
  vec3 light=sunFlux()*(max(.0,slant)*.78+scatter+.076);
  float farLight=.22+.62*ir.a;
  float shade=mix(1.,.65,distant);
  vec3 uvw=(sunProj*world).xyz*.5+.5;
  uvw.z-=.00052;
  shadowUV=vec4(uvw,1.-smoothstep(.416,.50,max(abs(uvw.x-.5),abs(uvw.y-.5))));
  if(distant>.5)shadowUV.a=0.;
  if(detail<.6||reflectPass>.5){
    if(shadowUV.a>0.)shade*=mix(farLight,sunTest(uvw),shadowUV.a);
    else shade*=farLight;
    shadowUV.a=0.;
  }else shade*=mix(farLight,1.,shadowUV.a);
  float familyMix=aux.y*healing*(1.-smoothstep(5.,17.,distance(world.xz,family.xz)));
  plant*=mix(vec3(1.),vec3(.48,1.92,.86),familyMix);
  float m=max(0.,dist-.77)*(.0044+.0039*rain)*air;
  float f=1.-exp(-m*(.46+.87*min(1.55,m)));
  tint=plant*(.94*ambient+vec3(.014,.02,.018))*(1.-f);
  directional=plant*light*shade*(1.-f);
  veil=haze(eye)*f;
}
`
const fragment = /* glsl */ `
uniform sampler2D foliageMap;
#ifdef CANOPY
  uniform vec3 crownRoom;
#endif
uniform float depthPass,reflectPass,fp;
uniform highp sampler2DShadow sunDepth;
varying vec2 st;
varying vec3 tint,veil,directional;
varying vec4 shadowUV;
varying float h;
#ifdef CANOPY
  varying vec4 sight;
#endif
void main(){
  vec4 cut=st.x<0.?vec4(1.):texture2D(foliageMap,st);
  #ifdef CANOPY
    float r=dot(sight.xyz,sight.xyz);
    if(sight.w<.96){
      cut.a*=max(smoothstep(1.6,5.2,r),smoothstep(.73,.96,sight.w));
    }
    // Use the existing sight line to recover distance to the shoulder
    // without another per-fragment world coordinate. In first person
    // the retracted boom uses lens-relative coordinates instead.
    if(crownRoom.x>0. && depthPass<.5 && reflectPass<.5){
      float end=1.-sight.w;
      float d=crownRoom.y<1.44?r/(.78*.78):r+end*end*crownRoom.y;
      // Preserve the roof of the crown and the cover on high twigs.
      float above=max(0.,h-crownRoom.z);
      cut.a*=smoothstep(.78*crownRoom.x,1.35*crownRoom.x,d+4.8*above*above);
    }
  #endif
  if(cut.a<.306||reflectPass>.5&&h<-.015)discard;
  if(depthPass>.5){gl_FragColor=vec4(1.);return;}
  float shade=shadowUV.w>0.?mix(1.,texture(sunDepth,shadowUV.xyz),shadowUV.w):1.;
  vec3 light=veil+(tint+directional*shade)*cut.rgb*mix(cut.rgb,vec3(1.),.24);
  gl_FragColor=vec4(fp>.5?light:sqrt(max(light,vec3(0.))*.25),1.);
}
`
export function leaves(l: Lighting, canopy = false) {
  return new T.ShaderMaterial({
    defines: canopy ? { CANOPY: 1 } : {},
    uniforms: l,
    vertexShader: vertex,
    fragmentShader: fragment,
    side: T.DoubleSide,
  })
}
