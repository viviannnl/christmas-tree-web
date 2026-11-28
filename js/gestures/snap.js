// 打响指 → lights:toggle（开关灯）。
// 麦克风和摄像头一起判断（纯逻辑，不碰浏览器 API）：
//   1. 摄像头：拇指尖和中指尖捏在一起（准备打响指），中指是伸出去的（不是握拳）
//   2. 麦克风：听到一声短促的高频「啪」（js/audio/onset.js）
//   3. 摄像头：「啪」前后很短的时间内，拇指和中指突然分开
// 三件事时间对得上才算。只有声音（拍手、敲桌子）或只有动作（没打响）都不会触发。
// 摄像头每秒只有约 30 帧，看不清响指那一瞬间，所以用「捏住 → 分开」这个前后变化，加上声音的精确时间。

import { CONFIG } from '../config.js';
import { validHands, dist, handSize, LM } from './util.js';

export function createDetector(config = CONFIG.gestures) {
  const c = config.snap;
  const cooldown = config.eventCooldownMs;
  const missingReset = config.missingHandResetMs;

  let pinchT = null;     // 最后一次看到「捏住」的时间
  let releaseT = null;   // 捏住之后第一次看到「分开」的时间
  let onsets = [];       // 还在等待画面确认的「啪」：[{t, strength}]
  let missingSince = null;
  let lastEmitT = -Infinity;
  let lastT = -Infinity;

  function reset() { pinchT = null; releaseT = null; onsets = []; missingSince = null; lastEmitT = -Infinity; lastT = -Infinity; }

  const gap = (lm) => dist(lm[LM.THUMB_TIP], lm[LM.MIDDLE_TIP]) / handSize(lm);
  const isPinch = (lm) => gap(lm) < c.pinchMax && dist(lm[LM.MIDDLE_TIP], lm[LM.WRIST]) / handSize(lm) >= c.minMiddleReach;

  /** 看看等待中的「啪」有没有哪一个和画面对得上 */
  function check(now) {
    const out = [];
    onsets = onsets.filter((o) => now - o.t <= c.releaseAfterMs); // 等太久了，画面没有确认 → 丢掉
    if (pinchT === null || releaseT === null) return out;
    for (const o of onsets) {
      const okPinch = o.t - pinchT <= c.pinchBeforeMs && pinchT <= o.t + c.releaseAfterMs;
      const okRelease = releaseT >= o.t - c.releaseBeforeMs && releaseT <= o.t + c.releaseAfterMs;
      if (okPinch && okRelease && o.t - lastEmitT >= cooldown) {
        lastEmitT = o.t;
        out.push({ type: 'lights:toggle', timestamp: o.t, confidence: Math.min(1, 0.6 + 0.4 * Math.min(1, o.strength / 50)), via: 'snap' });
        pinchT = null; releaseT = null; onsets = [];
        break;
      }
    }
    return out;
  }

  function processFrame(frame) {
    const t = frame?.t;
    if (!Number.isFinite(t)) return [];
    lastT = t;
    const hands = validHands(frame);
    if (hands.length === 0) {
      if (missingSince === null) missingSince = t;
      if (t - missingSince > missingReset * 2) { pinchT = null; releaseT = null; }
      return check(t);
    }
    missingSince = null;
    if (hands.some((h) => isPinch(h.landmarks))) { pinchT = t; releaseT = null; }
    else if (pinchT !== null && releaseT === null && hands.some((h) => gap(h.landmarks) > c.releaseMin)) releaseT = t;
    if (pinchT !== null && releaseT === null && t - pinchT > c.pinchBeforeMs + c.releaseAfterMs) pinchT = null; // 捏住后很久没动静
    return check(t);
  }

  /** 麦克风听到一声「啪」。t 已经换算成和摄像头帧相同的时钟（毫秒） */
  function processAudio(onset) {
    if (!onset || !Number.isFinite(onset.t)) return [];
    onsets.push({ t: onset.t, strength: Number.isFinite(onset.strength) ? onset.strength : 1 });
    if (onsets.length > 8) onsets.shift();
    return check(Math.max(lastT, onset.t));
  }

  return { processFrame, processAudio, reset };
}
