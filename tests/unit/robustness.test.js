// 健壮性测试：各种「坏数据」都不能让引擎崩溃，也不能凭空触发事件。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGestureEngine, toGestureFrame } from '../../js/gestures/index.js';
import * as S from './synth.js';

function all(frames) {
  const engine = createGestureEngine();
  const out = [];
  for (const f of frames) out.push(...engine.processFrame(f));
  return out;
}

test('robust: empty / null / malformed frames do not throw or emit', () => {
  const junk = [null, undefined, {}, { t: 'x' }, { t: 1 }, { t: 2, hands: null }, { t: 3, hands: [null] },
    { t: 4, hands: [{}] }, { t: 5, hands: [{ landmarks: [] }] }, { t: 6, hands: [{ landmarks: Array(21).fill(null) }] },
    { t: 7, hands: [{ landmarks: Array(21).fill({ x: NaN, y: 0 }) }] }];
  assert.deepEqual(all(junk), []);
});

test('robust: toGestureFrame mirrors x once and filters invalid hands', () => {
  const hand = S.makeHand({ pose: 'open', x: 0.3, noise: 0 });
  const raw = { t: 10, hands: [hand, { landmarks: hand.landmarks.slice(0, 5) }, { landmarks: hand.landmarks.map((p, i) => (i === 3 ? { x: NaN, y: 1 } : p)) }] };
  const f = toGestureFrame(raw);
  assert.equal(f.hands.length, 1);
  assert.ok(Math.abs(f.hands[0].landmarks[0].x - (1 - hand.landmarks[0].x)) < 1e-12);
  assert.equal(toGestureFrame({ hands: [] }), null);
  // 再转一次不应该「转回去」：toGestureFrame 只应用在原始数据上一次
  const twice = toGestureFrame(f);
  assert.ok(Math.abs(twice.hands[0].landmarks[0].x - hand.landmarks[0].x) < 1e-12, 'mirroring is an involution; app must call it exactly once');
});

test('robust: missing landmarks on every other frame', () => {
  const frames = S.stir({ loops: 2, seed: 3 }).map((f, i) => (i % 2 ? { ...f, hands: [{ ...f.hands[0], landmarks: f.hands[0].landmarks.slice(0, 10) }] } : f));
  assert.doesNotThrow(() => all(frames));
});

test('robust: hand disappears and returns — gestures still work afterwards', () => {
  const frames = S.concat(S.hold({ pose: 'open', durationMs: 500, seed: 4 }), S.empty({ durationMs: 1500 }), S.fistToOpen({ delayMs: 400, seed: 5 }));
  const ev = all(frames);
  assert.equal(ev.filter((e) => e.type === 'lights:toggle').length, 1);
});

test('robust: partial hand visibility (70% of frames) on idle hand emits nothing', () => {
  assert.deepEqual(all(S.hold({ pose: 'open', durationMs: 4000, visibility: 0.7, seed: 6 })), []);
});

test('robust: unstable frame rates 15–60 FPS still recognise a stir', () => {
  for (const fps of [15, 24, 45, 60]) {
    const ev = all(S.stir({ loops: 2, fps, jitter: 0.35, seed: 7 + fps }));
    assert.equal(ev.filter((e) => e.type === 'circle:loop').length, 1, `fps ${fps}`); // 一次搅拌 = 一次触发
  }
});

test('robust: slow hand movement emits nothing', () => {
  assert.deepEqual(all(S.swipe({ dy: 0.5, durationMs: 3000, y: 0.2, seed: 8 })), []);
  assert.deepEqual(all(S.stir({ loops: 0.4, loopMs: 8000, seed: 9 })), []);
});

test('robust: stationary hands (all poses) emit nothing over 10 seconds', () => {
  for (const pose of ['open', 'fist', 'pointing', 'half']) {
    assert.deepEqual(all(S.hold({ pose, durationMs: 10000, drift: 0.01, noise: 0.006, seed: 10 })), [], pose);
  }
});

test('robust: 30 seconds of random motion emits nothing', () => {
  const ev = all(S.randomMotion({ durationMs: 30000, seed: 11 }));
  assert.deepEqual(ev, []);
});

test('robust: timestamps going backwards reset the engine safely', () => {
  const a = S.stir({ loops: 0.7, seed: 12 });
  const b = S.stir({ loops: 0.7, seed: 13 });
  assert.deepEqual(all([...a, ...b]), []);
});

test('robust: events carry finite timestamp and confidence in [0,1]', () => {
  const ev = all(S.concat(S.fistToOpen({ seed: 14 }), S.swipe({ y: 0.3, seed: 15 }), S.stir({ loops: 2, seed: 16 }), S.heart({ seed: 17 })));
  assert.equal(ev.length, 4);
  for (const e of ev) {
    assert.ok(Number.isFinite(e.timestamp));
    assert.ok(e.confidence >= 0 && e.confidence <= 1, `${e.type} confidence ${e.confidence}`);
  }
});
