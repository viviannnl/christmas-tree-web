// F5 比心：两只手的食指尖碰在一起（心的上面凹口）、拇指尖碰在一起（心的下尖），
// 中间留出空洞。用关键点几何判断，不依赖 MediaPipe 的左右手标签。
// 姿势保持 300ms 触发一次；必须松开再比才能再次触发。

import { CONFIG } from '../config.js';
import { validHands, dist, handSize, LM } from './util.js';

/** 判断两只手是否组成心形；返回 0~1 的质量分，0 表示不是 */
export function heartScore(a, b, c = CONFIG.gestures.heart) {
  const A = a.landmarks, B = b.landmarks;
  const s = (handSize(A) + handSize(B)) / 2;
  const indexGap = dist(A[LM.INDEX_TIP], B[LM.INDEX_TIP]) / s;
  const thumbGap = dist(A[LM.THUMB_TIP], B[LM.THUMB_TIP]) / s;
  if (indexGap > c.maxTipGap || thumbGap > c.maxTipGap) return 0;

  const top = { x: (A[LM.INDEX_TIP].x + B[LM.INDEX_TIP].x) / 2, y: (A[LM.INDEX_TIP].y + B[LM.INDEX_TIP].y) / 2 };
  const bottom = { x: (A[LM.THUMB_TIP].x + B[LM.THUMB_TIP].x) / 2, y: (A[LM.THUMB_TIP].y + B[LM.THUMB_TIP].y) / 2 };
  // 心形是竖着的：食指汇合点在上（y 更小），拇指汇合点在下
  if ((bottom.y - top.y) / s < c.minHeartHeight) return 0;
  // 心中间要有空洞：每只手的食指尖和拇指尖要分开
  if (dist(A[LM.INDEX_TIP], A[LM.THUMB_TIP]) / s < c.minOpening) return 0;
  if (dist(B[LM.INDEX_TIP], B[LM.THUMB_TIP]) / s < c.minOpening) return 0;
  // 两只手分在心形的左右两侧
  const midX = (top.x + bottom.x) / 2;
  const wa = A[LM.WRIST].x - midX, wb = B[LM.WRIST].x - midX;
  if (Math.sign(wa) === Math.sign(wb)) return 0;
  if (Math.abs(A[LM.WRIST].x - B[LM.WRIST].x) / s < c.minWristSeparation) return 0;
  // 手腕应该在心形下半部分附近，而不是高高举在指尖上面（排除倒过来的形状）
  if (A[LM.WRIST].y < top.y || B[LM.WRIST].y < top.y) return 0;

  return Math.max(0.05, 1 - (indexGap + thumbGap) / (2 * c.maxTipGap));
}

export function createDetector(config = CONFIG.gestures) {
  const c = config.heart;
  let validSince = null;
  let lastValidT = -Infinity;
  let fired = false;       // 这次姿势已经触发过了
  let lastEmitT = -Infinity;
  let best = 0;

  function reset() { validSince = null; lastValidT = -Infinity; fired = false; lastEmitT = -Infinity; best = 0; }

  function processFrame(frame) {
    const t = frame?.t;
    if (!Number.isFinite(t)) return [];
    const hands = validHands(frame);
    let score = 0;
    if (hands.length === 2) score = heartScore(hands[0], hands[1], c);

    if (score > 0) {
      if (validSince === null || t - lastValidT > c.maxGapMs) { validSince = t; best = 0; }
      lastValidT = t;
      best = Math.max(best, score);
      if (!fired && t - validSince >= c.holdDurationMs && t - lastEmitT >= config.eventCooldownMs) {
        fired = true;
        lastEmitT = t;
        return [{ type: 'heart', timestamp: t, confidence: best }];
      }
    } else if (t - lastValidT > c.releaseMs) {
      validSince = null;
      fired = false;         // 真正松开了，允许下一次
    }
    return [];
  }

  return { processFrame, reset };
}
