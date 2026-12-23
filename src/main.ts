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
import { MenuFilm } from './interface/menuFilm'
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
  const menuFilm = new MenuFilm(el<HTMLVideoElement>('menu-film'))
  menuFilm.setReducedMotion(prefs.steady || !prefs.menuMotion)
  const view = await Viewport.create(canvas)
  const openSaves = () => new Saves(view.basin, browserStore())
  let saves = openSaves()
  let resume = saves.read()
  let replacement: Saves | undefined
  let g = view.game
  const hud = new Hud(view)
  const sound = new Soundscape()
  sound.attachGame(g)
  el('music-option').hidden = !sound.musicAvailable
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
  let titleSoundUnlocked = false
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
  // Browsing a guardian never mutates the current Adventure or its save.
  const characters = new Characters((id) => void sound.greeting(id, prefs.volume * 0.01))
  const replaceWalk = el<HTMLDialogElement>('confirm')
  const switchHero = el<HTMLSelectElement>('character')
  let fromPicker: 'title' | 'pause' = 'title'
  const systemMotion = matchMedia('(prefers-reduced-motion: reduce)')
  switchHero.onchange = () => {
    if (contextLost || screen !== 'pause' || before !== 'game' || !g.actor.grounded || g.gesture) return
    g.actor.id = switchHero.value === 'redwood' ? 'redwood' : 'cedar'
    write()
    dirty = true
  }
  function labelEntrance() {
    const entry = el('begin')
    entry.textContent = resume ? 'Continue' : 'New walk'
    entry.setAttribute(
      'aria-label',
      resume ? 'Continue as ' + names[resume.hero === 'redwood' ? 'redwood' : 'cedar'] : 'New walk',
    )
    el('new-walk').hidden = !resume
  }
  function refreshEntrance() {
    if (!saves.stale()) return false
    const previous = resume
    saves = openSaves()
    resume = saves.read()
    labelEntrance()
    return !!previous !== !!resume || previous?.hero !== resume?.hero
  }
  function saveStatus() {
    const changed = saves.stale()
    const title = before === 'title'
    const warning = changed || saves.failed
    const message = changed
      ? title
        ? 'The saved walk changed in another tab. Go back to see the latest walk.'
        : 'Another tab changed the saved walk. Progress here won’t save. Reload to open the saved walk.'
      : saves.failed
        ? 'Saving is unavailable. Progress lasts only until this tab closes.'
        : ''
    const button = el('resume')
    const status = el('save-status')
    const label = title ? 'Back' : warning ? 'Resume without saving' : 'Resume'
    if (button.textContent !== label) button.textContent = label
    // Keep the warning and action together above long trail hints. Move only
    // the hint so changing tabs never removes a focused control or live region.
    if (el('save-note').hidden !== warning) {
      el('save-note').hidden = warning
      if (warning) {
        button.after(el('rest-goal'))
        button.setAttribute('aria-describedby', status.id)
      } else {
        button.before(el('rest-goal'))
        button.removeAttribute('aria-describedby')
      }
    }
    if (status.textContent !== message) status.textContent = message
  }
  window.addEventListener('storage', () => {
    if (!loaded) return
    if (screen === 'title') refreshEntrance()
    else if (saves.stale() && screen === 'pause') saveStatus()
  })
  website.addEventListener('open', () => { menuFilm.setActive(false); sound.pause() })
  website.addEventListener('close', () => {
    menuFilm.setActive(screen === 'title')
    if (screen === 'title' && titleSoundUnlocked) void enableSound()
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
    if (!titleSoundUnlocked) el('title-sound').setAttribute('aria-label', prefs.volume ? 'Start title sound' : 'Sound muted; enable title sound')
    view.display.choose(prefs.display)
    view.photo.setControls(prefs.exposure, prefs.adaptation)
    reportDisplay()
    if (k === 'exposure' || k === 'adaptation' || k === 'display') dirty = true
    input.gestureMode = prefs.touchMode && !prefs.classicButtons
    input.guide = prefs.guide
    input.speed = prefs.look / 100
    input.steady = prefs.steady
    sound.setMusicEnabled(prefs.music)
    sound.musicVolume(prefs.musicVolume * .01)
    sound.volume(prefs.volume * 0.01)
    menuFilm.setReducedMotion(prefs.steady || !prefs.menuMotion)
    // Captions, guide, volume and camera controls must not reset resolution.
    if (appliedQuality !== prefs.quality) {
      appliedQuality = prefs.quality
      budget.resume()
      selectDetail()
    }
    if ((k === 'volume' || k === 'music') && (screen === 'game' || screen === 'story' || (screen === 'title' && titleSoundUnlocked))) {
      void enableSound()
    }
    if (k === 'touchMode' || k === 'classicButtons') input.reset()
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
    // Only the home button advertises starting the soundtrack. The picker
    // has a regular mute switch even on the first visit.
    if (screen === 'title' && !titleSoundUnlocked) {
      titleSoundUnlocked = true
      // An explicit sound gesture can unmute. Begin never changes saved mute.
      if (!prefs.volume) prefs.volume = previousVolume
      apply('volume'); void enableSound(); return
    }
    if (prefs.volume) previousVolume = prefs.volume
    prefs.volume = prefs.volume ? 0 : previousVolume
    apply('volume')
    if (screen === 'story' || screen === 'title' || (screen === 'guardian' && fromPicker === 'title' && titleSoundUnlocked)) void enableSound()
    if (screen === 'guardian' && !prefs.volume) sound.pause()
  }
  function set(next: Screens) {
    input.reset()
    screen = next
    menuFilm.setActive(next === 'title')
    if (next === 'title' || next === 'guardian') sound.setScene('title')
    else if (next === 'story' || next === 'game') sound.setScene(next)
    canvas.inert = screen !== 'game' && screen !== 'story'
    el('story').classList.toggle('arriving', next === 'story' && !prefs.steady && !systemMotion.matches)
    // Pause, restart and practice visits can be separated by minutes.
    // Never count menu time as one slow game frame or show the old position.
    metricAt = frameCount = 0
    for (let [id, name] of [
      ['opening', 'title'],
      ['guardians', 'guardian'],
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
    if (next === 'pause') saveStatus()
    if (next === 'title') {
      refreshEntrance()
      el('begin').focus({ preventScroll: true })
    }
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
    if (!g.story.started || contextLost || screen === 'guardian') return
    const state = g.snapshot()
    state.wildlife = view.wildlife.memory()
    lastSave = time
    lastRevision = g.revision
    if (saves.write(state)) resume = state
    if (screen === 'pause') saveStatus()
  }
  function chooseGuardian() {
    if (screen !== 'title' && screen !== 'pause') return
    fromPicker = screen
    set('guardian')
    characters.show(fromPicker === 'pause' ? g.actor.id : resume?.hero === 'redwood' ? 'redwood' : 'cedar')
  }
  function backFromPicker() {
    if (screen !== 'guardian') return
    if (replaceWalk.open) replaceWalk.close()
    replacement = undefined
    characters.close()
    sound.pause()
    set(fromPicker)
    if (fromPicker === 'title' && titleSoundUnlocked) void enableSound()
    el(fromPicker === 'pause' ? 'restart' : resume ? 'new-walk' : 'begin').focus({ preventScroll: true })
  }
  replaceWalk.addEventListener('cancel', (e) => {
    e.preventDefault()
    if (contextLost) return
    replaceWalk.close()
    el('guardian-begin').focus()
  })
  function startWalk() {
    if (screen !== 'guardian' || !replacement) return
    if (replacement.stale()) {
      confirmWalk(true)
      return
    }
    saves = replacement
    replacement = undefined
    if (replaceWalk.open) replaceWalk.close()
    const hero = characters.hero
    characters.close()
    g = new Adventure(view.basin, undefined, hero)
    view.setGame(g)
    sound.attachGame(g)
    lastSave = lastRevision = -1
    opening = time
    el('narration').textContent = storyLine(0)
    set('story')
    void enableSound()
    stamp = performance.now()
    remainder = 0
    updateCameraLabel()
  }
  function confirmWalk(changed = false) {
    if (screen !== 'guardian' || (replaceWalk.open && !changed)) return
    // Browsing or cancelling must never rebase the old walk on newer saves.
    replacement = openSaves()
    const existing = replacement.read()
    if (!changed && !existing && !resume && !g.story.started) {
      startWalk()
      return
    }
    el('replace-title').textContent = 'Begin as ' + names[characters.hero] + '?'
    el('replace-help').textContent = changed || saves.stale()
      ? 'The saved walk changed in another tab. Starting again will replace the latest walk on this browser.'
      : 'Starting at Rain Meadow will replace your current walk on this browser.'
    el('reset').textContent = 'Start again'
    if (!replaceWalk.open) replaceWalk.showModal()
    el('keep').focus()
  }
  function enter() {
    if (!loaded || screen !== 'title' || refreshEntrance()) return
    if (!resume) {
      chooseGuardian()
      return
    }
    g = new Adventure(view.basin, resume)
    view.setGame(g)
    sound.attachGame(g)
    view.wildlife.remember(resume.wildlife)
    set('game')
    void enableSound()
    hud.begin(time, false)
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
  function pause() {
    reportDisplay()
    if (screen === 'pause') return
    before = screen
    write()
    set('pause')
    sound.pause()
    const title = before === 'title'
    el('change-hero').hidden = before !== 'game'
    switchHero.value = g.actor.id
    const swap = before === 'game' && g.actor.grounded && !g.gesture
    el<HTMLSelectElement>('character').disabled = !swap
    el('character-label').textContent = swap ? 'Character' : 'Character · change on landing'
    el('rest-goal').hidden = title
    el('rest-place').textContent = location(g.actor)
    el('rest-hint').textContent =
      g.aim?.hint ?? 'The water is back. The first seed is safe. Walk wherever you like.'
    el('tidy').textContent = 'Restore scenery'
    el('tidy').hidden = !g.contacts.bodies.changed.size && !g.log.offset
    el('return').textContent = g.done ? 'Return to the grove' : 'Return to trail'
    el('recovery').hidden = title || before === 'story'
    el('pause-heading').textContent = title ? 'Before you go' : 'Rest here'
    changeTab(title)
    el('resume').focus({ preventScroll: true })
    el('panel').scrollTop = 0
  }
  function unpause() {
    set(before)
    if (before !== 'title' || titleSoundUnlocked) void enableSound()
    stamp = performance.now()
    remainder = 0
  }
  function guide() {
    prefs.guide = !prefs.guide
    apply('guide')
    if (prefs.guide) input.face(g)
  }
  function key(code: string) {
    if (website.open || contextLost || !loaded) return true
    if (screen === 'pause') {
      if (code === 'Escape') unpause()
      return true
    }
    if (code === 'KeyM') {
      toggleSound()
      return true
    }
    if (screen === 'guardian') {
      if (code === 'Escape') {
        if (replaceWalk.open) {
          replaceWalk.close()
          el('guardian-begin').focus()
        } else backFromPicker()
      }
      return true
    }
    if (screen === 'title') {
      if (code === 'Escape') pause()
      else if (code === 'Enter' || code === 'Space') enter()
      return true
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
    begin: enter,
    'new-walk': chooseGuardian,
    'guardian-back': backFromPicker,
    'guardian-begin': confirmWalk,
    'guardian-audio': toggleSound,
    skip,
    menu: pause,
    options: pause,
    resume: unpause,
    close: unpause,
    audio: toggleSound,
    'title-sound': toggleSound,
    'menu-motion': () => { prefs.menuMotion = !prefs.menuMotion; apply('menuMotion') },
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
    restart: chooseGuardian,
    keep: backFromPicker,
    reset: () => {
      if (replaceWalk.open) startWalk()
    },
  }
  for (let [id, fn] of Object.entries(acts))
    input.bindAction(el(id), () => {
      if (!loaded || contextLost) return
      fn()
      if (screen === 'game') canvas.focus({ preventScroll: true })
    })
  document.addEventListener('keydown', (e) => {
    if (website.open || contextLost || e.code !== 'Tab' || (screen !== 'pause' && screen !== 'guardian') || replaceWalk.open)
      return
    const list = Array.from(
      el(screen === 'guardian' ? 'guardians' : 'rest').querySelectorAll<HTMLElement>(
        'button,select,input,summary',
      ),
    ).filter((e) => !!e.offsetWidth && e.tabIndex >= 0 && !e.matches(':disabled'))
    if (document.activeElement === list[0] && e.shiftKey) {
      e.preventDefault()
      list.at(-1)?.focus()
    } else if (document.activeElement === list.at(-1) && !e.shiftKey) {
      e.preventDefault()
      list[0]?.focus()
    }
  })
  window.addEventListener('resize', () => {
    if (contextLost) return
    budget.resume()
    selectDetail(true)
    dirty = true
  })
  window.addEventListener('pagehide', write)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (screen === 'title' || screen === 'guardian')) sound.pause()
    else if (!document.hidden && !contextLost && !website.open && titleSoundUnlocked && (screen === 'title' || (screen === 'guardian' && fromPicker === 'title'))) void enableSound()
    if (document.hidden && (screen === 'game' || screen === 'story')) pause()
    stamp = performance.now()
    metricAt = frameCount = 0
    budget.resume()
  })
  // Modal dialogs escape inherited inertness. Suspend the confirmation
  // itself so a queued Start again can never replace a walk during recovery.
  let restorePrompt: string | undefined
  function suspendControls(suspended: boolean) {
    canvas.inert = suspended || (screen !== 'game' && screen !== 'story')
    for (const id of ['opening', 'guardians', 'confirm', 'story', 'hud', 'rest']) el(id).inert = suspended
    if (suspended && replaceWalk.open) {
      restorePrompt ??= el('replace-help').textContent ?? ''
      el('replace-help').textContent = 'Graphics paused. Your browser is restoring the valley…'
    } else if (!suspended && restorePrompt !== undefined) {
      el('replace-help').textContent = restorePrompt
      restorePrompt = undefined
      if (replaceWalk.open) el('keep').focus({ preventScroll: true })
    }
  }
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    write()
    input.reset()
    contextLost = true
    suspendControls(true)
    sound.pause()
    view.releaseContext()
    error('Graphics paused. Your browser is restoring the valley…')
  })
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false
    suspendControls(false)
    stamp = performance.now()
    budget.resume()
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
      || (screen === 'title' && loaded && !dirty && !view.display.dirty)
    ) {
      requestAnimationFrame(frame)
      return
    }
    const dt = Math.min(0.32, elapsed)
    if (screen === 'guardian') {
      // Hold the last landscape frame. The picker updates only the two rigs.
      characters.draw(now * 0.001, prefs.steady || systemMotion.matches, view.lightOnly)
      requestAnimationFrame(frame)
      return
    }
    if (screen !== 'pause') time += Math.min(1, elapsed)
    if (screen === 'story') {
      sound.intro(time - opening)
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
      const feedback = g.drain()
      sound.progress(g, feedback)
      for (const event of feedback) {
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
    if (screen === 'pause') reportDisplay()
    dirty = false
    if (screen === 'game') {
      hud.update(
        g,
        time,
        prefs.guide,
        prefs.touchMode,
        prefs.captions,
        saves.failed,
        input.highlight(g),
        input.gestureMode ? input.gestures : undefined,
      )
      sound.update(g, view.light.rain.value, time, view.wildlife)
    }
    if (!loaded) {
      view.prepareTrail()
      el('boot').hidden = true
      labelEntrance()
      canvas.inert = true
      el('begin').hidden = false
      loaded = true
      menuFilm.markReady()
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
