import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDetector } from '../../js/gestures/snap.js';
import { createGestureEngine } from '../../js/gestures/index.js';
import * as S from './synth.js';

const toggles = (seq, opts) => S.runEngine(createGestureEngine(), seq.frames, seq.audio, opts).filter((e) => e.type === 'lights:toggle').length;

test('snap: pinch → snap sound → release → 1 lights:toggle', () => {
  assert.equal(toggles(S.snap({ seed: 1 })), 1);
});

test('snap: sound slightly before or after the frames (clock error) still works', () => {
  assert.equal(toggles(S.snap({ seed: 2, audioOffset: -120 })), 1);
  assert.equal(toggles(S.snap({ seed: 3, audioOffset: 150 })), 1);
  assert.equal(toggles(S.snap({ seed: 4 }), { audioLagMs: 200 }), 1); // 声音晚到
});

test('snap: works at 15 fps with noisy landmarks', () => {
  assert.equal(toggles(S.snap({ seed: 5, fps: 15, noise: 0.007, jitter: 0.35 })), 1);
});

test('snap: snap motion without a sound → nothing', () => {
  assert.equal(toggles(S.snap({ seed: 6, withAudio: false })), 0);
});

test('snap: a clap / knock (sound) while the hand is relaxed → nothing', () => {
  const r = S.randomMotion({ seed: 7, durationMs: 3000 });
  assert.equal(toggles({ frames: r, audio: [{ t: 800, strength: 80 }, { t: 1900, strength: 80 }] }), 0);
});

test('snap: holding the pinch while someone else claps (no release) → nothing', () => {
  assert.equal(toggles(S.snap({ seed: 8, snap: false })), 0);
});

test('snap: sound far from the release (> 450ms) → nothing', () => {
  assert.equal(toggles(S.snap({ seed: 9, audioOffset: -700 })), 0);
  assert.equal(toggles(S.snap({ seed: 10, audioOffset: 900, afterMs: 1200 })), 0);
});

test('snap: fist → open with a sound at the same moment toggles only ONCE (fist is not a snap pinch)', () => {
  const frames = S.fistToOpen({ seed: 11, delayMs: 300 });
  const openT = frames.find((f) => f.hands[0]?.gesture === 'Open_Palm')?.t ?? 500;
  assert.equal(toggles({ frames, audio: [{ t: openT, strength: 100 }] }), 1);
});

test('snap: two snaps 1.5 s apart → 2 toggles; two within the cooldown → 1', () => {
  const a = S.snap({ seed: 12 }), b = S.snap({ seed: 13 });
  const shift = (seq, dt) => ({ frames: seq.frames.map((f) => ({ ...f, t: f.t + dt })), audio: seq.audio.map((x) => ({ ...x, t: x.t + dt })) });
  const far = shift(b, a.frames.at(-1).t + 400);
  assert.equal(toggles({ frames: [...a.frames, ...far.frames], audio: [...a.audio, ...far.audio] }), 2);
  const near = { frames: a.frames, audio: [...a.audio, { ...a.audio[0], t: a.audio[0].t + 150 }] };
  assert.equal(toggles(near), 1);
});

test('snap: detector reset clears a half-finished snap', () => {
  const d = createDetector();
  const seq = S.snap({ seed: 14 });
  const cut = seq.frames.filter((f) => f.t < seq.snapT);
  for (const f of cut) d.processFrame(f);
  d.reset();
  for (const f of seq.frames.filter((f) => f.t >= seq.snapT + 40)) d.processFrame(f); // 只剩「打完」的帧
  assert.deepEqual(d.processAudio(seq.audio[0]), []);
});
