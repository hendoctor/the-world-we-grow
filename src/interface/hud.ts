import { Vector3 } from 'three'
import type { Viewport } from '../engine/view'
import { clearArm } from '../engine/camera'
import type { Adventure, Cue } from '../game/adventure'
import type { Target } from '../game/grapple'
import {
  chapter,
  channels,
  voices,
  names,
  companion,
  lineFor,
  speaker,
  exchanges,
  location,
  type Goal,
} from '../game/route'
import { groundPoint, middle, REGION } from '../world/basin'
import { distance, direction, wrap } from '../game/math'
import { flowing } from '../game/chapter'
import { sites } from '../world/landmarks'
import { bridgeLog, workingBank } from '../world/bridge'
import { liftLimit } from '../game/traversal'
import { el } from './input'
import type { Gestures } from './gestures'
import { surfaceName, pullAdvice } from './footing'

const show = (id: string, value: string) => {
  if (el(id).textContent !== value) el(id).textContent = value
}
const phrase = {
  start: 'A drop lands on {hero}’s lowest branch.',
  grip: 'Roots settle into the soil.',
  'stone-grip': 'Roots tighten around a hard edge.',
  climb: 'Root tips find a higher grip.',
  mantle: '{hero} settles onto the ledge.',
  creak: 'The wood strains.',
  grind: 'Stone scrapes over the bank.',
  splinter: 'Wood gives way with a crack.',
  clatter: 'Two stones knock together.',
  lift: '{hero} takes the weight.',
  toss: 'The branch whips through the air.',
  splash: 'Something slips into the creek.',
  tumble: 'Wood rolls to a stop.',
  'reach-out': 'Needles brush past.',
  catch: 'A fork catches with a soft creak.',
  throw: 'A light load flies free.',
  miss: 'The twig brushes the air.',
  land: 'Roots touch down.',
  jump: 'Wood flexes as you leap.',
  flip: 'Leaves sweep forward in a somersault.',
  tug: 'A branch bends under tension.',
  rolled: 'Wood slides over the wet bank.',
  bloom: 'Water trickles along the roots.',
  rill0: 'A root stirs below the water.',
  rill1: 'A root stirs below the water.',
  rill2: 'A root stirs below the water.',
}
export class Hud {
  private plantedAt = -100
  private spokenUntil = 0
  private describedUntil = 0

  private now = 0
  private openedAt = 0

  private firstTrip = true

  private seen = new Set<string>()
  private direction = 0

  constructor(private viewport: Viewport) {}
  begin(t: number, isNew: boolean) {
    this.now = this.openedAt = t
    this.firstTrip = isNew
    this.plantedAt = -100

    this.spokenUntil = this.describedUntil = 0
    this.seen.clear()
  }
  say(speaker: string, words: string, time = 5) {
    show('speaker', speaker)
    show('line', words)
    this.spokenUntil = this.now + time
  }
  caption(words: string, time = 3) {
    show('caption', words)
    this.describedUntil = this.now + time
  }
  cue(c: Cue, game: Adventure) {
    if (c === 'sow') this.plantedAt = this.now
    const hero = names[game.actor.id],
      friend = companion(game.actor.id)
    const line =
      c === 'sow'
        ? voices.sow
        : c === 'flow'
          ? voices.flow
          : c === 'take'
            ? voices.take
            : c === 'bloom'
              ? game.mask === 7
                ? voices.guide
                : game.gesture?.goal.id === 'rill1'
                  ? 'The alder’s first green leaves. Look up, {hero}.'
                  : 'The ash is drinking again. I can hear it.'
              : c === 'farm'
                ? voices.farm
                : c === 'brace'
                  ? voices.brace
                  : c === 'peel'
                    ? voices.peel
                    : undefined
    if (line)
      this.say(
        c === 'farm' || c === 'brace' || c === 'peel' || c === 'take' ? hero : friend,
        lineFor(game.actor.id, line),
        c === 'sow' ? 8 : 5.1,
      )
    if (c === 'rill0' || c === 'rill1' || c === 'rill2')
      this.say(
        hero,
        c === 'rill0'
          ? 'I can lead the water up the bank.'
          : c === 'rill1'
            ? 'Across the shallows, all the way to the alder.'
            : 'One last root. Almost home.',
        3.9,
      )
    if (c in chapter.actions) this.caption(chapter.actions[c as keyof typeof chapter.actions].caption)
    else if (c === 'flow') this.caption(chapter.flow.caption)
    else if (c === 'grip' && game.contacts.substrate(game.actor, game.water, game.actor.y) === 'water')
      this.caption('Roots press into the creek bed.', 2)
    else if (c in phrase) this.caption(lineFor(game.actor.id, phrase[c as keyof typeof phrase]), 2)
    else {
      const stage = chapter.cycle.find((s) => s.stage === c)
      if (stage) this.caption(stage.caption)
    }
  }
  private focus(game: Adventure, guide: boolean) {
    if (game.branch.busy) return
    const lens = this.viewport.camera
    // A chase lens can see farther sideways than the actor at arm's length.
    // Match the cast path. Only the eye view uses its literal half field.
    const width = game.view.first ? Math.atan(1 / lens.projectionMatrix.elements[0]) : undefined
    return game.branch.focus(
      game,
      undefined,
      game.actor.grip > 0,
      false,
      width,
      !guide && !game.actor.sprinting,
    )
  }
  private fork(game: Adventure, target: ReturnType<Hud['focus']>) {
    const mark = el('fork')
    const hide = () => {
      mark.hidden = true
    }
    const lens = this.viewport.camera
    if (!target || target.anchor) return hide()
    const { x, y, z } = target.point
    // A clear path for the player's shoulder can still hide behind bark
    // from the follow lens. Never float the leaf over the foreground.
    if (target.bough && clearArm(game, lens.position, new Vector3(x, y, z).sub(lens.position), 0.052) < 1)
      return hide()
    const q = new Vector3(x, y, z).project(lens)
    if (q.z < 0 || q.z > 1) return hide()
    const left = innerWidth * (q.x + 1) * 0.5,
      top = innerHeight * (1 - q.y) * 0.5 - 32
    if (left < 28 || left > innerWidth - 38 || top < 30 || top > innerHeight - 28) return hide()
    for (const id of [
      'guidance',
      'hint',
      'dialogue',
      'quick',
      'caption',
      'tipline',
      'memory',
      'stats',
      'welcome',
      'stick',
      'thumb',
      'mark',
      'pace',
    ]) {
      const e = el(id)
      if (e.hidden) continue
      const r = e.getBoundingClientRect()
      if (r.width && r.left < left + 36 && r.right > left - 26 && r.bottom > top - 25 && r.top < top + 31)
        return hide()
    }
    mark.hidden = false
    mark.dataset.id = String(target.id)
    mark.style.left = left + 'px'
    mark.style.top = top + 'px'
    mark.setAttribute('aria-label', target.bough ? 'Tug the bough' : 'Catch the windfall')
  }
  private marker(game: Adventure, target: Goal | undefined, guide: boolean) {
    const marker = el('mark'),
      a = game.actor
    if (
      !target ||
      game.near ||
      (target.id === 'peel' && distance(a, target.pos) < (guide ? 2 : 9)) ||
      distance(a, target.pos) > (guide ? 92 : 34)
    ) {
      marker.hidden = true
      return
    }
    const p = groundPoint(target.pos, target.id === 'take' ? 2.28 : 1.54)
    const q = new Vector3(p.x, p.y, p.z).project(this.viewport.camera)
    marker.hidden = q.z <= 0 || q.z > 1 || Math.abs(q.x) > 0.94 || q.y > 0.69 || q.y < -0.57
    if (!marker.hidden) {
      // Drop the secondary world marker when it would print over text.
      // The compass and action remain usable at every camera angle.
      const x = (q.x * 0.5 + 0.5) * innerWidth,
        y = (0.5 - q.y * 0.5) * innerHeight
      const width = guide ? 32 : 14,
        height = guide ? 56 : 24
      const occluded = [
        'guidance',
        'hint',
        'dialogue',
        'quick',
        'caption',
        'tipline',
        'pace',
        'memory',
        'stats',
        'welcome',
        'stick',
        'thumb',
      ].some((id) => {
        const e = el(id)
        if (e.hidden) return false
        const b = e.getBoundingClientRect()
        return (
          b.width > 0 && b.left < x + width && b.right > x - width && b.top < y + 5 && b.bottom > y - height
        )
      })
      if (occluded) {
        marker.hidden = true
        return
      }
      marker.style.left = (q.x * 0.5 + 0.5) * 100 + '%'
      marker.style.top = (0.5 - q.y * 0.5) * 100 + '%'
      marker.querySelector('span')!.textContent = guide ? Math.ceil(distance(a, p)) + ' m' : ''
    }
  }
  update(
    game: Adventure,
    t: number,
    guide: boolean,
    touch: boolean,
    captions: boolean,
    unavailable: boolean,
    hover?: Target,
    gestures?: Gestures,
  ) {
    this.now = t
    const a = game.actor,
      goal = game.aim,
      near = game.near,
      s = game.story
    const d = goal ? Math.ceil(distance(a, goal.pos)) : 0
    const place = location(a)
    const vector = goal ? game.waypoint(goal) : { x: a.x, z: a.z - 1 }
    const rotation = wrap(direction(a, vector) - game.view.yaw)
    this.direction += wrap(rotation - this.direction)
    const needle = document.getElementById('needle')!
    needle.style.transform = 'rotate(' + this.direction + 'rad)'
    show('place', place)
    const inlet = goal?.id === 'peel' && d < 11
    const bodies = game.contacts.bodies
    const shifted =
      guide &&
      a.y < 1.5 &&
      distance(a, workingBank) < 6 &&
      bodies.changed.has(bridgeLog) &&
      !bodies.active.has(bridgeLog) &&
      bodies.reach?.passage === undefined
    // After a partial pull the short end can be the nearer one. The
    // chapter remains complete even if the wood catches on a stone again.
    const end =
      guide && !game.branch.busy && ((inlet && d <= 2) || shifted)
        ? (game.contacts.grab(a, game.log.offset, bridgeLog, 0.81) ??
          game.contacts.grab(a, game.log.offset, bridgeLog, 0.19) ??
          game.contacts.grab(a, game.log.offset, bridgeLog, 0.5))
        : undefined
    show('goal', inlet ? 'Free the inlet' : goal ? goal.objective : 'The creek runs free')
    const help = inlet
      ? touch
        ? gestures
          ? 'Drag the alder’s end toward the bank. For extra leverage, hold on bare soil to plant a cone.'
          : 'Drag the alder’s end toward the bank. Lift your finger to let go.'
        : 'Drag the alder’s end toward the bank, or hold R and E. P plants a foothold.'
      : goal
        ? goal.hint
        : 'The seed is safe beside the old redwood. Wander anywhere along the creek.'
    el('hint').hidden = !guide || !!near
    show('tip', shifted ? 'Drag the loose alder to the side to clear a path.' : help)
    show(
      'assist-tip',
      shifted && !end && !game.branch.busy
        ? 'Step closer to the log to reach it.'
        : shifted || (inlet && d <= 2)
          ? names[a.id] + ' braces on firm ground.'
          : goal
            ? d + ' m · ' + (touch ? 'Push the stick up to follow' : 'Hold W to follow')
            : 'Visit familiar places to change the weather.',
    )
    el('guidance').setAttribute('aria-expanded', String(guide))
    el('guidance').setAttribute(
      'aria-label',
      (guide ? 'Hide guide' : 'Show guide') + ' · ' + (goal?.objective ?? 'Keep exploring'),
    )
    el('prompt').hidden = !near
    if (near) {
      const key = near.action === 'brace' ? 'R' : near.action === 'plant' ? 'P' : 'E'
      show('binding', key)
      show('verb', near.prompt)
      el('prompt').setAttribute('aria-label', near.prompt)
    }
    const current = t - this.openedAt
    if (current > 10 && this.firstTrip && !this.seen.has('call') && !near && -a.z < 53) {
      this.say(companion(a.id), lineFor(a.id, voices.first))
      this.seen.add('call')
    }
    if (!game.done && !near && this.spokenUntil < t && !game.gesture) {
      for (const [station, who, words] of exchanges) {
        const id = 'story' + station
        if (this.seen.has(id) || Math.abs(-a.z - station) > 3 || (station >= 192 && !flowing(s))) continue
        if (station === 376 && s.seed !== 'held') continue
        this.say(speaker(a.id, who), words, 5.4)
        this.seen.add(id)
      }
    }
    if (d < 17 && goal?.id === 'sow' && !this.seen.has('home')) {
      this.say(companion(a.id), voices.home)
      this.seen.add('home')
    }
    const approachingLog =
      Math.abs(-a.z - REGION.log) < 7.6 &&
      (a.z + REGION.log > -0.5 || Math.cos(game.view.yaw) < 0) &&
      game.log.offset < 5 &&
      Math.abs(a.x - middle(-a.z) - 7) < 9
    let tip = ''
    const branch = game.branch,
      feedback = branch.message
    const caught = branch.caught
    const contact = branch.target?.anchor
    const focus = this.focus(game, guide)
    const hint = focus?.anchor
    const sight = el('sight')
    const direct = branch.direct ? branch.target : hover
    const request = contact ?? end ?? hint
    const point = direct?.point ?? request?.point
    sight.hidden = true
    const climb = gestures && !contact && !direct && hint && !hint.h.mass ? hint.h.id : ''
    if (sight.dataset.climb !== climb) sight.dataset.climb = climb
    if (point && !game.gesture && !near && (!guide || contact || direct || end) && !a.sprinting) {
      const q = new Vector3(point.x, point.y, point.z).project(this.viewport.camera)
      const owned = branch.direct && caught
      if (q.z >= 0 && q.z <= 1 && (owned || (Math.abs(q.x) < 0.97 && Math.abs(q.y) < 0.92))) {
        // A rolling end can swing past a phone's edge. Keep its bearing
        // visible until release without turning the lens under the finger.
        if (owned) {
          const pad = touch ? 50 : 24
          q.divideScalar(
            Math.max(
              1,
              Math.abs(q.x) / Math.max(0.1, 1 - pad / innerWidth),
              Math.abs(q.y) / Math.max(0.1, 1 - pad / innerHeight),
            ),
          )
        }
        sight.hidden = false
        sight.style.left = (0.5 + 0.5 * q.x) * 100 + '%'
        sight.style.top = (0.5 - 0.5 * q.y) * 100 + '%'
        sight.classList.toggle('held', !!(contact || direct) && caught)
        sight.classList.toggle('loose', !!direct || !!request?.h.mass)
        sight.classList.toggle('direct', !!direct || !!end)
        sight.classList.toggle('resisting', !!branch.direct && game.traverse.mode === 'stuck')
      }
    }
    const state = game.traverse.mode
    const footing = game.contacts.substrate(a, game.water, a.y)
    const info = el('tipline')
    const identity = String(direct?.id ?? request?.h.id ?? '')
    if (info.dataset.action !== state) info.dataset.action = state
    if (info.dataset.surface !== identity) info.dataset.surface = identity
    if (info.dataset.footing !== footing) info.dataset.footing = footing
    if (contact) {
      const h = contact.h
      const moved = game.contacts.bodies.changed.has(h.id)
      const label = surfaceName(h, moved)
      const verb = touch ? 'Branch' : 'E'
      const brace = gestures ? 'Hold still' : touch ? 'Hold roots' : 'Hold R'
      const letGo = gestures
        ? 'Swipe up to release'
        : touch
          ? branch.toggled
            ? 'Tap to release'
            : 'Lift finger to release'
          : 'Q to let go'
      const lift = gestures ? 'Double-tap to lift' : touch ? 'Jump to lift' : 'Space to lift'
      const hasLift = h.mass <= liftLimit(a)
      const climb = touch ? 'Stick up to climb' : 'W to climb'
      const rim = gestures ? 'Double-tap to pull up' : touch ? 'Jump to pull up' : 'Space to pull up'
      const pulling = a.grip > 0.74
      switch (state) {
        case 'climb':
          tip = touch ? 'Climbing · Slide sideways' : 'Climbing · A D to shimmy'
          break
        case 'hang':
          tip =
            (a.y <= game.contacts.ground(a.x, a.z) + 0.055 ? 'Gripping' : 'Hanging') +
            ' · ' +
            (game.contacts.top(contact) - contact.point.y < 0.67 ? rim : climb) +
            ' · ' +
            letGo
          break
        case 'mantle':
          tip = 'Pulling up'
          break
        case 'reel':
          tip = label + ' · Drawing closer'
          break
        case 'brace':
          tip = 'Braced on ' + footing + (gestures ? ' · Lift finger to climb' : ' · Release roots to climb')
          break
        case 'blocked':
          tip =
            h.kind === 'ladder'
              ? touch
                ? 'Top rung · Stick down to descend'
                : 'Top rung · S to descend'
              : 'No footing · Move sideways'
          break
        case 'stuck':
          tip =
            h.lodged && !moved
              ? pulling
                ? pullAdvice(h, contact.u, footing, a.growth, game.creek.purchase(a))
                : brace + ' for leverage'
              : pulling
                ? 'Holding fast · Try more leverage'
                : brace + ' for leverage'
          break
        case 'unavailable':
          tip = game.contacts.bodies.loading
            ? 'Preparing loose scenery…'
            : 'Loose scenery paused · Reload to retry'
          break
        case 'heavy':
          tip = 'Too heavy to lift · Drag instead'
          break
        case 'strain':
          tip = label + ' · ' + (pulling ? 'Braced on ' + footing : brace + ' to pull')
          break
        case 'lift':
          tip =
            'Carrying · ' + (gestures ? 'Double-tap to lower' : touch ? 'Jump to lower' : 'Space to lower')
          break
        case 'drag':
        case 'push':
          tip =
            (state === 'push' ? 'Pushing' : game.traverse.freed ? 'Broke free' : 'Pulling') +
            ' · ' +
            (hasLift ? lift : pulling ? 'Braced on ' + footing : brace + ' for power')
          break
        default:
          tip = label + ' · ' + (gestures ? letGo : verb + ' to let go')
      }
      // A tap can leave the heavy log latched after it has moved. A second
      // hold suggestion would keep the branch attached and disable sprint.
      if (moved && h.lodged && caught && branch.toggled && !pulling)
        tip = label + (touch ? ' · Tap branch to release' : ' · Q to let go')
      if (branch.direct && state !== 'unavailable') {
        // Finger ownership, the closing fork and root pose carry the
        // ordinary gesture. Explain resistance only when it persists.
        tip =
          guide && caught && !touch ? (hasLift ? 'Scroll for reach · T to throw' : 'Scroll for reach') : ''
        if (state === 'stuck') {
          if (!pulling) tip = gestures ? 'Hold still to brace your roots' : 'Stand still to brace your roots'
          else if (h.lodged && !moved)
            tip = pullAdvice(h, contact.u, footing, a.growth, game.creek.purchase(a))
          else tip = 'Try firmer ground for leverage'
        } else if (guide && state === 'strain' && pulling) {
          tip = game.creek.purchase(a) > 0.4 ? 'Roots joined' : 'Braced on ' + footing
        }
      }
    } else if (branch.direct) {
      if (game.log.blocked) tip = 'Step away from the broken end'
    } else if (feedback === 'blocked') tip = 'Branch blocked · Try another angle'
    else if (feedback === 'rolled-away') tip = 'The log rolled out of your grip'
    else if (feedback === 'far') tip = 'Out of reach · Move closer'
    else if (caught && branch.target?.bough)
      tip = gestures
        ? 'Bough caught · Swipe up to release'
        : touch
          ? 'Bough caught · Tap branch to release'
          : 'Bough caught · E to release'
    else if ((guide && approachingLog) || (caught && feedback === 'log')) {
      tip = game.log.blocked
        ? 'Step away from the broken end'
        : game.log.linked && a.grip > 0.94
          ? 'Pulling the windfall aside…'
          : game.log.linked
            ? touch
              ? 'Hold roots and branch to pull'
              : 'Hold R and E to pull'
            : touch
              ? gestures
                ? 'Drag the log aside or double-tap to jump'
                : 'Drag the log along the trail bank or jump'
              : 'Drag the log aside · Space to jump · R + E to pull'
    } else if (
      game.done &&
      this.spokenUntil < t &&
      s.last === 'shelter' &&
      distance(a, sites.sow) < 10 &&
      current > 2 &&
      t - this.plantedAt < 19
    ) {
      tip = 'Seed planted · Wander as long as you like'
    } else if (game.links.drawing !== -1)
      tip = gestures
        ? 'Walk to the tree · Hold to join roots'
        : touch
          ? 'Walk to the tree · Tap to join roots'
          : 'Walk to the tree · R to join roots'
    else if (a.grip > 0.8 && !game.gesture && !game.windfall)
      tip = game.creek.purchase(a) > 0.4 ? 'Roots joined · ' + footing : 'Roots braced · ' + footing
    else if (!game.gesture && feedback === 'open' && (branch.age >= 16 || !branch.busy))
      tip = 'Nothing in reach · Aim closer'
    else if (distance(a, sites.sow) < 6 && !game.done && !near)
      tip = !flowing(s)
        ? 'The old redwood’s roots are dry'
        : game.mask !== 7
          ? 'The grove still needs water'
          : 'Find the seed at Reed Bend'
    else if (s.seed === 'waiting' && distance(a, sites.take) < 7 && !flowing(s)) tip = 'The creek bed is dry'
    if (
      !tip &&
      hint &&
      !hover &&
      !sight.hidden &&
      !guide &&
      Math.hypot(a.vx, a.vz) < 1.75 &&
      current > 2 &&
      (!this.firstTrip || current > 12 || a.grip > 0.5) &&
      (a.grip > 0.5 || game.view.first)
    ) {
      const action = hint.h.mass
        ? 'Drag to move'
        : gestures
          ? 'Tap the mark to climb'
          : touch
            ? 'Branch to climb'
            : 'E to climb'
      tip = surfaceName(hint.h, bodies.changed.has(hint.h.id)) + ' · ' + action
    }
    if (game.creek.note && (!contact || game.creek.note.kind === 'free') && !game.gesture && !s.peel) {
      const kind = game.creek.note.kind
      tip =
        kind === 'joined'
          ? 'A cone takes root beside you'
          : kind === 'soil'
            ? 'The cone needs soil on the bank'
            : kind === 'near'
              ? 'Move closer to the rooted cone'
              : kind === 'free'
                ? 'Release the branch first'
                : 'Stand still on the bank'
    }
    if (gestures && !game.gesture && !near) {
      if (gestures.bracing && a.grounded && !game.creek.note && state !== 'stuck') {
        tip = a.grip > 0.8 ? 'Roots braced · ' + footing : 'Bracing…'
      } else if (gestures.latched && branch.direct && caught && !tip && (guide || branch.age < 220)) {
        const light = contact && contact.h.mass <= liftLimit(a)
        tip = light ? 'Flick sideways to throw · Swipe up to release' : 'Hold to brace · Swipe up to release'
      } else if (!tip && !branch.busy && !guide && this.firstTrip && current < 5 && !a.sprinting) {
        tip = 'Tap to grab · Double-tap to jump'
      }
    }
    if (tip) show('tipline', tip)
    el('tipline').hidden = !tip || !!near
    el('dialogue').hidden = this.spokenUntil < t
    if (!el('dialogue').hidden && innerWidth < 1000) el('hint').hidden = true
    el('dialogue').classList.toggle('guided', guide && !near)
    el('caption').hidden = !captions || this.describedUntil < t
    // Let the opening conversation breathe. Controls stay available in
    // Pause, with the first-moment reminder only on the optional guide.
    el('welcome').hidden = !this.firstTrip || touch || current > 11 || !!tip || !!near || !guide
    const message = unavailable
      ? 'Saving unavailable'
      : s.seed === 'held'
        ? 'Winged seed' +
          (game.mask ? ' · ' + channels.filter((_, i) => game.mask & (1 << i)).length + ' of 3 watered' : '')
        : ''
    el('memory').hidden = !message
    show('memory', message)
    const ready =
      el('sprint').getAttribute('aria-pressed') === 'true' && !a.grip && !game.gesture && !branch.busy
    el('pace').hidden = touch || !(a.sprinting || ready) || !el('stats').hidden
    show('pace-label', a.sprinting ? 'Sprinting' : 'Sprint ready')
    this.marker(game, goal, guide)
    this.fork(game, gestures && !focus?.bough ? undefined : focus)
  }
}
