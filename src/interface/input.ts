import { JumpGesture } from './jumpGesture'
import { Finish, wheelTravel } from './branchInput'
import { Orbit } from './orbit'
import { STEP, rest } from '../game/contracts'
import { clamp, wrap, direction, distance } from '../game/math'
import type { Adventure } from '../game/adventure'
import type { Drag } from './grip'
import { Gestures } from './gestures'
export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id)
  if (!found) throw new Error('Missing control ' + id)
  return found as T
}
const supported = new Set([
  'KeyW',
  'KeyC',
  'KeyQ',
  'KeyA',
  'KeyS',
  'KeyD',
  'ShiftLeft',
  'ShiftRight',
  'KeyE',
  'KeyP',
  'KeyR',
  'KeyH',
  'KeyF',
  'KeyT',
  'KeyV',
  'KeyM',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Escape',
  'Enter',
])
export type Screens = 'title' | 'guardian' | 'story' | 'game' | 'pause'

export class Input {
  gestureMode = false
  readonly gestures = new Gestures()
  held = new Set<string>()
  pressed = new Set<string>()
  steady = false
  private jumps = new JumpGesture()
  private coast = new Orbit()
  private game?: Adventure
  private reel = 0
  private click?: { at: number; x: number; y: number }
  private selected?: { grip: Drag; x: number; y: number; sampled?: boolean }
  private flick?: -1 | 1
  private finish?: Finish
  private drag?: { mouse?: boolean; id: number; x: number; y: number; grip?: Drag; sampled?: boolean }
  private hover?: { x: number; y: number; sampled?: boolean }
  private preview?: Drag
  private stick?: number
  private action?: { button: HTMLElement; id: number }
  private touchViewport?: { width: number; height: number }
  private sameViewport() {
    return this.touchViewport?.width === innerWidth && this.touchViewport.height === innerHeight
  }
  private rememberViewport() {
    if (!this.gestureMode || this.sameViewport()) return
    if (this.touchViewport) this.reset()
    this.touchViewport = { width: innerWidth, height: innerHeight }
  }
  private dispatchDelay = 0
  private gestureTime(e: PointerEvent) {
    // Queued touches can be older than a complete tap after a slow
    // render. Timer decisions start when the browser delivers the event.
    this.dispatchDelay = performance.now() - e.timeStamp
    return e.timeStamp
  }
  private brisk = false
  private sprintTap = false
  private moving = false
  private ignoreRim = false
  private hook?: number
  private mouseGrip?: number
  private gripTime?: number
  private gripRelease?: 'tap' | 'hold'
  private reachRestart = false
  // A single slow render can batch more than 12 simulation ticks. Use
  // event timestamps to distinguish a short tap from a deliberate hold.
  private startPress(e: Event) {
    // A long hold can end and a fresh press begin between rendered frames.
    // Preserve that ordering without turning a tap-to-drop into a recast.
    if (this.gripRelease === 'hold' && !this.pressed.has('KeyE')) this.reachRestart = true
    this.gripTime ??= e.timeStamp
    this.gripRelease = undefined
  }
  private endPress(e: Event) {
    if (
      this.gripTime === undefined ||
      this.held.has('KeyE') ||
      this.fingers.has('KeyE') ||
      this.mouseGrip !== undefined
    )
      return
    const ms = e.timeStamp - this.gripTime
    this.gripRelease = ms >= 0 && ms <= 200 ? 'tap' : 'hold'
    this.gripTime = undefined
  }
  private fingers = new Map<string, number>()
  private sprintButton = el('sprint')
  private x = 0
  private z = 0
  private yaw = 0
  private pitch = 0
  jump = false
  tap = false
  guide = false
  speed = 1
  private puck = el('stick').querySelector('span')!
  constructor(
    private canvas: HTMLCanvasElement,
    private screen: () => Screens,
    private key: (code: string) => boolean,
    private pointer: () => void,
    private zoom: (amount: number) => void,
    private interrupt: () => void,
    private aimWidth: () => number,
    private pick: (x: number, y: number, touch: boolean) => Drag | undefined,
  ) {
    // A short press between rendered frames is still exactly one game input.
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || !supported.has(e.code))
        return
      if (this.screen() === 'pause' && e.code !== 'Escape') return
      if (this.screen() === 'guardian' && e.code !== 'Escape' && e.code !== 'KeyM') return
      if ((e.code === 'Enter' || e.code === 'Space') && e.target instanceof HTMLButtonElement) return
      e.preventDefault()
      if (e.repeat) return
      if (this.screen() !== 'game' && (e.code.startsWith('Shift') || e.code === 'KeyC' || e.code === 'KeyQ'))
        return
      if (this.key(e.code)) return
      if (this.screen() !== 'game') return
      if (e.code === 'KeyC') {
        this.toggleSprint()
        return
      }
      if (e.code === 'KeyQ' || e.code === 'KeyE') {
        const held = this.selected
        this.selected = this.click = undefined
        if (held && e.code === 'KeyE') {
          this.pressed.add('KeyQ')
          return
        }
      }
      if (e.code === 'KeyE' && (this.drag?.grip || this.gestures.holding)) return
      if (e.code === 'KeyQ' && this.gestures.active) this.clearGesture()
      if (e.code === 'KeyQ' && this.drag?.grip) this.endDrag()
      if (e.code === 'KeyE') this.startPress(e)
      this.held.add(e.code)
      this.pressed.add(e.code)
      if (e.code === 'Space') this.jump = true
    })
    window.addEventListener('keyup', (e) => {
      this.held.delete(e.code)
      if (e.code === 'KeyE') this.endPress(e)
    })
    window.addEventListener('blur', () => this.reset())
    window.addEventListener('pagehide', () => this.reset())
    window.addEventListener('resize', () => {
      // WebKit can deliver the resize after a new tap in the rotated
      // viewport. Only discard input projected through the old lens.
      if (this.gestureMode && !this.drag?.grip && this.sameViewport()) return
      this.action = undefined
      // A rotated screen no longer has the original projected drag plane.
      this.coast.stop()
      this.jumps.clear()
      if (this.drag || this.selected || this.gestures.active || this.stick !== undefined || this.fingers.size) this.reset()
      else this.clearHover()
    })
    window.addEventListener('orientationchange', () => this.reset())
    // A platform gesture can cancel one finger and leave the others down.
    // Reset the whole chord so a lost release can never drive the log or sprint.
    window.addEventListener('pointercancel', () => this.reset(), true)
    // A second thumb does not generate a compatibility click on all phones.
    // Use direct pointer input and leave zero-detail activation to keyboard/AT.
    const press = (button: HTMLElement, fn: () => void) => {
      button.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return
        e.preventDefault()
        fn()
      })
      button.addEventListener('click', (e) => {
        if (!e.detail) fn()
      })
    }
    press(el('camera'), () => {
      if (this.screen() !== 'game') return
      this.key('KeyV')
      canvas.focus({ preventScroll: true })
    })
    press(this.sprintButton, () => {
      if (this.screen() !== 'game') return
      this.toggleSprint()
      canvas.focus({ preventScroll: true })
    })
    // The projected leaf is part of the playfield for direct touch.
    // It observes the same double-tap delay as a tap on bare timber.
    el('fork').addEventListener(
      'pointerdown',
      (e) => {
        if (this.gestureMode && e.pointerType === 'touch') {
          e.stopImmediatePropagation()
          this.beginGesture(e, Number(el('fork').dataset.id))
        }
      },
      true,
    )
    press(el('fork'), () => {
      const marker = el('fork'),
        id = Number(marker.dataset.id)
      if (this.screen() !== 'game' || marker.hidden || !Number.isInteger(id)) return
      this.hook = id
      canvas.focus({ preventScroll: true })
    })
    canvas.addEventListener('contextmenu', (e) => {
      if (this.screen() === 'game') e.preventDefault()
    })
    // Pointerdown is sent only for the first mouse button in a chord.
    // Support pressing the right button while already dragging to aim.
    canvas.addEventListener('mousedown', (e) => {
      if (
        e.button === 2 &&
        this.drag &&
        !this.drag.grip &&
        this.mouseGrip === undefined &&
        this.screen() === 'game'
      ) {
        this.startPress(e)
        this.mouseGrip = this.drag.id
        this.pressed.add('KeyE')
      }
    })
    window.addEventListener('mouseup', (e) => {
      // Pointerup fires only after the last mouse button in a chord.
      if (e.button === 0 && this.drag?.grip && e.buttons) this.endDrag()
      if (e.button === 2 && this.mouseGrip !== undefined) {
        this.mouseGrip = undefined
        this.endPress(e)
      }
    })
    canvas.addEventListener('pointerdown', (e) => {
      this.coast.stop()
      if (this.drag || e.pointerType !== 'touch') this.jumps.clear()
      if (this.drag || this.gestures.owner !== undefined) return
      if (e.pointerType === 'touch' && this.gestureMode && this.screen() === 'game') {
        this.beginGesture(e)
        return
      }
      if (this.gestures.active && (e.button === 0 || e.button === 2)) this.clearGesture()
      const last = this.selected
      this.selected = this.click = undefined
      if (e.button === 2 && e.pointerType === 'mouse' && this.screen() === 'game') {
        e.preventDefault()
        this.clearHover()
        this.startPress(e)
        this.mouseGrip = e.pointerId
        this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
        this.pressed.add('KeyE')
        canvas.setPointerCapture(e.pointerId)
        canvas.focus({ preventScroll: true })
        return
      }
      if (
        e.button !== 0 ||
        this.screen() === 'title' ||
        this.screen() === 'guardian' ||
        this.screen() === 'pause'
      )
        return
      const grip =
        this.screen() === 'game' && !this.held.has('KeyE') && !this.fingers.has('KeyE')
          ? this.pick(e.clientX, e.clientY, e.pointerType === 'touch')
          : undefined
      const playing = this.screen() === 'game'
      this.pointer()
      if (!playing) return
      this.canvas.focus({ preventScroll: true })
      canvas.setPointerCapture(e.pointerId)
      if (grip) this.jumps.clear()
      else if (e.pointerType === 'touch') this.jumps.start(e.clientX, e.clientY, e.timeStamp)
      const mouse = e.pointerType === 'mouse' && !grip
      if (mouse) this.coast.begin(e.timeStamp)
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, grip, mouse }
      this.clearHover()
      if (grip) {
        // Preserve mouseup when the primary button is released first
        // in a chord. Touch uses pointer events alone.
        if (e.pointerType !== 'mouse') e.preventDefault()
        if (e.pointerType === 'mouse' && !last && !this.game?.branch.caught)
          this.click = { x: e.clientX, y: e.clientY, at: e.timeStamp }
        this.flick = undefined
        this.finish = new Finish()
        this.finish.move(e.clientX, e.clientY, e.timeStamp)
        this.canvas.style.cursor = 'grabbing'
        this.yaw = this.pitch = 0
      }
    })
    canvas.addEventListener('pointermove', (e) => {
      if (this.gestures.owner === e.pointerId) {
        this.moveGesture(e)
        return
      }
      if (!this.drag && e.pointerType === 'mouse' && !e.buttons && this.screen() === 'game')
        this.hover = { x: e.clientX, y: e.clientY }
      if (this.drag?.id !== e.pointerId || this.screen() !== 'game') return
      if (this.drag.grip && e.pointerType === 'mouse' && !(e.buttons & 1)) {
        this.endDrag()
        return
      }
      const d = this.drag
      if (e.pointerType === 'touch') this.jumps.move(e.clientX, e.clientY)
      const apply = (p: PointerEvent) => {
        if (d.grip) {
          if (this.click && Math.hypot(this.click.x - p.clientX, this.click.y - p.clientY) > 3)
            this.click = undefined
          this.finish?.move(p.clientX, p.clientY, p.timeStamp)
        } else {
          const locked = document.pointerLockElement === canvas && e.pointerType === 'mouse'
          const x = locked ? p.movementX : p.clientX - d.x
          const y = locked ? p.movementY : p.clientY - d.y
          const yaw = x * this.speed * (e.pointerType === 'touch' ? 0.0065 : 0.0043)
          const pitch = -y * this.speed * 0.0038
          this.yaw += yaw
          this.pitch += pitch
          if (d.mouse && !this.steady && !locked) this.coast.move(yaw, pitch, p.timeStamp)
        }
        d.x = p.clientX
        d.y = p.clientY
      }
      // A fast finish after a long hold can arrive in one pointermove.
      // Preserve its timed samples, but move the object only on physics ticks.
      const packets = (d.mouse || d.grip) && e.getCoalescedEvents?.()
      if (packets && packets.length) packets.forEach(apply)
      else apply(e)
    })
    canvas.addEventListener('pointerleave', () => {
      if (!this.drag) this.clearHover()
    })
    for (let event of ['pointercancel', 'pointerup', 'lostpointercapture']) {
      canvas.addEventListener(event, (e) => {
        const pointer = e as PointerEvent
        if (this.gestures.owner === pointer.pointerId) {
          if (event !== 'pointerup') this.reset()
          else {
            this.pan(
              this.gestures.up(
                pointer.pointerId,
                pointer.clientX,
                pointer.clientY,
                this.gestureTime(pointer),
              ),
            )
            if (canvas.hasPointerCapture(pointer.pointerId)) canvas.releasePointerCapture(pointer.pointerId)
          }
          return
        }
        if (this.mouseGrip === (e as PointerEvent).pointerId) {
          this.mouseGrip = undefined
          if (e.type === 'pointerup') this.endPress(e)
          else this.reset()
        }
        if (this.drag?.id === (e as PointerEvent).pointerId) {
          if (e.type === 'lostpointercapture') this.reset()
          else {
            const p = e as PointerEvent
            if (
              e.type === 'pointerup' &&
              p.pointerType === 'touch' &&
              !this.drag.grip &&
              this.jumps.finish(p.clientX, p.clientY, e.timeStamp)
            )
              this.jump = true
            // A deliberate mouse click can arrive entirely between frames.
            // Keep its original hit, never a new ray cast at the next frame.
            // Any drag, wheel input, cancellation or long hold releases normally.
            if (
              e.type === 'pointerup' &&
              this.click &&
              this.drag.grip &&
              !p.buttons &&
              e.timeStamp - this.click.at >= 0 &&
              e.timeStamp - this.click.at <= 185 &&
              Math.hypot(this.click.x - p.clientX, this.click.y - p.clientY) <= 3
            ) {
              this.selected = {
                grip: this.drag.grip,
                x: this.click.x,
                y: this.click.y,
                sampled: this.drag.sampled,
              }
            }
            if (e.type === 'pointerup' && this.drag.grip && this.game?.branch.caught)
              this.flick = this.finish?.release(e.timeStamp)
            if (e.type === 'pointerup' && this.drag.mouse && !this.steady) this.coast.release(e.timeStamp)
            else this.coast.stop()
            this.endDrag()
          }
        }
      })
    }
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.screen() !== 'game' || e.ctrlKey || e.metaKey || !e.deltaY) return
        this.click = undefined
        const b = this.game?.branch
        const moving =
          b?.target?.anchor?.h.mass &&
          b.caught &&
          (b.direct
            ? (this.drag?.grip ?? this.selected?.grip)?.target?.id === b.target.id || this.gestures.holding
            : this.gripRelease !== 'hold')
        e.preventDefault()
        this.clearHover()
        this.coast.stop()
        if (moving) {
          this.reel = clamp(this.reel + wheelTravel(e), -6, 6)
          this.yaw = this.pitch = 0
        } else if (!this.drag?.grip && !this.gestures.active) this.zoom(e.deltaY * 0.00072)
      },
      { passive: false },
    )
    const control = el('stick')
    const adjust = (event: PointerEvent) => {
      const bounds = control.getBoundingClientRect(),
        r = bounds.width * 0.37
      const x = (event.clientX - bounds.left - bounds.width * 0.5) / r,
        z = (event.clientY - bounds.top - bounds.height * 0.5) / r
      const magnitude = Math.hypot(x, z)
      // Remap the radial dead zone continuously so a first thumb movement
      // can creep even with the faster full-stick jog. Rim thresholds stay physical.
      const gain = magnitude > 0.12 ? Math.min(1, (magnitude - 0.12) / 0.88) / magnitude : 0
      if (magnitude < 1.16) this.ignoreRim = false
      this.brisk = !this.ignoreRim && magnitude > (this.brisk ? 1.16 : 1.42)
      this.x = x * gain
      this.z = z * gain
      this.puck.style.transform = 'translate(' + this.x * r + 'px,' + this.z * r + 'px)'
    }
    control.addEventListener('pointerdown', (e) => {
      if (this.screen() !== 'game' || e.button !== 0 || this.stick !== undefined) return
      this.rememberViewport()
      this.stick = e.pointerId
      if (this.gestureMode) control.classList.add('steering')
      control.setPointerCapture(e.pointerId)
      adjust(e)
    })
    control.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stick) adjust(e)
    })
    // WebKit can hit-test the first movement before capture takes
    // effect. Follow the owning finger even if it already left the rim.
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stick && e.target !== control) adjust(e)
      if (e.pointerId === this.gestures.owner && e.target !== canvas)
        this.moveGesture(e)
    })
    window.addEventListener('pointerup', (e) => {
      if (e.pointerId === this.stick) this.release()
      if (e.pointerId === this.gestures.owner)
        this.pan(this.gestures.up(e.pointerId, e.clientX, e.clientY, this.gestureTime(e)))
    })
    for (let event of ['pointerup', 'pointercancel', 'lostpointercapture'])
      control.addEventListener(event, (e) => {
        if ((e as PointerEvent).pointerId === this.stick) {
          if (event === 'lostpointercapture' && this.gestures.active) this.reset()
          else this.release()
        }
      })
    document.querySelectorAll<HTMLElement>('[data-hold]').forEach((button) => {
      const action = button.dataset.hold!
      const code = action === 'reach' ? 'KeyE' : action === 'brace' ? 'KeyR' : 'Space'
      button.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        if (this.screen() !== 'game' || e.button !== 0 || this.fingers.has(code)) return
        if (code === 'KeyE' && this.drag?.grip) return
        if (code === 'KeyE') this.startPress(e)
        this.jumps.clear()
        this.fingers.set(code, e.pointerId)
        button.setPointerCapture(e.pointerId)
        button.classList.add('pressed')
        this.pressed.add(code)
        if (action === 'jump') this.jump = true
      })
      const up = (e: Event) => {
        if (this.fingers.get(code) !== (e as PointerEvent).pointerId) return
        this.fingers.delete(code)
        if (code === 'KeyE' && e.type === 'pointerup') this.endPress(e)
        button.classList.remove('pressed')
        if (e.type === 'lostpointercapture') this.reset()
      }
      for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
        button.addEventListener(name, up)
      button.addEventListener('click', (e) => {
        if (!e.detail && this.screen() === 'game') {
          this.pressed.add(code)
          if (code === 'Space') this.jump = true
        }
      })
    })
  }
  /** A browser may suppress the next compatibility click after a
   * captured drag or a two-finger chord. Accept a real touch release
   * inside the same control and leave keyboard activation intact. */
  bindAction(button: HTMLElement, fn: () => void) {
    let lastTouch = -Infinity
    const inGame = !!button.closest('#hud')
    if (inGame || button.matches('#resume, #close, #how, #setting')) {
      // When the menu replaces the HUD under a finger, Safari may send
      // its compatibility click to the Close button at the same spot.
      button.addEventListener(
        'touchend',
        (e) => {
          if (this.gestureMode && e.cancelable) e.preventDefault()
        },
        { passive: false },
      )
      button.addEventListener('pointerdown', (e) => {
        if (!this.gestureMode || e.pointerType !== 'touch' || this.action) return
        this.rememberViewport()
        this.action = { button, id: e.pointerId }
      })
      button.addEventListener('pointerup', (e) => {
        if (this.action?.id !== e.pointerId || this.action.button !== button) return
        this.action = undefined
        lastTouch = e.timeStamp
        const { left, top, right, bottom } = button.getBoundingClientRect()
        if (
          this.screen() === (inGame ? 'game' : 'pause') &&
          e.clientX >= left &&
          e.clientX <= right &&
          e.clientY >= top &&
          e.clientY <= bottom
        )
          fn()
      })
      for (const event of ['pointercancel', 'lostpointercapture'])
        button.addEventListener(event, (e) => {
          if (this.action?.id === (e as PointerEvent).pointerId) this.action = undefined
        })
    }
    button.addEventListener('click', (e) => {
      if (!e.detail || e.timeStamp - lastTouch > 500) fn()
    })
  }
  private beginGesture(e: PointerEvent, fork?: number) {
    if (
      this.screen() !== 'game' ||
      this.drag ||
      this.gestures.owner !== undefined ||
      e.button !== 0 ||
      this.held.has('KeyE')
    )
      return
    const { clientX: x, clientY: y, pointerId: id } = e
    // Leave touches starting on the system navigation edges alone.
    if (x < 12 || x > innerWidth - 12 || y < 10 || y > innerHeight - 16) return
    this.rememberViewport()
    e.preventDefault()
    if (
      !this.gestures.down(id, x, y, this.gestureTime(e), () => {
        if (fork !== undefined) return { mark: fork }
        const drag = this.pick(x, y, true)
        if (drag) return { drag }
        const sight = el('sight')
        if (!sight.hidden && sight.dataset.climb) {
          const box = sight.getBoundingClientRect()
          if (Math.hypot(x - box.left - box.width / 2, y - box.top - box.height / 2) <= 26)
            return { mark: sight.dataset.climb }
        }
        return {}
      })
    )
      return
    this.selected = this.click = undefined
    this.coast.stop()
    this.jumps.clear()
    this.clearHover()
    this.canvas.focus({ preventScroll: true })
    try {
      this.canvas.setPointerCapture(id)
    } catch {
      // Capture can disappear before dispatch completes on rotation.
      this.reset()
    }
  }
  private pan(delta?: { dx: number; dy: number }) {
    if (!delta) return
    this.yaw += delta.dx * this.speed * 0.0065
    this.pitch -= delta.dy * this.speed * 0.0038
  }
  private moveGesture(e: PointerEvent) {
    // Hybrid browsers batch the fast end of a touch stroke just as they
    // batch mouse moves. Preserve its timing in both captured and fallback
    // delivery, without using the delayed dispatch time as stroke speed.
    this.gestureTime(e)
    const packets = e.getCoalescedEvents?.()
    for (const p of packets?.length ? packets : [e])
      this.pan(this.gestures.move(e.pointerId, p.clientX, p.clientY, p.timeStamp))
    const last = packets?.at(-1)
    if (last && (last.timeStamp !== e.timeStamp || last.clientX !== e.clientX || last.clientY !== e.clientY))
      this.pan(this.gestures.move(e.pointerId, e.clientX, e.clientY, e.timeStamp))
  }
  private clearGesture() {
    const id = this.gestures.owner
    this.gestures.clear()
    if (id !== undefined && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id)
  }
  private clearHover() {
    this.hover = this.preview = undefined
    if (this.canvas.style.cursor) this.canvas.style.cursor = ''
  }
  private endDrag() {
    const id = this.drag?.id
    this.finish = undefined
    this.click = undefined
    this.reel = 0
    this.drag = undefined
    this.clearHover()
    if (id !== undefined && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id)
  }
  /** Hover picking runs at most once per rendered frame, never per raw event. */
  highlight(g: Adventure) {
    // A collision or an exhausted reach can end a hold before pointerup.
    // Let go of the capture without converting that finger into a camera.
    if (this.drag?.sampled && !g.branch.direct) this.endDrag()
    if (this.selected?.sampled && !g.branch.direct) this.selected = undefined
    if (this.gestures.active) return this.gestures.preview
    if (this.selected || this.drag || !this.hover) return
    if (g.branch.busy || Math.hypot(g.actor.vx, g.actor.vz) > 0.1) {
      this.clearHover()
      return
    }
    // Follow drifting wood only while it stays under the pointer. A
    // stationary scene needs no further ray casts until the mouse moves.
    if (
      !this.hover.sampled ||
      (this.preview && g.contacts.bodies.active.has(String(this.preview.target.id)))
    ) {
      this.preview = this.pick(this.hover.x, this.hover.y, false)
      const cursor = this.preview ? 'grab' : ''
      if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor
      this.hover.sampled = true
    }
    return this.preview?.target
  }
  private indicate(on: boolean) {
    if (this.sprintButton.getAttribute('aria-pressed') !== String(on))
      this.sprintButton.setAttribute('aria-pressed', String(on))
    if (this.gestureMode) el('stick').classList.toggle('running', on)
  }
  private toggleSprint() {
    this.sprintTap = !(this.sprintTap || this.brisk)
    if (this.brisk) {
      this.ignoreRim = true
      this.brisk = false
    }
    this.indicate(this.sprintTap)
  }
  private release() {
    this.x = this.z = 0
    const id = this.stick
    this.stick = undefined
    const stick = el('stick')
    if (id !== undefined && stick.hasPointerCapture(id)) stick.releasePointerCapture(id)
    stick.classList?.remove('steering', 'running')
    this.brisk = this.ignoreRim = false
    this.sprintTap = this.moving = false
    this.indicate(false)
    this.puck.style.transform = ''
  }
  // Changing lens lets Cedar keep walking in the same direction. End
  // any latched sprint or grip. A live stick must return inside its rim
  // before it can request a second burst.
  reset(keepDirection = false) {
    if (keepDirection) {
      this.sprintTap = this.brisk = false
      this.ignoreRim = this.stick !== undefined
      this.indicate(false)
      for (const code of this.held)
        if (!['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code)) this.held.delete(code)
    } else {
      this.held.clear()
      this.release()
    }
    this.action = undefined
    if (!keepDirection) this.touchViewport = undefined
    this.jumps.clear()
    this.coast.stop()
    this.endDrag()
    this.clearGesture()
    this.selected = undefined
    this.mouseGrip = this.flick = this.game = undefined
    this.gripTime = this.gripRelease = undefined
    this.reachRestart = false
    this.fingers.clear()
    this.hook = undefined
    this.interrupt()
    this.pressed.clear()
    this.pitch = this.yaw = 0
    this.tap = this.jump = false
    document.querySelectorAll('.pressed').forEach((b) => b.classList.remove('pressed'))
  }
  face(game: Adventure) {
    if (this.drag?.grip || this.selected || this.gestures.active) return
    this.clearHover()
    this.coast.stop()
    const target = game.aim
    if (target) game.view.yaw = direction(game.actor, game.waypoint(target))
    game.view.pitch = game.view.first ? -0.11 : -0.22
  }
  sample(game: Adventure) {
    this.game = game
    // A platform can revoke pending capture before the very first move.
    // In that case there may be no lostpointercapture event to listen for.
    if (this.drag && !this.canvas.hasPointerCapture(this.drag.id)) this.reset()
    const gestureOwner = this.gestures.owner
    if (gestureOwner !== undefined && !this.canvas.hasPointerCapture(gestureOwner)) this.reset()
    if (this.stick !== undefined && !el('stick').hasPointerCapture(this.stick)) this.reset()
    const active = (c: string) => this.held.has(c) || this.pressed.has(c) || this.fingers.has(c)
    const pair = (p: string, n: string) => Number(active(p)) - Number(active(n))
    const v = game.view
    const out = rest()
    if (v.first) out.aimWidth = this.aimWidth()
    if (this.gestures.active)
      this.gestures.sample(game, out, performance.now() - this.dispatchDelay, out.aimWidth)
    if (this.selected?.sampled && !game.branch.direct) this.selected = undefined
    const owner = this.drag ?? this.selected
    const grip = out.grip ?? owner?.grip?.sample(owner.x, owner.y)
    if (owner && grip && !out.grip) owner.sampled = true
    const arrows = pair('ArrowRight', 'ArrowLeft'),
      tilt = pair('ArrowUp', 'ArrowDown')
    if (arrows || tilt || grip || this.steady || this.mouseGrip !== undefined || this.gestures.active) this.coast.stop()
    this.coast.step(STEP)
    const dx = grip || this.reel ? 0 : this.yaw + arrows * 1.83 * STEP + this.coast.yaw
    const dy = grip || this.reel ? 0 : this.pitch + tilt * 1.35 * STEP + this.coast.pitch
    if (dx || dy) this.clearHover()
    v.yaw = wrap(v.yaw + dx)
    v.pitch = clamp(v.pitch + dy, -1.14, 1.05)
    const side = this.x + pair('KeyD', 'KeyA')
    const ahead = -this.z + pair('KeyW', 'KeyS')
    if (
      this.guide &&
      !game.branch.target?.anchor &&
      ahead > 0.35 &&
      Math.abs(side) < 0.3 &&
      !this.drag &&
      !grip &&
      this.gestures.owner === undefined &&
      !dx &&
      !dy &&
      game.aim
    ) {
      const target = game.aim
      const dest = game.waypoint(target)
      const pace = distance(game.actor, target.pos) < Math.min(target.range * 0.8, 2.21) ? 0 : ahead
      const ready = target.id === 'peel' && distance(game.actor, target.pos) < 0.68
      const aim = direction(game.actor, ready ? { x: target.pos.x - 0.34, z: target.pos.z - 4.97 } : dest)
      if (ready) v.pitch += clamp(-0.35 - v.pitch, -0.035, 0.035)
      v.yaw = wrap(v.yaw + clamp(wrap(aim - v.yaw), -0.046, 0.046))
      const steer = ready ? direction(game.actor, dest) : aim
      out.move.x = Math.sin(steer) * pace
      out.move.z = -Math.cos(steer) * pace
    } else {
      out.move.x = Math.sin(v.yaw) * ahead + Math.cos(v.yaw) * side
      out.move.z = -Math.cos(v.yaw) * ahead + Math.sin(v.yaw) * side
    }
    out.yaw = v.yaw
    if (grip) out.grip = grip
    if (this.reel) out.reel = this.reel
    this.reel = 0
    if (this.pressed.has('KeyT')) out.toss = 0
    else if (this.flick !== undefined) out.toss = this.flick
    this.flick = undefined
    out.brace ||= active('KeyR')
    out.reach ||= active('KeyE') || this.mouseGrip !== undefined
    out.reachPressed ||= this.pressed.has('KeyE')
    if (this.reachRestart) out.reachRestart = true
    this.reachRestart = false
    out.reachRelease ??= this.gripRelease
    this.gripRelease = undefined
    out.hook = this.hook
    out.cancelReach ||= this.pressed.has('KeyQ')
    const moving = Math.hypot(side, ahead) > 0.08
    if (
      (this.moving && !moving) ||
      out.brace ||
      out.reach ||
      grip ||
      out.hook !== undefined ||
      this.tap ||
      this.pressed.has('KeyP')
    ) {
      this.sprintTap = false
      if (this.brisk) {
        this.brisk = false
        this.ignoreRim = true
      }
    }
    this.moving = moving
    out.sprint = this.brisk || this.sprintTap || this.held.has('ShiftLeft') || this.held.has('ShiftRight')
    this.indicate(out.sprint)
    this.hook = undefined
    out.plant = this.pressed.has('KeyP')
    out.jump ||= this.jump
    if (out.jump) out.jumpPressed = true
    out.tap = this.tap
    this.jump = this.tap = false
    this.yaw = this.pitch = 0
    this.pressed.clear()
    return out
  }
}
