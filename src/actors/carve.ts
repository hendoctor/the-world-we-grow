import * as T from 'three'
import { Batch, at, rgb, tint, v } from '../engine/geometry'
import { clamp, random, TAU } from '../game/math'

type Vec = T.Vector3
const vecX = v(1),
  vecZ = v(0, 0, 1)
const power = (x: number, n: number) => Math.sign(x) * Math.pow(Math.abs(x), n)
export const pt = (a: Vec, b: Vec, t: number) => a.clone().lerp(b, t)
export const normal = (a: Vec, b: Vec) => v().subVectors(b, a).normalize()
export const shade = (color: number, scale: number) =>
  rgb(color).reduce((acc, c) => acc * 256 + Math.round(255 * clamp(c * scale)), 0)

// Local-space bark, veins and moss share a single opaque shader. The grain
// follows the swept grain coordinates even when the elbow or knee bends.
// The title uses the same meshes with a soft studio key in display space.
export function finish(scene?: T.ShaderMaterial) {
  const lights = scene?.uniforms
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      sun: lights?.sun ?? { value: v(0.64, 0.82, -0.58).normalize() },
      fp: lights?.fp ?? { value: 1 },
      rain: lights?.rain ?? { value: 0 },
      depthPass: lights?.depthPass ?? { value: 0 },
      reflectPass: lights?.reflectPass ?? { value: 0 },
      russet: { value: 0 },
      time: { value: 0 },
      breeze: { value: 0.3 },
      life: { value: 1 },
      studio: { value: lights ? 0 : 1 },
    },
    vertexShader: /*glsl*/ `
    attribute vec3 color;
    attribute vec4 aux;
    uniform float time,breeze,russet;
    varying vec3 N,P,C;
    varying vec2 grain;
    varying vec4 kind;
    void main(){
      C=color; kind=aux; grain=uv;
      if(aux.y<0.){
        kind.y=0.;
        C*=aux.y<-1.5 ? mix(vec3(.71,.68,.56),vec3(.81,.52,.41),russet) :
           mix(vec3(1.05,1.07,.92),vec3(1.09,.75,.59),russet);
      }
      vec3 q=position;
      float swing=aux.w*breeze;
      q.x+=swing*(.55*sin(3.7*time+position.y*6.)+.45*cos(6.8*time+position.x*8.));
      q.z+=swing*sin(5.*time-position.y*5.);
      vec4 w=modelMatrix*vec4(q,1.);
      P=w.xyz;
      N=mat3(modelMatrix)*normal;
      gl_Position=projectionMatrix*viewMatrix*w;
    }`,
    fragmentShader: /*glsl*/ `
    uniform vec3 sun;
    uniform float studio,depthPass,reflectPass,fp,rain,life;
    varying vec3 N,P,C;
    varying vec2 grain;
    varying vec4 kind;
    void main(){
      if(depthPass>.5){gl_FragColor=vec4(1.);return;}
      // Clip at the creek surface. The flow front is a distance along Z.
      if(reflectPass>.5 && P.y<-.015)discard;
      vec3 n=normalize(N), eye=normalize(cameraPosition-P);
      if(dot(n,eye)<0.)n=-n;
      float rim=pow(1.-max(0.,dot(n,eye)),2.6);
      vec3 light=normalize(sun+vec3(.0,.26,.0));
      float sunlit=max(0.,dot(n,light));
      vec3 key=normalize(vec3(.52,.86,-.69));
      if(studio<.5)key=normalize(eye*vec3(.6,.18,.6)+vec3(.23,.76,-.18));
      float facing=max(0.,dot(n,key));
      float spec=pow(max(0.,dot(n,normalize(eye+key))),16.);
      float vein=grain.x*6.283185;
      float road=vein+.13*sin(3.*vein+grain.y*2.)+.13*sin(grain.y*6.+vein);
      float width=fwidth(road);
      float g=(.087*cos(road*12.+sin(road*3.))+.083*sin(road*33.+grain.y*10.))*(1.-smoothstep(.075,.38,width));
      float line=(1.-smoothstep(.04,.17,abs(sin(road*4.5+grain.y*2.))))*(1.-smoothstep(.025,.39,width));
      float fleck=step(.58,sin(road*3.+grain.y*20.)*sin(road*19.-grain.y*8.));
      vec3 bark=C*(1.+kind.x*(g-.39*line-.22*fleck*(1.-smoothstep(.0,.1,width))));
      float leaf=kind.y;
      vec3 base=bark*bark;
      float sky=.31+.24*max(n.y,0.)+.08*max(-n.y,0.);
      vec3 lit=base*(vec3(.86,.96,1.09)*sky+vec3(1.06,.91,.72)*(.76*facing+.54*sunlit));
      lit+=vec3(1.,.77,.45)*(.048*spec+.125*rim*(.1+.9*max(.0,n.y)))*(1.-leaf*.55);
      lit+=leaf*(base*vec3(1.08,1.15,.51)*(.12+rim*.46)+vec3(.065,.073,.03)*max(0.,n.y)*spec);
      lit*=1.-.16*rain;
      lit+=vec3(.96,.70,.38)*rim*.078*(.26+sunlit);
      lit+=kind.z*base*life*vec3(1.12,.92,.55);
      if(studio>.5) {
        vec3 col=sqrt(max(vec3(0.),lit));
        gl_FragColor=vec4(col,1.);
      } else {
        lit*=.86;
        gl_FragColor=vec4(fp>.5?lit:sqrt(max(lit,vec3(0.))*.25),1.);
      }
    }`,
  })
}

// Sections perpendicular to a moving centreline. Width, depth, twist and
// the side profile are independent, so a boot, bark plate and round stem can
// all be drawn as closed volumes without per-frame geometry allocation.
export class Carve extends Batch {
  readonly r: () => number
  constructor(
    readonly detail: boolean,
    seed = 13,
  ) {
    super()
    this.r = random(seed)
  }
  tube(
    path: Vec[],
    radii: number[],
    color: number,
    sides = 9,
    flat = 1,
    wood = 1,
    hint = vecX,
    twist = 0,
    round = 1,
    light = 0,
    upright = false,
  ) {
    const start = this.count,
      color0 = rgb(color)
    const x = hint.clone(),
      y = v(),
      z = v()
    const phase = this.r() * TAU
    const segs = path.length - 1
    const cuts = this.detail ? sides : Math.max(4, Math.floor(sides * 0.7))
    for (let i = 0; i <= segs; i++) {
      const a = path[Math.max(0, i - 1)],
        b = path[Math.min(segs, i + 1)],
        centre = path[i]
      if (upright) y.set(0, 1, 0)
      else y.subVectors(b, a).normalize()
      if (Math.abs(y.dot(x)) > 0.985) x.copy(Math.abs(y.z) < 0.85 ? vecZ : vecX)
      z.crossVectors(x, y).normalize()
      x.crossVectors(y, z).normalize()
      const t = i / segs
      const taper =
        (radii[Math.max(0, i - 1)] - radii[Math.min(segs, i + 1)]) / Math.max(0.0001, a.distanceTo(b))
      for (let j = 0; j <= cuts; j++) {
        const u = j / cuts,
          angle = u * TAU + t * twist
        const c = Math.cos(angle),
          s = Math.sin(angle)
        const ridge = Math.sin(3 * angle + phase + t * 0.82) * 0.056 + Math.sin(7 * angle + phase) * 0.021
        const radius = radii[i] * (1 + wood * ridge)
        const p = centre
          .clone()
          .addScaledVector(x, radius * power(c, round))
          .addScaledVector(z, radius * flat * power(s, round))
        const n = x
          .clone()
          .multiplyScalar(power(c, 2 - round))
          .addScaledVector(z, power(s, 2 - round) / flat)
          .addScaledVector(y, taper)
          .normalize()
        const value = 0.96 + ridge * wood * 1.45 + 0.035 * Math.sin(phase + u * TAU * 2 + t)
        const k = this.vertex(p, n, u, t, tint(color0, value), wood, 0, light)
        if (i > 0 && j > 0) this.quad(k - cuts - 2, k - 1, k, k - cuts - 1)
      }
    }
    return start
  }
  bulb(
    p: Vec,
    width: number,
    height: number,
    depth: number,
    color: number,
    wood = 0,
    sides = 12,
    round = 1,
    light = 0,
  ) {
    const path: Vec[] = [],
      radii: number[] = []
    const rows = this.detail ? Math.max(5, Math.round(sides * 0.64)) : Math.max(4, Math.floor(sides * 0.41))
    for (let j = 0; j <= rows; j++) {
      const th = (j / rows - 0.5) * Math.PI
      path.push(at(p, 0, height * power(Math.sin(th), round), 0))
      radii.push(Math.max(0.0001, width * power(Math.cos(th), round)))
    }
    this.tube(path, radii, color, sides, depth / width, wood, vecX, 0, round, light)
  }
  // A thin raised ridge has a darker base, a rolled edge and a brighter tip.
  leaf(from: Vec, to: Vec, hint: Vec, width: number, color: number, curl = 0.13, light = 0, flutter = 0.006) {
    const dir = normal(from, to),
      n = v().crossVectors(dir, hint).normalize()
    const across = v().crossVectors(n, dir).normalize()
    const base = rgb(color),
      arch = from.distanceTo(to) * curl
    const steps = light ? 7 : this.detail ? 5 : 3
    for (let i = 0; i <= steps; i++) {
      const f = i / steps
      const w = width * (0.021 + Math.pow(Math.sin(f * Math.PI), 0.69) * (1.2 - 0.37 * f))
      const mid = pt(from, to, f).addScaledVector(n, Math.sin(Math.PI * f) * arch)
      for (let j = -1; j <= 1; j++) {
        const p = mid
          .clone()
          .addScaledVector(across, w * j)
          .addScaledVector(n, j === 0 ? w * 0.31 : 0)
        const normal = n
          .clone()
          .addScaledVector(across, j * 0.53)
          .addScaledVector(dir, (f - 0.5) * 1.1)
          .normalize()
        const value = (0.69 + f * 0.46) * (j === 0 ? 1.12 : j === 1 ? 0.96 : 0.87)
        const k = this.vertex(
          p,
          normal,
          (j + 1) * 0.5,
          f,
          tint(base, light ? value * 0.57 + 0.58 : value),
          0,
          1,
          light,
          flutter * f * f,
        )
        if (i && j !== -1) this.quad(k - 4, k - 1, k, k - 3)
      }
    }
  }
  // Flattened cedar sprays have pairs of folded scales, offset on the stem.
  spray(from: Vec, to: Vec, hint: Vec, width: number, color: number, curl = 0.09) {
    const dir = normal(from, to),
      n = v().crossVectors(dir, hint).normalize()
    const across = v().crossVectors(n, dir).normalize()
    const span = from.distanceTo(to)
    const line = (t: number) => pt(from, to, t).addScaledVector(n, Math.sin(t * Math.PI) * span * curl)
    this.leaf(from, to, across, width * (this.detail ? 0.43 : 0.79), color, curl)
    const count = this.detail ? 5 : 2
    for (let j = 0; j < count; j++) {
      for (const sign of [-1, 1]) {
        const t = ((j + 0.16 + 0.072 * sign) * 0.7) / count
        const tip = line(t + 0.26)
          .addScaledVector(across, width * sign * (1.04 - t * 0.74))
          .addScaledVector(n, width * 0.12)
        this.leaf(
          line(t),
          tip,
          across,
          width * (this.detail ? 0.225 : 0.365),
          shade(color, 0.97 + 0.21 * t + this.r() * 0.08),
          0.036,
        )
      }
    }
  }
  cone(p: Vec, size: number) {
    this.bulb(p, 0.71 * size, size, 0.68 * size, 0x59311e, 0.5, 8)
    if (this.detail)
      for (let i = 0; i < 15; i++) {
        const a = i * 2.399,
          t = i / 15
        const mid = at(p, 0.61 * size * Math.cos(a), (t - 0.5) * size * 1.37, 0.61 * size * Math.sin(a))
        this.bulb(mid, 0.32 * size, 0.36 * size, 0.32 * size, i % 3 ? 0x9a5d35 : 0xc1854d, 0.36, 5)
      }
    const tip = at(p, 0, size, 0)
    this.leaf(tip, at(tip, size, size, -0.4 * size), vecZ, 0.39 * size, 0x95bb3f)
    this.leaf(tip, at(tip, -0.29 * size, 1.25 * size, 0.27 * size), vecX, 0.42 * size, 0xd0de64)
  }
  twig(a: Vec, b: Vec, width: number, color: number, light = 0) {
    this.tube(
      [a, pt(a, b, 0.12), pt(a, b, 0.88), b],
      [0.001, width, width * 0.72, 0.001],
      color,
      6,
      1,
      0,
      vecX,
      0,
      1,
      light,
    )
  }
}
