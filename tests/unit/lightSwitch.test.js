import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDetector } from '../../js/gestures/lightSwitch.js';
import * as S from './synth.js';

const count = (frames) => S.runDetector(createDetector(), frames).counts['lights:toggle'] ?? 0;

test('F1: fist → open palm after 0.5s toggles once', () => {
  assert.equal(count(S.fistToOpen({ delayMs: 500, seed: 1 })), 1);
});

test('F1: fist → open palm after 0.9s toggles once', () => {
  assert.equal(count(S.fistToOpen({ delayMs: 900, seed: 2 })), 1);
});

test('F1: fist → open palm after 1.1s does not toggle', () => {
  assert.equal(count(S.fistToOpen({ delayMs: 1100, seed: 3 })), 0);
});

test('F1: fist held without opening does not toggle', () => {
  assert.equal(count(S.hold({ pose: 'fist', durationMs: 3000, seed: 4 })), 0);
});

test('F1: open palm without previous fist does not toggle', () => {
  assert.equal(count(S.hold({ pose: 'open', durationMs: 3000, seed: 5 })), 0);
});

test('F1: repeated fist/open sequences toggle once each', () => {
  const frames = S.concat(
    S.fistToOpen({ delayMs: 400, seed: 6 }), S.fistToOpen({ delayMs: 400, seed: 7 }), S.fistToOpen({ delayMs: 400, seed: 8 })
  );
  assert.equal(count(frames), 3);
});

test('F1: long open-palm hold after one sequence does not re-trigger', () => {
  const frames = S.concat(S.fistToOpen({ delayMs: 300, seed: 9 }), S.hold({ pose: 'open', durationMs: 3000, seed: 10 }));
  assert.equal(count(frames), 1);
});

test('F1: hand missing between fist and open resets the sequence', () => {
  assert.equal(count(S.fistToOpen({ delayMs: 800, missingMs: 500, seed: 11 })), 0);
});

test('F1: completely missing hand is safe', () => {
  assert.equal(count(S.empty({ durationMs: 2000 })), 0);
});

test('F1: low-confidence fist is ignored', () => {
  const frames = S.fistToOpen({ delayMs: 400, seed: 12 }).map((f) => ({
    ...f, hands: f.hands.map((h) => (h.gesture === 'Closed_Fist' ? { ...h, score: 0.3 } : h))
  }));
  assert.equal(count(frames), 0);
});

test('F1: reset() clears a pending fist', () => {
  const d = createDetector();
  const frames = S.fistToOpen({ delayMs: 400, seed: 13 });
  const firstOpen = frames.findIndex((f) => f.hands[0]?.gesture === 'Open_Palm');
  for (const f of frames.slice(0, firstOpen)) d.processFrame(f);
  d.reset();
  let n = 0;
  for (const f of frames.slice(firstOpen)) n += d.processFrame(f).length;
  assert.equal(n, 0);
});
