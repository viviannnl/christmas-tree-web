# PLAN.md — Gesture-Controlled Interactive Christmas Tree

## 0. Execution Instructions

Read this document completely before making changes.

**Objective:** Implement the complete Phase 1 experience autonomously. Do not stop between implementation stages to ask the user for permission or request manual testing.

- Read `CLAUDE.md` for project context.
- Read `.claude/skills/blender-to-web/SKILL.md` for the Blender-to-web workflow.
- This document takes precedence over conflicting instructions in `CLAUDE.md`.
- Inspect the existing project before modifying anything.
- Preserve the existing Christmas tree model, materials, bloom, camera composition, and visual appearance.
- Never modify:
  - `christmas_tree.glb`
  - `christmas_tree.py`
  - `export_glb.py`
- Implement all Phase 1 features, run all available automated tests, fix failures, and provide a final report.
- Do not claim a test passed unless it was actually executed.

The user should only need to review the completed project once.

---

# 1. Product Vision

Create an interactive Christmas tree experience controlled entirely through hand gestures in front of a webcam.

The user stands in front of their computer. Their movements bring the Christmas tree to life.

The experience should feel magical, playful, polished, and responsive — not like a technical computer vision demo.

All camera processing, gesture recognition, and visual effects must run locally in the browser.

No camera footage or hand landmark data should be uploaded to an external server.

## 1.1 Phase 1 Features

| ID | Gesture | Interaction |
|---|---|---|
| F1 | Closed fist → Open palm within 1 second | Toggle Christmas tree lights |
| F2 | Open palm quickly moves downward | Toggle snowfall |
| F3 | Pointing finger draws a circle | Grow a spiral garland around the tree |
| F5 | Both hands form a heart | Release floating pink/red hearts |

**F4 (Air-drawn Star Ornament) is intentionally deferred to Phase 2.**

Do not implement a simplified or placeholder version of F4 in Phase 1.

The original interaction must be preserved as the Phase 2 target. See Section 12.

## 1.2 Experience Principles

1. The Christmas tree should remain the visual centerpiece.
2. Gestures should feel intuitive and forgiving.
3. Animations should feel organic, not mechanical.
4. Effects should be visually distinct.
5. The interface should not look like a developer dashboard.
6. Camera failure must never prevent the tree from rendering.
7. All interactions must also be testable without a physical camera.

---

# 2. Technical Constraints

## 2.1 Technology Stack

- Three.js `0.170.0`
- Native JavaScript ES Modules
- HTML and CSS
- MediaPipe `@mediapipe/tasks-vision`
- MediaPipe GestureRecognizer
- Web Audio API
- Node.js built-in test runner
- Playwright + Chromium for E2E testing

No Vite, Webpack, React, Next.js, or other application bundler/framework.

The application must run with:

```bash
python3 -m http.server 8000
```

## 2.2 Dependency Versioning

Use an import map in `index.html`.

Three.js:

```json
{
  "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"
  }
}
```

MediaPipe:

- Use `@mediapipe/tasks-vision@1.2.3`.
- Pin the exact version. Never use `@latest`.
- Use the matching versioned jsDelivr URLs for the JavaScript bundle and WASM files.
- Use the official Gesture Recognizer model asset.
- Document the model asset version and URL.
- Never mix incompatible WASM and JavaScript package versions.

Expected imports:

```js
import {
  FilesetResolver,
  GestureRecognizer
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs";
```

WASM:

```text
https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm
```

Use the official Gesture Recognizer model:

```text
https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task
```

Configure:

```js
{
  runningMode: "VIDEO",
  numHands: 2,
  delegate: "GPU"
}
```

If GPU initialization fails, report the error and optionally retry using CPU. Do not leave the application in a broken state.

Note: GPU fallback is a resilience mechanism, not a replacement for attempting the required GPU configuration first.

## 2.3 Runtime Dependencies

The website must only depend on:

- Three.js
- MediaPipe Tasks Vision

Playwright and other testing packages may be installed as development dependencies.

No external backend, API server, database, or cloud processing.

---

# 3. Architecture and File Structure

Use the following structure:

```text
/
├── index.html
├── package.json
├── package-lock.json
├── README.md
├── CLAUDE.md
├── PLAN.md
│
├── js/
│   ├── main.js
│   ├── config.js
│   ├── events.js
│   ├── state.js
│   ├── lifecycle.js
│   ├── scene.js
│   ├── camera.js
│   ├── cameraPanel.js
│   ├── sound.js
│   ├── hints.js
│   ├── debug.js
│   │
│   ├── gestures/
│   │   ├── index.js
│   │   ├── lightSwitch.js
│   │   ├── snow.js
│   │   ├── circle.js
│   │   └── heart.js
│   │
│   └── effects/
│       ├── lights.js
│       ├── snowfall.js
│       ├── garland.js
│       └── hearts.js
│
├── tests/
│   ├── unit/
│   │   ├── synth.js
│   │   ├── lightSwitch.test.js
│   │   ├── snow.test.js
│   │   ├── circle.test.js
│   │   ├── heart.test.js
│   │   ├── events.test.js
│   │   ├── state.test.js
│   │   └── accuracy.test.js
│   │
│   ├── fixtures/
│   │   └── README.md
│   │
│   └── e2e/
│       ├── app.spec.js
│       ├── gestures.spec.js
│       ├── camera.spec.js
│       ├── screenshots/
│       └── helpers/
│
└── existing assets/
    ├── christmas_tree.glb
    └── other existing assets
```

## 3.1 Architecture Rules

### Gesture modules

Gesture modules must be pure, deterministic logic.

They must NOT:
- Access the DOM.
- Access Three.js.
- Access the webcam.
- Play audio.
- Modify application state directly.

Input:

```js
{
  t: 123456,
  hands: [
    {
      landmarks: [], // 21 normalized landmarks
      handedness: "Left",
      gesture: "Open_Palm",
      score: 0.98
    }
  ]
}
```

Output:

```js
[
  {
    type: "lights:toggle",
    timestamp: 123456,
    confidence: 0.98
  }
]
```

Each gesture module should expose a predictable interface:

```js
createDetector(config)
processFrame(frame)
reset()
```

The detector should retain only the minimum internal state necessary to recognize temporal gestures.

### Effects modules

Effects modules must:
- Listen to events through the event bus.
- Update Three.js objects.
- Manage their own animation state.
- Clean up temporary objects.
- Never access MediaPipe directly.

### State management

`state.js` owns the authoritative application state.

Initial state:

```js
{
  lightsOn: false,
  snowing: false,
  garlandLoops: 0,
  garlandColor: "warm",
  starCount: 0,
  heartCount: 0,
  fps: 0,
  events: []
}
```

`starCount` remains reserved for Phase 2 and must be zero in Phase 1.

Expose a read-only snapshot through `window.__app`.

Suggested testing interface:

```js
window.__app = Object.freeze({
  getState,
  getEvents,
  getPerformance,
  getCameraStatus
});
```

Getters must return copies or immutable snapshots, not mutable internal references.

### Lifecycle management

`lifecycle.js` must provide:

```js
start()
reset()
dispose()
```

Important distinction:

- `start()`: initialize the application.
- `reset()`: restore the visual experience to its original state while keeping the application running.
- `dispose()`: stop rendering, stop camera streams, dispose MediaPipe, remove event listeners, and release GPU resources.

Pressing R must call `reset()`, not `dispose()`.

---

# 4. Event System

Implement a small event bus with:

```js
on(eventName, callback)
off(eventName, callback)
emit(eventName, payload)
clear()
```

Phase 1 events:

```text
lights:toggle
snow:toggle
circle:loop
heart
```

Reserved Phase 2 events:

```text
star:drawn
star:failed
```

Every event should carry metadata:

```js
{
  type: "circle:loop",
  timestamp: 123456789,
  source: "gesture",
  confidence: 0.95
}
```

`source` must distinguish:

- `gesture`
- `keyboard`
- `replay`

Requirements:

- No duplicate listeners.
- No memory leaks after reset.
- Event history stores the most recent 10 events.
- Event history is available in debug mode.
- Events must be independently testable.

---

# 5. Configuration

All gesture thresholds must be centralized in:

```text
js/config.js
```

Include Chinese comments explaining every threshold.

At minimum:

```js
export const CONFIG = {
  camera: {
    width: 640,
    height: 480,
    targetRecognitionFPS: 30,
    minRecognitionFPS: 20
  },

  gestures: {
    fistToOpenWindowMs: 1000,
    eventCooldownMs: 1000,

    snow: {
      maxSwipeDurationMs: 400,
      minDownwardDistance: 0.25
    },

    circle: {
      minRadius: 0.06,
      minLoopAngle: Math.PI * 2,
      maxGapMs: 150,
      minCoverage: 0.75
    },

    heart: {
      holdDurationMs: 300
    }
  },

  effects: {
    maxSnowParticles: 3000,
    maxHearts: 40,
    maxStars: 30,
    maxGarlandLoops: 6
  }
};
```

These are starting values, not unquestionable constants.

Tune them against the synthetic test suite and document any changes.

Use normalized coordinates for gesture thresholds wherever possible.

---

# 6. Camera and MediaPipe

## 6.1 Camera Initialization

Request webcam access using:

```js
navigator.mediaDevices.getUserMedia({
  video: {
    width: { ideal: 640 },
    height: { ideal: 480 },
    facingMode: "user"
  },
  audio: false
});
```

Requirements:

- Request permission gracefully.
- Start MediaPipe only after a usable video stream exists.
- Handle permission denial.
- Handle missing devices.
- Handle disconnected cameras.
- Handle MediaPipe initialization failures.
- Never crash the Three.js scene because of camera errors.

The tree must work without a camera.

## 6.2 Video Frame Processing

Use `requestAnimationFrame`.

Only run gesture recognition when:

```js
video.currentTime !== lastVideoTime
```

Do not repeatedly process the same video frame.

Use the actual video timestamp for temporal calculations.

Target:
- At least 20 recognition calls per second.
- Rendering should remain independent of recognition frequency.

## 6.3 Coordinate Convention

MediaPipe landmark coordinates are not mirrored.

All gesture calculations must use:

```js
mirroredX = 1 - landmark.x;
```

The convention must be consistent throughout the application.

Moving right in the gesture coordinate system should correspond to the user's own right.

Do not accidentally mirror coordinates twice.

---

# 7. Camera Panel

Display the original webcam footage in the bottom-right corner.

Requirements:

- Approximately 280px wide.
- Preserve the original video aspect ratio.
- Rounded corners.
- Semi-transparent border.
- Fixed positioning.
- Do not obstruct the tree.
- Mirror the video horizontally.
- Do not draw landmarks, labels, or other graphics over the normal camera footage.

Press C to toggle visibility.

If the camera is unavailable, show a friendly message:

"Camera unavailable — you can still enjoy the Christmas tree using keyboard controls."

Do not display raw browser errors to the user.

### Debug exception

When `?debug` is enabled, a separate transparent debug canvas may overlay the video to display hand landmarks and skeletons.

The normal camera display must remain unmodified.

---

# 8. Gesture Recognition — Phase 1

## F1. Light Switch

Gesture:

Closed_Fist → Open_Palm within 1 second.

Behavior:

1. Detect Closed_Fist.
2. Store the initial timestamp.
3. Detect Open_Palm.
4. Calculate the time difference.
5. If within 1000ms, emit `lights:toggle`.
6. If the interval expires, discard the sequence.
7. Prevent duplicate triggering.

Both gestures must have adequate confidence.

A missing hand or incomplete detection must reset the sequence safely.

## F2. Snowfall

Gesture:

Open_Palm followed by a fast downward swipe.

Use wrist landmark 0.

Requirements:

- Measure wrist displacement.
- Normalize displacement by video height.
- Require downward movement exceeding 25% of frame height.
- Require completion within 400ms.
- Ignore slow movement.
- Ignore upward movement.
- Ignore horizontal movement.

Emit:

```text
snow:toggle
```

A downward swipe starts snowfall.

A subsequent valid downward swipe stops snowfall.

Do not emit multiple events from one swipe.

## F3. Circle / Garland

Gesture:

Pointing_Up while moving the index fingertip in a complete circle.

Track landmark 8.

The algorithm must:

1. Maintain a rolling history of fingertip coordinates.
2. Estimate the center of the circular trajectory.
3. Estimate the radius.
4. Reject movements below the minimum radius.
5. Reject highly unstable or discontinuous trajectories.
6. Calculate angular displacement using `atan2`.
7. Unwrap angle changes across the ±π boundary.
8. Accumulate rotation in a consistent direction.
9. Require sufficient angular coverage.
10. Emit one `circle:loop` per complete revolution.

Support clockwise and counterclockwise circles.

A half-circle must not trigger an event.

A small stationary hand tremor must not trigger an event.

A circle should not be recognized simply because the fingertip jumps between positions.

### Continuous rotation

The user must be able to draw three consecutive circles.

Do not clear all trajectory information after the first revolution.

Rebase the accumulated angle after a completed loop while preserving continuity for the next loop.

Each completed revolution emits exactly one event.

### Garland completion

The first six loops grow six sections of garland.

After six loops:
- Additional circles toggle between warm white and rainbow colors.
- Do not create additional physical loops.
- Keep the existing garland geometry.

---

## F5. Heart Gesture

Gesture:

Both hands form a heart shape.

Require:

- Exactly two sufficiently detected hands.
- Valid landmarks for both hands.
- Thumb tips and index fingertips positioned close to their corresponding opposite-hand landmarks.
- Geometric relationships consistent with a heart shape.
- The configuration remains valid for at least 300ms.

Use landmark geometry rather than relying exclusively on MediaPipe handedness labels.

Reject:
- One hand only.
- Hands simply placed next to each other.
- Two hands moving close without forming the intended heart shape.

Emit:

```text
heart
```

Prevent repeated heart events while the same continuous gesture is held.

A new event requires the gesture to be released and formed again.

---

# 9. Visual Effects

Preserve the existing tree appearance.

Use the existing Bloom pipeline.

All emissive effects should have `emissiveIntensity > 1` where appropriate.

Do not introduce hundreds of independent light sources.

## 9.1 F1 — Christmas Lights

Use `InstancedMesh`.

Requirements:

- Small decorative bulbs distributed over the tree.
- Warm golden/yellow appearance.
- Emissive materials.
- Bloom glow.
- Initial state: OFF.

When toggled ON:
- Bulbs illuminate from the bottom upward.
- Total animation duration approximately 0.8 seconds.
- Use staggered activation.

When toggled OFF:
- Bulbs turn off with a short, polished transition.

Play one subtle pop/click sound when switching.

Do not create a separate PointLight for every bulb.

## 9.2 F2 — Snowfall

Use `THREE.Points`.

Requirements:

- Maximum 3000 particles.
- White circular particles.
- Soft glow.
- Transparent appearance.
- Random particle sizes.
- Random falling speeds.
- Slight horizontal oscillation.
- Natural variation in particle trajectories.

Use a circular CanvasTexture or equivalent soft circular texture.

Avoid square particles.

### Snow accumulation

Snow should gradually accumulate on the ground.

Use a single ground mesh or shader-driven effect.

Requirements:
- Gradually increase snow thickness while snowfall is active.
- Gradually increase opacity.
- Define a maximum thickness.
- Do not create one mesh per snowflake.
- Keep accumulated snow after snowfall stops.
- Reset accumulation when pressing R.

No sound effect for snowfall.

## 9.3 F3 — Garland

Create a spiral garland wrapping around the Christmas tree.

The path must follow the outside of the tree's conical shape.

Use:

- `CatmullRomCurve3`
- `TubeGeometry`
- `drawRange`
- `InstancedMesh` for bulbs

The garland radius must remain slightly larger than the tree's actual surface.

Never allow the garland to intersect or disappear inside the branches.

### Growth animation

- Start from the top.
- Grow downward.
- Each completed circle extends one additional section.
- Approximately six sections to reach the bottom.
- Each growth animation lasts approximately one second.

Precompute geometry where practical.

Prefer changing draw ranges over repeatedly creating and destroying geometry.

### Color modes

Mode 1: Warm white / golden.

Mode 2: Rainbow / multicolor.

After six completed loops, additional circle events alternate between these two modes.

Play a small bell sound for each completed loop.

---

## 9.4 F5 — Floating Hearts

Use `InstancedMesh` or another batched rendering approach.

Maximum simultaneous hearts: 40.

Appearance:
- Small three-dimensional heart shapes.
- Pink and red variations.
- Emissive materials.
- Bloom glow.

Behavior:
- Spawn around the Christmas tree.
- Float upward.
- Slight random horizontal movement.
- Subtle rotation.
- Fade out after approximately 2–3 seconds.

Play one soft sound when a heart gesture is triggered.

Do not spawn a new heart every rendering frame.

---

# 10. Audio

Use the Web Audio API.

No audio files.

Create small synthesized sounds:

| Event | Sound |
|---|---|
| Lights toggle | Short pop/click |
| Garland growth | Small bell/chime |
| Heart gesture | Soft magical tone |

Requirements:

- Keep sounds short and subtle.
- Avoid harsh or excessively loud frequencies.
- Respect browser audio autoplay restrictions.
- Resume AudioContext following an appropriate user interaction.
- Audio failure must not interrupt visual effects.

---

# 11. User Interface and Gesture Hints

The tree remains the centerpiece.

At startup, display a sequence of small gesture hint cards.

Examples:

```text
✊ → 🖐
Turn the lights on

🖐 ↓
Make it snow

☝️ ↻
Wrap the tree with lights

🫶
Send some love
```

Requirements:

- Display hints near the top of the screen.
- Each hint appears for approximately 3 seconds.
- Fade between hints.
- Avoid covering the tree.
- Do not permanently occupy the screen with large instructional cards.

When an event triggers, briefly display its name.

Examples:

- Lights On!
- Let It Snow!
- Garland!
- Sending Love!

Use short, elegant animations.

---

# 12. Phase 2 — Air-Drawing Star Ornament

**Do not implement this feature in Phase 1.**

This section defines the exact intended future interaction. Do not replace it with a generic star-recognition implementation.

## 12.1 Intended User Experience

The user pinches their thumb and index finger together, using the gesture as an invisible pen.

While pinching:

- Track the index fingertip.
- Display a bright neon-yellow line following the fingertip.
- The line should appear in real time on the screen.
- Preserve the complete drawn trajectory.

When the user releases the pinch:

1. Finish the drawing.
2. Preserve the exact shape the user drew.
3. Convert the drawing into a renderable object.
4. Scale it down.
5. Animate it flying toward an available position on the Christmas tree.
6. Attach it to the tree.
7. Keep the ornament glowing.

The user should feel that they physically drew an ornament and magically placed it on the tree.

## 12.2 Visual Requirements

Drawing appearance:

- Bright fluorescent yellow.
- Soft neon glow.
- Smooth continuous stroke.
- Rounded line caps.
- No visible cursor or brush icon.

The drawing should remain visible while the user is drawing.

After release, it should transform into a smaller ornament while retaining the user's original shape.

Do not automatically replace the drawing with a standardized five-point star.

The user's actual drawing is the ornament.

## 12.3 Technical Direction

Potential implementation:

- MediaPipe fingertip tracking.
- Pinch-distance detection.
- Screen-space drawing using a transparent Canvas overlay.
- Smoothed trajectory points.
- Conversion to a Three.js BufferGeometry or texture-backed plane.
- Scale and curved flight animation.
- Attach the resulting object to the tree's coordinate system.

The challenge is preserving a 2D drawing while presenting it convincingly in the 3D scene.

Explore the simplest high-quality implementation first.

## 12.4 Future Recognition

Optional future enhancement:

- Detect whether the drawing resembles a star.
- Use `$1 Unistroke Recognizer` or a custom shape classifier.
- Recognized stars receive a special animation.
- Other drawings may become magical ornaments too.

Shape recognition must not be required for the initial air-drawing experience.

## 12.5 Limits

- Maximum 30 ornaments.
- When full, replace the oldest ornament.
- Reset clears all additional ornaments.
- Drawing should not interfere with F1–F5 gestures.

Keep Phase 2 modular so it can be added without restructuring the entire application.

---

# 13. Debug Mode

Only enable debugging when the URL contains:

```text
?debug
```

## 13.1 Debug Overlay

Display:

- Hand skeletons.
- Landmark positions.
- Current MediaPipe gesture.
- Gesture confidence.
- Recent 10 events.
- Recognition FPS.
- Rendering FPS.
- Camera status.

The overlay should be separate from the original camera video.

## 13.2 Keyboard Shortcuts

| Key | Action |
|---|---|
| L | Toggle lights |
| S | Toggle snowfall |
| O | Complete one garland loop |
| H | Trigger heart effect |
| R | Reset scene |
| C | Toggle camera panel |
| Shift + R | Start/stop recording |

Do not use T in Phase 1. Reserve it for Phase 2 star ornaments.

Keyboard shortcuts must work even without camera permission.

Keyboard-triggered events must pass through the same event bus as gesture-triggered events.

## 13.3 Recording

Shift + R starts or stops recording hand data.

Save:

```json
{
  "version": 1,
  "metadata": {
    "recordedAt": "ISO_TIMESTAMP",
    "frameRate": 30
  },
  "frames": [
    {
      "t": 0,
      "hands": []
    }
  ]
}
```

Download as JSON.

Preserve:
- Original timestamps.
- Landmark coordinates.
- Handedness.
- Gesture category.
- Confidence.

Document how to record and name fixtures.

## 13.4 Replay

Support:

```text
?replay=filename.json
```

Requirements:

- Replay takes priority over camera initialization.
- Preserve original timestamps.
- Feed frames through the same gesture processing pipeline.
- Support real-time playback.
- Support pause/resume if practical.
- Support playback speeds of 0.5x, 1x, and 2x.
- Handle missing or invalid frames safely.
- Reset gesture detector state before replay.
- Clean up after replay finishes.

Never feed the entire recording instantaneously.

---

# 14. Performance Requirements

Target ordinary laptop hardware.

| Metric | Target |
|---|---|
| Rendering FPS | ≥ 50 |
| Gesture recognition | ≥ 20 FPS |
| Snow particles | ≤ 3000 |
| Hearts | ≤ 40 |
| Phase 2 ornaments | ≤ 30 |
| Garland loops | 6 physical sections |

Use:

- InstancedMesh.
- THREE.Points.
- Precomputed geometry.
- Shared materials.
- Efficient animation updates.
- Minimal per-frame object allocation.

Avoid:
- Creating hundreds of Mesh objects.
- Repeatedly constructing geometry in animation loops.
- Excessive DOM updates.
- Unnecessary MediaPipe inference.
- Unbounded event histories.

## 14.1 Resource Management

Pay particular attention to:

- Geometry disposal.
- Material disposal.
- Texture disposal.
- Render target disposal.
- Event listener cleanup.
- Animation loop cleanup.
- Camera stream cleanup.
- MediaPipe instance cleanup.

Reset must restore state without creating new listeners or duplicating objects.

Dispose must release all owned resources.

## 14.2 Performance Monitoring

Track:

```js
renderer.info.memory.geometries
renderer.info.memory.textures
renderer.info.render.calls
renderer.info.render.triangles
```

Also track:
- FPS.
- JS heap usage where supported.
- Active particle counts.
- Active heart counts.
- Number of event listeners where practical.

Run a five-minute stability test.

The test should detect sustained FPS degradation and continuously increasing resource counts.

---

# 15. Automated Testing

Testing must be executable without a physical webcam.

## 15.1 Unit Tests

Run:

```bash
node --test tests/unit
```

Create a synthetic gesture generator:

```text
tests/unit/synth.js
```

It must generate configurable hand landmark sequences.

Parameters should include:

- Speed.
- Radius.
- Noise.
- Frame rate.
- Starting position.
- Direction.
- Duration.
- Hand visibility.

### F1 test cases

- Fist → open palm after 0.5 seconds.
- Fist → open palm after 0.9 seconds.
- Fist → open palm after 1.1 seconds.
- Fist held without opening.
- Open palm without previous fist.
- Repeated fist/open sequences.
- Missing hand.

### F2 test cases

- Fast downward swipe.
- Slow downward movement.
- Upward swipe.
- Horizontal swipe.
- Stationary open palm.
- Downward swipe with noise.
- Incomplete hand detection.

### F3 test cases

- Clockwise one circle.
- Counterclockwise one circle.
- Three consecutive circles.
- Half circle.
- Small circle.
- Large circle.
- Circle with random jitter.
- Irregular trajectory.
- Stationary finger.
- Sudden position jump.
- Incomplete pointing gesture.

### F5 test cases

- Valid two-hand heart.
- Hands separated.
- One hand only.
- Two hands close but not forming a heart.
- Valid heart held for 300ms.
- Heart held and released repeatedly.
- Missing landmarks.

### General robustness tests

- Empty frames.
- Missing landmarks.
- Hand disappears and returns.
- Partial hand visibility.
- Unstable frame rates between 15 and 60 FPS.
- Slow hand movement.
- Stationary hand.
- Random noise.

## 15.2 Accuracy Requirements

Run at least 50 randomized trials per gesture.

Use deterministic random seeds.

Measure:

- True positive rate.
- False positive rate.
- Precision.
- Number of incorrect duplicate events.

Requirements:

| Metric | Target |
|---|---|
| Positive recognition rate | ≥ 90% |
| Negative-action false positive rate | ≤ 5% |

Use separate positive and negative datasets.

Do not generate all test data to match the implementation's assumptions.

Include difficult and borderline examples.

At the end, print a table:

```text
Gesture       Recognition Rate    False Positive Rate
F1            94%                  2%
F2            92%                  3%
F3            91%                  4%
F5            93%                  3%
```

These numbers are illustrative only. Print actual measured results.

A failed accuracy target must remain a failure. Do not weaken assertions to make the suite pass.

## 15.3 Real Recorded Fixtures

Scan:

```text
tests/fixtures/
```

Provide a README explaining how to record fixtures.

Suggested naming:

```text
circle_3loops_01.json
circle_half_01.json
noise_idle_01.json
lights_valid_01.json
snow_upward_01.json
```

The test runner should interpret expected event names and counts from fixture filenames.

If there are no real fixtures, mark this test group as SKIPPED.

Never count skipped real-data tests as passed.

## 15.4 Event and State Tests

Test separately:

- Event bus on/off behavior.
- Duplicate listener prevention.
- Event metadata.
- Event history limit.
- State updates.
- Reset behavior.
- Garland color switching.
- Maximum object counts.
- Oldest ornament replacement in Phase 2.
- Temporary effect cleanup.

---

# 16. Playwright E2E Tests

Use Playwright and Chromium.

Automatically:
- Start the local server.
- Launch Chromium.
- Run tests.
- Capture screenshots.
- Shut down the server.

Use:

```text
--use-fake-ui-for-media-stream
--use-fake-device-for-media-stream
--enable-webgl
--use-gl=angle
```

SwiftShader may be used where hardware WebGL is unavailable.

## 16.1 Initial Loading

Verify:

- Page loads successfully.
- No uncaught JavaScript errors.
- `window.__app` exists.
- GLB loads.
- Three.js canvas contains rendered content.
- Screenshot is not blank.
- Camera panel appears in the bottom-right corner.

## 16.2 Camera Panel

Verify:

- Correct placement.
- Approximately 280px width.
- Correct aspect ratio.
- Mirrored video.
- C hides the panel.
- C shows the panel again.

## 16.3 Keyboard Interactions

Open:

```text
http://localhost:8000/?debug
```

Test:

L:
- Lights change from OFF to ON.
- Lights change from ON to OFF.

S:
- Snow starts.
- Snow stops.
- Accumulated snow remains.

O:
- Garland loop count increases by one.
- After six loops, color changes.
- Additional loops do not create additional geometry.

H:
- Heart count increases.
- Heart count returns to zero after approximately 3 seconds.

R:
- All effects reset.
- Lights OFF.
- Snow OFF.
- No accumulated snow.
- Garland loops = 0.
- Garland color = warm.
- Star count = 0.
- Heart count = 0.

## 16.4 Replay Integration

Generate replay files using `tests/unit/synth.js`.

Open the application with:

```text
?debug&replay=filename.json
```

Verify the complete pipeline:

```text
Recorded hand data
       ↓
Camera/replay input interface
       ↓
Gesture detection
       ↓
Event bus
       ↓
Visual effects
       ↓
Application state
```

Do not directly emit events from the replay system.

Replay must pass through the actual gesture processing logic.

## 16.5 Camera Permission Denial

Simulate denied camera permissions.

Verify:

- Page loads normally.
- Christmas tree renders.
- Friendly camera error message appears.
- Keyboard shortcuts continue to work.
- No uncaught errors.

## 16.6 Screenshots

Save screenshots under:

```text
tests/e2e/screenshots/
```

Capture:

1. Initial tree.
2. Lights ON.
3. Snowfall.
4. Garland growth.
5. Rainbow garland.
6. Floating hearts.

Validate:
- Not completely black.
- Not completely white.
- Contains rendered content.
- Each effect screenshot differs meaningfully from the initial state.

Screenshots should use consistent viewport dimensions.

## 16.7 Stress Test

Run a 60-second automated stress test.

Trigger all Phase 1 effects repeatedly.

Verify:

- No JavaScript errors.
- No unbounded object creation.
- Snow particles ≤ 3000.
- Hearts ≤ 40.
- Garland loops ≤ 6.
- Event history ≤ 10.
- No duplicate event listeners.
- No obvious resource growth.

Additionally run a five-minute stability test.

Compare memory and resource metrics over time.

Do not rely exclusively on JS heap size to detect leaks.

---

# 17. One-Command Test Runner

Configure:

```bash
npm test
```

It must execute:

1. Unit tests.
2. Accuracy tests.
3. Fixture tests.
4. Event and state tests.
5. Playwright E2E tests.
6. Screenshot validation.
7. Stress tests.

Produce a final report including:

```text
========================================
 CHRISTMAS TREE TEST REPORT
========================================

UNIT TESTS
Passed: X
Failed: X
Skipped: X

GESTURE ACCURACY
F1: XX%
F2: XX%
F3: XX%
F5: XX%

FALSE POSITIVE RATE
F1: XX%
F2: XX%
F3: XX%
F5: XX%

E2E TESTS
Passed: X
Failed: X

STRESS TEST
Status: PASS / FAIL

SCREENSHOTS
tests/e2e/screenshots/

========================================
```

Use proper exit codes.

If a test fails, `npm test` must exit unsuccessfully.

A skipped test must never be reported as passed.

---

# 18. Manual Acceptance Checklist

Automated tests cannot fully replace real-world webcam testing.

Include the following checklist in the final report.

- [ ] Camera works and displays a correctly mirrored image.
- [ ] F1: Closed fist → open palm toggles lights.
- [ ] F2: Downward swipe starts and stops snowfall.
- [ ] F3: Three circles grow three sections of garland.
- [ ] F3: Six circles complete the garland.
- [ ] F3: Additional circles switch between warm and rainbow colors.
- [ ] F5: Both hands forming a heart release floating hearts.
- [ ] Stationary hands do not accidentally trigger effects.
- [ ] Random hand movements do not trigger effects within 30 seconds.
- [ ] Gesture recognition works in a relatively dark room.
- [ ] Debug overlay displays landmarks and confidence correctly.
- [ ] Recording saves valid JSON.
- [ ] A recorded circle gesture can be replayed successfully.
- [ ] Real recorded fixtures can be added and tested with `npm test`.

F4 is not part of Phase 1 acceptance.

---

# 19. README Documentation

Update `README.md`.

Include:

1. Project introduction.
2. Feature overview.
3. Technology stack.
4. Installation of development dependencies.
5. How to start the application.
6. How to allow webcam access.
7. Keyboard shortcuts.
8. Debug mode.
9. Recording hand data.
10. Replay mode.
11. Running unit tests.
12. Running E2E tests.
13. Running the complete test suite.
14. Screenshot locations.
15. Known limitations.
16. Phase 2 roadmap.

The normal application must remain usable without installing development dependencies.

---

# 20. CLAUDE.md Update

Update the current project status in `CLAUDE.md`.

Document:
- Implemented Phase 1 features.
- Current architecture.
- Runtime dependencies and pinned versions.
- How to run the project.
- How to run tests.
- Current known issues.
- Deferred Phase 2 features.

Do not overwrite unrelated project documentation.

---

# 21. Autonomous Execution Strategy

Execute the project in the following internal stages.

Do not ask the user for approval between stages.

### Stage 1 — Project Inspection

- Read all required documentation.
- Inspect existing HTML, Three.js scene, assets, and rendering pipeline.
- Identify existing camera and postprocessing code.
- Confirm the existing tree appearance.
- Identify potential compatibility issues.

### Stage 2 — Foundation

- Implement config.js.
- Implement event bus.
- Implement state management.
- Implement lifecycle management.
- Establish the read-only test interface.

Run relevant unit tests.

### Stage 3 — Visual Effects

Implement:
- Christmas lights.
- Snowfall.
- Garland.
- Floating hearts.

Preserve existing scene aesthetics.

Test all effects with keyboard shortcuts before integrating gestures.

### Stage 4 — Camera and Gesture Recognition

- Implement camera initialization.
- Initialize MediaPipe.
- Implement frame processing.
- Implement mirrored coordinates.
- Implement F1, F2, F3, and F5.

Test gesture modules independently using synthetic data.

### Stage 5 — UI and Audio

Implement:
- Camera panel.
- Gesture hint cards.
- Event feedback.
- Web Audio sounds.

### Stage 6 — Debug and Replay

Implement:
- Debug overlay.
- Keyboard shortcuts.
- Recording.
- Replay.
- Read-only application state.

### Stage 7 — Unit Tests

Implement:
- Synthetic data generator.
- Positive and negative test cases.
- Randomized robustness tests.
- Accuracy reporting.
- Real fixture discovery.
- Event and state tests.

Fix failures before proceeding.

### Stage 8 — E2E Tests

Implement:
- Playwright setup.
- Automated server lifecycle.
- Camera tests.
- Keyboard tests.
- Replay tests.
- Screenshots.
- Stress tests.

### Stage 9 — Final Quality Assurance

- Run the complete test suite.
- Run the five-minute stability test.
- Inspect screenshots.
- Inspect browser console errors.
- Check resource cleanup.
- Verify reset behavior.
- Fix all actionable failures.

### Stage 10 — Documentation and Delivery

- Update README.
- Update CLAUDE.md.
- Ensure PLAN.md reflects the actual implementation status if necessary.
- Produce the final report.

---

# 22. Final Delivery Requirements

The final response must be in Chinese.

Include:

## A. Implementation Summary

Describe all completed Phase 1 features.

## B. Test Results

Include:
- Unit test results.
- Gesture accuracy table.
- False positive rates.
- E2E results.
- Stress test results.
- Skipped tests.

Use actual measurements.

## C. Screenshots

List the exact screenshot locations.

## D. Manual Testing

Provide the complete checklist from Section 18.

## E. Known Issues

Clearly explain:
- Unresolved bugs.
- Hardware-dependent limitations.
- Camera recognition limitations.
- Performance issues.
- Tests that could not be executed.

## F. Phase 2 Recommendations

Describe the next steps for the air-drawing star ornament interaction.

Do not claim Phase 2 is implemented.

---

# 23. Definition of Done

Phase 1 is complete only when:

1. The existing Christmas tree renders correctly.
2. F1, F2, F3, and F5 work through real gesture detection.
3. All four interactions work through debug keyboard shortcuts.
4. Camera failure does not break the application.
5. Replay exercises the actual gesture pipeline.
6. Unit tests pass their accuracy requirements.
7. E2E tests pass.
8. Screenshots are generated and validated.
9. Reset restores the initial state.
10. Resource management and performance checks are completed.
11. README and CLAUDE.md are updated.
12. The final report accurately distinguishes PASS, FAIL, and SKIP.

**Do not sacrifice the visual quality or interaction quality of the experience just to finish faster.**

The goal is a polished interactive Christmas tree that feels magical when someone stands in front of it and moves their hands.

Build it as a real interactive experience, not just a collection of technical demos.

---

# Appendix — Implementation Status (Phase 1, 2026-11-28)

Phase 1 is implemented. `npm test` → PASS (unit 88 pass / 0 fail / 1 skipped, E2E 20/20, stress PASS, screenshots PASS). `npm run test:stability` (5 min) → PASS.

Deviations / decisions taken during autonomous execution:

- **F1 lights reuse the model's 450 FairyLights bulbs** (converted to one InstancedMesh). Lights start OFF, so the first screen is darker; ON reproduces the previous page exactly. The tree's interior warm point lights dim to 30% when lights are off.
- **F1 window** is measured from the *last* frame a fist was seen (not the first), so holding a fist for a while before opening still works.
- **Tuned thresholds** (documented in `js/config.js`): `circle.minLoopAngle` 2π → 0.95·2π; `snow.maxHorizontalRatio` 0.6 → 0.5; `snow.minStraightness` 0.7 → 0.8. Added: `minGestureScore`, `missingHandResetMs`, `circle.minLoopIntervalMs` (350 ms instead of the 1 s cooldown, so consecutive circles work) and other documented helpers.
- **Recognition is capped at `targetRecognitionFPS` (30)** to leave GPU time for rendering.
- **Extra files** beyond Section 3: `js/replay.js`, `js/gestures/util.js`, `js/effects/glowMaterial.js`, `tests/unit/index.js` (Node 22+ no longer expands `node --test <dir>`), `tests/unit/robustness.test.js`, `tests/unit/fixtures.test.js`, `tests/e2e/stress.spec.js`, `tests/e2e/stability.spec.js`, `scripts/run-tests.mjs`, `playwright.config.js`.
- **Extra state field** `snowAccumulation` (0–1) and `window.__app.isReady()`.
- **URL flag** `&still` disables auto-rotation (deterministic screenshots); **P** pauses replay; Shift+R recording is debug-only.
- **Snow** also lightly dusts upward-facing branches (identical to the original when accumulation is 0).
- **Five-minute stability test** runs separately (`npm run test:stability`), not inside `npm test`.
- E2E server uses port 8123. Real recorded fixtures: none yet → SKIPPED.

## Change request (2026-11-28, from the user)

- **F3 gesture replaced**: instead of a pointing-up circle, the index finger points **down** and stirs in a horizontal circle (`js/gestures/stir.js`, config `gestures.stir`). The webcam sees a flattened ellipse, so the "depth" axis is inferred from hand-size change and fingertip vertical wobble; a plain left-right wave is rejected. Event name stays `circle:loop`. Pointing-up circles no longer trigger. `js/gestures/circle.js` and its tests were removed.
- **Garland redesigned** (reference: spiral of tiny glowing dots): 4 `THREE.Points` layers — dense light dots along the spiral, glitter haze, floating sparkles, and a ground ring that lights up after 6 loops. The gold `TubeGeometry` wire was removed; growth is driven by a `uGrow` uniform instead of `drawRange`.
- **Snow redesigned** (reference: night snow photo): depth-of-field flakes, camera-attached foreground bokeh (flake total still ≤ 3000), deep-blue night backdrop with bokeh while snowing, instanced snow clumps on branch tops, thicker lumpy snow bank.
- **F1** now also requires a geometric fist / open hand (prevents stir → heart cross-talk from misclassified labels).
- Accuracy after the change: F1 98.3%, F2 96.7%, F3 93.3%, F5 100%; false positives ≤ 1.1%.
- Finger-snap detection: discussed, not implemented yet (awaiting which effect it should trigger).


### Change request 2 (2026-11-28, from the user)

- **Finger snap → lights on/off** (microphone + camera OK'd by the user). Fused detection in `js/gestures/snap.js`:
  audio onset (`js/audio/onset.js`, AudioWorklet: 1.8 kHz high-pass, sudden rise ≥ 12× noise floor, decays within 90 ms, high-frequency ratio)
  + camera (thumb tip and middle tip pinched with the middle finger extended → separated) with matching timing.
  Sound alone or motion alone never triggers. Fist → open (F1) is kept; `lights:toggle` is de-duplicated within 1 s.
  The app's own sound effects are ignored for 350 ms. Mic is requested after the camera is running; denial is harmless.
  Recordings/replays carry an optional `audio: [{t, strength}]` array.
- **F3 stir: hand still, only the finger moves.** The detector uses the fingertip position relative to the index MCP,
  normalised by palm size; front/back comes from MediaPipe z and vertical wobble, each weighted by its correlation with
  the left/right velocity (90° phase). Whole-arm circles with a rigid finger, left-right wiggles and front-back nods do not count.
- **Camera orbit kept**: mouse drag (both axes, polar 0.12π–0.55π), arrow keys, auto-rotate pauses 4 s after manual control; R resets the view.

### Change request 3 (2026-11-28, from the user)

- **One stir = one trigger.** The stir detector still counts loops internally, but emits `circle:loop` only once per stirring
  session; it re-arms after the finger has been still / gone for `stir.rearmMs` (800 ms; speed measured over 200 ms).
- The first `circle:loop` sets `garlandLoops` straight to 6 and the garland animates loop by loop from the top
  (`garlandGrowMs` per loop, ≈ 6 s, one chime per loop, "Garland Complete!" at the end). Later `circle:loop` toggles the colour.
- The user confirmed in real use: camera orbit works, finger snap works.

### Fix after the first real recording (2026-11-28)

The user's real stir (`tests/fixtures/stir_valid_01.json`, ~0.7 s per loop, 24 fps) was never recognised by the
angle-accumulation detector: the per-frame relative motion exceeded the jump limit, and the front/back signal was too
noisy and skewed for a clean 360° accumulation. The detector now counts left/right swings of the fingertip (relative to
the index MCP, with hysteresis) and requires the latest full swing cycle to show the 90° phase relation between front/back
(z and/or y, each weighted by its correlation) and left/right velocity, plus a front/back amplitude ≥ 0.2 × left/right.
Real recording: triggers ~0.9 s after stirring starts. Synthetic: 95% recognition, 1% false positives.
