import * as T from 'three'

import { random, damp } from '../game/math'
import type { Lighting, Tier } from './lighting'
import type { Adventure } from '../game/adventure'
import { season } from '../world/basin'

/** Falling rain streaks in a wrapped local volume, glints and windblown seeds. */
export class Weather {
  group = new T.Group()
  private rain: T.LineSegments
  private motes: T.Points
  private drops = 0
  private wind = 1
  constructor(l: Lighting) {
    const r = random(12787)
    const pts: number[] = []
    for (let i = 0; i < 1030; i++) {
      const x = r(),
        y = r(),
        z = r()
      pts.push(x, y, z, x, y, z)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
    const m = new T.ShaderMaterial({
      uniforms: l,
      depthWrite: false,
      transparent: true,
      blending: T.AdditiveBlending,
      vertexShader: `
      uniform vec3 actor;
      uniform float clock,breeze,rain;
      varying float a;
      void main(){
        float end=mod(float(gl_VertexID),2.);
        vec3 p=fract(position+vec3(-clock*.036*breeze,-clock*(.86+position.x*.15),clock*.018));
        p=(p-.5)*vec3(18.,12.,18.)+actor+vec3(0.,3.5,0.);
        p+=end*vec3(.014,.26,-.004);
        a=(.13+position.z*.34)*rain*smoothstep(1.,3.,distance(p,cameraPosition));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
      fragmentShader: `varying float a; void main(){gl_FragColor=vec4(.64,.79,.86,a);}`,
    })
    this.rain = new T.LineSegments(g, m)
    this.rain.frustumCulled = false
    this.rain.renderOrder = 511
    const motes = new T.BufferGeometry()
    motes.setAttribute('position', new T.Float32BufferAttribute(pts.slice(0, 3 * 480), 3))
    const dust = new T.ShaderMaterial({
      uniforms: l,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `uniform vec3 actor;
        uniform float clock,rain,breeze;
        uniform mat4 sunProj;
        uniform highp sampler2DShadow sunDepth;
        varying float power;
        void main(){
          float time=clock*.71+position.x*42.;
          vec3 p=fract(position-actor/17.+vec3(clock*.01,.002*clock,clock*.004));
          p=(p-.5)*17.+actor+vec3(.29*sin(time),.39*cos(time),.43*cos(time*.74));
          float d=length(p-cameraPosition);
          vec3 q=(sunProj*vec4(p,1.)).xyz*.5+.5;
          float lit=texture(sunDepth,q);
          power=(1.-smoothstep(5.,12.,d))*smoothstep(.52,1.,d)*(.68+.32*sin(time*1.2))*(1.-rain*.6)*lit;
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
          gl_PointSize=clamp((8.+12.*position.y)/d,1.,7.);
        }`,
      fragmentShader: `varying float power;void main(){
        float d=2.*length(gl_PointCoord-.5);
        float glint=(.79*exp(-34.*d*d)+.21*exp(-5.*d*d));
        gl_FragColor=vec4(1.,.83,.42,power*glint);
      }`,
    })
    this.motes = new T.Points(motes, dust)
    this.motes.frustumCulled = false
    this.motes.renderOrder = 510
    this.group.add(this.rain, this.motes)
  }
  update(g: Adventure, dt: number, tier: Tier, still: boolean) {
    const natural = season(-g.actor.z)
    const state = g.story.weather
    // Sun has returned to the orchard. A final shower crosses the old arch.
    const atArch = Math.exp(-(((-g.actor.z - 161) / 14) ** 2))
    const goal = g.done
      ? { still: 0, gather: 0.12, shower: 0.48, drain: 0.07 }[state] * atArch
      : (0.1 + natural * 0.23) * atArch
    this.drops = damp(this.drops, goal, 1.2, dt)
    this.wind = damp(this.wind, state === 'gather' ? 2.38 : 0.74 + 0.85 * this.drops, 1.6, dt)
    this.rain.geometry.setDrawRange(
      0,
      2 * Math.floor((tier === 'software' ? 235 : tier === 'light' ? 378 : 1028) * this.drops),
    )
    this.rain.visible = this.drops > 0.11 && !still
    this.motes.geometry.setDrawRange(0, tier === 'fine' ? 480 : 142)
    this.motes.visible = !still
    return { wet: this.drops, wind: still ? 0.17 : this.wind }
  }
}
