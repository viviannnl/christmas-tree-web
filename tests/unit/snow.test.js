import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDetector } from '../../js/gestures/snow.js';
import * as S from './synth.js';

const count = (frames) => S.runDetector(createDetector(), frames).counts['snow:toggle'] ?? 0;

test('F2: fast downward swipe toggles once', () => {
  assert.equal(count(S.swipe({ dy: 0.35, durationMs: 250, y: 0.35, seed: 1 })), 1);
});

test('F2: slow downward movement does not toggle', () => {
  assert.equal(count(S.swipe({ dy: 0.35, durationMs: 1200, y: 0.35, seed: 2 })), 0);
});

test('F2: upward swipe does not toggle', () => {
  assert.equal(count(S.swipe({ dy: -0.35, durationMs: 250, y: 0.8, seed: 3 })), 0);
});

test('F2: horizontal swipe does not toggle', () => {
  assert.equal(count(S.swipe({ dx: 0.4, dy: 0.05, durationMs: 250, x: 0.3, seed: 4 })), 0);
});

test('F2: stationary open palm does not toggle', () => {
  assert.equal(count(S.hold({ pose: 'open', durationMs: 4000, drift: 0.01, seed: 5 })), 0);
});

test('F2: downward swipe with noise and classifier dropouts still toggles', () => {
  assert.equal(count(S.swipe({ dy: 0.35, durationMs: 280, y: 0.35, noise: 0.008, dropout: 0.2, seed: 6 })), 1);
});

test('F2: incomplete hand detection mid-swipe is safe', () => {
  const frames = S.swipe({ dy: 0.35, durationMs: 250, y: 0.35, seed: 7 });
  const mid = Math.floor(frames.length / 2);
  const broken = frames.map((f, i) => (i >= mid - 2 && i <= mid + 2 ? { ...f, hands: [] } : f));
  assert.ok(count(broken) <= 1);
});

test('F2: two swipes toggle twice (start, then stop)', () => {
  const frames = S.concat(
    S.swipe({ dy: 0.35, durationMs: 250, y: 0.35, seed: 8, postMs: 900 }),
    S.swipe({ dy: 0.35, durationMs: 250, y: 0.35, seed: 9 })
  );
  assert.equal(count(frames), 2);
});

test('F2: one long fast swipe emits only one event', () => {
  assert.equal(count(S.swipe({ dy: 0.6, durationMs: 380, y: 0.2, seed: 10 })), 1);
});

test('F2: fast downward fist (no open palm) does not toggle', () => {
  assert.equal(count(S.swipe({ dy: 0.35, durationMs: 250, y: 0.35, pose: 'fist', blurDropout: 0, seed: 11 })), 0);
});
