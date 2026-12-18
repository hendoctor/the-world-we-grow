import * as T from 'three'
import { common, type Lighting } from '../engine/lighting'
import { clamp, random } from '../game/math'
import { joint } from './species'
import { wildlifeShadow } from './shadows'

// One original wraparound, mipmapped guard-hair texture. Strands have
// narrow shafts and broad, darker clumps. A layer of tipped guard hairs
// breaks up the coarse winter coat of the cottontail. All curves live
// in the loft's own longitudinal UV space so the grain follows the skin.
export function guardHair() {
  const n = 256,
    r = random(973771)
  const data = new Uint8Array(n * n * 4)
  const layer = new Float32Array(n * n)
  for (let i = 0; i < layer.length; i++) layer[i] = r() - 0.5
  const f = (x: number, y: number) => layer[(y & 255) * 256 + (x & 255)]
  for (let y = 0; y < n; y++) {
    const curve = Math.sin(0.19634954 * y) * 0.86
    for (let x = 0; x < n; x++) {
      const i = 4 * (y * n + x)
      const a = x + y * 0.17
      const off = 2.21 * Math.sin(x * 0.04908739 + curve) + 0.86 * Math.cos(y * 0.12271846 + x * 0.09817477)
      const row = Math.floor(off + y)
      let strand = 0,
        deep = 0,
        coarse = 0
      for (let s = 0; s < 12; s++) {
        strand += (f(x + s, row) * (12 - s)) / 55
        deep += (f(x - 2 * s, row + 3) * (14 - s)) / 76
        coarse += f((x >> 2) + (s >> 2), (row >> 1) + (s % 4)) / 12
      }
      data[i] = Math.round(255 * clamp(0.5 + strand * 1.8 + 0.61 * coarse))
      data[i + 1] = Math.round(255 * clamp(0.5 + deep * 1.41 + coarse * 0.89))
      data[i + 2] = Math.round(255 * clamp(0.5 + coarse * 2.8 + 0.35 * strand))
      data[i + 3] = Math.round(
        255 * clamp(0.5 + f(x, row) * 0.44 + strand + deep * 0.66 + 0.13 * Math.sin(a * 0.11)),
      )
    }
  }
  const texture = new T.DataTexture(data, n, n)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.name = 'Basin guard hair'
  texture.needsUpdate = true
  return texture
}
const vert = /*glsl*/ `
uniform mat4 skeleton[${joint.count}];
attribute vec3 boneLink;
attribute vec4 pigment;
varying vec4 dye;
varying vec3 p,n;
varying float above;
varying vec2 coords;
void main(){
  mat4 a=skeleton[int(boneLink.x)];
  mat4 b=skeleton[int(boneLink.y)];
  mat4 bind=a+(b-a)*boneLink.z;
  vec4 q=bind*vec4(position,1.);
  vec4 point=modelMatrix*q;
  p=point.xyz;
  above=q.y;
  n=mat3(modelMatrix)*mat3(bind)*normal;
  dye=pigment;
  coords=uv;
  gl_Position=projectionMatrix*viewMatrix*point;
}`
const frag =
  common +
  wildlifeShadow +
  /*glsl*/ `
uniform sampler2D coat;
uniform vec4 animal;
varying vec4 dye;
varying vec3 p,n;
varying vec2 coords;
varying float above;
void main(){
  float alpha=animal.y;
  vec3 V=cameraPosition-p;
  float d=length(V);
  if(depthPass<.5&&reflectPass<.5){
    alpha*=smoothstep(.27,.59,d);
    if(distance(cameraPosition,actor+vec3(0.,1.6,0.))>2.15)alpha*=lineOfSight(p);
  }
  if(alpha<.999&&hash21(floor(gl_FragCoord.xy))>alpha)discard;
  if(depthPass>.5){gl_FragColor=vec4(1.);return;}
  if(reflectPass>.5&&p.y<-.015)discard;
  vec3 N=normalize(n);
  V/=max(.00001,d);
  if(dot(V,N)<0.)N=-N;
  vec3 colour=dye.rgb;
  float mat=dye.w;
  float grit=0.;
  float nap=1.-step(1.05,mat);
  if(nap>.1){
    vec4 fibres=texture2D(coat,coords);
    vec4 tufts=texture2D(coat,coords*vec2(.339,.27)+vec2(0.,.259));
    float strands=dot(fibres-.5,vec4(.38,.23,.086,.097));
    float mottle=dot(tufts.rgb-.5,vec3(.08,.112,.384));
    grit=(strands+mottle)*(.56+.57*mat);
    colour*=vec3(.994,.99,.98)+grit*animal.x;
    colour+=vec3(.087,.083,.071)*smoothstep(.21,.385,grit)*animal.x;
    colour*=animal.w;
    colour*=1.-.11*rain;
    if(d<14.&&reflectPass<.5){
      vec3 dx=dFdx(p),dy=dFdy(p);
      vec2 tx=dFdx(coords),ty=dFdy(coords);
      vec3 b=normalize(cross(N,dx)*ty.x+cross(dy,N)*tx.x+vec3(.000001));
      N=normalize(N+b*(fibres.x-fibres.y)*.314);
    }
  }
  float facing=dot(N,sun),nv=max(.0,dot(V,N));
  float visibility=min(shadow(p+N*.014,facing),pawShade(p+N*.009));
  vec4 ir=indirect(p+N*.093,N);
  vec3 env=bounced(N,ir);
  float shadowUnder=1.-.46*(1.-smoothstep(-.115,.314,above/animal.z))*(1.-.34*max(0.,N.y));
  float wrapped=sat((facing+.12*nap)/(1.+.12*nap));
  vec3 sunlight=visibility*sunFlux();
  vec3 light=env*shadowUnder+sunlight*wrapped;
  vec3 c=fromSRGB(clamp(colour,vec3(.015),vec3(1.)))*light;
  float edge=pow(1.-nv,3.);
  float forward=pow(sat(-dot(sun,V)),4.);
  // A keratin surface also reflects on dark coats. The broad highlight
  // follows the sun direction and sky irradiance instead of tinting the fur.
  vec3 sheen=mix(vec3(.94,.9,.826),colour,.319);
  float grazed=sat(.39+.54*mat);
  float thread=sq(sat(dot(normalize(sun+V),N)));
  float glossLobe=sq(sq(thread))*facing;
  c+=sheen*edge*(.052*env+sunlight*(.016+.137*forward)*nap)*(.71+grit);
  c+=nap*sheen*(.725+grit)*(.019*sunlight*sat(glossLobe)+
    env*(.0039+.012*grazed*sq(sat(N.y))));
  float gloss=step(1.8,mat);
  if(gloss>.5){
     float spec=pow(sat(dot(normalize(sun+V),N)),62.);
     c+=sunlight*spec*.397+env*(.073+edge*.4);
     if(mat>2.7)c+=vec3(1.08,1.,.861)*(.14+.37*sat(dot(env+sunlight*.32,vec3(.28))));
  }
  gl_FragColor=vec4(packLight(fogged(c,p,d)),1.);
}`
export function coatMaterial(
  light: Lighting,
  texture: T.DataTexture,
  matrices: T.Matrix4[],
  animal: T.Vector4,
) {
  return new T.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      ...light,
      coat: { value: texture },
      skeleton: { value: matrices },
      animal: { value: animal },
    },
    side: T.DoubleSide,
  })
}
