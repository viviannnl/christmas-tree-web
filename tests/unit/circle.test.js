import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDetector } from '../../js/gestures/circle.js';
import { fitCircle, unwrap } from '../../js/gestures/util.js';
import * as S from './synth.js';

const count = (frames) => S.runDetector(createDetector(), frames).counts['circle:loop'] ?? 0;

test('F3: clockwise single circle → 1 loop', () => {
  assert.equal(count(S.circle({ loops: 1, direction: 1, seed: 1 })), 1);
});

test('F3: counter-clockwise single circle → 1 loop', () => {
  assert.equal(count(S.circle({ loops: 1, direction: -1, seed: 2 })), 1);
});

test('F3: three consecutive circles → exactly 3 loops', () => {
  assert.equal(count(S.circle({ loops: 3, loopMs: 800, seed: 3 })), 3);
  assert.equal(count(S.circle({ loops: 3, loopMs: 1100, direction: -1, seed: 4 })), 3);
});

test('F3: half circle → no loop', () => {
  assert.equal(count(S.circle({ loops: 0.5, seed: 5 })), 0);
});

test('F3: three-quarter circle → no loop', () => {
  assert.equal(count(S.circle({ loops: 0.75, seed: 6 })), 0);
});

test('F3: tiny circle (hand tremor size) → no loop', () => {
  assert.equal(count(S.circle({ loops: 2, radius: 0.03, seed: 7 })), 0);
});

test('F3: large circle → 1 loop', () => {
  assert.equal(count(S.circle({ loops: 1, radius: 0.28, loopMs: 1300, cy: 0.5, seed: 8 })), 1);
});

test('F3: circle with random jitter → 1 loop', () => {
  assert.equal(count(S.circle({ loops: 1, noise: 0.008, wobble: 0.12, seed: 9 })), 1);
});

test('F3: irregular zig-zag trajectory → no loop', () => {
  assert.equal(count(S.randomMotion({ poses: ['pointing'], durationMs: 6000, speed: 1, seed: 10 })), 0);
});

test('F3: stationary finger → no loop', () => {
  assert.equal(count(S.hold({ pose: 'pointing', durationMs: 4000, drift: 0.004, seed: 11 })), 0);
});

test('F3: fingertip jumping between corners → no loop', () => {
  assert.equal(count(S.jumps({ durationMs: 3000, seed: 12 })), 0);
  assert.equal(count(S.jumps({ durationMs: 3000, fps: 10, points: [[0.45, 0.4], [0.55, 0.4], [0.55, 0.5], [0.45, 0.5]], seed: 13 })), 0);
});

test('F3: circle with an open palm (not pointing) → no loop', () => {
  assert.equal(count(S.circle({ loops: 2, pose: 'open', seed: 14 })), 0);
});

test('F3: circle drawn with a fist → no loop', () => {
  assert.equal(count(S.circle({ loops: 2, pose: 'fist', seed: 15 })), 0);
});

test('F3: back-and-forth arc (direction reversal) → no loop', () => {
  const frames = S.concat(
    S.circle({ loops: 0.6, direction: 1, startAngle: 0, postMs: 0, seed: 16 }),
    S.circle({ loops: 0.6, direction: -1, startAngle: Math.PI * 1.2, preMs: 0, seed: 17 })
  );
  assert.equal(count(frames), 0);
});

test('F3: losing the finger for >150ms breaks the loop', () => {
  const frames = S.circle({ loops: 1, loopMs: 1000, seed: 18 });
  const t0 = frames[0].t;
  const broken = frames.map((f) => (f.t - t0 > 600 && f.t - t0 < 900 ? { ...f, hands: [] } : f));
  assert.equal(count(broken), 0);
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
