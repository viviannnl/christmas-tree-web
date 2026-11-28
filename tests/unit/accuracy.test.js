// 准确率测试：每种手势 ≥ 50 次随机正例 + ≥ 50 次反例（固定随机种子，结果可复现）。
// 正例和反例来自不同的生成器；反例里还混入了「其他手势的正例」（检查串扰）。
// 目标：识别率 ≥ 90%，误触发率 ≤ 5%。达不到就是失败，不能为了通过而放宽断言。

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createGestureEngine } from '../../js/gestures/index.js';
import * as S from './synth.js';

const N = 60;
const FPS = [15, 20, 24, 30, 30, 45, 60];

function realism(rng) {
  return {
    rng,
    fps: rng.pick(FPS),
    jitter: rng.range(0.1, 0.35),
    noise: rng.range(0.002, 0.008),
    dropout: rng.range(0, 0.2),
    size: rng.range(0.07, 0.15),
    angle: rng.range(-0.35, 0.35)
  };
}

// ---------------- 正例生成器 ----------------
const POS = {
  F1: (rng) => {
    const r = realism(rng);
    const delayMs = rng.chance(0.15) ? rng.range(850, 950) : rng.range(150, 850); // 15% 贴近 1 秒边界的难例
    return { frames: S.fistToOpen({ ...r, delayMs, fistHoldMs: rng.range(120, 900), x: rng.range(0.3, 0.7), y: rng.range(0.55, 0.85) }), expect: 1 };
  },
  F2: (rng) => {
    const r = realism(rng);
    const dy = rng.chance(0.15) ? rng.range(0.27, 0.3) : rng.range(0.3, 0.5);
    return {
      frames: S.swipe({ ...r, dy, dx: rng.range(-0.25, 0.25) * dy, durationMs: rng.range(140, 370), blurDropout: rng.range(0.3, 0.8),
        x: rng.range(0.3, 0.7), y: rng.range(0.15, 0.4) }),
      expect: 1
    };
  },
  F3: (rng) => {
    const r = realism(rng);
    const loops = rng.int(1, 3);
    return {
      frames: S.circle({ ...r, loops, radius: rng.range(0.07, 0.24), loopMs: rng.range(600, 1500), direction: rng.chance(0.5) ? 1 : -1,
        wobble: rng.range(0, 0.15), dropout: rng.range(0, 0.3), cx: rng.range(0.4, 0.6), cy: rng.range(0.35, 0.55) }),
      expect: loops
    };
  },
  F5: (rng) => {
    const r = realism(rng);
    return {
      frames: S.heart({ ...r, holdMs: rng.range(380, 1500), size: rng.range(0.07, 0.14), cx: rng.range(0.35, 0.65), cy: rng.range(0.35, 0.6),
        tilt: rng.range(-0.2, 0.2), visibility: rng.range(0.92, 1) }),
      expect: 1
    };
  }
};

// ---------------- 反例生成器 ----------------
const NEG = {
  F1: [
    (rng) => S.fistToOpen({ ...realism(rng), delayMs: rng.range(1150, 2200) }),            // 张开太慢
    (rng) => S.hold({ ...realism(rng), pose: 'fist', durationMs: rng.range(1500, 4000), drift: 0.02 }),
    (rng) => S.hold({ ...realism(rng), pose: 'open', durationMs: rng.range(1500, 4000), drift: 0.02 }),
    (rng) => S.randomMotion({ ...realism(rng), durationMs: 5000 }),
    (rng) => S.concat(S.hold({ ...realism(rng), pose: 'fist', durationMs: 500 }), S.hold({ ...realism(rng), pose: 'pointing', durationMs: 1500 }))
  ],
  F2: [
    (rng) => S.swipe({ ...realism(rng), dy: rng.range(0.3, 0.5), durationMs: rng.range(1200, 2500), y: 0.3 }),    // 太慢（按计划定义：400ms 内不到 25%）
    (rng) => S.swipe({ ...realism(rng), dy: -rng.range(0.3, 0.5), durationMs: rng.range(150, 350), y: 0.8 }),    // 向上
    (rng) => S.swipe({ ...realism(rng), dx: rng.pick([-1, 1]) * rng.range(0.3, 0.5), dy: rng.range(-0.08, 0.12), durationMs: rng.range(150, 350), x: 0.5, y: 0.5 }), // 横向
    (rng) => S.swipe({ ...realism(rng), dy: rng.range(0.08, 0.2), durationMs: rng.range(150, 350), y: 0.4 }),     // 距离太短
    (rng) => S.swipe({ ...realism(rng), dy: rng.range(0.3, 0.4), dx: rng.pick([-1, 1]) * rng.range(0.35, 0.45), durationMs: 250, x: 0.5, y: 0.3 }), // 斜着
    (rng) => S.swipe({ ...realism(rng), pose: 'fist', dy: rng.range(0.3, 0.45), durationMs: 250, y: 0.3, blurDropout: 0 }), // 握拳往下
    (rng) => S.hold({ ...realism(rng), pose: 'open', durationMs: 3000, drift: 0.03 }),
    (rng) => S.randomMotion({ ...realism(rng), durationMs: 5000 })
  ],
  F3: [
    (rng) => S.circle({ ...realism(rng), loops: rng.range(0.3, 0.8) }),                         // 不到一圈
    (rng) => S.circle({ ...realism(rng), loops: 2, radius: rng.range(0.015, 0.04) }),          // 太小（手抖）
    (rng) => S.hold({ ...realism(rng), pose: 'pointing', durationMs: 3000, drift: 0.01 }),
    (rng) => S.jumps({ ...realism(rng), durationMs: 2500 }),
    (rng) => S.randomMotion({ ...realism(rng), poses: ['pointing'], durationMs: 5000, speed: rng.range(0.5, 1.2) }),
    (rng) => S.circle({ ...realism(rng), loops: 2, pose: 'open', dropout: 0 }),               // 张开手画圈
    (rng) => S.concat(S.circle({ ...realism(rng), loops: 0.6, direction: 1, startAngle: 0, postMs: 0 }),
      S.circle({ ...realism(rng), loops: 0.6, direction: -1, startAngle: Math.PI * 1.2, preMs: 0 })), // 来回摆
    (rng) => S.swipe({ ...realism(rng), pose: 'pointing', dy: 0.3, dx: 0.2, durationMs: 300, y: 0.3, blurDropout: 0 })
  ],
  F5: [
    (rng) => { const r = realism(rng); return S.heart({ ...r, gap: r.size * rng.range(0.8, 2.5), holdMs: 1000 }); }, // 指尖没碰上
    (rng) => S.heart({ ...realism(rng), holdMs: 1000 }).map((f) => ({ ...f, hands: f.hands.slice(0, 1) })),        // 只有一只手
    (rng) => S.twoHands({ ...realism(rng), poseA: rng.pick(['open', 'fist', 'pointing']), poseB: rng.pick(['open', 'fist', 'pointing']),
      separation: rng.range(0.8, 2.2) }),
    (rng) => S.twoHands({ ...realism(rng), poseA: 'pointing', poseB: 'pointing', separation: rng.range(0.6, 1.0), angleA: 0.9, angleB: -0.9 }),
    (rng) => S.heart({ ...realism(rng), holdMs: rng.range(60, 180), approachMs: 0, releaseMs: 0 }),                // 太短
    (rng) => S.heart({ ...realism(rng), holdMs: 1000 }).map((f) => ({ ...f, hands: f.hands.map((h) => ({ ...h, landmarks: h.landmarks.map((p) => ({ ...p, y: 1 - p.y })) })) })) // 倒过来
  ]
};

const TYPE = { F1: 'lights:toggle', F2: 'snow:toggle', F3: 'circle:loop', F5: 'heart' };
const results = {};

function run(frames) {
  const engine = createGestureEngine();
  const counts = {};
  for (const f of frames) for (const e of engine.processFrame(f)) counts[e.type] = (counts[e.type] ?? 0) + 1;
  return counts;
}

for (const [g, type] of Object.entries(TYPE)) {
  test(`accuracy ${g} (${type}): ≥90% recognition, ≤5% false positives`, () => {
    const rng = S.createRng(1000 + Object.keys(TYPE).indexOf(g) * 7919);
    let hit = 0, duplicates = 0, tpEvents = 0, fpEvents = 0;
    const misses = [];
    for (let i = 0; i < N; i++) {
      const { frames, expect } = POS[g](rng);
      const c = run(frames)[type] ?? 0;
      if (c === expect) hit++; else misses.push({ i, expect, got: c });
      duplicates += Math.max(0, c - expect);
      tpEvents += Math.min(c, expect);
      fpEvents += Math.max(0, c - expect);
    }
    // 反例 = 本手势的反例生成器 + 其他手势的正例（检查串扰）
    let fpTrials = 0, negN = 0;
    const gens = NEG[g];
    for (let i = 0; i < N; i++) {
      const frames = gens[i % gens.length](rng);
      const c = run(frames)[type] ?? 0;
      negN++; if (c > 0) { fpTrials++; fpEvents += c; }
    }
    for (const other of Object.keys(TYPE).filter((k) => k !== g)) {
      for (let i = 0; i < 10; i++) {
        const c = run(POS[other](rng).frames)[type] ?? 0;
        negN++; if (c > 0) { fpTrials++; fpEvents += c; }
      }
    }
    const recognition = hit / N, fpr = fpTrials / negN;
    const precision = tpEvents + fpEvents ? tpEvents / (tpEvents + fpEvents) : 1;
    results[g] = { recognition, falsePositiveRate: fpr, precision, duplicates, positives: N, negatives: negN, misses: misses.slice(0, 5) };
    assert.ok(recognition >= 0.9, `${g} recognition ${(recognition * 100).toFixed(1)}% < 90% (misses: ${JSON.stringify(misses.slice(0, 5))})`);
    assert.ok(fpr <= 0.05, `${g} false positive rate ${(fpr * 100).toFixed(1)}% > 5%`);
  });
}

after(() => {
  const pct = (v) => `${(v * 100).toFixed(1)}%`.padEnd(20);
  const lines = ['', 'Gesture       Recognition Rate    False Positive Rate  Precision   Duplicates  (pos/neg trials)'];
  for (const [g, r] of Object.entries(results)) {
    lines.push(`${g.padEnd(14)}${pct(r.recognition)}${pct(r.falsePositiveRate)} ${`${(r.precision * 100).toFixed(1)}%`.padEnd(12)}${String(r.duplicates).padEnd(12)}(${r.positives}/${r.negatives})`);
  }
  console.log(lines.join('\n'));
  try {
    mkdirSync('test-results', { recursive: true });
    writeFileSync('test-results/accuracy.json', JSON.stringify(results, null, 2));
  } catch { /* 写报告失败不影响测试结果 */ }
});
