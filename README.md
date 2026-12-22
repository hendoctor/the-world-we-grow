# The World We Grow

[Play The World We Grow in your browser](https://the-world-we-grow.proud-toast-4182.chatgpt.site)

Walk the creek as Cedar, a young tree trying to bring water back to the valley. Follow the sound of the stream, brace your roots to shift a log jam, then watch the current reach the ash clearing. Move quietly and the woodland animals may learn to let you come closer.

This repository contains the browser edition. It runs on WebGL 2 with TypeScript, Three.js, Rapier and Web Audio.

## Run locally

Use Node.js 24 and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. Choose **Begin** for a new walk or **Continue** to pick up a saved one. Progress and settings stay in the current browser on that address. The live game and a local server use separate saves.

## Controls

| Action | Keyboard and mouse |
| --- | --- |
| Walk and look around | W A S D to move, drag open space or use arrow keys to look |
| Move a loose object | Drag it with the left mouse button. Drag up to lift light pieces |
| Sprint | Hold Shift or toggle with C |
| Jump, climb up or lift | Space |
| Brace roots | Hold R |
| Grab or grapple | E or right mouse button |
| Push or pull while holding | W or S |
| Release | Let go of the mouse button, tap E again or press Q |
| Plant a seed | P |
| Switch camera | V |
| Show the trail guide or face the goal | H or F |
| Pause or resume | Escape |

### Touchscreen

Drag the left stick to walk and push past its ring to sprint. Use a second finger to act while you move. Drag open space to look around when your branch is free.

| Gesture | Action |
| --- | --- |
| Double-tap | Jump, pull up on a climb or lift a light load |
| Tap a reachable piece | Catch it and keep your grip |
| Drag while gripping | Move the piece. Lift your finger and drag again to keep moving it |
| Hold still | Brace your roots. Keep holding to pull from a firm stance |
| Swipe up while gripping | Let go gently |
| Flick sideways and lift | Throw a loose, light piece |

For a quick move, drag a piece directly without a first tap and lift your finger to drop it. To climb, tap the climbing mark and steer with the stick. Hold on bare soil near the jam to plant a cone. Tap a task when it appears to gather or plant a seed. The compass toggles the trail guide.

**Pause → Controls** shows the gestures. **Settings → Classic action buttons** brings back Sprint, branch, roots and jump.

At the first windfall, slide the log along the bank or jump over it. At the stone arch, stand on the bank and drag the end of the alder toward you. Cedar braces as you pull. Firm soil and a cone planted nearby give his roots more leverage. Moving the smaller stone changes the water around it. The passage opens once the timber is clear of the channel. You can also cross over the bridge.

Open **Settings** to adjust sound, captions, camera movement, text size and rendering detail.

## Test and build

```sh
npm test
npm run build
npm run preview
```

The tests exercise movement, water, wildlife, saves and traversal. The build type-checks the project, produces a static game in `dist/`, and verifies its assets and license notices. Preview serves those files over HTTP. For a manual check, start a walk, switch cameras, pause, open the RootedAI badge, close it and resume. The optional website requires an internet connection.

## Where to look

- [The chapter](src/game/chapter.json) defines the creek story and its objectives.
- [Game logic](src/game) handles movement, interactions, water and saved progress.
- [The world](src/world) and [wildlife](src/wildlife) define the landscape and its residents.
- [The engine](src/engine) renders the valley and synthesizes its sounds.
- [The interface](src/interface) handles controls, settings and the RootedAI website dialog.
- [Tests](tests) include short gameplay scenarios and regression checks.

## Credits and rights

See [credits and usage rights](CREDITS.md) for attribution and the licenses that apply to individual components. The original game and RootedAI artwork retain their existing rights.
