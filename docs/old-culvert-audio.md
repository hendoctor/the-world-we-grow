# Old Culvert soundtrack and menu candidate

This isolated candidate starts from public v7 commit
`7bf321eaac31743f87a4d5849c8ce2e1d112b649`. It changes audio playback and the
HTML title background. It does not change simulation, chapter commands, saves,
renderer implementation, character geometry, gestures, deployment or CDN settings.

## Playback and controls

- Cold load is silent. No AudioContext or music request exists before a sound
  gesture or Begin/Continue. The title sound button works by touch and keyboard.
  Begin preserves the saved master mute and does not await music or film readiness.
- Master sound level/mute, music enable, independent music level, and a title
  background pause control persist in the existing preferences record. The game
  save format and keys are unchanged.
- New Game releases the menu cue. The first three seconds have one close
  procedural drip and no music; the existing nature bed then enters quietly.
  The intimate forest score starts when actual gameplay begins.
- Continue selects music from the saved chapter phase. It initializes all reward
  guards from that save and never replays a completion stinger just for loading.
- Music and existing nature share one AudioContext and master output. Pause,
  page visibility and the RootedAI modal stop media; resume preserves musical
  phase. Repeated Play/unlock calls are coalesced. A failed optional file leaves
  gameplay and existing environmental audio available.

## Cues and transport

| Context | File stem |
| --- | --- |
| Exploration | `01-creek-remembers-forest-walk` |
| Discovery | `02-under-alder-and-rain` |
| Sustained obstacle / open chapter phase | `03-threads-beneath-the-stones` |
| Cleared water / carried or planted seed | `04-the-valley-drinks-again` |
| Dedicated title | `05-the-forest-opens` |

All are original 72-second, D-major/B-minor cues: 90 quarter notes/minute, 6/8,
36 two-second bars. `public/old-culvert/audio/` contains Opus and AAC alternatives.
Files contain 250 ms of periodic guard at each end. Decode, then extract
`[0.25,72.25)` before looping; do not loop the 72.5-second container directly.
At 48 kHz the extracted period is exactly 3,456,000 stereo frames, each bar is
96,000 frames and a transition is 384,000 frames (8 seconds).

The player schedules equal-power transitions on the audio clock at the next
bar, preserving the phase of the common harmonic progression. It retains at
most two decoded loop buffers. Mobile decodes to 24 kHz (13.824 MB/cue; two
buffers 27.648 MB, plus temporary decode input). Desktop two-buffer PCM is
55.296 MB. No five-cue preload is performed. Old voices disconnect after fades.

The read-only director requires 1.25 seconds of actual branch/obstacle engagement,
uses a six-second exit hold, a minimum 18-second cue hold, stable new-location
discovery, and a progression window. Saved phase supplies the base progression.
There is no sprint or movement-speed input to the director. Waterline changes
only alter existing spatial ambience and gently colour/trim the music with a
three-second hysteresis; they never restart or swap the score by themselves.

## Contextual feedback and mix

The soft woody catch plays once per real catch event tick. Objective accents
require a true newly completed brace/peel/take/sow or new completed rootway bit.
The four-note water accent requires both real creek tasks to be complete. It
briefly emphasizes the existing spatial creek bed; there is no second continuous
water source. A batch emits at most one completion accent. Failed/cancelled
actions do not grant progress; reload initializes guards from existing progress.
These replace overlapping legacy catch/reward tones; landing and surface audio
remain intact. `Soundscape.duckMusicForVoice(seconds)` is the single hook for
the separate voice lane; it does not create or double voices.

Masters are around -20 LUFS, with at least 6 dB true-peak headroom and natural
dynamics. Short diffuse early reflections, modest width and a clear centre are
encoded in the original acoustic-style emulation. No creek/bird/footstep bed is
in the recordings. Music gain eases slightly near stronger water and ducks under
objective accents. The existing environment path remains present. Digital mix
auditions support review; no physical speaker/headphone approval is asserted.
An 18-second sample-aligned digital check at the actually cleared creek measured
music -24.57 LUFS and environment/foley -27.14 LUFS, with nearly equal -12 dB
peaks. This supports a balanced review starting point; it does not substitute
for James's listening judgment or physical speaker/headphone testing.

## Title film and release gates

`menu.mp4` is 1280x720/24 fps, `menu-mobile.mp4` is 480x856/24 fps, both 27 seconds
and silent. Only the matching variant is requested, 1.2 seconds after the engine
and Begin become ready. WebGL title draws then stop. Posters are used for
reduced motion, paused background, Save-Data, 2G/3G, low capacity devices and
media failure. Video never receives pointer events and unloads behind gameplay,
settings, the website modal or a hidden document. Titles/actions are live HTML.

The final menu cut uses authentic **initial-state geography** with small distant
glimpses of the finished Cedar and Redwood models from character source
`54c08891f3d64aeba172d7180beb38a658aa48d8`. It has no restoration payoff,
alternate geography, fake UI, copied reference media or character stand-ins.
The capture uses the integrated game on the verified v7 renderer; the separate
graphics upgrade remains held. Publish through the coordinated release process
after merged input, save, media and rendered gameplay checks pass.

The reviewed optional manifest contains exact hashes/sizes; the artifact check
keeps the existing 8 MiB core budget and separately caps optional media at 20 MiB.
It also fixes the pre-existing Windows physics-binary path assertion without
weakening the binary requirement. Dependency versions are unchanged.

QA: unit/gameplay suite, production build, full media decodes, 2,700 ordered-pair
bar-phase/codec transitions, native Chrome 24/44.1/48 kHz decode/loop tests,
keyboard/touch layout, mute/pause/retry, media-blocked and reduced-motion cases.
Physical iOS/Android speakers and Safari/WebKit remain untested. The final merged
game is tested in Windows Chrome with actual graphics and emulated touch layouts;
see the release handoff for current receipts. Localhost performance numbers are
review measurements, not a mobile-network or hardware performance guarantee.

## Local baseline / candidate measurements

One fresh browser context per configuration, Windows Chrome on Henn Tower with
a warm graphics driver, localhost, 1280x720. These are observations, not a
statistical benchmark or a physical mobile/network result.

| Configuration | v7 Begin ready | Candidate Begin ready | v7 / candidate title draws in a 1 s idle window |
| --- | ---: | ---: | ---: |
| Moving title background | 1222 ms | 1262 ms | 17,614 / 0 |
| Reduced motion | 595 ms | 631 ms | 17,320 / 0 |
| Optional media blocked | 596 ms | 613 ms | 17,498 / 0 |

Both had zero AudioContexts before interaction. Candidate requested only its
125 kB desktop poster before Begin readiness; its selected 3.02 MB movie was
deferred until afterwards. The title's first few seconds received 10.87 MB
including that movie, versus 7.73 MB for v7; reduced-motion candidate received
7.86 MB. The mobile movie is 1.73 MB and its poster 39.5 kB. No cue bytes are
requested before a sound gesture/Begin, and only a requested codec/cue is loaded.

In the following Begin/first-play window, measured rAF p95 was 4.3 ms for both
versions on this high-refresh machine; worst intervals were 75.1/79.2 ms with
the moving background and 50.1/54.2 ms in reduced motion. Final merged hardware
and Safari/mobile checks remain necessary. Candidate static core is 8,246,450
bytes (under the unchanged 8 MiB cap); optional media is 17,395,080 bytes. A
single runtime music request is about 0.97-1.07 MB Opus or 1.47-1.49 MB AAC.
