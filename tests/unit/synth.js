// 合成手势数据生成器：不用摄像头，造出逼真的 21 关键点手部序列。
// 坐标是「镜像后的手势坐标」（和 toGestureFrame 的输出一样）；要写成回放文件时用 toRawRecording 转回原始坐标。
//
// 为了不让测试数据「迎合」实现，这里模拟了真实摄像头的各种毛病：
//  - 关键点抖动（noise）
//  - 帧率不稳定（fps + jitter），15~60 FPS
//  - MediaPipe 分类偶尔掉成 None（dropout）
//  - 手偶尔整帧丢失（visibility）
//  - 分数在 0.6~0.97 之间浮动

// ---------- 可复现的随机数 ----------
export function createRng(seed = 1) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = () => next();
  rng.range = (lo, hi) => lo + (hi - lo) * next();
  rng.int = (lo, hi) => Math.floor(rng.range(lo, hi + 1));
  rng.pick = (arr) => arr[Math.floor(next() * arr.length)];
  rng.chance = (p) => next() < p;
  rng.gauss = (sigma = 1) => {
    const u = Math.max(1e-9, next()), v = next();
    return sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return rng;
}

// ---------- 手的骨架（单位 = 手掌尺寸，手指朝上 = -y） ----------
const OPEN = [
  [0, 0],
  [-0.35, -0.2], [-0.6, -0.45], [-0.8, -0.7], [-0.95, -0.92],      // 拇指 1-4
  [-0.3, -0.95], [-0.33, -1.35], [-0.35, -1.6], [-0.36, -1.82],    // 食指 5-8
  [0, -1.0], [0, -1.45], [0, -1.72], [0, -1.95],                   // 中指 9-12
  [0.27, -0.95], [0.29, -1.36], [0.3, -1.6], [0.31, -1.8],         // 无名指 13-16
  [0.5, -0.85], [0.55, -1.15], [0.58, -1.33], [0.6, -1.5]          // 小指 17-20
];

function curl(pts, mcp) {
  const [mx, my] = pts[mcp];
  pts[mcp + 1] = [mx, my - 0.3];
  pts[mcp + 2] = [mx + 0.02, my - 0.12];
  pts[mcp + 3] = [mx + 0.03, my + 0.06];
}

function posePoints(pose) {
  const p = OPEN.map((q) => [...q]);
  if (pose === 'open') return p;
  if (pose === 'fist' || pose === 'pointing' || pose === 'heartSide') {
    for (const m of [9, 13, 17]) curl(p, m);
    if (pose === 'fist') { curl(p, 5); p[3] = [-0.4, -0.65]; p[4] = [-0.12, -0.78]; }
    if (pose === 'pointing') { p[3] = [-0.45, -0.6]; p[4] = [-0.22, -0.72]; }
    return p;
  }
  if (pose === 'snapReady') { // 准备打响指：拇指尖顶住中指尖，中指伸在前面（不是握拳），无名指、小指弯着
    for (const m of [13, 17]) curl(p, m);
    p[2] = [-0.55, -0.45]; p[3] = [-0.6, -0.85]; p[4] = [-0.46, -1.24];
    p[10] = [-0.1, -1.38]; p[11] = [-0.3, -1.45]; p[12] = [-0.44, -1.3];
    return p;
  }
  if (pose === 'snapDone') { // 刚打完响指：中指拍进掌心，拇指甩向前方
    for (const m of [9, 13, 17]) curl(p, m);
    p[3] = [-0.75, -0.95]; p[4] = [-0.8, -1.3];
    return p;
  }
  if (pose === 'half') { // 半张开（握拳和张手之间的过渡）
    return OPEN.map(([x, y], i) => (i === 0 ? [x, y] : [x * 0.85, y * 0.75]));
  }
  throw new Error(`unknown pose ${pose}`);
}

const GESTURE_OF = { open: 'Open_Palm', fist: 'Closed_Fist', pointing: 'Pointing_Up', half: 'None', heartSide: 'None', snapReady: 'None', snapDone: 'None' };

/**
 * 生成一只手。x,y：手腕位置（归一化）；size：手掌尺寸（归一化，常见 0.07~0.15）；
 * angle：整只手的旋转（弧度，0 = 手指朝上）。
 */
export function makeHand({ pose = 'open', x = 0.5, y = 0.7, size = 0.1, angle = 0, rng = createRng(1), noise = 0.003,
  gesture, score, dropout = 0, handedness = 'Right', mirror = false, override } = {}) {
  const pts = posePoints(pose);
  if (override) for (const [i, q] of Object.entries(override)) pts[i] = q;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const landmarks = pts.map(([px, py]) => {
    const qx = mirror ? -px : px;
    return {
      x: x + (qx * cos - py * sin) * size + rng.gauss(noise),
      y: y + (qx * sin + py * cos) * size + rng.gauss(noise),
      z: rng.gauss(0.01)
    };
  });
  let g = gesture ?? GESTURE_OF[pose];
  let s = score ?? rng.range(0.6, 0.97);
  if (dropout > 0 && rng.chance(dropout)) { g = 'None'; s = rng.range(0.3, 0.6); }
  return { landmarks, handedness, gesture: g, score: s };
}

/** 不稳定的时间轴：平均 fps，每帧间隔有 ±jitter 的抖动 */
export function timeline(rng, { fps = 30, jitter = 0.2, durationMs = 1000, start = 0 } = {}) {
  const out = [];
  const base = 1000 / fps;
  for (let t = start; t <= start + durationMs; t += base * (1 + rng.range(-jitter, jitter))) out.push(t);
  return out;
}

const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

/** 把关键帧描述（每个时刻一个函数）变成帧序列，并加上「手偶尔整帧丢失」 */
function render(rng, { fps, jitter, visibility = 1, start = 0 }, segments) {
  const frames = [];
  let t0 = start;
  for (const seg of segments) {
    const times = timeline(rng, { fps, jitter, durationMs: seg.ms, start: t0 });
    for (const t of times) {
      const u = seg.ms > 0 ? Math.min(1, (t - t0) / seg.ms) : 1;
      const hands = rng.chance(visibility) ? seg.hands(u, t) : [];
      frames.push({ t, hands });
    }
    t0 = times.length ? times[times.length - 1] + 1000 / fps : t0 + seg.ms;
  }
  return frames;
}

function common(o = {}) {
  const rng = o.rng ?? createRng(o.seed ?? 1);
  return {
    rng,
    fps: o.fps ?? 30,
    jitter: o.jitter ?? 0.2,
    noise: o.noise ?? 0.003,
    dropout: o.dropout ?? 0,
    visibility: o.visibility ?? 1,
    size: o.size ?? 0.1,
    x: o.x ?? 0.5,
    y: o.y ?? 0.7,
    angle: o.angle ?? 0,
    start: o.start ?? 0
  };
}

// ======================= 场景 =======================

/** F1：握拳 → 过 delayMs 后张开手掌 */
export function fistToOpen(o = {}) {
  const c = common(o);
  const hand = (pose, extra = {}) => () => [makeHand({ ...c, pose, ...extra })];
  const segs = [
    { ms: o.preMs ?? 200, hands: hand('half', { gesture: 'None' }) },
    { ms: o.fistHoldMs ?? 300, hands: hand('fist', { dropout: c.dropout }) },
    { ms: Math.max(0, (o.delayMs ?? 500) - 40), hands: hand('half', { gesture: 'None' }) },
    { ms: o.openHoldMs ?? 400, hands: hand('open', { dropout: c.dropout }) }
  ];
  if (o.missingMs) segs.splice(2, 1, { ms: o.missingMs, hands: () => [] }, { ms: Math.max(0, (o.delayMs ?? 500) - o.missingMs - 40), hands: hand('half', { gesture: 'None' }) });
  return render(c.rng, c, segs);
}

/** 保持某个姿势不动（可以加缓慢漂移） */
export function hold(o = {}) {
  const c = common(o);
  const drift = o.drift ?? 0;
  return render(c.rng, c, [{
    ms: o.durationMs ?? 1500,
    hands: (u) => [makeHand({ ...c, pose: o.pose ?? 'open', x: c.x + drift * Math.sin(u * 6), y: c.y + drift * Math.cos(u * 5) })]
  }]);
}

/** F2：挥手。dx, dy 是手腕位移（归一化，y 向下为正） */
export function swipe(o = {}) {
  const c = common(o);
  const dx = o.dx ?? 0, dy = o.dy ?? 0.35;
  const pose = o.pose ?? 'open';
  const blur = o.blurDropout ?? 0.5; // 快速移动时分类掉成 None 的概率
  const at = (u) => ({ x: c.x + dx * ease(u), y: c.y + dy * ease(u) });
  return render(c.rng, c, [
    { ms: o.preMs ?? 300, hands: () => [makeHand({ ...c, pose, dropout: c.dropout })] },
    { ms: o.durationMs ?? 250, hands: (u) => [makeHand({ ...c, pose, ...at(u), dropout: Math.max(c.dropout, blur) })] },
    { ms: o.postMs ?? 300, hands: () => [makeHand({ ...c, pose, ...at(1), dropout: c.dropout })] }
  ]);
}

/**
 * F3：指尖画圈。radius：圆半径；loops：圈数（可以是小数，0.5 = 半圈）；
 * direction：1 顺时针 / -1 逆时针（屏幕上看）；wobble：半径不规则程度。
 */
export function circle(o = {}) {
  const c = common(o);
  const radius = o.radius ?? 0.12, loops = o.loops ?? 1, loopMs = o.loopMs ?? 900;
  const dirn = o.direction ?? 1;
  const cx = o.cx ?? 0.5, cy = o.cy ?? 0.45;
  const a0 = o.startAngle ?? c.rng.range(0, Math.PI * 2);
  const wobble = o.wobble ?? 0;
  const pose = o.pose ?? 'pointing';
  const wobblePhase = c.rng.range(0, 6);
  // 让指尖（关键点 8）落在圆上：先算出指尖相对手腕的偏移
  const probe = makeHand({ pose, x: 0, y: 0, size: c.size, angle: c.angle, noise: 0, rng: createRng(1) });
  const off = probe.landmarks[8];
  const tipAt = (u) => {
    const a = a0 + dirn * u * loops * Math.PI * 2;
    const r = radius * (1 + wobble * Math.sin(3 * a + wobblePhase));
    return { x: cx + r * Math.cos(a) - off.x, y: cy + r * Math.sin(a) - off.y };
  };
  return render(c.rng, c, [
    { ms: o.preMs ?? 250, hands: () => [makeHand({ ...c, pose, ...tipAt(0), dropout: c.dropout })] },
    { ms: loopMs * loops, hands: (u) => [makeHand({ ...c, pose, ...tipAt(u), dropout: c.dropout })] },
    { ms: o.postMs ?? 300, hands: () => [makeHand({ ...c, pose, ...tipAt(1), dropout: c.dropout })] }
  ]);
}

/**
 * F3（新）：食指朝下「搅拌」。指尖在水平面上转圈，摄像头从正面看到的是：
 *   x 左右摆动（半径 radius）；y 只有一点点起伏（透视，ky = 0~0.5，相机在上方为正）；
 *   手的大小随远近变化（ks = 0~0.3，靠近镜头时变大）。
 * ky=0 且 ks=0 就是纯粹的左右晃动（反例）。
 * pose 默认 'pointing'，angle 默认 π（手指朝下）。
 */
/**
 * F3 搅拌：手基本不动，朝下的食指画一个小圆锥（指尖在水平面上转圈）。
 *  tilt：手指偏离竖直的角度（弧度，圆锥的半角）；elev：相机仰俯（正 = 相机在手上方，近处的指尖在画面里偏下）；
 *  zScale：MediaPipe 深度 z 对前后的响应程度（0 = 完全没有深度信号）；zNoise：深度的额外噪声；
 *  follow：手跟着手指一起晃的比例（真人很难让手完全不动）；
 *  mode：'cone' 正常搅拌 / 'wiggle' 只是左右摆手指 / 'nod' 只是前后点手指 / 'arm' 整只手画圈、手指不动
 */
export function stir(o = {}) {
  const c = common({ angle: Math.PI, ...o });
  const loops = o.loops ?? 1, loopMs = o.loopMs ?? 1000, dirn = o.direction ?? 1;
  const tilt = o.tilt ?? 0.5, elev = o.elev ?? 0.3, zScale = o.zScale ?? 1, zNoise = o.zNoise ?? 0.004;
  const follow = o.follow ?? 0.1, mode = o.mode ?? 'cone', armRadius = o.armRadius ?? 0.08;
  const wx = o.cx ?? 0.5, wy = o.cy ?? 0.45;   // 手腕位置（手指朝下，所以手腕在上面）
  const a0 = o.startAngle ?? c.rng.range(0, Math.PI * 2);
  const pose = o.pose ?? 'pointing';
  const labels = o.labels ?? [['None', 0.7], ['Closed_Fist', 0.15], ['Pointing_Up', 0.15]];
  const label = () => { let r = c.rng(); for (const [g, p] of labels) { if ((r -= p) <= 0) return g; } return 'None'; };
  const SEG = [0.4, 0.65, 0.87];                 // 食指 6/7/8 号点离指根的距离（手掌尺寸）
  const u = { x: Math.sin(c.angle), y: -Math.cos(c.angle) }; // 手指朝向（画面里）
  const v = { x: Math.cos(c.angle), y: Math.sin(c.angle) };  // 和手指垂直的横向
  let tremX = 0, tremY = 0;
  const handAt = (w) => {
    const phase = a0 + dirn * w * loops * Math.PI * 2;
    // 手指方向：沿 u 的分量、横向分量、朝镜头的分量
    let side, depth;
    if (mode === 'wiggle') { side = Math.sin(tilt * Math.sin(phase)); depth = 0; }
    else if (mode === 'nod') { side = 0; depth = Math.sin(tilt * Math.sin(phase)); }
    else if (mode === 'arm') { side = 0; depth = 0; }
    else { side = Math.sin(tilt) * Math.cos(phase); depth = Math.sin(tilt) * Math.sin(phase); }
    const along = Math.sqrt(Math.max(0, 1 - side * side - depth * depth));
    tremX += c.rng.gauss(0.0015) - tremX * 0.1; tremY += c.rng.gauss(0.0015) - tremY * 0.1;
    let hx = wx + tremX + follow * side * c.size, hy = wy + tremY;
    if (mode === 'arm') { hx += armRadius * Math.cos(phase); hy += armRadius * 0.3 * Math.sin(phase); }
    const hand = makeHand({ ...c, pose, x: hx, y: hy, gesture: label(), score: c.rng.range(0.4, 0.85) });
    if (pose !== 'pointing') return hand;
    const m = hand.landmarks[5];
    // 画面 y：沿手指的分量 * cos(elev)，加上「朝镜头」分量 * sin(elev)（相机在上方时近处偏下）
    const ix = u.x * along + v.x * side, iy = (u.y * along + v.y * side) * Math.cos(elev) + depth * Math.sin(elev);
    SEG.forEach((len, k) => {
      hand.landmarks[6 + k] = {
        x: m.x + ix * len * c.size + c.rng.gauss(c.noise),
        y: m.y + iy * len * c.size + c.rng.gauss(c.noise),
        z: m.z - depth * zScale * len * c.size + c.rng.gauss(zNoise)
      };
    });
    return hand;
  };
  return render(c.rng, c, [
    { ms: o.preMs ?? 250, hands: () => [handAt(0)] },
    { ms: loopMs * loops, hands: (w) => [handAt(w)] },
    { ms: o.postMs ?? 300, hands: () => [handAt(1)] }
  ]);
}

export function heartHand({ cx, cy, s, side, rng, noise, tilt = 0, gap = 0 }) {
  // 目标：食指尖在心形顶部中间，拇指尖在心形底部中间（gap 让两手的指尖分开）
  const top = { x: cx + side * (0.08 * s + gap / 2), y: cy - 0.9 * s };
  const bottom = { x: cx + side * (0.08 * s + gap / 2), y: cy + 0.95 * s };
  const wrist = { x: cx + side * (1.55 * s + gap / 2), y: cy + 1.25 * s };
  const angle = side * -0.55 + tilt; // 手指往中间斜
  const h = makeHand({ pose: 'heartSide', x: wrist.x, y: wrist.y, size: s, angle, rng, noise, mirror: side > 0,
    gesture: rng.chance(0.7) ? 'None' : rng.pick(['Open_Palm', 'Thumb_Up', 'ILoveYou']), score: rng.range(0.4, 0.8),
    handedness: side < 0 ? 'Right' : 'Left' });
  const L = h.landmarks;
  // 食指：从指根弯成弧线到 top；拇指：从根部弯到 bottom
  const arc = (from, to, k, bulge) => {
    const mx = from.x + (to.x - from.x) * k, my = from.y + (to.y - from.y) * k;
    const nx = -(to.y - from.y), ny = to.x - from.x; const n = Math.hypot(nx, ny) || 1;
    const b = bulge * Math.sin(Math.PI * k) * side;
    return { x: mx + (nx / n) * b + rng.gauss(noise), y: my + (ny / n) * b + rng.gauss(noise), z: 0 };
  };
  const i5 = L[5], t1 = L[1];
  L[6] = arc(i5, top, 0.4, 0.35 * s); L[7] = arc(i5, top, 0.72, 0.35 * s); L[8] = { x: top.x + rng.gauss(noise), y: top.y + rng.gauss(noise), z: 0 };
  L[2] = arc(t1, bottom, 0.35, -0.2 * s); L[3] = arc(t1, bottom, 0.7, -0.2 * s); L[4] = { x: bottom.x + rng.gauss(noise), y: bottom.y + rng.gauss(noise), z: 0 };
  return h;
}

/** F5：两手从分开 → 合成心形 → 保持 holdMs → 分开 */
export function heart(o = {}) {
  const c = common(o);
  const s = o.size ?? 0.1;
  const cx = o.cx ?? 0.5, cy = o.cy ?? 0.5;
  const gap = o.gap ?? 0; // >0 = 两手指尖没碰上
  const pair = (g) => [heartHand({ cx, cy, s, side: -1, rng: c.rng, noise: c.noise, gap: g, tilt: o.tilt ?? 0 }),
    heartHand({ cx, cy, s, side: 1, rng: c.rng, noise: c.noise, gap: g, tilt: -(o.tilt ?? 0) })];
  return render(c.rng, c, [
    { ms: o.approachMs ?? 300, hands: (u) => pair(gap + (1 - u) * 3 * s) },
    { ms: o.holdMs ?? 600, hands: () => pair(gap) },
    { ms: o.releaseMs ?? 400, hands: (u) => pair(gap + u * 3 * s) }
  ]);
}

/** 两只手（任意姿势）放在一起，用来做「靠近但不是比心」的反例 */
export function twoHands(o = {}) {
  const c = common(o);
  const s = o.size ?? 0.1;
  const sep = o.separation ?? 1.6; // 两手腕横向距离（以手掌尺寸为单位）
  return render(c.rng, c, [{
    ms: o.durationMs ?? 1200,
    hands: () => [
      makeHand({ ...c, pose: o.poseA ?? 'open', x: 0.5 - (sep / 2) * s, y: o.y ?? 0.6, size: s, angle: o.angleA ?? 0.2 }),
      makeHand({ ...c, pose: o.poseB ?? 'open', x: 0.5 + (sep / 2) * s, y: o.y ?? 0.6, size: s, angle: o.angleB ?? -0.2, mirror: true })
    ]
  }]);
}

/**
 * 打响指：（可选）放松的手 → 拇指和中指捏住保持 readyMs → 「啪」一下变成 snapDone → 保持 afterMs。
 * 返回 { frames, audio }：audio 是麦克风听到的「啪」，时间已经是帧的时钟。
 *  audioOffset：声音时间相对「画面里真正打响的时刻」的偏差（摄像头和麦克风的时钟误差，可正可负）
 *  withAudio=false：没有声音（没打响）；snap=false：只捏住、不打（但可能有别的声音）
 */
export function snap(o = {}) {
  const c = common(o);
  const readyMs = o.readyMs ?? 500, afterMs = o.afterMs ?? 400, preMs = o.preMs ?? 300;
  const prePose = o.prePose ?? 'half', donePose = o.donePose ?? 'snapDone';
  const hand = (pose) => () => [makeHand({ ...c, pose, gesture: o.label ?? 'None', score: c.rng.range(0.4, 0.9) })];
  const frames = render(c.rng, c, [
    { ms: preMs, hands: hand(prePose) },
    { ms: readyMs, hands: hand('snapReady') },
    { ms: afterMs, hands: hand(o.snap === false ? 'snapReady' : donePose) }
  ]);
  // 「啪」的时刻 = 第一帧 snapDone 之前（两帧之间某一刻）
  const firstDone = frames.find((f) => f.t >= c.start + preMs + readyMs)?.t ?? c.start + preMs + readyMs;
  const snapT = firstDone - c.rng.range(0, 1000 / c.fps);
  const audio = o.withAudio === false ? [] : [{ t: snapT + (o.audioOffset ?? 0), strength: o.strength ?? c.rng.range(15, 200) }];
  return { frames, audio, snapT };
}

/** 把帧和「啪」按时间交给手势引擎（和网页里一样：声音和帧交错到达） */
export function runEngine(engine, frames, audio = [], { audioLagMs = 0 } = {}) {
  const queue = [
    ...frames.map((f) => ({ at: f.t, f })),
    ...audio.map((a) => ({ at: a.t + audioLagMs, a })) // 声音到达的时间可能比它发生的时间晚
  ].sort((x, y) => x.at - y.at);
  const events = [];
  for (const q of queue) events.push(...(q.f ? engine.processFrame(q.f) : engine.processAudio(q.a)));
  return events;
}

/** 随机乱动：随机姿势、随机游走，用来测误触发 */
export function randomMotion(o = {}) {
  const c = common(o);
  let x = c.x, y = c.y, vx = 0, vy = 0;
  // 默认不含握拳：随机的「握拳→张手」本身就是合法的开灯手势，不能算误触发
  const poses = o.poses ?? ['open', 'pointing', 'half'];
  let pose = c.rng.pick(poses);
  // 速度按「每秒」计算（和帧率无关）。speed=1 时手的典型速度约 0.35 画面/秒，相当于随意比划。
  const speed = o.speed ?? 1;
  const tau = 0.3, sigma = 0.35 * speed * Math.sqrt(2 / tau);
  let lastT = null;
  return render(c.rng, c, [{
    ms: o.durationMs ?? 3000,
    hands: (u, t) => {
      const dt = lastT === null ? 1 / c.fps : Math.max(0.001, (t - lastT) / 1000);
      lastT = t;
      if (c.rng.chance(dt * 0.9)) pose = c.rng.pick(poses); // 平均一秒多换一次姿势
      vx += -vx * dt / tau + sigma * Math.sqrt(dt) * c.rng.gauss(1);
      vy += -vy * dt / tau + sigma * Math.sqrt(dt) * c.rng.gauss(1);
      x = Math.min(0.9, Math.max(0.1, x + vx * dt)); y = Math.min(0.9, Math.max(0.1, y + vy * dt));
      return [makeHand({ ...c, pose, x, y, dropout: 0.15 })];
    }
  }]);
}

/** 指尖在几个点之间突然跳来跳去 */
export function jumps(o = {}) {
  const c = common(o);
  const pts = o.points ?? [[0.4, 0.35], [0.6, 0.35], [0.6, 0.55], [0.4, 0.55]];
  let i = 0;
  return render(c.rng, c, [{
    ms: o.durationMs ?? 2000,
    hands: () => { const [x, y] = pts[i++ % pts.length]; return [makeHand({ ...c, pose: 'pointing', x, y: y + 0.18 })]; }
  }]);
}

/** 把几段序列首尾相接（自动平移时间） */
export function concat(...seqs) {
  const out = [];
  let offset = 0;
  for (const s of seqs) {
    if (!s.length) continue;
    const base = s[0].t;
    for (const f of s) out.push({ ...f, t: f.t - base + offset });
    offset = out[out.length - 1].t + 33;
  }
  return out;
}

/** 空白帧（没有手） */
export function empty(o = {}) {
  const c = common(o);
  return render(c.rng, c, [{ ms: o.durationMs ?? 500, hands: () => [] }]);
}

/** 把检测器跑一遍，统计每种事件出现几次 */
export function runDetector(detector, frames) {
  const counts = {};
  const events = [];
  for (const f of frames) {
    for (const e of detector.processFrame(f)) { counts[e.type] = (counts[e.type] ?? 0) + 1; events.push(e); }
  }
  return { counts, events };
}

/** 手势坐标 → 回放文件格式（原始 MediaPipe 坐标，没镜像）。audio：可选的「啪」 */
export function toRawRecording(frames, meta = {}, audio = []) {
  return {
    audio: audio.map((a) => ({ t: Math.round(a.t * 10) / 10, strength: a.strength })),
    version: 1,
    metadata: { recordedAt: new Date(0).toISOString(), frameRate: 30, coordinateSpace: 'raw-mediapipe', synthetic: true, ...meta },
    frames: frames.map((f) => ({
      t: Math.round(f.t * 10) / 10,
      hands: f.hands.map((h) => ({ ...h, landmarks: h.landmarks.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z })) }))
    }))
  };
}
