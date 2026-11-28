// 「啪」声检测（纯函数，不碰浏览器 API，方便测试）。在 AudioWorklet 里一小段一小段地处理麦克风声音。
//
// 响指的声音特点：
//  - 瞬间爆发：几毫秒内从安静变得很响（minRiseRatio）
//  - 主要在高频（> 1.8kHz），所以先做高通滤波，并要求高频占比够高（minHighRatio）
//  - 很短：几十毫秒就消失（maxDecayMs），说话和音乐是持续的，不算
// 拍手、敲键盘也可能满足这些条件 —— 所以只有同时在摄像头里看到「打响指的手」才会真的触发（见 gestures/snap.js）。

import { CONFIG } from '../config.js';

/** RBJ 二阶高通滤波器 */
function highpass(sampleRate, freq) {
  const w = (2 * Math.PI * freq) / sampleRate, q = Math.SQRT1_2;
  const alpha = Math.sin(w) / (2 * q), cos = Math.cos(w), a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0, b1 = -(1 + cos) / a0, b2 = b0, a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

/**
 * @param sampleRate 采样率
 * process(samples, t)：samples 是一小段声音（通常 128 个采样），t 是这一段开始的时间（秒）。
 * 返回这一段里确认的「啪」：[{ t: 开始的时间（秒）, strength: 比背景响多少倍 }]
 */
export function createOnsetDetector({ sampleRate = 48000, cfg = CONFIG.audio } = {}) {
  const hp = highpass(sampleRate, cfg.highpassHz);
  let floor = null, prevE = 0;
  let cand = null;            // 正在确认的「啪」：{ t, peak, strength }
  let quietUntil = -Infinity; // 不应期（秒）
  let level = 0;

  function process(samples, t) {
    const n = samples.length;
    if (!n) return [];
    let eh = 0, ea = 0;
    for (let i = 0; i < n; i++) { const x = samples[i]; const y = hp(x); eh += y * y; ea += x * x; }
    eh /= n; ea /= n;
    level = eh;
    const dur = n / sampleRate;
    const out = [];

    if (floor === null) floor = Math.max(eh, 1e-9);

    if (cand) {
      cand.peak = Math.max(cand.peak, eh);
      if (eh <= cand.peak * cfg.decayRatio) {          // 很快安静下来了 → 确认是「啪」
        out.push({ t: cand.t, strength: cand.strength });
        cand = null; quietUntil = t + cfg.refractoryMs / 1000;
      } else if (t - cand.t > cfg.maxDecayMs / 1000) { // 响太久 → 不是响指（说话、音乐、长音）
        cand = null; quietUntil = t + cfg.refractoryMs / 1000;
      }
    } else if (t >= quietUntil && eh > cfg.minLevel && eh > floor * cfg.onsetRatio && eh > prevE * cfg.minRiseRatio &&
               ea > 0 && eh / ea >= cfg.minHighRatio) {
      cand = { t, peak: eh, strength: eh / floor };
    }

    // 背景噪声：只在没有「事件」时慢慢跟随，事件本身不会把背景抬高
    if (!cand && t >= quietUntil) {
      const k = 1 - Math.exp(-dur / (cfg.floorTauMs / 1000));
      floor += (Math.min(eh, floor * 3) - floor) * k;
      floor = Math.max(floor, 1e-9);
    }
    prevE = eh;
    return out;
  }

  return { process, get level() { return level; }, get floor() { return floor; } };
}
