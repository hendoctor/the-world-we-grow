type Connection = EventTarget & { saveData?: boolean; effectiveType?: string }

/** A silent, optional background; title and actions stay ordinary live HTML. */
export class MenuFilm {
  private active = true
  private ready = false
  private reduced = false
  private failed = false
  private source = ''
  private timer?: ReturnType<typeof setTimeout>
  private readonly motion = matchMedia('(prefers-reduced-motion: reduce)')
  private readonly portrait = matchMedia('(max-aspect-ratio: 4/5)')
  private readonly connection = (navigator as Navigator & { connection?: Connection }).connection
  constructor(private readonly video: HTMLVideoElement) {
    video.muted = video.defaultMuted = true
    video.loop = true
    video.playsInline = true
    video.preload = 'none'
    this.motion.addEventListener('change', this.refresh)
    this.portrait.addEventListener('change', this.refresh)
    this.connection?.addEventListener('change', this.refresh)
    document.addEventListener('visibilitychange', this.refresh)
    video.addEventListener('error', this.error)
    video.addEventListener('playing', this.show)
  }
  private readonly show = () => { this.video.classList.add('playing') }
  private readonly error = () => { this.failed = true; this.unload() }
  private unload() {
    this.video.pause()
    this.video.classList.remove('playing')
    if (this.source) { this.video.removeAttribute('src'); this.video.load(); this.source = '' }
  }
  private readonly refresh = () => {
    if (this.timer) clearTimeout(this.timer)
    const slow = this.connection?.saveData || /^(slow-2g|2g|3g)$/.test(this.connection?.effectiveType ?? '')
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
    const constrained = (memory !== undefined && memory <= 2) || navigator.hardwareConcurrency <= 2
    if (!this.active || document.hidden || !this.ready || this.reduced || this.motion.matches || slow || constrained || this.failed) {
      this.unload()
      return
    }
    // Begin and the engine's first frame become ready before any movie bytes.
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (!this.active || document.hidden || this.failed) return
      const next = '/old-culvert/' + (this.portrait.matches ? 'menu-mobile.mp4' : 'menu.mp4')
      if (this.source !== next) { this.source = next; this.video.src = next }
      void this.video.play().catch(() => { this.video.classList.remove('playing') })
    }, 1200)
  }
  markReady() { this.ready = true; this.refresh() }
  setActive(value: boolean) { this.active = value; this.refresh() }
  setReducedMotion(value: boolean) { this.reduced = value; this.refresh() }
  dispose() {
    if (this.timer) clearTimeout(this.timer)
    this.active = false; this.unload()
    this.motion.removeEventListener('change', this.refresh)
    this.portrait.removeEventListener('change', this.refresh)
    this.connection?.removeEventListener('change', this.refresh)
    document.removeEventListener('visibilitychange', this.refresh)
    this.video.removeEventListener('error', this.error)
    this.video.removeEventListener('playing', this.show)
  }
}
