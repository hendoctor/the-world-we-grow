# Guardians, home menu and adaptive forest score

This historical report covers the coordinated build recorded in revision 7ea8803. For the follow-up fixes and artifact identity, see [the integrated release notes](guardian-release.md).

This release candidate combines both finished guardians, mobile gestures, the
cinematic home menu and the original acoustic forest score on the verified v7
renderer. The separate graphics upgrade is excluded. The verified locomotion
polish is integrated, including a quicker jog, a progressive sprint ramp,
planted pivot feet and revised jumps. This document records source provenance,
acceptance checks and rollback limits for the coordinated release.

## Source and media provenance

- Public v7 base: `7bf321eaac31743f87a4d5849c8ce2e1d112b649`.
- Character selection, bodies, voices and input:
  `54c08891f3d64aeba172d7180beb38a658aa48d8` and its four audited ancestors.
- Mobile gestures: `92d265b3e92a889b083cd444410c080fe1d6658d`.
- Soundtrack/menu playback: `6c61286a314b9c0583e5ca9aa7d5f72205f65993`.
- Locomotion: `ef51fd94c232a2d52d27a9d86532f6b69351aed3` and its focused
  predecessor, merged without changing the separately owned implementation.
- Reconciled source used for the final menu capture:
  `b0a004441a4bca88e5ce2b02b6af8052c52f972e`.
- Durable candidate branch: `release/old-culvert-guardians-audio`.
- GitHub rollback branch: `rollback/v7-before-guardian-release`, at the v7 base.

The final 27-second film uses real initial-state canopy/creek, culvert and trail
shots. Cedar and Redwood appear separately, small in the distance, using the
finished original models. Director cameras and grounded starting locations are
the only staging. No completed restoration, invented scenery, fake UI or
external reference footage is included. Three 10-second, 24 fps takes use
0.75-second shot dissolves and a circular closing blend. Runtime movies are
silent; the dedicated menu music remains a separate user-controlled cue.

Music is unchanged from the locally composed revision 3. All instruments and
wordless tones are original procedural acoustic-style emulations, with no live
performance or third-party recording represented. The exact compact asset
hashes, byte sizes, source commits and final-character status are in
`public/old-culvert/manifest.json` and `provenance.txt`.

## Whole-map behavior

The four forest cues apply throughout the entire currently playable world.
`old-culvert/` is the asset collection name, not a geographical playback gate.
The runtime director reads the current chapter phase, named location, actual
obstacle engagement, discovery bits, water clearance and seed progress.

| Cue | Context |
| --- | --- |
| `01-creek-remembers-forest-walk` | Exploration |
| `02-under-alder-and-rain` | Discovery |
| `03-threads-beneath-the-stones` | Challenge |
| `04-the-valley-drinks-again` | Restoration/progression |
| `05-the-forest-opens` | Dedicated home menu |

All cues share a 72-second period, 2-second bars and 8-second equal-power
crossfades at the same harmonic phase. The player extracts the exact period
after each codec's 250 ms guard. Context changes have dwell/exit hysteresis.
There is no sprint cue or speed-based score trigger. Water proximity colours
and trims the existing score without replacing its transport. The existing
spatial environment, surface Foley and character voices remain independent;
voice and progress accents gently duck music rather than stacking reward beds.

Fresh launch shows the cinematic landscape-first home screen. Title sound
requires an explicit gesture. New Walk opens accessible guardian selection,
preserves an existing save until confirmed, releases the menu cue and retains
the quiet first-drip opening. Continue restores the saved guardian and chapter
phase without replaying objective rewards. Movie/audio readiness never blocks
Begin. Pause, settings, hidden documents and selection share one audio lifecycle.

## Verification receipts

- TypeScript, 262 unit/gameplay tests and the production build pass in both
  the public and isolated Sites checkouts. Those sources produce an
  identical 48-file distribution: SHA-256
  `c632624bc181973864ed5abeaebab73f252edb5c630bc2aaded61f2fc4b9bd9c`.
- Both baseline source repositories also produced identical 32-file v7
  distributions. The old v7 artifact helper has a Windows path-separator false
  failure for its physics-binary assertion; the integrated helper checks the
  actual basename and retains the binary requirement.
- Production-entry browser checks cover cold silent launch, keyboard title
  sound, settings/back, both guardian choices, save-preserving cancelled New
  Walk, quiet intro, Continue, music/master controls, hidden-document pause,
  blocked optional media, Save-Data, reduced motion, touch and classic buttons.
- Real rendered travel covers all 11 named locations with both guardians:
  Rain meadow, The windfall, Orchard ditch, The nursery, Orchard farmhouse,
  Old culvert, Fern wood, Reed bend, Ash clearing, Alder shallows and Old redwood
  hollow. These are explicitly staged valid ground checkpoints followed by real
  local travel, not a claim of one uninterrupted playthrough. All 22 cases
  performed local travel, kept one score voice across pause/resume and emitted
  no false milestone. Whole-map Soundscape/director tests cover all four contexts.
- Actual keyboard pulls clear the creek with each guardian. A real touch drag
  on the projected alder end also clears it with Redwood. Each emits one soft
  catch and one four-note flowing-water accent. A cancelled middle pull grants
  no objective or reward; saved-clear Continue grants no replayed reward.
- Six real bank-to-water-to-bank checks cover both guardians in Orchard ditch,
  Reed bend and Alder shallows. Saved travel points re-evaluated against the
  unchanged contact surface verify dry/wet/dry contact heights. Each keeps one
  score voice and emits no repeated restoration accent.
- Both movie variants fully decode: 648 frames, 24 fps, 27 seconds, H.264 Main,
  zero audio streams. Loop-edge mean pixel changes are within the clips' normal
  adjacent-frame range. Native Chrome playback wraps with zero desktop drops
  and one portrait drop out of 653 presented/decoded frames in this run.
- Earlier unchanged music receipts include all codec decodes, 2,700 ordered
  pair/bar-phase transitions, sample-accurate periods and native audio lifecycle
  tests. No new claim of human listening or physical speaker approval is made.

## Size and startup observations

The unchanged core budget is 8 MiB. This candidate uses 8,325,517 core bytes,
leaving 63,091 bytes; optional reviewed media uses 17,394,205 bytes under its
20 MiB project budget. The complete static distribution is 25,964,834 bytes.
The official Sites packager is used for archive preflight and final publication;
the project budget is not represented as a separate documented platform limit.

The desktop movie is 3,017,160 bytes and portrait movie 1,709,173 bytes. Posters
are 137,292 and 42,636 bytes. Only the selected movie is requested, 1.2 seconds
after Begin is ready; WebGL title rendering then stays idle. Reduced motion,
Save-Data, slow connection, low capacity and failed media use a static poster.
No cue is fetched before a sound/Begin gesture. PCM retention remains at most
two cues, with 24 kHz decoding for mobile layouts.

The final combined build's sequential fresh-context run on an RTX 5080, Windows Chrome,
1280x720, localhost and a warming driver produced the following observations.
These are not a statistical speed comparison or a physical mobile-network test.

| Mode | v7 ready | Candidate ready | Candidate picker ready | v7 / candidate idle title draws in 1 s |
| --- | ---: | ---: | ---: | ---: |
| Motion | 1148 ms | 598 ms | 106 ms | 17,580 / 0 |
| Reduced motion | 593 ms | 604 ms | 89 ms | 17,192 / 0 |
| Optional media blocked | 608 ms | 612 ms | 89 ms | 17,498 / 0 |

All six cases created zero AudioContexts before interaction. Completed title
resource bytes were 7.73 MB for v7, 10.91 MB with candidate film, 7.90 MB with
candidate poster and 7.76 MB with optional media blocked. First-play frame p95
was 4.3 ms in all six short samples; observed candidate maxima were 4.9–16.6 ms,
versus 4.3–8.3 ms for v7. Those short post-skip samples do not bound all gameplay
stalls. Physical phones, phone speakers and Safari/WebKit remain untested.

## Release and rollback gates

The separately owned `gameplay/guardian-locomotion` patch is merged and tested.
Its measured jump height is about 1.80 world units; these numbers are not a
claim about physical metres. Preserve these reconciliations: mobile gesture OR-input
composition, distinct jump edges, coalesced touch finish samples, mouse selected
grips, wheel ownership/reeling, cancellation, Foley/music separation, voice
ducking, quiet opening and save-aware feedback guards. Do not merge the held
renderer upgrade.

Before main or live changes, coordinate an exclusive release handoff, verify
remote main and existing Site state again, rebuild both source distributions,
and repeat affected gameplay/input/media gates. Keep the Site identity and its
existing audience and bindings. Use the official source helper with credentials
through hidden stdin, save the exact archive-backed source commit, then deploy
and wait for terminal success. A localhost or Library review is not a deployment.

Rollback is the existing public v7 source plus existing saved Site version 7:
`appgprj_6b1dc468e4708191bcbc9a87f8785ece~appgver_4ef8e411f7fc8191ad1203bd575224b9`.
Its source is `d3848367590ea70a1ccf63c9395ff0286788ba1c`. No database, save schema,
audience or external connection change is part of this release.

Actual-v7 rollback tests use a fresh isolated browser context, byte-exact built
distributions at the same origin, and a synthetic Redwood save with cleared
creek and held seed. No real player saves are touched. Candidate → v7 title
without Continue → candidate preserves guardian identity and tested progress.
Candidate → v7 Continue with at least two normal autosaves → candidate preserves
the tested creek/held-seed progress but loses guardian identity: v7's writer
omits `hero` from both save slots. Rolling forward defaults to Cedar. Reselect
Redwood in current settings on landing; that does not reset the walk. Emergency
rollback is therefore not represented as lossless for guardian identity, and
this held-seed fixture is not a claim to have tested every possible save state.
