import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDetector } from '../../js/gestures/heart.js';
import * as S from './synth.js';

const count = (frames) => S.runDetector(createDetector(), frames).counts.heart ?? 0;

test('F5: valid two-hand heart → 1 event', () => {
  assert.equal(count(S.heart({ holdMs: 700, seed: 1 })), 1);
});

test('F5: heart held for ~300ms is enough', () => {
  assert.equal(count(S.heart({ holdMs: 380, seed: 2 })), 1);
});

test('F5: heart flashed for 150ms is not enough', () => {
  assert.equal(count(S.heart({ holdMs: 120, approachMs: 0, releaseMs: 0, seed: 3 })), 0);
});

test('F5: hands separated (heart shape but fingertips apart) → none', () => {
  assert.equal(count(S.heart({ gap: 0.12, holdMs: 800, seed: 4 })), 0);
});

test('F5: one hand only → none', () => {
  const frames = S.heart({ holdMs: 800, seed: 5 }).map((f) => ({ ...f, hands: f.hands.slice(0, 1) }));
  assert.equal(count(frames), 0);
});

test('F5: two open palms side by side → none', () => {
  assert.equal(count(S.twoHands({ poseA: 'open', poseB: 'open', separation: 1.4, seed: 6 })), 0);
});

test('F5: two fists close together → none', () => {
  assert.equal(count(S.twoHands({ poseA: 'fist', poseB: 'fist', separation: 1.1, seed: 7 })), 0);
});

test('F5: two pointing hands with touching fingertips (no thumbs) → none', () => {
  assert.equal(count(S.twoHands({ poseA: 'pointing', poseB: 'pointing', separation: 0.8, angleA: 0.9, angleB: -0.9, seed: 8 })), 0);
});

test('F5: holding the heart for a long time → only 1 event', () => {
  assert.equal(count(S.heart({ holdMs: 4000, seed: 9 })), 1);
});

test('F5: heart formed, released, formed again → 2 events', () => {
  const frames = S.concat(S.heart({ holdMs: 600, seed: 10 }), S.empty({ durationMs: 700 }), S.heart({ holdMs: 600, seed: 11 }));
  assert.equal(count(frames), 2);
});

test('F5: missing landmarks on one hand → none', () => {
  const frames = S.heart({ holdMs: 800, seed: 12 }).map((f) => ({
    ...f, hands: f.hands.map((h, i) => (i === 1 ? { ...h, landmarks: h.landmarks.slice(0, 15) } : h))
  }));
  assert.equal(count(frames), 0);
});

test('F5: works at different sizes and positions', () => {
  assert.equal(count(S.heart({ size: 0.07, cx: 0.35, cy: 0.4, holdMs: 700, seed: 13 })), 1);
  assert.equal(count(S.heart({ size: 0.14, cx: 0.6, cy: 0.55, holdMs: 700, seed: 14 })), 1);
});
