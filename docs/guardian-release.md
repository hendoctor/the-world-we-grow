# Guardians and saved walks

The established renderer runs both guardians, the moving title, the five score cues and both touch layouts. This maintenance build keeps the same chapter and two save slots. It protects a newer walk when an older tab pauses, closes or tries to replace it.

## Checking the build

The base is the [v8 game](release-guardians-old-culvert.md) at `7ea880303946aa69e64384c5a7bbf19e5a92d028`. The earlier performance measurements there cover different bytes. Run `npm ci`, `npm test`, `npm run build` and `npm run preview` with Node 24. The expected SHA-256 for the 48 game files is `2fad9e7dcca98e2986ae39cfe0c13b7f5ffd4463b8282941e775dfce2c172886`. The build hashes the sorted file names, byte counts and contents.

The core uses 8,329,736 bytes of the 8 MiB budget. The original 245,112-byte badge and 17,394,205 bytes of on-demand media and provenance bring the total to 25,969,053 bytes. Both the public source and Sites project run the same 311 automated checks and build the same game. The asset checks stay enabled.

## Checking saved walks

Use an empty browser profile on one address. Each address has its own local saves.

- Pause a Cedar walk. In a second tab use Continue, switch to Redwood while on the ground, resume and pause. Return to the first tab. The save warning and **Resume without saving** should be visible together. Resuming, pausing or closing this tab must leave the Redwood walk intact. Confirm with Continue on a fresh page.
- Open the guardian picker before a different tab starts a walk. Begin must now ask before replacing that walk. **Keep this walk** returns safely. If a save changes while a prompt is open, the next **Start again** must renew the warning and focus Keep. Only a new confirmation may replace the changed walk.
- If storage is unavailable, the game remains playable and Pause explains the limitation. The usual **Resume** label returns when a successful save is possible again. Opening Settings from the title still shows **Back**.

An older game tab without this protection can overwrite a save. The two-slot check also cannot prevent simultaneous writes in separate processes. Close old tabs before playing and keep a single walk active.

## Checking the guardian and input changes


- Start a walk as Cedar and walk against the first alder. Switch to Redwood in Settings, then walk straight ahead. Repeat through Continue. The extra 32 mm of shoulder clearance must stay on the original side of the trunk.
- Repeat beside the first fallen log. A normal jump clears the log. Switching on the bank must leave both feet on the bank. If already standing on the log, keep that support.
- Check the wrist and branch attachment while dragging the culvert alder. After release, follow the reachable water lane and return through the arch. Check the guardian reflection above the waterline.
- Check the speaker in the picker, pause and resume, an interrupted score request, a camera switch and the RootedAI dialog. A lost graphics context must prevent the confirmation controls from replacing a walk. A restored context must accept input again.
- On touch devices, try a double-tap jump, a stationary brace and a drag starting at the alder's highlighted end. The classic buttons remain available in Settings.

## Recovery

Restore the complete previous v8 build with its corresponding source and asset hashes if needed. Verify the guardian, camera and position through Continue in a disposable profile. Version 8 lacks the cross-tab protection, so keep one tab active. Earlier v7 saves can lose guardian identity after two autosaves.
