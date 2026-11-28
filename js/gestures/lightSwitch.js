// F1 开关灯：握拳 → 1 秒内张开手掌，发出 lights:toggle。
// 计时从「最后一次看到握拳」开始，所以握拳多久都可以，关键是松开得要快。

import { CONFIG } from '../config.js';
import { validHands, isGesture, isFistShape, isOpenShape } from './util.js';

export function createDetector(config = CONFIG.gestures) {
  const window_ = config.fistToOpenWindowMs;
  const cooldown = config.eventCooldownMs;
  const minScore = config.minGestureScore;
  const missingReset = config.missingHandResetMs;

  let fistT = null;      // 最后一次看到握拳的时间
  let fistScore = 0;
  let missingSince = null;
  let lastEmitT = -Infinity;

  function reset() { fistT = null; fistScore = 0; missingSince = null; lastEmitT = -Infinity; }

  function processFrame(frame) {
    const t = frame?.t;
    if (!Number.isFinite(t)) return [];
    const hands = validHands(frame);

    if (hands.length === 0) {
      if (missingSince === null) missingSince = t;
      if (t - missingSince > missingReset) fistT = null; // 手消失太久，序列作废
      return [];
    }
    missingSince = null;

    // 分类标签 + 几何形状都对才算（避免「食指朝下搅拌」被误标成拳头、比心被误标成张手时串成开关灯）
    const fist = hands.find((h) => isGesture(h, 'Closed_Fist', minScore) && isFistShape(h.landmarks));
    const open = hands.find((h) => isGesture(h, 'Open_Palm', minScore) && isOpenShape(h.landmarks));

    if (fist) { fistT = t; fistScore = fist.score; return []; }
    if (fistT !== null && t - fistT > window_) fistT = null; // 超时作废

    if (open && fistT !== null && t - lastEmitT >= cooldown) {
      fistT = null; // 用掉这次握拳，必须重新握拳才能再触发
      lastEmitT = t;
      return [{ type: 'lights:toggle', timestamp: t, confidence: Math.min(fistScore, open.score) }];
    }
    return [];
  }

  return { processFrame, reset };
}
