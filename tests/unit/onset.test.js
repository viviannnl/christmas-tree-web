// 「啪」声检测：用合成的声音测试（不用麦克风）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOnsetDetector } from '../../js/audio/onset.js';
import { createRng } from './synth.js';

const SR = 48000;

/** 生成一段声音：背景噪声 + 若干事件。返回 Float32Array */
function sound({ seconds = 1.5, noise = 0.002, events = [], seed = 1 }) {
  const rng = createRng(seed);
  const out = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < out.length; i++) out[i] = rng.gauss(noise);
  for (const e of events) {
    const i0 = Math.round(e.at * SR);
    for (let i = i0; i < out.length; i++) {
      const tt = (i - i0) / SR;
      if (tt > (e.len ?? 0.3)) break;
      let x = 0;
      if (e.kind === 'snap') x = rng.gauss(e.amp ?? 0.3) * Math.exp(-tt / 0.008);            // 很短的高频爆音
      if (e.kind === 'hiss') x = rng.gauss(e.amp ?? 0.2);                                      // 持续的「嘶」声
      if (e.kind === 'thump') x = (e.amp ?? 0.6) * Math.sin(2 * Math.PI * 80 * tt) * Math.exp(-tt / 0.04); // 低频「咚」
      if (e.kind === 'voice') x = (e.amp ?? 0.3) * (Math.sin(2 * Math.PI * 180 * tt) + 0.5 * Math.sin(2 * Math.PI * 360 * tt) + 0.25 * Math.sin(2 * Math.PI * 540 * tt)) * Math.min(1, tt / 0.02);
      out[i] += x;
    }
  }
  return out;
}

function detect(samples) {
  const d = createOnsetDetector({ sampleRate: SR });
  const found = [];
  for (let i = 0; i + 128 <= samples.length; i += 128) found.push(...d.process(samples.subarray(i, i + 128), i / SR));
  return found;
}

test('onset: one finger snap → 1 onset at the right time', () => {
  const o = detect(sound({ events: [{ kind: 'snap', at: 0.6 }] }));
  assert.equal(o.length, 1);
  assert.ok(Math.abs(o[0].t - 0.6) < 0.01, `t=${o[0].t}`);
});

test('onset: two snaps 300 ms apart → 2 onsets', () => {
  assert.equal(detect(sound({ events: [{ kind: 'snap', at: 0.5 }, { kind: 'snap', at: 0.8 }] })).length, 2);
});

test('onset: quiet snap in a noisy room still works if clearly louder than the noise', () => {
  assert.equal(detect(sound({ noise: 0.01, events: [{ kind: 'snap', at: 0.7, amp: 0.25 }] })).length, 1);
});

test('onset: very faint click (not louder than background) → nothing', () => {
  assert.equal(detect(sound({ noise: 0.01, events: [{ kind: 'snap', at: 0.7, amp: 0.02 }] })).length, 0);
});

test('onset: sustained hiss (starts suddenly but does not stop) → nothing', () => {
  assert.equal(detect(sound({ events: [{ kind: 'hiss', at: 0.5, len: 0.6 }] })).length, 0);
});

test('onset: low thump (knocking the desk) → nothing', () => {
  assert.equal(detect(sound({ events: [{ kind: 'thump', at: 0.5 }] })).length, 0);
});

test('onset: talking (low-frequency sustained voice) → nothing', () => {
  assert.equal(detect(sound({ seconds: 2, events: [{ kind: 'voice', at: 0.4, len: 1.2 }] })).length, 0);
});

test('onset: silence → nothing', () => {
  assert.equal(detect(sound({ seconds: 2 })).length, 0);
});
