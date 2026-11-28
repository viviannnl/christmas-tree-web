// F2 下雪：张开手掌，快速向下挥（400ms 内手腕下移超过画面高度 25%），发出 snow:toggle。
// 用手腕（关键点 0）测量位移。快速挥动时画面会模糊，MediaPipe 的分类可能掉成 None，
// 所以只要求「挥手开始前不久看到过张开手掌」。

import { CONFIG } from '../config.js';
import { validHands, isGesture, nearestHand, dist, LM } from './util.js';

export function createDetector(config = CONFIG.gestures) {
  const c = config.snow;
  const minScore = config.minGestureScore;
  const cooldown = config.eventCooldownMs;

  let history = [];        // {t, x, y}，只保留最近 maxSwipeDurationMs 的手腕位置
  let lastPalmT = -Infinity;
  let lastPalmScore = 0;
  let lastSeenT = -Infinity;
  let lastEmitT = -Infinity;

  function reset() { history = []; lastPalmT = -Infinity; lastPalmScore = 0; lastSeenT = -Infinity; lastEmitT = -Infinity; }

  function processFrame(frame) {
    const t = frame?.t;
    if (!Number.isFinite(t)) return [];
    const hands = validHands(frame);
    if (t - lastSeenT > config.missingHandResetMs) history = [];
    if (hands.length === 0) return [];

    const prev = history[history.length - 1];
    let hand;
    if (prev) {
      const near = nearestHand(hands, prev, LM.WRIST);
      hand = near.distance <= c.maxJump ? near.hand : null;
    }
    if (!hand) {
      // 没有可延续的轨迹：从一只张开的手开始新的轨迹
      hand = hands.find((h) => isGesture(h, 'Open_Palm', minScore));
      if (!hand) { history = []; return []; }
      history = [];
    }
    lastSeenT = t;
    if (isGesture(hand, 'Open_Palm', minScore)) { lastPalmT = t; lastPalmScore = hand.score; }

    const w = hand.landmarks[LM.WRIST];
    history.push({ t, x: w.x, y: w.y });
    while (history.length && t - history[0].t > c.maxSwipeDurationMs) history.shift();
    if (t - lastEmitT < cooldown) return [];

    // 在窗口内找一个起点，检查从起点到现在是不是一次「快速、笔直、向下」的挥动
    const end = history[history.length - 1];
    for (let i = 0; i < history.length - 1; i++) {
      const s = history[i];
      const dy = end.y - s.y;          // 图像坐标 y 向下为正
      if (dy < c.minDownwardDistance) continue;
      if (Math.abs(end.x - s.x) > dy * c.maxHorizontalRatio) continue;
      if (lastPalmT < s.t - c.palmMemoryMs) continue; // 挥手前没看到张开手掌
      let path = 0;
      for (let k = i + 1; k < history.length; k++) path += dist(history[k], history[k - 1]);
      if (dy / Math.max(path, 1e-6) < c.minStraightness) continue;
      lastEmitT = t;
      history = [];                   // 一次挥手只触发一次
      return [{ type: 'snow:toggle', timestamp: t, confidence: lastPalmScore }];
    }
    return [];
  }

  return { processFrame, reset };
}
