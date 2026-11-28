// F3 画圈：伸出食指画一个完整的圆，每完成一圈发出一次 circle:loop。
// 跟踪食指尖（关键点 8）。做法：
//  1. 保留最近一段指尖轨迹，最小二乘拟合出圆心和半径
//  2. 半径太小（手抖）、太大、轨迹不像圆、相邻帧跳得太远 → 不算
//  3. 用 atan2 算每一帧绕圆心转了多少角度，处理 ±π 交界，按同一方向累加
//  4. 累计满 360° 且方向覆盖足够 → 发一次事件，然后减掉 360°（保留多出来的部分，方便连续画圈）

import { CONFIG } from '../config.js';
import { validHands, isGesture, isIndexPointing, nearestHand, dist, unwrap, fitCircle, LM } from './util.js';

const SECTORS = 12;

export function createDetector(config = CONFIG.gestures) {
  const c = config.circle;
  const minScore = config.minGestureScore;

  let points = [];       // {t, x, y}
  let acc = 0;           // 当前这一圈已累计的角度（带方向）
  let dir = 0;           // +1 / -1 / 0（还没确定方向）
  let back = 0;          // 反方向累计了多少
  let sectors = new Set();
  let lastMoveT = -Infinity;
  let lastEmitT = -Infinity;
  let loopStartT = null;

  function resetLoop() { acc = 0; dir = 0; back = 0; sectors = new Set(); loopStartT = null; }
  function reset() { points = []; resetLoop(); lastMoveT = -Infinity; lastEmitT = -Infinity; }

  function isPointing(h) {
    return isGesture(h, 'Pointing_Up', minScore) || (h.gesture !== 'Open_Palm' && h.gesture !== 'Closed_Fist' && isIndexPointing(h.landmarks));
  }

  function processFrame(frame) {
    const t = frame?.t;
    if (!Number.isFinite(t)) return [];
    const prev = points[points.length - 1];

    // 断开太久：轨迹作废
    if (prev && t - prev.t > c.maxGapMs) { points = []; resetLoop(); }

    const candidates = validHands(frame).filter(isPointing);
    if (candidates.length === 0) return [];
    const last = points[points.length - 1];
    const { hand } = nearestHand(candidates, last, LM.INDEX_TIP);
    const tip = hand.landmarks[LM.INDEX_TIP];
    const p = { t, x: tip.x, y: tip.y };

    // 突然跳动：不是在「画」，从这一点重新开始
    if (last && dist(p, last) > c.maxStepDistance) { points = [p]; resetLoop(); lastMoveT = t; return []; }

    if (last) {
      const dt = Math.max(1, t - last.t) / 1000;
      if (dist(p, last) / dt > c.minIdleSpeed) lastMoveT = t;
      else if (t - lastMoveT > c.idleResetMs) resetLoop(); // 停住不动，清零
    } else lastMoveT = t;

    points.push(p);
    while (points.length && t - points[0].t > c.fitWindowMs) points.shift();
    if (points.length < c.minFitPoints || !last) return [];

    const fit = fitCircle(points);
    if (!fit || fit.r < c.minRadius || fit.r > c.maxRadius || fit.error > c.maxFitError) {
      resetLoop();
      return [];
    }

    const angle = (q) => Math.atan2(q.y - fit.cy, q.x - fit.cx);
    const sectorOf = (a) => Math.floor(((a + Math.PI) / (2 * Math.PI)) * SECTORS) % SECTORS;
    const a1 = angle(p);
    const d = unwrap(a1 - angle(last));
    if (Math.abs(d) > c.maxStepAngle) { resetLoop(); return []; } // 一步转太多 = 跳动

    if (dir === 0) {
      // 第一次能估计出圆：把窗口里已有轨迹转过的角度补算进来（不然开头那一段会被丢掉）
      let sum = 0;
      const secs = new Set();
      for (let i = 1; i < points.length; i++) {
        const step = unwrap(angle(points[i]) - angle(points[i - 1]));
        if (Math.abs(step) > c.maxStepAngle) { sum = 0; secs.clear(); continue; }
        sum += step;
        if (Math.abs(step) > 0.01) secs.add(sectorOf(angle(points[i])));
      }
      if (Math.abs(sum) > 0.3) { dir = Math.sign(sum); acc = Math.abs(sum); sectors = secs; loopStartT = points[0].t; }
    } else {
      if (Math.sign(d) === dir || d === 0) { acc += Math.abs(d); back = Math.max(0, back - Math.abs(d)); }
      else {
        back += Math.abs(d);
        acc -= Math.abs(d);
        if (back > c.reverseToleranceRad) { resetLoop(); return []; } // 改方向了
      }
      sectors.add(sectorOf(a1));
    }

    if (acc >= c.minLoopAngle) {
      const coverage = sectors.size / SECTORS;
      if (coverage >= c.minCoverage && t - lastEmitT >= c.minLoopIntervalMs) {
        lastEmitT = t;
        acc -= c.minLoopAngle;        // 保留多出来的角度，下一圈接着算
        sectors = new Set([sectorOf(a1)]);
        loopStartT = t;
        const conf = Math.max(0, Math.min(1, 1 - fit.error)) * (Number.isFinite(hand.score) ? hand.score : 1);
        return [{ type: 'circle:loop', timestamp: t, confidence: conf }];
      }
      if (coverage < c.minCoverage) { acc = 0; sectors = new Set(); }
    }
    return [];
  }

  return { processFrame, reset };
}
