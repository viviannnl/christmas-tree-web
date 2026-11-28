import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDetector, isPointingDown } from '../../js/gestures/stir.js';
import { fitCircle, unwrap } from '../../js/gestures/util.js';
import { CONFIG } from '../../js/config.js';
import * as S from './synth.js';

const count = (frames) => S.runDetector(createDetector(), frames).counts['circle:loop'] ?? 0;

test('F3 stir: stirring 1.5, 2 or 4 loops in one go → exactly 1 trigger (garland wraps itself)', () => {
  assert.equal(count(S.stir({ loops: 1.5, seed: 1 })), 1);
  assert.equal(count(S.stir({ loops: 2, seed: 32 })), 1);
  assert.equal(count(S.stir({ loops: 4, loopMs: 800, seed: 33 })), 1);
});

test('F3 stir: clockwise and counter-clockwise both work', () => {
  assert.equal(count(S.stir({ loops: 2, direction: 1, seed: 2 })), 1);
  assert.equal(count(S.stir({ loops: 2, direction: -1, seed: 3 })), 1);
});

test('F3 stir: fast (0.6 s/loop) and slow (2 s/loop) stirring both work', () => {
  assert.equal(count(S.stir({ loops: 3, loopMs: 600, seed: 4 })), 1);
  assert.equal(count(S.stir({ loops: 2, loopMs: 2000, seed: 5 })), 1);
});

test('F3 stir: stir, pause 1.5 s, stir again → 2 triggers', () => {
  const pause = S.hold({ pose: 'pointing', angle: Math.PI, durationMs: 1500, drift: 0.002, seed: 35 });
  assert.equal(count(S.concat(S.stir({ loops: 2, seed: 34 }), pause, S.stir({ loops: 2, seed: 36 }))), 2);
});

test('F3 stir: stir, hand leaves the frame, comes back and stirs → 2 triggers', () => {
  assert.equal(count(S.concat(S.stir({ loops: 2, seed: 37 }), S.empty({ durationMs: 1000 }), S.stir({ loops: 2, seed: 38 }))), 2);
});

test('F3 stir: a short hesitation (< 0.8 s) does not count as a new stir', () => {
  const pause = S.hold({ pose: 'pointing', angle: Math.PI, durationMs: 300, drift: 0.002, seed: 40 });
  assert.equal(count(S.concat(S.stir({ loops: 2, seed: 39 }), pause, S.stir({ loops: 2, seed: 41 }))), 1);
});

test('F3 stir: works when only depth z shows front/back (camera level with hand)', () => {
  assert.equal(count(S.stir({ loops: 2, elev: 0, zScale: 1, seed: 6 })), 1);
});

test('F3 stir: works when only vertical wobble shows front/back (camera above, no z)', () => {
  assert.equal(count(S.stir({ loops: 2, elev: 0.4, zScale: 0, seed: 7 })), 1);
});

test('F3 stir: works with camera below the hand (y and z move in opposite directions)', () => {
  assert.equal(count(S.stir({ loops: 2, elev: -0.3, zScale: 1, seed: 8 })), 1);
});

test('F3 stir: hand drifting a little while the finger stirs still works', () => {
  assert.equal(count(S.stir({ loops: 2, follow: 0.35, seed: 19 })), 1);
});

test('F3 stir: finger only swinging left-right (no front/back) → no trigger', () => {
  assert.equal(count(S.stir({ loops: 3, mode: 'wiggle', seed: 9 })), 0);
  assert.equal(count(S.stir({ loops: 3, mode: 'wiggle', noise: 0.006, zNoise: 0.01, seed: 10 })), 0);
});

test('F3 stir: finger only nodding front-back → no trigger', () => {
  assert.equal(count(S.stir({ loops: 3, mode: 'nod', seed: 20 })), 0);
});

test('F3 stir: whole hand/arm circling with a rigid finger → no trigger (only the finger should move)', () => {
  assert.equal(count(S.stir({ loops: 3, mode: 'arm', seed: 21 })), 0);
});

test('F3 stir: half a stir → no trigger', () => {
  assert.equal(count(S.stir({ loops: 0.5, seed: 11 })), 0);
});

test('F3 stir: tiny stir (finger tremor) → no trigger', () => {
  assert.equal(count(S.stir({ loops: 2, tilt: 0.05, seed: 12 })), 0);
});

test('F3 stir: finger pointing UP drawing circles → no trigger (old gesture is gone)', () => {
  assert.equal(count(S.circle({ loops: 2, seed: 13 })), 0);
});

test('F3 stir: open palm or fist stirring → no trigger', () => {
  assert.equal(count(S.stir({ loops: 2, pose: 'open', seed: 14 })), 0);
  assert.equal(count(S.stir({ loops: 2, pose: 'fist', seed: 15 })), 0);
});

test('F3 stir: stationary finger pointing down → no trigger', () => {
  assert.equal(count(S.hold({ pose: 'pointing', angle: Math.PI, durationMs: 4000, drift: 0.004, seed: 16 })), 0);
});

test('F3 stir: fingertip jumping around → no trigger', () => {
  assert.equal(count(S.jumps({ angle: Math.PI, durationMs: 3000, seed: 17 })), 0);
});

test('F3 stir: losing the hand for >150ms in the middle restarts the count', () => {
  const frames = S.stir({ loops: 1.6, loopMs: 1000, seed: 18 });
  const t0 = frames[0].t;
  assert.equal(count(frames.map((f) => (f.t - t0 > 700 && f.t - t0 < 1000 ? { ...f, hands: [] } : f))), 0);
});

test('F3 stir: isPointingDown pose check', () => {
  const down = S.makeHand({ pose: 'pointing', angle: Math.PI, noise: 0 }).landmarks;
  const up = S.makeHand({ pose: 'pointing', angle: 0, noise: 0 }).landmarks;
  const openDown = S.makeHand({ pose: 'open', angle: Math.PI, noise: 0 }).landmarks;
  assert.equal(isPointingDown(down), true);
  assert.equal(isPointingDown(up), false);
  assert.equal(isPointingDown(openDown), false);
});

test('util: fitCircle recovers center and radius', () => {
  const pts = Array.from({ length: 20 }, (_, i) => ({ x: 0.4 + 0.1 * Math.cos(i / 3), y: 0.5 + 0.1 * Math.sin(i / 3) }));
  const f = fitCircle(pts);
  assert.ok(Math.abs(f.cx - 0.4) < 1e-6 && Math.abs(f.cy - 0.5) < 1e-6 && Math.abs(f.r - 0.1) < 1e-6);
});

test('util: unwrap handles the ±π boundary', () => {
  assert.ok(Math.abs(unwrap(Math.PI * 1.9) - -Math.PI * 0.1) < 1e-9);
  assert.ok(Math.abs(unwrap(-Math.PI * 1.9) - Math.PI * 0.1) < 1e-9);
});
