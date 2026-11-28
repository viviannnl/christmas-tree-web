// 手势模块共用的小工具（纯函数）。
// MediaPipe 手部 21 个关键点：0 手腕；4 拇指尖；5/9/13/17 各指根；8/12/16/20 各指尖。

export const LM = Object.freeze({
  WRIST: 0, THUMB_TIP: 4, INDEX_MCP: 5, INDEX_PIP: 6, INDEX_TIP: 8,
  MIDDLE_MCP: 9, MIDDLE_PIP: 10, MIDDLE_TIP: 12, RING_PIP: 14, RING_TIP: 16, PINKY_MCP: 17, PINKY_PIP: 18, PINKY_TIP: 20
});

const finitePoint = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);

/** 这只手的数据能不能用：21 个点齐全且都是有效数字 */
export function isValidHand(hand) {
  return !!hand && Array.isArray(hand.landmarks) && hand.landmarks.length === 21 && hand.landmarks.every(finitePoint);
}

export function validHands(frame) {
  return Array.isArray(frame?.hands) ? frame.hands.filter(isValidHand) : [];
}

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** 手掌尺寸：手腕到中指根的距离。用来让阈值不受手离镜头远近的影响 */
export function handSize(lm) {
  return Math.max(1e-4, dist(lm[LM.WRIST], lm[LM.MIDDLE_MCP]));
}

/** 手势分类是否是指定名字且分数够高 */
export function isGesture(hand, name, minScore) {
  return hand.gesture === name && (Number.isFinite(hand.score) ? hand.score : 0) >= minScore;
}

/** 用几何判断「只伸出食指」：食指伸直，中指/无名指/小指弯曲。
 *  画圈时手指方向会变，MediaPipe 的 Pointing_Up 分类不一定稳定，所以用几何做补充。 */
export function isIndexPointing(lm) {
  const w = lm[LM.WRIST];
  const ext = (tip, pip) => dist(lm[tip], w) > dist(lm[pip], w) * 1.15;
  const curled = (tip, pip) => dist(lm[tip], w) < dist(lm[pip], w) * 1.05;
  return ext(LM.INDEX_TIP, LM.INDEX_PIP) &&
    curled(LM.MIDDLE_TIP, LM.MIDDLE_PIP) && curled(LM.RING_TIP, LM.RING_PIP) && curled(LM.PINKY_TIP, LM.PINKY_PIP);
}

const FINGERS = [[LM.INDEX_TIP, LM.INDEX_PIP], [LM.MIDDLE_TIP, LM.MIDDLE_PIP], [LM.RING_TIP, LM.RING_PIP], [LM.PINKY_TIP, LM.PINKY_PIP]];

/** 几何上是拳头：四根手指都弯着（指尖比第二关节离手腕更近）。
 *  MediaPipe 偶尔会把「食指朝下」之类的手也标成 Closed_Fist，用几何再确认一次 */
export function isFistShape(lm) {
  const w = lm[LM.WRIST];
  return FINGERS.every(([tip, pip]) => dist(lm[tip], w) < dist(lm[pip], w) * 1.08);
}

/** 几何上是张开的手：至少 3 根手指伸直 */
export function isOpenShape(lm) {
  const w = lm[LM.WRIST];
  return FINGERS.filter(([tip, pip]) => dist(lm[tip], w) > dist(lm[pip], w) * 1.1).length >= 3;
}

/** 从多只手里挑出离上一个跟踪点最近的那只（简单的跨帧跟踪） */
export function nearestHand(hands, prevPoint, landmarkIndex) {
  let best = null, bestD = Infinity;
  for (const h of hands) {
    const d = prevPoint ? dist(h.landmarks[landmarkIndex], prevPoint) : 0;
    if (d < bestD) { bestD = d; best = h; }
  }
  return { hand: best, distance: bestD };
}

/** 把角度差限制在 (-π, π]，处理 ±π 交界处的跳变 */
export function unwrap(d) {
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** 最小二乘拟合圆（Kåsa 方法）。返回 {cx, cy, r, error}，error 是平均径向误差 ÷ 半径 */
export function fitCircle(points) {
  const n = points.length;
  if (n < 3) return null;
  let mx = 0, my = 0;
  for (const p of points) { mx += p.x; my += p.y; }
  mx /= n; my /= n;
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const p of points) {
    const u = p.x - mx, v = p.y - my;
    suu += u * u; svv += v * v; suv += u * v;
    suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-12) return null; // 点几乎在一条直线上
  const a = 0.5 * (suuu + suvv), b = 0.5 * (svvv + svuu);
  const uc = (a * svv - b * suv) / det;
  const vc = (b * suu - a * suv) / det;
  const cx = uc + mx, cy = vc + my;
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n);
  let err = 0;
  for (const p of points) err += Math.abs(Math.hypot(p.x - cx, p.y - cy) - r);
  return { cx, cy, r, error: r > 0 ? err / n / r : Infinity };
}
