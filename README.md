# The World We Grow

[Play the released game in your browser](https://the-world-we-grow.rootedai.tech)

The character selection and controls described below are available in this branch.

Follow the creek as Cedar or Redwood. Bring water back to the valley, coax a fallen alder out from under a bridge and carry a winged seed to the grove. Move quietly and the woodland animals may learn to let you come closer.

This repository contains the browser edition. It runs on WebGL 2 with TypeScript, Three.js, Rapier and Web Audio.

## Run locally

Use Node.js 24 and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open the local address printed by Vite and choose **New walk**. In **Choose your guardian**, click, tap, swipe or use the arrow keys to select Cedar or Redwood. Choose **Begin** to enter the opening. **Back** and Escape leave your saved walk intact.

With a checkpoint, **Continue** goes straight to the saved walk with its guardian. Starting over from the title or pause menu asks for confirmation after **Begin**. **Keep this walk** returns without replacing progress.

Cedar has a short springy stride. Redwood takes longer steps and folds lower under the arch. Both turn immediately, ease into a sprint and clear the same gaps. Redwood takes longer to accelerate and holds each step longer. You can switch in **Pause → Settings → Character** while standing on solid ground. The checkpoint stores your guardian. Walks saved before character selection open as Cedar. Saves stay in the current browser on that address.

For the same walk, keep one playing tab open at a time. If another tab changes the saved walk, this tab can still explore. Pause shows when progress here is temporary. Reload to reopen the saved walk. **Start again** asks for confirmation if the checkpoint changes while the prompt is open.

## Controls

| Action | Keyboard and mouse |
| --- | --- |
| Walk | W A S D |
| Look around | Drag open space or use the arrow keys. A fast drag glides briefly on release. Press again to stop it |
| Move a loose object | Drag with the left mouse button. Drag up to lift light pieces. Click once to keep a grip |
| Reel in or extend | Scroll up or down while holding a movable object. Otherwise the wheel zooms the camera |
| Throw a light load | Flick sideways or press T |
| Sprint | Hold Shift or toggle with C |
| Jump | Press Space, then press again in the air for a front flip |
| Pull up or lift while gripping | Space |
| Brace roots | Hold R |
| Grab or grapple | E or right mouse button |
| Push or pull while holding | W or S |
| Release | End a drag, click again, tap E again or press Q |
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

Double-tap again in the air for the forward flip. Classic action buttons remain available, including a separate jump press for each leap and flip.

A jump needs a fresh press. Holding a button never spends a second jump. Climbing and lifting keep their usual controls, and planted roots hold you in place. The creek bed supports a jump. The low vault under the bridge leaves too little room for a flip.

At the first windfall, slide the log along the bank or jump over it. At the stone arch, stand on the bank and drag the end of the alder toward you. Your roots brace as you pull. Firm soil and a cone planted nearby with P give you more leverage. Moving the smaller stone changes the water around it. The passage opens once the timber is clear of the channel. You can also cross over the bridge.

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
- [Character proportions](src/game/body.ts) and [articulated figures](src/actors/figure.ts) connect foot contact, hand position and locomotion to the simulation.
- [The engine](src/engine) renders the valley. [Sound design](src/engine/palette.ts) defines the takes, and [event routing](src/engine/foley.ts) chooses them at contact.
- [The interface](src/interface) handles controls, settings and the RootedAI website dialog.
- [Tests](tests) include short gameplay scenarios and regression checks.

## Using the characters in a scene

For a distant figure, create `new Figure(hero, false, materials.bark)` from [figure.ts](src/actors/figure.ts). Use `'cedar'` or `'redwood'`. The third argument shares the landscape lighting. Omit it for a self-lit portrait. Add `figure.group` to a parent group and move that parent to frame the shot. The pose controls the inner group.

For a neutral starting pose, use a fresh `new Adventure(basin, undefined, hero)` and call `figure.pose(seconds, dt, steady, game, (x, z) => game.contacts.ground(x, z))`. No save or gameplay tick is needed. Calling `pose` without a game gives the character selector pose instead. Remove the group, call `figure.dispose()` and dispose the temporary world's `game.contacts.bodies` after use.

The game drains feedback once in [main.ts](src/main.ts). [Soundscape](src/engine/sound.ts) owns branch contact, voices, terrain, wet landings and brush. Music can observe the same story transitions through a separate gain node. Replace any corresponding legacy reward tones when adding musical cues and keep a single source for each physical impact.

## Credits and rights

See [credits and usage rights](CREDITS.md) for attribution and the licenses that apply to individual components. The original game and RootedAI artwork retain their existing rights.
