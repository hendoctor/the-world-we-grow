import './style.css'
import { Characters } from './interface/characters'
import { FrameBudget } from './engine/frameBudget'
import { QUALITY } from './engine/lighting'
import { Viewport } from './engine/view'
import { Soundscape } from './engine/sound'
import { Adventure } from './game/adventure'
import { STEP } from './game/contracts'
import { intro, location, names } from './game/route'
import { clamp } from './game/math'
import { Saves, browserStore } from './game/storage'
import { el, Input, type Screens } from './interface/input'
import { pickGrip } from './interface/grip'
import { Hud } from './interface/hud'
import { rootedWebsite } from './interface/rooted'
import { settings, sync, listen, type Preferences } from './interface/preferences'
const canvas = el<HTMLCanvasElement>('scene')
const issue = el('issue')
function error(e: unknown) {
  el('boot').hidden = true
  issue.hidden = false
  issue.textContent = e instanceof Error ? e.message : String(e)
}
async function main() {
  const website = rootedWebsite()
  const prefs = settings()
  const view = await Viewport.create(canvas)
  const saves = new Saves(view.basin, browserStore())
  let resume = saves.read()
  let g = view.game
  const hud = new Hud(view)
  const sound = new Soundscape()
  let screen: Screens = 'title',
    before: Screens = 'title',
    time = 0,
    stamp = performance.now()
  let opening = 0,
    remainder = 0,
    lastSave = -1,
    lastRevision = -1,
    loaded = false,
    contextLost = false
  const budget = new FrameBudget(view.lightOnly)
  let appliedQuality: Preferences['quality'] | undefined
  let frameCount = 0,
    metricAt = 0,
    previousVolume = 70,
    dirty = true
  const input = new Input(
    canvas,
    () => screen,
    key,
    () => {
      if (screen === 'story') skip()
    },
    (delta) => {
      view.rig.zoom = clamp(view.rig.zoom + delta, 0.79, 1.33)
    },
    () => g.releaseControls(),
    () => Math.atan(1 / view.camera.projectionMatrix.elements[0]),
    (x, y, touch) => pickGrip(g, view.camera, canvas.getBoundingClientRect(), x, y, touch),
  )
  const characters = new Characters((id) => {
    g.actor.id = id
    if (loaded) characters.label(!!resume)
    dirty = true
  })
  website.addEventListener('close', () => {
    // Time spent reading the website is not a slow frame or game time.
    stamp = performance.now()
    metricAt = frameCount = 0
    budget.resume()
  })
  function reportDisplay() {
    const detail = view.display.detected + '. ' + view.display.label + '.'
    if (el('display-status').textContent !== detail) el('display-status').textContent = detail
  }
  function selectDetail(force = false) {
    const automatic = prefs.quality === 'auto'
    const tier = prefs.quality === 'auto' ? budget.tier : prefs.quality
    const ratio = automatic
      ? budget.ratio(canvas.clientWidth, canvas.clientHeight, devicePixelRatio, QUALITY[tier].pixels)
      : 1
    document.body.classList.toggle('software', tier === 'software')
    if (!force && tier === view.tier && Math.abs(ratio - view.ratio) < 0.001) return
    view.tier = tier
    view.ratio = ratio
    view.resize()
    dirty = true
  }
  function apply(k?: keyof Preferences) {
    sync(prefs)
    view.display.choose(prefs.display)
    view.photo.setControls(prefs.exposure, prefs.adaptation)
    reportDisplay()
    if (k === 'exposure' || k === 'adaptation' || k === 'display') dirty = true
    input.guide = prefs.guide
    input.speed = prefs.look / 100
    input.steady = prefs.steady
    // Captions, guide, volume and camera controls must not reset resolution.
    if (appliedQuality !== prefs.quality) {
      appliedQuality = prefs.quality
      budget.resume()
      selectDetail()
    }
    if (k === 'volume' && screen === 'game') {
      void enableSound()
    }
    if (k === 'touchMode') input.reset()
    if (k === 'steady' || k === 'touchMode') dirty = true
  }
  listen(prefs, apply)
  apply()
  async function enableSound() {
    try {
      await sound.play(prefs.volume * 0.01)
    } catch {
      hud.caption('Audio is unavailable in this browser.')
      prefs.volume = 0
      apply()
    }
  }
  function toggleSound() {
    if (prefs.volume) previousVolume = prefs.volume
    prefs.volume = prefs.volume ? 0 : previousVolume
    apply('volume')
    if (screen === 'story') void enableSound()
  }
  function set(next: Screens) {
    input.reset()
    screen = next
    // Pause, restart and practice visits can be separated by minutes.
    // Never count menu time as one slow game frame or show the old position.
    metricAt = frameCount = 0
    for (let [id, name] of [
      ['opening', 'title'],
      ['story', 'story'],
      ['hud', 'game'],
      ['rest', 'pause'],
    ]) {
      el(id).hidden = next !== name
    }
    if (next === 'game' || next === 'story') {
      budget.resume()
      canvas.focus({ preventScroll: true })
    }
    if (next === 'title') el('begin').focus({ preventScroll: true })
    dirty = true
  }
  function skip() {
    if (screen !== 'story') return
    g.start()
    set('game')
    hud.begin(time, true)
    write()
  }
  function write() {
    if (!g.story.started || contextLost) return
    const state = g.snapshot()
    state.wildlife = view.wildlife.memory()
    lastSave = time
    lastRevision = g.revision
    if (!saves.write(state)) return
    resume = state
  }
  function begin(fresh = false, bypass = false) {
    if (!loaded) return
    void enableSound()
    characters.enter()
    if (resume && !fresh) {
      g = new Adventure(view.basin, resume, characters.hero)
      view.setGame(g)
      view.wildlife.remember(resume.wildlife)
      set('game')
      hud.begin(time, false)
    } else {
      if (fresh) {
        g = new Adventure(view.basin, undefined, characters.hero)
        view.setGame(g)
        lastSave = -1
        lastRevision = -1
      }
      opening = time
      el('narration').textContent = storyLine(0)
      set('story')
      if (bypass) skip()
    }
    stamp = performance.now()
    remainder = 0
    updateCameraLabel()
  }
  function storyLine(i: number) {
    return i === 2
      ? 'I’m ' + names[g.actor.id] + '. The rain is back, but my family’s roots are still dry.'
      : intro[i]
  }
  function updateCameraLabel() {
    el('camera').setAttribute('aria-label', g.view.first ? 'Third person' : 'First person')
    el('camera').setAttribute('aria-pressed', String(g.view.first))
  }
  function toggleVision() {
    input.reset(true)
    g.view.first = !g.view.first
    updateCameraLabel()
    write()
  }
  function changeTab(options: boolean) {
    el('controls').hidden = options
    el('settings').hidden = !options
    for (let [id, on] of [
      ['how', !options],
      ['setting', options],
    ] as const) {
      el(id).classList.toggle('active', on)
      el(id).setAttribute('aria-pressed', String(on))
    }
  }
  function confirm(open: boolean) {
    el('confirm').hidden = !open
    el('rest-content').hidden = open
    el('pause-heading').textContent = open ? 'A new walk' : before === 'title' ? 'Before you go' : 'Rest here'
    if (open) el('keep').focus()
  }
  function pause() {
    reportDisplay()
    if (screen === 'pause') return
    before = screen
    write()
    set('pause')
    sound.pause()
    const title = before === 'title'
    const swap = g.actor.grounded && !g.gesture
    el<HTMLSelectElement>('character').disabled = !swap
    el('character-label').textContent = swap ? 'Character' : 'Character · change on landing'
    el('rest-goal').hidden = title
    el('resume').textContent = title ? 'Back' : 'Resume'
    el('rest-place').textContent = location(g.actor)
    el('rest-hint').textContent =
      g.aim?.hint ?? 'The water is back. The first seed is safe. Walk wherever you like.'
    el('tidy').textContent = 'Restore scenery'
    el('tidy').hidden = !g.contacts.bodies.changed.size && !g.log.offset
    el('return').textContent = g.done ? 'Return to the grove' : 'Return to trail'
    el('recovery').hidden = title || before === 'story'
    el('save-status').textContent = saves.failed
      ? 'Progress lasts only until this tab closes.'
      : 'Progress saves in this browser. The grove waits for you.'
    confirm(false)
    changeTab(title)
    el('resume').focus({ preventScroll: true })
    el('panel').scrollTop = 0
  }
  function unpause() {
    if (!el('confirm').hidden) {
      confirm(false)
      if (before === 'title') {
        set('title')
        el('new-walk').focus()
      } else el('restart').focus()
      return
    }
    set(before)
    if (before !== 'title') void enableSound()
    stamp = performance.now()
    remainder = 0
  }
  function guide() {
    prefs.guide = !prefs.guide
    apply('guide')
    if (prefs.guide) input.face(g)
  }
  function key(code: string) {
    if (website.open || !loaded) return true
    if (screen === 'pause') {
      if (code === 'Escape') unpause()
      return true
    }
    if (code === 'KeyM') {
      toggleSound()
      return true
    }
    if (screen === 'title') {
      if (code === 'Escape') {
        pause()
        return true
      }
      if (code === 'Enter' || code === 'Space') {
        begin()
        return true
      }
      begin(false, true)
    } else if (screen === 'story') {
      skip()
      if (code === 'Escape' || code === 'Enter') return true
    }
    switch (code) {
      case 'Escape':
        pause()
        return true
      case 'KeyH':
        guide()
        return true
      case 'KeyF':
        input.face(g)
        return true
      case 'KeyV':
        toggleVision()
        return true
      case 'Enter':
        input.tap = true
        return true
    }
    return false
  }
  const acts: Record<string, () => void> = {
    begin: () => begin(),
    'new-walk': () => {
      pause()
      confirm(true)
    },
    skip,
    menu: pause,
    options: pause,
    resume: unpause,
    close: unpause,
    audio: toggleSound,
    'title-sound': toggleSound,
    guidance: guide,
    prompt: () => {
      input.tap = true
    },
    how: () => changeTab(false),
    setting: () => changeTab(true),
    return: () => {
      g.recover(g.done)
      write()
      unpause()
    },
    tidy: () => {
      if (el('tidy').textContent === 'Restore scenery') {
        el('tidy').textContent = 'Restore and return to trail?'
        return
      }
      g.restoreScenery()
      write()
      unpause()
    },
    restart: () => confirm(true),
    keep: unpause,
    reset: () => begin(true),
  }
  for (let [id, fn] of Object.entries(acts))
    el(id).addEventListener('click', () => {
      if (!loaded) return
      fn()
      if (screen === 'game') canvas.focus({ preventScroll: true })
    })
  document.addEventListener('keydown', (e) => {
    if (website.open || e.code !== 'Tab' || screen !== 'pause') return
    const list = Array.from(el('rest').querySelectorAll<HTMLElement>('button,select,input,summary')).filter(
      (e) => !!e.offsetWidth,
    )
    if (document.activeElement === list[0] && e.shiftKey) {
      e.preventDefault()
      list.at(-1)?.focus()
    } else if (document.activeElement === list.at(-1) && !e.shiftKey) {
      e.preventDefault()
      list[0]?.focus()
    }
  })
  window.addEventListener('resize', () => {
    budget.resume()
    selectDetail(true)
    dirty = true
  })
  window.addEventListener('pagehide', write)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen !== 'title' && screen !== 'pause') pause()
    stamp = performance.now()
    metricAt = frameCount = 0
    budget.resume()
  })
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    write()
    input.reset()
    contextLost = true
    sound.pause()
    view.releaseContext()
    error('Graphics paused. Your browser is restoring the valley…')
  })
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false
    issue.hidden = true
    issue.textContent = ''
    dirty = true
    view.resize(true)
    view.display.choose(prefs.display, true)
    if (screen === 'game' || screen === 'story') pause()
  })
  function frame(now: number) {
    const elapsed = Math.max(0, (now - stamp) / 1000)
    stamp = now
    if (
      website.open ||
      document.hidden ||
      contextLost ||
      (screen === 'pause' && !dirty && !view.display.dirty)
    ) {
      requestAnimationFrame(frame)
      return
    }
    const dt = Math.min(0.32, elapsed)
    if (screen !== 'pause') time += Math.min(1, elapsed)
    if (screen === 'story') {
      const line = Math.floor((time - opening) / 3)
      if (line >= intro.length) skip()
      else if (el('narration').textContent !== storyLine(line)) el('narration').textContent = storyLine(line)
    }
    if (screen === 'game') {
      // A late frame must not retroactively apply a fresh input for most
      // of a second. Bound catch-up and keep the 60 Hz solver step.
      remainder += Math.min(8 * STEP, elapsed)
      while (remainder >= STEP - 1e-9) {
        g.tick({ route: 'solo', actor: g.actor.id, intent: input.sample(g) })
        view.cedar.roots.step(g)
        view.wildlife.listen(g, STEP)
        remainder -= STEP
      }
      for (const event of g.drain()) {
        const { kind } = event
        sound.cue(event, g)
        if (prefs.haptics && prefs.touchMode && (kind === 'grip' || kind === 'catch')) {
          try {
            navigator.vibrate?.(kind === 'grip' ? 14 : 9)
          } catch {
            /* Optional on touch devices. */
          }
        }
        hud.cue(kind, g)
      }
      if (g.revision !== lastRevision || time - lastSave > 3.5) write()
    }
    const title = screen === 'title' || (screen === 'pause' && before === 'title')
    if (prefs.quality === 'auto' && loaded && screen !== 'pause') {
      // The actual rAF interval includes GPU work, compositing and layout.
      // Do not change shader families while Cedar is moving.
      const idle = title || (g.actor.grounded && !view.light.moving.value && screen === 'game')
      if (budget.sample(elapsed * 1000, idle)) selectDetail()
    }
    view.render(time, dt, title, prefs.steady)
    if (screen === 'title') characters.draw(time, prefs.steady, view.lightOnly)
    if (screen === 'pause') reportDisplay()
    dirty = false
    if (screen === 'game') {
      hud.update(g, time, prefs.guide, prefs.touchMode, prefs.captions, saves.failed, input.highlight(g))
      sound.update(g, view.light.rain.value, time, view.wildlife)
    }
    if (!loaded) {
      view.prepareTrail()
      el('boot').hidden = true
      characters.label(!!resume)
      el('begin').hidden = false
      loaded = true
    }
    frameCount++
    if (!metricAt || now - metricAt > 1300) {
      const label = metricAt ? ((frameCount * 1000) / (now - metricAt)).toFixed(1) + ' fps' : 'Measuring',
        m = view.metrics
      el('stats').textContent =
        label +
        ' · ' +
        (view.tier === 'software' ? 'low' : view.tier) +
        '\n' +
        view.canvas.width +
        ' × ' +
        view.canvas.height +
        '\n' +
        m.calls +
        ' draws · ' +
        Math.round(m.triangles / 1000) +
        'k tris\n' +
        (view.lightOnly ? 'Software WebGL' : 'WebGL 2') +
        '\n' +
        view.display.label +
        '\n' +
        Math.round(g.actor.x) +
        ' E · ' +
        Math.round(-g.actor.z) +
        ' N'
      frameCount = 0
      metricAt = now
    }
    requestAnimationFrame(frame)
  }
  frame(performance.now())
}
window.addEventListener('error', (e) => error(e.error ?? e.message))
window.addEventListener('unhandledrejection', (e) => error(e.reason))
main().catch(error)
