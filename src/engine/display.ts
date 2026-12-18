/// <reference types="@webgpu/types" />

// WebGL2 computes the scene radiance, reflections and filmic curve. Only on
// an extended-range display with explicit WebGPU support do we bridge its
// encoded image to a half-float presentation surface. HUD stays in the DOM.
export const transferShader = /* wgsl */ `
@group(0) @binding(0) var source:texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) id:u32)->@builtin(position) vec4f{
  let p=array<vec2f,3>(vec2f(-1.,-1.),vec2f(3.,-1.),vec2f(-1.,3.));
  return vec4f(p[id],0.,1.);
}
@fragment fn fs(@builtin(position) coord:vec4f)->@location(0) vec4f{
  let encoded=textureLoad(source,vec2i(coord.xy),0).rgb;
  let light=pow(encoded,vec3f(2.2))*3.67;
  // Nonlinear extended-sRGB. Values over diffuse white remain >1.
  let srgb=select(1.055*pow(light,vec3f(1./2.4))-.055,12.92*light,light<=vec3f(.0031308));
  return vec4f(srgb,1.);
}
`
export type OutputPreference = 'auto' | 'sdr'
type Surface = {
  context: GPUCanvasContext
  device: GPUDevice
  pipeline: GPURenderPipeline
  input?: GPUTexture
  bind?: GPUBindGroup
  canvas: HTMLCanvasElement
}

export async function presentation(device: GPUDevice, canvas: HTMLCanvasElement): Promise<Surface> {
  const context = canvas.getContext('webgpu')
  if (!context?.getConfiguration) throw Error('Unsupported presentation context')
  device.pushErrorScope('validation')
  context.configure({
    device,
    format: 'rgba16float',
    alphaMode: 'opaque',
    colorSpace: 'srgb',
    toneMapping: { mode: 'extended' },
  })
  if ((await device.popErrorScope()) || context.getConfiguration()?.toneMapping?.mode !== 'extended') {
    context.unconfigure()
    throw Error('Extended presentation unavailable')
  }
  const module = device.createShaderModule({ code: transferShader, label: 'Creek display transfer' })
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] },
  })
  return { context, device, pipeline, canvas }
}

export function blit(surface: Surface, source: HTMLCanvasElement) {
  const { device, context, pipeline, canvas } = surface
  const { width, height } = source
  if (!surface.input || surface.input.width !== width || surface.input.height !== height) {
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    surface.input?.destroy()
    surface.input = device.createTexture({
      size: [width, height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
    })
    surface.bind = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: surface.input.createView() }],
    })
  }
  // Snapshot the just-drawn WebGL canvas in the same animation frame.
  // No CPU readback or retained screenshots.
  device.queue.copyExternalImageToTexture({ source }, { texture: surface.input, colorSpace: 'srgb' }, [
    width,
    height,
  ])
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view: context.getCurrentTexture().createView(),
        clearValue: [0, 0, 0, 1],
        loadOp: 'clear',
        storeOp: 'store',
      },
    ],
  })
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, surface.bind!)
  pass.draw(3)
  pass.end()
  device.queue.submit([encoder.finish()])
}

export class Display {
  private range = matchMedia('(dynamic-range: high)')
  private mode?: OutputPreference
  private active?: Surface
  private generation = 0
  private status = 'SDR'
  private issue = false
  dirty = false
  get extended() {
    return !!this.active
  }
  constructor(
    private webgl: HTMLCanvasElement,
    private precision: boolean,
    private soft: boolean,
  ) {
    this.range.addEventListener?.('change', () => this.choose(this.mode ?? 'auto', true))
  }
  get label() {
    const internal = this.precision ? 'HDR lighting' : 'Compact lighting'
    return internal + ' · ' + this.status
  }
  get detected() {
    return this.range.matches ? 'High display range detected' : 'Standard display range detected'
  }
  private update(label: string) {
    this.status = label
    this.dirty = true
  }
  private release() {
    const old = this.active
    this.active = undefined
    if (old) {
      old.canvas.remove()
      old.input?.destroy()
      old.context.unconfigure()
      old.device.destroy()
    }
  }
  private fallback() {
    this.issue = true
    this.generation++
    this.release()
    this.update('SDR fallback')
  }
  choose(mode: OutputPreference, refresh = false) {
    if (mode === this.mode && !refresh) return
    this.mode = mode
    this.issue = false
    const request = ++this.generation
    this.release()
    this.update('Filmic SDR')
    if (mode === 'sdr' || !this.range.matches) return
    if (!this.precision || this.soft || !navigator.gpu) {
      this.update('SDR fallback')
      return
    }
    this.update('Checking display')
    void this.prepare(request)
  }
  private async prepare(request: number) {
    let gpu: GPUDevice | undefined
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
      if (request !== this.generation) return
      if (!adapter || adapter.info?.isFallbackAdapter) throw Error('No hardware adapter')
      gpu = await adapter.requestDevice()
      if (request !== this.generation) {
        gpu.destroy()
        return
      }
      const canvas = document.createElement('canvas')
      canvas.id = 'extended'
      canvas.hidden = true
      canvas.setAttribute('aria-hidden', 'true')
      canvas.width = this.webgl.width
      canvas.height = this.webgl.height
      const surface = await presentation(gpu, canvas)
      if (request !== this.generation) {
        surface.context.unconfigure()
        gpu.destroy()
        return
      }
      const lost = () => {
        if (this.active === surface) this.fallback()
      }
      gpu.lost.then(lost, lost)
      gpu.addEventListener('uncapturederror', lost)
      this.active = surface
      this.webgl.after(canvas)
      this.update('Extended output')
    } catch {
      gpu?.destroy()
      if (request === this.generation) this.fallback()
    }
  }
  submit() {
    const surface = this.active
    this.dirty = false
    if (!surface || this.issue) return true
    try {
      blit(surface, this.webgl)
      surface.canvas.hidden = false
      return true
    } catch {
      this.fallback()
      return false
    }
  }
}
