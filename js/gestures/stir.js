// F3 搅拌：手不动，朝下的食指像搅汤一样画小圈。一次搅拌（约 1.5 圈）发出一个 circle:loop；
// 继续搅不会重复触发，停下来（约 0.8 秒）之后再搅才算新的一次。
//
// 只看「指尖相对食指根（5 号点）」的位置，并除以手掌尺寸：整只手/胳膊一起动不算，手离镜头远近也不影响。
//
// 怎么认出「搅拌」（第一版用「累计转过 360°」，真人录制发现前后方向的信号太乱，经常被打断，所以改成下面这样）：
//   1. 指尖左右来回摆：每摆过一次中线（带滞回，防抖）= 半圈。连续 3 次（约 1.5 圈），节奏合理 → 是在搅
//   2. 而且是在「转」而不是左右摆：转圈时「前后」比左右位置落后 90°，也就是「前后」和「左右的速度」相关。
//      「前后」来自 MediaPipe 的深度 z 和指尖上下起伏 y（相机在上方时近处偏下）；只是左右摆手指时两者都不相关
//
// 姿势：食指伸直并朝下（指根→指尖的方向接近正下方），无名指和小指弯曲。
// 不依赖 MediaPipe 的手势分类（它没有「指向下」这个类别；真人录制里多数帧被标成 Thumb_Down 或 None）。

import { CONFIG } from '../config.js';
import { validHands, nearestHand, dist, unwrap, LM } from './util.js';

/** 手掌尺寸：几段骨架长度的平均，比单一一段更不怕抖动 */
export function palmScale(lm) {
  return (dist(lm[0], lm[5]) + dist(lm[0], lm[9]) + dist(lm[0], lm[13]) + dist(lm[0], lm[17]) + dist(lm[5], lm[17]) * 1.4) / 5;
}

/** 食指朝下：食指伸直、方向朝下；无名指、小指弯曲（中指随意，搅拌时很多人不会完全弯下去） */
export function isPointingDown(lm, minDownCos = CONFIG.gestures.stir.minDownCos) {
  const w = lm[LM.WRIST];
  const ext = dist(lm[LM.INDEX_TIP], w) > dist(lm[LM.INDEX_PIP], w) * 1.12;
  const curled = (tip, pip) => dist(lm[tip], w) < dist(lm[pip], w) * 1.05;
  if (!ext || !curled(LM.RING_TIP, LM.RING_PIP) || !curled(LM.PINKY_TIP, LM.PINKY_PIP)) return false;
  const dx = lm[LM.INDEX_TIP].x - lm[LM.INDEX_MCP].x, dy = lm[LM.INDEX_TIP].y - lm[LM.INDEX_MCP].y;
  const len = Math.hypot(dx, dy);
  return len > 1e-4 && dy / len >= minDownCos; // 图像坐标 y 向下为正
}

/** 皮尔逊相关系数 */
function corr(a, b) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { const da = a[i] - ma, db = b[i] - mb; sab += da * db; saa += da * da; sbb += db * db; }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
}

/** 稳健的「中心和半幅」：用 5% / 95% 分位数，不受手停顿（同一个位置很多点）和个别噪点影响 */
function span(arr, key) {
  const v = arr.map((p) => p[key]).sort((a, b) => a - b);
  const lo = v[Math.floor((v.length - 1) * 0.05)], hi = v[Math.ceil((v.length - 1) * 0.95)];
  return { mid: (lo + hi) / 2, half: Math.max(1e-6, (hi - lo) / 2) };
}

export function createDetector(config = CONFIG.gestures) {
  const c = config.stir;

  let points = [];       // {t, x, y, z}  指尖相对指根的位置（单位 = 手掌尺寸），都经过轻微平滑
  let lastAbs = null;    // 上一帧指尖的画面坐标（多只手时用来跟踪同一只手）
  let smooth = null;     // 指数平滑的状态（三个信号用同一个时间常数，相位不会错开）
  let side = 0;          // 指尖现在在中线的哪一边（-1 左 / +1 右 / 0 还不知道）
  let lastFlipT = null;  // 上一次摆过中线（或第一次确定在哪一边）的时间
  let flips = [];        // 最近几次换边的时间（包括第一次确定在哪一边）
  let swings = [];       // 最近的「半圈」：[{t, ok}]，ok = 最近一整个来回里「前后」和「左右」的相位关系像在转圈（null = 还不到一个来回）
  let armed = true;              // 一次搅拌只触发一次：触发后解除，停下来以后才重新上膛
  let lastActivityT = -Infinity; // 最后一次看到「朝下的食指在动」的时间

  function clearTrack() { points = []; smooth = null; lastAbs = null; side = 0; lastFlipT = null; flips = []; swings = []; }
  function reset() { clearTrack(); armed = true; lastActivityT = -Infinity; }

  /** 相位检查：从 from 到现在（正好一整个来回），「前后」信号和左右速度是否相关（像在转圈）。
   *  用整个来回而不是固定时间窗：只是左右摆手指时，上下起伏是两倍频率，在整个来回里正好抵消，不会碰巧「相关」 */
  function phaseOK(from) {
    const idx = [], vx = [];
    for (let i = 2; i < points.length - 2; i++) {
      if (points[i].t < from) continue;
      idx.push(i);
      vx.push((points[i + 2].x - points[i - 2].x) / Math.max(1, points[i + 2].t - points[i - 2].t));
    }
    if (idx.length < c.minPoints / 2) return false;
    // 两个「前后」信号（y 和 -z）各自按和左右速度的相关程度加权；没用的那个（比如相机平视时的 y）权重自动变成 0。
    // 相关的正负号同时解决了「相机在上方还是下方」（y 的方向会反过来）和顺时针 / 逆时针。
    const channels = [];
    const seg = points.filter((q) => q.t >= from);
    const xHalf = span(seg, 'x').half;
    for (const [key, flip, minHalf] of [['y', 1, c.minDepthY], ['z', -1, c.minDepthZ]]) {
      const sp = span(seg, key);
      if (sp.half < minHalf * 0.5) continue;
      const r = corr(idx.map((i) => flip * points[i][key]), vx);
      if (Math.abs(r) < c.minChannelCorr) continue;
      channels.push({ key, flip, sp, w: r * r * Math.min(1, sp.half / minHalf), sign: Math.sign(r),
        // 真正转圈时，「前后」的幅度和左右差不多（真人录制约 0.3~0.5 倍）；只是左右摆时上下只有一点点变化
        strong: sp.half >= minHalf && sp.half >= c.minDepthRatio * xHalf });
    }
    if (!channels.some((ch) => ch.strong)) return false; // 没有可靠的「远近」信号 → 只是左右摆
    const wsum = channels.reduce((a, ch) => a + ch.w, 0);
    const depth = (p) => {
      let d = 0;
      for (const ch of channels) d += ch.w * ch.sign * ch.flip * (p[ch.key] - ch.sp.mid) / ch.sp.half;
      return d / wsum;
    };
    return Math.abs(corr(idx.map((i) => depth(points[i])), vx)) >= c.minPhaseCorr;
  }

  function processFrame(frame) {
    const t = frame?.t;
    if (!Number.isFinite(t)) return [];
    if (!armed && t - lastActivityT > c.rearmMs) armed = true; // 停下来了 → 下一次搅拌可以再触发
    const prev = points[points.length - 1];
    if (prev && t - prev.t > c.maxGapMs) clearTrack(); // 手丢失太久，重来

    const candidates = validHands(frame).filter((h) => isPointingDown(h.landmarks, c.minDownCos));
    if (candidates.length === 0) return [];
    const { hand } = nearestHand(candidates, lastAbs, LM.INDEX_TIP);
    const lm = hand.landmarks;
    const tip = lm[LM.INDEX_TIP], mcp = lm[LM.INDEX_MCP], ps = palmScale(lm);
    const raw = { x: (tip.x - mcp.x) / ps, y: (tip.y - mcp.y) / ps, z: ((tip.z ?? 0) - (mcp.z ?? 0)) / ps };
    const last = points[points.length - 1];
    if (last && dist(raw, last) > c.maxStepDistance) clearTrack(); // 突然跳动（换了一只手 / 识别出错）
    lastAbs = { x: tip.x, y: tip.y };
    if (!smooth) smooth = { ...raw };
    else {
      const k = 1 - Math.exp(-Math.max(1, t - points[points.length - 1].t) / c.smoothMs);
      smooth.x += (raw.x - smooth.x) * k; smooth.y += (raw.y - smooth.y) * k; smooth.z += (raw.z - smooth.z) * k;
    }
    const p = { t, ...smooth };
    points.push(p);
    while (points.length && t - points[0].t > c.windowMs) points.shift();

    // 「在动吗」：和大约 200ms 前的位置比（相邻两帧比会被关键点抖动骗到）
    let ref = p;
    for (let i = points.length - 1; i >= 0 && t - points[i].t <= 200; i--) ref = points[i];
    if (t - ref.t < 100 || dist(p, ref) / ((t - ref.t) / 1000) > c.minIdleSpeed) lastActivityT = t;

    if (points.length < c.minPoints) return [];
    const sx = span(points, 'x');
    if (sx.half < c.minAmplitudeX || sx.half > c.maxAmplitudeX) { side = 0; lastFlipT = null; flips = []; swings = []; return []; }

    // 摆过中线（带滞回：要越过「中线 ± 半幅 × swingHysteresis」才算换边，防止在中线附近抖）
    const u = (p.x - sx.mid) / sx.half;
    const now = u > c.swingHysteresis ? 1 : u < -c.swingHysteresis ? -1 : 0;
    if (now !== 0 && now !== side) {
      if (side !== 0) {
        const dur = t - lastFlipT;
        if (dur < c.minHalfCycleMs || dur > c.maxHalfCycleMs) { swings = []; flips = [lastFlipT]; } // 节奏不对（太快是抖动，太慢不像搅拌）
        const from = flips.length >= 2 ? flips[flips.length - 2] : null; // 两次换边之前 = 一整个来回
        swings.push({ t, ok: from === null ? null : phaseOK(from) });
      }
      side = now; lastFlipT = t;
      flips.push(t);
      if (flips.length > 4) flips.shift();
    }
    if (lastFlipT !== null && t - lastFlipT > c.maxHalfCycleMs) { swings = []; flips = flips.slice(-1); } // 停在一边太久
    while (swings.length > 4) swings.shift();

    // 至少摆过 minSwings 次，最近一个来回像在转圈，而且判断过的来回里不像的不超过一半
    const judged = swings.filter((w) => w.ok !== null);
    if (swings.length >= c.minSwings && swings[swings.length - 1].ok && judged.filter((w) => w.ok).length * 2 > judged.length) {
      swings = []; flips = flips.slice(-1);
      if (!armed) return [];          // 这次搅拌已经触发过了，继续搅不重复触发
      armed = false; lastActivityT = t;
      return [{ type: 'circle:loop', timestamp: t, confidence: 0.9 }];
    }
    return [];
  }

  return { processFrame, reset };
}
