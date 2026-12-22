import { random } from '../game/math'
// A single transparent layer lets the actual creek and canopy show through.
// Repaint only on resize. The travelling pool of light is a CSS gradient.
export function shadeGrove(canvas: HTMLCanvasElement, low: boolean) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  const scale = Math.min(devicePixelRatio, low ? 1.13 : 1.67, 1980 / Math.max(w, h))
  const width = Math.round(w * scale),
    height = Math.round(h * scale)
  if (canvas.width === width && canvas.height === height && canvas.dataset.painted) return
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  canvas.dataset.painted = 'yes'
  ctx.scale(scale, scale)
  const r = random(233)
  const size = Math.min(w, h)
  const leaf = (x: number, y: number, angle: number, len: number, width: number, color: string) => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.bezierCurveTo(0.14 * len, -0.72 * width, 0.58 * len, -width, len, 0)
    ctx.bezierCurveTo(0.52 * len, 0.34 * width, 0.39 * len, 0.82 * width, 0, 0)
    ctx.fill()
    if (len > 22) {
      ctx.strokeStyle = '#d0d89223'
      ctx.lineWidth = 0.7
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.quadraticCurveTo(len * 0.34, -width * 0.23, len * 0.78, -0.043 * width)
      ctx.stroke()
    }
    ctx.restore()
  }
  const flare = (x: number, y: number, radius: number, color: string) => {
    const c = ctx.createRadialGradient(x, y, 0, x, y, radius)
    c.addColorStop(0, color)
    c.addColorStop(1, 'rgba(243,225,149,0)')
    ctx.fillStyle = c
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
  ctx.globalCompositeOperation = 'screen'
  for (let i = 0; i < 38; i++) {
    const side = (i > 20 ? 0.28 : 0.38) * Math.min(w / h, 1)
    const x = (i > 20 ? 0.58 : 0.134) * w + (0.5 - r()) * 0.24 * w
    const a = r() * 0.036 + 0.003
    const end = size * (0.005 + 0.055 * r())
    const col = ctx.createLinearGradient(x, h * 0.025, x + side * h, h * 0.93)
    col.addColorStop(0, '#fdf2a400')
    col.addColorStop(0.24, 'rgba(255,235,155,' + a + ')')
    col.addColorStop(1, '#fffaac00')
    ctx.fillStyle = col
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x + end * 0.38, 0)
    ctx.lineTo(x + side * h + end * 1.9, h * 0.98)
    ctx.lineTo(x + side * h - end * 0.4, h * 0.98)
    ctx.fill()
  }
  for (let i = 0; i < (size > 480 ? 123 : 77); i++) {
    const x = w * r(),
      y = h * (0.11 + 0.75 * r())
    const sun = r() > 0.24,
      radius = (0.6 + r() ** 3 * 2.2) * (size > 480 ? 1 : 0.76)
    flare(x, y, radius * (3 + 7 * r()), sun ? '#ffe58f3f' : '#b6d87933')
    ctx.fillStyle = sun ? '#ffe39d9a' : '#dbfa9853'
    ctx.beginPath()
    ctx.arc(x, y, radius * 0.64, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalCompositeOperation = 'source-over'
  // Fern tips grow inward from the shadowed foreground, clear of the controls.
  for (const edge of [-1, 1]) {
    ctx.save()
    if (edge === 1) {
      ctx.translate(w, 0)
      ctx.scale(-1, 1)
    }
    for (let k = 0; k < 17; k++) {
      const x = (r() - 0.31) * size * 0.32,
        y = h * (0.9 + r() * 0.173)
      const reach = size * (0.157 + 0.33 * r()),
        angle = -0.27 - r() * 1.27
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angle)
      const side = (r() - 0.39) * 0.41
      ctx.strokeStyle = k < 8 ? '#344d3095' : '#0e2820dc'
      ctx.lineWidth = 1.3
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.quadraticCurveTo(reach * 0.5, -side * reach * 0.8, reach, side * reach * 0.19)
      ctx.stroke()
      for (let i = 0; i < 14; i++) {
        const u = i / 14
        const y = reach * (side * (u * u * 1.79 - 1.6 * u))
        const blade = reach * (0.058 + 0.121 * Math.sin(Math.PI * (u * 0.89 + 0.1))) * (1 - u * 0.48)
        for (const sign of [-1, 1])
          leaf(
            u * reach,
            y,
            sign * (0.82 - 0.29 * u + 0.16 * r()) + side * (u * 3.58 - 1.6),
            blade,
            blade * 0.24,
            k < 8 ? '#3047299c' : k < 12 ? '#102f2299' : '#071d18e0',
          )
      }
      ctx.restore()
    }
    for (let k = 0; k < 65; k++) {
      const x = r() * 0.36 * w,
        y = -0.04 * size + size * (1 - x / (0.4 * w)) * r() * 0.172
      const d = (r() * 0.058 + 0.036) * size
      leaf(x, y, 0.7 + 1.56 * r(), d, d * 0.45, k < 29 ? '#2e482d75' : '#0b241a9a')
    }
    ctx.restore()
  }
}
