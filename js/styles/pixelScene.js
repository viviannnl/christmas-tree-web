// @ts-check
// 像素风格的场景本身（pixelcore 引擎）。由 pixelTree.js 在第一次切到像素风格时动态加载。
//
// FRAME  宽高跟着窗口：短边约 270 个像素画像素，屏幕上按整数倍放大（pixelTree.js frameSize）。所有尺寸都是画面的比例
//        或 S.px(n)（n = 360 短边时的像素数），最小的标记（小灯、雪花）保持整像素。
// PLANES 天空（≥ .97，不受光）· 远山 mount .94 · 远林 far .88 · 中林 mid .80 · 框景大树 frame .70 · 地面 / 圣诞树 / 礼物（play）。
// LIGHT  月光（左上，冷紫，很弱）+ 天光；星星是一盏点光（平时就亮一点）；开灯后树里一团暖光 + 地面暖光 + 灯泡上的小光源。
// MOTION 雪（三层深度）· 星星闪 · 银河转（每 ~0.14 秒转一格，整像素）· 小灯闪 · 光带的亮点沿着光带走 · 爱心往上飘。

import {
  createApp, setFrame, bakeScene, layerStack, OCC_CAST,
  rampFrom, buildPalette, registerPalette, hexToLinear, mixRamps, mergeEnv,
  valueNoise, hash1, hash2, makeStyle,
  shapeRect, shapePoly, shapeEllipse, shapeEdge, shapeFn,
  formFlat, formPlane, formRound, formBevel, formRelief,
  patternOf, paintSurface, bakeOcclusion, keyLight,
  loopWind, loopParticles,
} from '../pixelcore/pixelcore.js';

const TAU = Math.PI * 2;
const LOOP = 60;                     // 雪、风这些「循环」动作的周期（秒）

// ---------- 调色板：每条 ramp 从暗到亮 ----------
const NIGHT = rampFrom([0x03030f, 0x0c0b26, 0x1a1840, 0x2a2756], 30);   // 夜空 深蓝 → 蓝紫（按天空渐变的两端取，台阶小到看不出色带）
const GALAXY = rampFrom([0x1c1650, 0x34266e, 0x553a92, 0x7c56b4, 0xa47ccc, 0xccaae2, 0xf2e2ff], 9);  // 银河 暗紫 → 亮淡紫
const SNOW = rampFrom([0x262850, 0x4a4e86, 0x7e86b8, 0xb8c0e2, 0xe6eaff, 0xffffff], 12);  // 雪 蓝灰 → 白
const FIR = rampFrom([0x040c10, 0x0c2224, 0x173f36, 0x26603f, 0x4a8a52], 10);             // 圣诞树针叶
const PINE = rampFrom([0x0a1022, 0x16223c, 0x243656, 0x3a5274, 0x5c7898], 8);             // 背景云杉（在夜色里偏蓝）
const ROCK = rampFrom([0x14183a, 0x262c58, 0x3c4678], 5);                                 // 远山
const BARK = rampFrom([0x1a0e0a, 0x4a2a1a, 0x7a4a2a], 5);
const RED = rampFrom([0x3a0810, 0x8a1a24, 0xc83a3a, 0xf07a6a], 7);
const GOLD = rampFrom([0x4a3008, 0x9a6a1a, 0xd8a83a, 0xfff0a0], 7);
const PINK = rampFrom([0x5a2050, 0xb0588e, 0xf08cc0, 0xffd0ea], 7);
const ORANGE = rampFrom([0x4a1c08, 0xa04a14, 0xe8823a, 0xffc890], 7);
const CREAM = rampFrom([0x6a5a48, 0xc8b8a0, 0xfff6e6], 5);                                // 丝带
const WARM = rampFrom([0x8a4a18, 0xffa040, 0xffd890, 0xfffae0], 6);                       // 小灯、星星
const HUES = [0xff4a4a, 0xff9a3a, 0xffe14a, 0x5aff7a, 0x4ad8ff, 0x7a7aff, 0xff6ad8];      // 彩虹（灯带 / 小灯）
const RAINBOW = HUES.flatMap((c) => rampFrom([c, 0xffffff], 3));
const LOVE = rampFrom([0x7a1a4a, 0xff5aa8, 0xff9ad0, 0xffe0f0], 6);                       // 比心的粉
const LAMP = hexToLinear(0xffb060), MOON = hexToLinear(0x9aa8ff), PINKL = hexToLinear(0xff7ab8);
const LIT = mixRamps([SNOW.slice(2, 10), FIR.slice(2, 9)], [LAMP.map((c) => c * 0.6), LAMP.map((c) => c * 1.4)], { fill: [0.05, 0.05, 0.1], steps: 6 });
const LITGIFT = mixRamps([PINK.slice(1, 6), RED.slice(1, 6), GOLD.slice(1, 6), ORANGE.slice(1, 6)], [LAMP.map((c) => c * 0.7), PINKL.map((c) => c * 0.7)], { fill: [0.05, 0.05, 0.1], steps: 4 });
const LITPINK = mixRamps([SNOW.slice(3, 10)], [PINKL.map((c) => c * 0.8)], { fill: [0.05, 0.05, 0.1], steps: 5 });

let paletteDone = false;
function ensurePalette() {
  if (paletteDone) return;
  registerPalette('xmas-pixel', buildPalette({ ramps: [NIGHT, GALAXY, SNOW, FIR, PINE, ROCK, BARK, RED, GOLD, PINK, ORANGE, CREAM, WARM, RAINBOW, LOVE, ...LIT, ...LITPINK, ...LITGIFT] }));
  paletteDone = true;
}

/**
 * 建引擎 + 场景。st = pixelTree.js 的状态对象（每帧读）。
 * @param {{ canvas: HTMLCanvasElement, width: number, height: number, st: any, params?: string, pageContract?: boolean }} o
 */
export async function createPixelApp({ canvas, width, height, scale = 0, layout = null, st, params = '', pageContract = false }) {
  ensurePalette();
  const W = width, H = height;
  const S = setFrame(W, H), px = S.px;
  const U = Math.min(W, H);           // 树按画面高度放（3D 镜头是按高度装下整棵树的）

  // ---------- 布局（画面比例） ----------
  // 树的位置和大小：有 layout（3D 镜头投影出来的树根 / 树尖，像素画坐标）就用它 → 和 3D、ASCII、纸艺版一样大、一样位置（无缝剪辑）
  const CX = layout ? layout.cx : Math.round(W * 0.5);
  const TOP = layout ? layout.top : Math.round(H * 0.205), BASE = layout ? layout.base : Math.round(H * 0.835);
  const TS = (BASE - TOP) / (0.63 * H);          // 树相对原来默认大小的比例：礼物、树下的光跟着树缩放
  const HALF = Math.round(U * 0.33 * TS);          // 树底半宽：和 3D / 纸艺 / ASCII 的树一样胖（对着截图量的）
  const TY = (/** @type {number} */ k) => Math.round(BASE + (k - 0.835) * H * TS);   // 原来按「画面高度 × k」放在树附近的东西 → 跟着树走
  const HORIZON = Math.min(Math.round(H * 0.70), BASE - Math.round(0.13 * H * TS));   // 雪地的上沿（树根一定落在雪地上）
  const TIERS = 6;
  const halfAt = (/** @type {number} */ y) => Math.max(0, ((y - TOP) / (BASE - TOP)) * HALF);
  const TIER_GEO = Array.from({ length: TIERS }, (_, i) => {
    const k = i / (TIERS - 1), span = BASE - TOP;
    const t0 = TOP + Math.round(span * (k * 0.8) - (i ? px(5) : 0)), t1 = TOP + Math.round(span * (0.2 + k * 0.8));
    return [t0, t1, Math.round(halfAt(t1) + px(4))];
  });
  const treeHalf = (/** @type {number} */ y) => TIER_GEO.reduce((m, [t0, t1, hw]) => (y >= t0 && y <= t1 ? Math.max(m, (hw * (y - t0)) / (t1 - t0)) : m), 0);
  const Z_GROUND = 0.5, Z_TREE = 0.47, Z_GIFT = 0.41, Z_LIGHT = 0.36;
  const tierZ = (/** @type {number} */ i) => Z_TREE - (TIERS - 1 - i) * 0.018;

  const STACK = layerStack({
    planes: [{ name: 'frame', z: 0.7 }, { name: 'mid', z: 0.8 }, { name: 'far', z: 0.88 }, { name: 'mount', z: 0.94 }],
    near: 0, sky: true,
    haze: { color: 0x2a2a6a, near: [0.02, 0.02, 0.05], from: 0.12, to: 0.5 },
    quiet: true,
  });

  // ---------- 银河（和 ASCII 版同一个公式：倾斜、压扁的双旋臂，在自己的平面里转） ----------
  const GX = Math.round(W * (W > H ? 0.75 : 0.72)), GY = Math.round(H * 0.2), GS = U * 0.44, TILT = -0.45;
  const GR = 160;                                  // 银河平面里的采样网格（GR×GR，覆盖 [-1, 1]）
  const gtex = new Float32Array(GR * GR);
  for (let j = 0; j < GR; j++) for (let i = 0; i < GR; i++) {
    const u = (i / (GR - 1)) * 2 - 1, w = (j / (GR - 1)) * 2 - 1, rr = Math.hypot(u, w) + 1e-4;
    const ng = 0.5 * valueNoise(u * 4 + 3.1, w * 4 + 7.7, 77) + 0.3 * valueNoise(u * 9 + 1, w * 9 + 2, 78) + 0.2 * valueNoise(u * 17, w * 17, 79);
    const arm = Math.max(0, Math.cos(2 * (Math.atan2(w, u) - 2.3 * Math.log(rr)))) ** 2;
    const sm = Math.min(1, Math.max(0, (rr - 0.04) / 0.2)), smooth = sm * sm * (3 - 2 * sm);
    const arms = 1.3 * arm * Math.exp(-rr * 1.15) * smooth * (0.55 + 0.7 * ng);
    const core = 1.3 * Math.exp(-((rr / 0.15) ** 2)) + 0.35 * Math.exp(-rr / 0.3);
    gtex[j * GR + i] = (arms + core) * Math.max(0, Math.min(1, (1 - rr) / 0.45));   // 网格边上淡出
  }
  // 屏幕上银河占的矩形
  const gHalfW = Math.ceil(GS * 1.12), gHalfH = Math.ceil(GS * 0.86);
  const GRX0 = Math.max(0, GX - gHalfW), GRY0 = Math.max(0, GY - gHalfH);
  const GRX1 = Math.min(W, GX + gHalfW), GRY1 = Math.min(Math.round(H * 0.72), GY + gHalfH);
  const ROT_STEP = 1 / 70;                         // 一格转多少弧度（外圈每格约 1 像素）
  const ROT_SPEED = TAU / 52;                      // 约 52 秒一圈

  /** 把银河画进天空层（只改 albedo / aux，之后 updateLayerRect 上传这一块） */
  function paintGalaxy(/** @type {any} */ sky, /** @type {Uint8Array} */ baseAlb, /** @type {Uint8Array} */ baseAux, /** @type {number} */ rot) {
    const ct = Math.cos(TILT), stt = Math.sin(TILT), cr = Math.cos(rot), sr = Math.sin(rot);
    const rw = GRX1 - GRX0;
    for (let y = GRY0; y < GRY1; y++) {
      for (let x = GRX0; x < GRX1; x++) {
        const k = (y - GRY0) * rw + (x - GRX0), p = (y * sky.w + x) * 4;
        // 先恢复底图（星星 / 空）
        sky.albedo[p] = baseAlb[k * 4]; sky.albedo[p + 1] = baseAlb[k * 4 + 1]; sky.albedo[p + 2] = baseAlb[k * 4 + 2]; sky.albedo[p + 3] = baseAlb[k * 4 + 3];
        sky.aux[p] = baseAux[k * 4]; sky.aux[p + 1] = baseAux[k * 4 + 1]; sky.aux[p + 2] = baseAux[k * 4 + 2]; sky.aux[p + 3] = baseAux[k * 4 + 3];
        const dx = (x + 0.5 - GX) / GS, dy = (y + 0.5 - GY) / GS;
        const u = dx * ct + dy * stt, w = (-dx * stt + dy * ct) / 0.42;
        const ur = u * cr + w * sr, wr = -u * sr + w * cr;
        const gi = Math.round((ur + 1) * 0.5 * (GR - 1)), gj = Math.round((wr + 1) * 0.5 * (GR - 1));
        if (gi < 0 || gj < 0 || gi >= GR || gj >= GR) continue;
        const g = gtex[gj * GR + gi];
        if (g < 0.17) continue;
        const step = Math.min(GALAXY.length - 1, Math.floor((g - 0.17) * 6.5));
        const c = GALAXY[step];
        sky.albedo[p] = (c >> 16) & 255; sky.albedo[p + 1] = (c >> 8) & 255; sky.albedo[p + 2] = c & 255; sky.albedo[p + 3] = 0;
        sky.aux[p] = 255; sky.aux[p + 1] = g > 0.9 ? 60 : 0; sky.aux[p + 2] = 128; sky.aux[p + 3] = 128;
      }
    }
  }

  // ---------- 一棵背景云杉：几层带锯齿边的圆锥 + 层上的雪 ----------
  function spruce(/** @type {any} */ L, /** @type {number} */ cx, /** @type {number} */ by, /** @type {number} */ h, /** @type {number} */ hw,
    /** @type {number} */ seed, /** @type {number} */ detail, /** @type {number} */ z, /** @type {number} */ snowAmt) {
    const tiers = Math.max(2, Math.min(h > px(90) ? 10 : 6, Math.round(h / px(14))));
    const top = by - h, lean = Math.round((hash1(seed, 3) - 0.5) * px(3));
    for (let i = 0; i < tiers; i++) {
      const k0 = i / tiers, k1 = (i + 1) / tiers;
      const t0 = Math.round(top + h * k0 * 0.86), t1 = Math.round(top + h * (0.12 + k1 * 0.88)) - (i === tiers - 1 ? 0 : 0);
      const w = Math.max(px(3), Math.round(hw * (0.3 + 0.7 * k1) * (0.9 + 0.2 * hash1(seed + i, 5))));
      const ax = cx + Math.round(lean * (1 - k0));
      const pts = [ax, t0, ax + w, t1, ax + Math.round(w * 0.4), t1 + px(1.5), ax - Math.round(w * 0.4), t1 + px(1), ax - w, t1];
      const cone = shapeEdge(shapePoly(pts), { kind: 'scallop', sides: 'all', amp: px(1.5), cell: px(4), seed: seed + i });
      paintSurface(L, cone, formRound({ of: 'cone', box: [ax - w - px(3), t0 - px(3), w * 2 + px(6), t1 - t0 + px(6)], light: [-0.6, -1] }),
        { ramp: PINE, body: 2, pattern: patternOf('clumps', { cell: px(5), seed: seed + i }), detail, seed: seed + i }, { z: z - i * 0.001 });
      // 雪：落在每层的左上（月光那边）
      if (snowAmt > 0) for (const side of [-0.5, 0.35]) {
        if (side > 0 && hash1(seed + i, 11) < 0.5) continue;
        const sw = Math.max(px(2), Math.round(w * (0.18 + 0.14 * hash1(seed + i, 9 + side * 4)) * snowAmt)), sy = Math.round(t0 + (t1 - t0) * (0.55 + Math.abs(side) * 0.3));
        const sx = ax + Math.round(w * side);
        const lump = shapeEdge(shapeEllipse(sx, sy, sw, Math.max(1, px(1.4))), { kind: 'scallop', sides: 'bottom', amp: px(1), cell: px(3), seed: seed + 40 + i });
        paintSurface(L, lump, formRound({ of: 'dome', box: [sx - sw, sy - px(2), sw * 2, px(4)], light: [-0.6, -1] }),
          { ramp: SNOW, body: 8, detail, seed }, { z: z - i * 0.001 - 0.0005 });
      }
    }
  }

  // ---------- 烘焙（进场时一次） ----------
  /** @type {any} */ let BAKED = null;
  function bake(/** @type {number} */ seed) {
    return bakeScene({
      seed, view: [W, H], size: [W, H], layers: STACK.layers,
      stages: [
        { name: 'sky', paint(/** @type {any} */ ctx) {
          const K = ctx.layers.sky;
          K.brush({ z: 1, occ: 0 });
          // 夜空渐变：整块天空都画上（空的天空像素在引擎里算「最近」，会把后面的雪花挡住），一行一个 ramp 台阶，
          // 台阶的边用一点噪声错开，不是笔直的色带
          const skyH = Math.round(H * 0.75);
          for (let y = 0; y < skyH; y++) for (let x = 0; x < W; x++) {
            const v = Math.pow(y / skyH, 1.35) * (NIGHT.length - 1) + (valueNoise(x * 0.05, y * 0.2, seed + 3) - 0.5) * 1.2;
            K.rect(x, y, 1, 1, NIGHT[Math.max(0, Math.min(NIGHT.length - 1, Math.round(v)))]);
          }
          // 星星：小的 2 像素一颗，亮的带十字（成团，不是单个像素的噪点）
          for (let i = 0; i < S.count(110); i++) {
            const x = Math.floor(hash1(i, seed + 11) * W), y = Math.floor(hash1(i, seed + 12) * H * 0.66);
            const b = hash1(i, seed + 13);
            if (b > 0.94) { K.rect(x - 1, y, 3, 1, SNOW[9]); K.rect(x, y - 1, 1, 3, SNOW[9]); K.rect(x, y, 1, 1, SNOW[11]); }
            else if (b > 0.55) K.rect(x, y, 1, 1, b > 0.8 ? SNOW[10] : SNOW[7]);
            else K.rect(x, y, 1, 1, NIGHT[18]);
          }
        } },
        { name: 'mount', paint(/** @type {any} */ ctx) {
          const M = ctx.layers.mount, top = new Int16Array(W);
          for (let x = 0; x < W; x++) {
            const ridge = 0.5 + 0.11 * valueNoise(x * 0.007, 0, seed + 5) + 0.06 * Math.abs(valueNoise(x * 0.025, 1, seed + 6) - 0.5) * 2 + 0.012 * valueNoise(x * 0.08, 2, seed) - 0.08;
            top[x] = Math.round(H * ridge);
          }
          const hills = shapeFn(0, 0, W, H, (x, y) => (y >= top[x] ? 1 : 0));
          paintSurface(M, hills, formRelief({ shape: hills, round: px(40), bumps: [[0.012, S.len(14)]], seed }),
            { ramp: SNOW, body: 4, detail: 0.4, seed });
        } },
        { name: 'far', paint(/** @type {any} */ ctx) {
          const F = ctx.layers.far, bank = new Int16Array(W);
          for (let x = 0; x < W; x++) bank[x] = Math.round(H * (0.655 + 0.012 * valueNoise(x * 0.02, 4, seed + 19)));
          let i = 0;
          for (let x = -px(4); x < W + px(6); i++) {
            const h = px(18) + Math.round(hash1(i, seed + 31) * px(18)), w = Math.round(h * 0.3);
            const fx = x + w;
            if (Math.abs(fx - CX) > U * 0.16 * TS || hash1(i, seed + 35) < 0.25) spruce(F, fx, bank[Math.max(0, Math.min(W - 1, fx))] + px(2), h, w, seed + 300 + i, 0.4, 0.88, 0.7);
            x += Math.round(w * (0.7 + hash1(i, seed + 33) * 0.9));
          }
          const snowBank = shapeFn(0, 0, W, H, (x, y) => (y >= bank[x] ? 1 : 0));
          paintSurface(F, snowBank, formRelief({ shape: snowBank, round: px(14), bumps: [[0.03, S.len(5)]], seed: seed + 2 }),
            { ramp: SNOW, body: 6, detail: 0.5, seed }, { z: 0.875 });
        } },
        { name: 'mid', paint(/** @type {any} */ ctx) {
          const M = ctx.layers.mid, bank = new Int16Array(W);
          for (let x = 0; x < W; x++) bank[x] = Math.round(H * (0.69 + 0.018 * valueNoise(x * 0.012, 4, seed + 9)));
          let i = 0;
          for (let x = -px(8); x < W + px(10); i++) {
            const h = px(42) + Math.round(hash1(i, seed + 21) * px(44)), w = Math.round(h * (0.27 + hash1(i, seed + 24) * 0.06));
            const fx = x + w;
            // 圣诞树正后方留空
            if (Math.abs(fx - CX) > U * 0.34 * TS) spruce(M, fx, bank[Math.max(0, Math.min(W - 1, fx))] + px(3), h, w, seed + 100 + i, 0.65, 0.8, 1);
            x += Math.round(w * (0.9 + hash1(i, seed + 23) * 0.9));
          }
          const snowBank = shapeFn(0, 0, W, H, (x, y) => (y >= bank[x] ? 1 : 0));
          paintSurface(M, snowBank, formRelief({ shape: snowBank, round: px(12), bumps: [[0.03, S.len(6)]], seed: seed + 2 }),
            { ramp: SNOW, body: 7, detail: 0.7, seed }, { z: 0.795 });
          bakeOcclusion(M);
        } },
        { name: 'frame', paint(/** @type {any} */ ctx) {
          const F = ctx.layers.frame;
          // 左右两棵框住画面的大树（一部分在画面外）
          spruce(F, Math.round(W * 0.03 - U * 0.02), Math.round(H * 0.78), Math.round(H * 0.86), Math.round(U * 0.2), seed + 900, 0.85, 0.7, 1);
          spruce(F, Math.round(W * 0.985 + U * 0.02), Math.round(H * 0.77), Math.round(H * 0.8), Math.round(U * 0.19), seed + 950, 0.85, 0.7, 1);
          bakeOcclusion(F);
        } },
        { name: 'ground', paint(/** @type {any} */ ctx) {
          const P = ctx.layers.surface;
          const ground = shapeEdge(shapeRect(0, HORIZON - px(3), W, H - HORIZON + px(3)), { kind: 'wobble', sides: 'top', amp: px(5), cell: px(50), seed });
          paintSurface(P, ground, formPlane({ origin: [0, HORIZON], pitch: 72 }),
            { ramp: SNOW, body: 6, pattern: patternOf('grain', { cell: [px(70), px(5)], small: 0, seed: seed + 1 }), wear: 0, occ: 255, seed },
            { z: Z_GROUND });
        } },
        { name: 'tree', paint(/** @type {any} */ ctx) {
          const P = ctx.layers.surface;
          const tw = px(9), th = px(14);
          paintSurface(P, shapeRect(CX - tw / 2, BASE - px(5), tw, th), formRound({ of: 'cylinder', box: [CX - tw / 2, BASE - px(5), tw, th] }),
            { ramp: BARK, body: 2, occ: 0, seed }, { z: Z_TREE + 0.02 });
          for (let i = 0; i < TIERS; i++) {
            const [t0, t1, hw] = TIER_GEO[i], lean = i % 2 ? 1 : -1;
            const pts = [CX, t0], n = Math.max(3, Math.round((t1 - t0) / px(6)));
            for (let j = 1; j <= n; j++) {
              const f = j / n, out = j % 2 ? px(2.5) + Math.round(hash1(j, seed + 57 + i) * px(1.5)) : -px(1);
              pts.push(CX + hw * f + out, t0 + (t1 - t0) * f - (j % 2 ? px(2) : 0));
            }
            pts.push(CX + hw * 0.55, t1 + px(3), CX, t1 + px(1), CX - hw * 0.55, t1 + px(3) + lean);
            for (let j = n; j >= 1; j--) {
              const f = j / n, out = j % 2 ? px(2.5) + Math.round(hash1(j, seed + 58 + i) * px(1.5)) : -px(1);
              pts.push(CX - hw * f - out, t0 + (t1 - t0) * f - (j % 2 ? px(2) : 0));
            }
            const tufted = shapeEdge(shapePoly(pts), { kind: 'scallop', sides: 'bottom', amp: px(4), cell: px(9), seed: seed + 50 + i });
            // formRound 会把形状裁到自己的框里：框要比锯齿边再大一圈（pixelcore 试用记录里的坑）
            paintSurface(P, tufted, formRound({ of: 'cone', box: [CX - hw - px(8), t0 - px(7), hw * 2 + px(16), t1 - t0 + px(12)], light: [-0.6, -1], tilt: [0.7, -0.55] }),
              { ramp: FIR, body: 4, pattern: patternOf('clumps', { cell: px(3.5), seed: seed + 60 + i }), wear: 0.2, occ: 0, seed: seed + 60 + i },
              { z: tierZ(i) });
            // 平时就有的一层薄雪（BASE_SNOW）：每层下摆上两三小块
            for (const [f, wl] of i % 2 ? [[-0.78, 5], [0.6, 3]] : [[-0.58, 4], [0.8, 3]]) {
              const lx = Math.round(CX + f * hw), ly = Math.round(t0 + (t1 - t0) * (0.86 + 0.1 * Math.abs(f))), lw = px(wl + hash1(i, seed + 72) * 2), lh = px(1.5);
              const lump = shapeEdge(shapeEllipse(lx, ly, lw, lh), { kind: 'scallop', sides: 'bottom', amp: px(1.2), cell: px(3), seed: seed + 73 + i });
              paintSurface(P, lump, formRound({ of: 'dome', box: [lx - lw, ly - lh, lw * 2, lh * 2], light: [-0.6, -1], tilt: [0.6, -0.3] }),
                { ramp: SNOW, body: 9, occ: 0, seed }, { z: tierZ(i) - 0.006 });
            }
          }
          // 金球（大多是金色，少数奶油色、红色），只挂在前面
          const balls = [GOLD, GOLD, CREAM, GOLD, RED];
          for (let i = 0; i < 22; i++) {
            const y = Math.round(TOP + px(18) + ((i + hash1(i, seed + 80)) / 22) * (BASE - TOP - px(26)));
            const hw = Math.max(0, treeHalf(y) - px(6)), x = Math.round(CX + (hash1(i, seed + 81) * 2 - 1) * hw), r = px(i % 3 ? 2.6 : 3.4);
            paintSurface(P, shapeEllipse(x, y, r, r), formRound({ of: 'sphere', box: [x - r, y - r, r * 2, r * 2], light: [-0.6, -1] }),
              { ramp: balls[i % balls.length], body: 3, occ: 0, light: { gloss: 0.7 }, seed }, { z: Z_LIGHT + 0.012 });
          }
          bakeOcclusion(P, { zMax: Math.round(Z_GROUND * 255) + 4 });
        } },
        { name: 'gifts', paint(/** @type {any} */ ctx) {
          const P = ctx.layers.surface;
          for (const g of GIFTS) gift(P, g);
          bakeOcclusion(P, { zMax: Math.round(Z_GROUND * 255) + 4 });
        } },
        { name: 'star', paint(/** @type {any} */ ctx) {
          const P = ctx.layers.surface, r = px(9), ri = px(3.8), cy = STAR_Y, pts = [];
          for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? ri : r; pts.push(CX + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
          paintSurface(P, shapePoly(pts), formFlat(), { ramp: WARM, body: 3, occ: 0, emis: 170, seed }, { z: Z_LIGHT - 0.02 });
        } },
      ],
    });
  }

  // ---------- 礼物：红 / 金 / 粉 / 橙（不用蓝、绿：会和雪、树混在一起） ----------
  const STAR_Y = TOP - px(2);
  const GIFTS = [
    { x: CX - Math.round(U * TS * 0.30), yb: TY(0.9), w: px(30 * TS), h: px(24 * TS), ramp: RED, rib: GOLD, z: Z_GIFT, sd: 1 },
    { x: CX - Math.round(U * TS * 0.12), yb: TY(0.94), w: px(24 * TS), h: px(16 * TS), ramp: PINK, rib: CREAM, z: Z_GIFT - 0.014, sd: 2 },
    { x: CX + Math.round(U * TS * 0.05), yb: TY(0.885), w: px(34 * TS), h: px(22 * TS), ramp: GOLD, rib: RED, z: Z_GIFT + 0.004, sd: 3 },
    { x: CX + Math.round(U * TS * 0.23), yb: TY(0.925), w: px(26 * TS), h: px(20 * TS), ramp: ORANGE, rib: CREAM, z: Z_GIFT - 0.008, sd: 4 },
    { x: CX - Math.round(U * TS * 0.41), yb: TY(0.955), w: px(20 * TS), h: px(14 * TS), ramp: GOLD, rib: PINK, z: Z_GIFT - 0.02, sd: 5 },
  ];
  /** 一个礼物盒：正面（倒角）、顶面（斜面）、侧面、十字丝带和蝴蝶结 */
  function gift(/** @type {any} */ P, /** @type {any} */ g) {
    const { x, yb, w, h, ramp, rib, z, sd } = g;
    const y = yb - h, ex = Math.round(w * 0.3), ey = Math.round(w * 0.22), mat = (/** @type {number} */ b) => ({ ramp, body: b + 1, occ: OCC_CAST, light: { gloss: 0.08 }, seed: sd });
    const front = shapeRect(x, y, w, h);
    paintSurface(P, front, formBevel(front, { width: 1 }), mat(3), { z });
    paintSurface(P, shapePoly([x, y, x + w, y, x + w + ex, y - ey, x + ex, y - ey]), formPlane({ origin: [x, y], axes: [1, 0, -ex / w, ey / w], normal: [0, -0.8] }), mat(4), { z });
    paintSurface(P, shapePoly([x + w, y, x + w + ex, y - ey, x + w + ex, y + h - ey, x + w, y + h]), formPlane({ origin: [x + w, y], axes: [ex / w, -ey / w, 0, 1], normal: [0.7, 0] }), mat(2), { z });
    const rb = { ramp: rib, body: 3, occ: 0, light: { gloss: 0.4 }, seed: sd };
    const rx = x + Math.round(w * 0.45), rw = Math.max(2, px(3));
    paintSurface(P, shapeRect(rx, y, rw, h), formFlat(), rb, { z: z - 0.004, ztest: false });
    paintSurface(P, shapeRect(x, y + Math.round(h * 0.45), w, rw), formFlat(), rb, { z: z - 0.004, ztest: false });
    paintSurface(P, shapePoly([rx, y, rx + rw, y, rx + rw + ex, y - ey, rx + ex, y - ey]), formPlane({ origin: [rx, y], axes: [1, 0, -ex / w, ey / w], normal: [0, -0.8] }), { ...rb, body: 4 }, { z: z - 0.004, ztest: false });
    const bx = rx + Math.round(ex / 2) + 1, by = y - Math.round(ey / 2) - px(2), lr = px(3.5);
    for (const s of [-1, 1]) paintSurface(P, shapeEllipse(bx + s * lr, by, lr, px(2.4)), formRound({ of: 'sphere', box: [bx + s * lr - lr, by - px(2.4), lr * 2, px(4.8)] }), { ...rb, body: 4 }, { z: z - 0.008, ztest: false });
  }

  // ---------- 小灯：散在树的前面，按高度排（开灯时从上往下一颗颗亮） ----------
  const BULBS = [];
  {
    const n = 110;
    for (let i = 0; i < n; i++) {
      const y = Math.round(TOP + px(9) + ((i + hash1(i, 501)) / n) * (BASE - TOP - px(14)));
      const hw = Math.max(0, treeHalf(y) - px(4));
      const x = Math.round(CX + (hash1(i, 502) * 2 - 1) * hw);
      BULBS.push({ x, y, ph: hash1(i, 503), n: 1 + (i % 3), col: i % 4, hue: Math.floor(hash1(i, 504) * HUES.length), th: hash1(i, 505), lth: hash1(i, 506),
        down: (y - TOP) / (BASE - TOP) });
    }
  }
  const BULB_WARM = [WARM[4], WARM[3], WARM[5], GOLD[6]];
  const BULB_RAIN = HUES.map((_, i) => RAINBOW[i * 3 + 1]);
  const BULB_LOVE = [LOVE[3], LOVE[4], LOVE[2]];
  const ST_BULB = makeStyle({ z: Z_LIGHT, occ: 0, emis: 255, outline: null, shade: 'flat', emisGI: 0 });
  const ST_BULB_DIM = makeStyle({ z: Z_LIGHT, occ: 0, emis: 110, outline: null, shade: 'flat', emisGI: 0 });
  const ST_GARL = makeStyle({ z: Z_LIGHT - 0.004, occ: 0, emis: 150, outline: null, shade: 'flat', emisGI: 0 });
  const ST_GARL_HI = makeStyle({ z: Z_LIGHT - 0.006, occ: 0, emis: 255, outline: null, shade: 'flat', emisGI: 0 });
  const ST_SPOT = makeStyle({ z: 0.79, occ: 0, emis: 255, outline: null, shade: 'flat', emisGI: 0 });
  const ST_SPOT_DIM = makeStyle({ z: 0.79, occ: 0, emis: 90, outline: null, shade: 'flat', emisGI: 0 });
  const ST_SNOWCAP = makeStyle({ z: Z_LIGHT + 0.02, occ: 0, emis: 14, outline: null, shade: 'round' });

  // ---------- 灯带：6 圈螺旋，从下往上长；只画在树前面的那一半 ----------
  const GARL = [];
  {
    const turns = 6, steps = Math.round((BASE - TOP) * turns * 1.6);
    for (let i = 0; i <= steps; i++) {
      const s = i / steps, y = BASE - px(8) - s * (BASE - TOP - px(18));
      const a = s * turns * TAU + 0.6, front = Math.cos(a);
      const x = Math.round(CX + Math.sin(a) * Math.max(0, treeHalf(y) - px(2)));
      GARL.push({ s, x, y: Math.round(y + front * px(3)), front });
    }
  }

  // ---------- 积雪（下雪时一块块长出来）：树每层的下摆、礼物顶上（地上的雪：雪地整体变亮，见 render） ----------
  const CAPS = [];
  for (let i = 0; i < TIERS; i++) {
    const [t0, t1, hw] = TIER_GEO[i];
    for (let j = 0; j < 7; j++) {
      const f = -0.9 + (j + 0.2 + hash1(i * 7 + j, 601) * 0.6) * 0.26;
      CAPS.push({ x: Math.round(CX + f * hw), y: Math.round(t0 + (t1 - t0) * (0.74 + 0.2 * Math.abs(f))), w: Math.round(px(3) + hw * (0.07 + hash1(i * 7 + j, 602) * 0.08)), h: px(2.2), th: hash1(i * 7 + j, 603) * 0.6, z: tierZ(i) - 0.008 });
    }
  }
  for (const g of GIFTS) {
    const ex = Math.round(g.w * 0.3), ey = Math.round(g.w * 0.22);
    CAPS.push({ x: g.x + Math.round(g.w * 0.25) + Math.round(ex / 2), y: g.yb - g.h - Math.round(ey / 2), w: Math.round(g.w * 0.3), h: px(2), th: 0.2 + hash1(g.sd, 604) * 0.4, z: g.z - 0.012 });
  }

  // ---------- 雪花：三层深度；下雪时越来越密 ----------
  const FLAKES = [
    { p: loopParticles({ count: S.count(260), life: 12, T: LOOP, seed: 3 }), size: 1, z: 0.9, a: 0.5, col: SNOW[8], sway: px(5), base: 0.22 },
    { p: loopParticles({ count: S.count(300), life: 6, T: LOOP, seed: 5 }), size: 1, z: 0.6, a: 0.85, col: SNOW[10], sway: px(7), base: 0.12 },
    { p: loopParticles({ count: S.count(90), life: 5, T: LOOP, seed: 6 }), size: 2, z: 0.55, a: 0.7, col: SNOW[9], sway: px(8), base: 0 },
    { p: loopParticles({ count: S.count(110), life: 4, T: LOOP, seed: 7 }), size: 2, z: 0, a: 0.9, col: SNOW[11], sway: px(11), base: 0.1 },
  ];
  const TWINKLE = Array.from({ length: S.count(30) }, (_, i) => ({ x: Math.floor(hash1(i, 301) * W), y: Math.floor(hash1(i, 302) * H * 0.6), f: 0.5 + hash1(i, 304) * 1.5, ph: hash1(i, 303) * TAU }));
  // 林子里的暖色光斑（像远处小屋的灯）
  const SPOTS = Array.from({ length: 9 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return { x: Math.round(CX + side * (U * 0.36 + hash1(i, 701) * (W * 0.5 - U * 0.36))), y: Math.round(H * (0.62 + hash1(i, 702) * 0.07)), ph: hash1(i, 703) * TAU, f: 0.3 + hash1(i, 704) * 0.5 };
  }).filter((s) => s.x > 2 && s.x < W - 3);

  // 雪地上的闪光（月光照到的冰晶，一闪一闪）：近的大、远的小
  const GLINTS = Array.from({ length: S.count(60) }, (_, i) => {
    const y = Math.round(HORIZON + px(6) + Math.pow(hash1(i, 711), 0.8) * (H - HORIZON - px(8)));
    return { x: Math.floor(hash1(i, 712) * W), y, big: y > H * 0.86 && hash1(i, 713) > 0.5, f: 0.4 + hash1(i, 714) * 0.9, ph: hash1(i, 715) * TAU };
  }).filter((g) => Math.abs(g.x - CX) > treeHalf(Math.min(g.y, BASE)) + px(4) || g.y > BASE + px(8));

  // 爱心的像素图案（7×6）
  const HEART = ['.11.11.', '1111111', '1111111', '.11111.', '..111..', '...1...'];

  const KEY = keyLight({ azimuth: 60, elevation: 50 });
  const ENV = STACK.apply(mergeEnv({
    palette: 'xmas-pixel',
    sky: { top: [0.0012, 0.0012, 0.008], bottom: [0.02, 0.018, 0.07] },
    ambient: { near: [0.026, 0.024, 0.055], far: [0.05, 0.05, 0.12] },
    sun: { color: MOON, intensity: 0.55 },
    gi: { sky: [0.04, 0.035, 0.09], emissiveGain: 2 },
    rim: { plane: true, width: 2, color: [0.5, 0.55, 0.95], gain: 0.35 },
    bloom: { threshold: 1.1, intensity: 1.0, radius: S.len(5), halo: 0, quant: 0, glow: { gain: 0.35, radius: S.len(4), window: S.len(5) } },
    lights: { wobble: 0, dither: 0.02 },
    grade: { dither: 0.015, ditherFar: 0 },
    litClamp: 0.7, emissiveGain: 0.6,
  }, KEY));

  const STAR_LIGHT = { x: CX, y: STAR_Y, color: hexToLinear(0xffd27a), intensity: 0.7, radius: px(70), kind: 'point', important: true };
  const TREE_GLOW = { x: CX, y: TY(0.6), color: LAMP, intensity: 0.1, radius: px(200), kind: 'plain', soft: true, aspect: 1.1 };
  const GROUND_GLOW = { x: CX, y: BASE - px(2), color: LAMP, intensity: 0, radius: px(300), kind: 'plain', soft: true, aspect: 0.3 };
  const SMALL = Array.from({ length: 10 }, () => ({ x: 0, y: 0, color: LAMP, intensity: 0, radius: px(46), kind: 'plain', soft: true }));
  const GARL_L = Array.from({ length: 6 }, () => ({ x: 0, y: 0, color: LAMP, intensity: 0, radius: px(40), kind: 'plain', soft: true }));
  const HEART_L = Array.from({ length: 6 }, () => ({ x: 0, y: 0, color: PINKL, intensity: 0, radius: px(36), kind: 'plain', soft: true }));
  const SPOT_L = SPOTS.slice(0, 6).map((s) => ({ x: s.x, y: s.y, color: LAMP, intensity: 0.25, radius: px(22), kind: 'plain', soft: true, aspect: 0.6 }));

  const mixLin = (/** @type {number[]} */ a, /** @type {number[]} */ b, /** @type {number} */ t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const step = (/** @type {number} */ t, /** @type {number} */ hz) => Math.floor(t * hz) / hz;    // 分段时间：动作一格一格地走

  const SHOW_GALAXY = false;           // 银河：用户看过像素版后说不好看，去掉（代码留着）
  let galaxyRot = -1, galBaseAlb = /** @type {Uint8Array|null} */ (null), galBaseAux = /** @type {Uint8Array|null} */ (null);

  const scene = (/** @type {any} */ app) => ({
    camera: { x: 0, y: 0 },
    enter() {
      BAKED = bake(app.seed);
      // 银河那一块天空的底图（星星）先存起来，之后每转一格都从它重画
      const sky = BAKED.buffers.sky, rw = GRX1 - GRX0, rh = GRY1 - GRY0;
      galBaseAlb = new Uint8Array(rw * rh * 4); galBaseAux = new Uint8Array(rw * rh * 4);
      for (let y = 0; y < rh; y++) {
        const p = ((y + GRY0) * sky.w + GRX0) * 4;
        galBaseAlb.set(sky.albedo.subarray(p, p + rw * 4), y * rw * 4);
        galBaseAux.set(sky.aux.subarray(p, p + rw * 4), y * rw * 4);
      }
      galaxyRot = Math.round((st.t * ROT_SPEED) / ROT_STEP);
      if (SHOW_GALAXY) paintGalaxy(sky, galBaseAlb, galBaseAux, galaxyRot * ROT_STEP);
      app.renderer?.setEnvironment(ENV);
      app.renderer?.preloadPalette('xmas-pixel');
      app.setLayers(BAKED);
    },
    time() {},
    render(/** @type {any} */ r) {
      const t = st.t, b = r.batch, ts = step(t, 12);
      // 银河：转到下一格时重画那一块天空
      const rotIdx = Math.round((t * ROT_SPEED) / ROT_STEP);
      if (SHOW_GALAXY && rotIdx !== galaxyRot && BAKED && galBaseAlb && galBaseAux) {
        galaxyRot = rotIdx;
        paintGalaxy(BAKED.buffers.sky, galBaseAlb, galBaseAux, rotIdx * ROT_STEP);
        r.updateLayerRect('sky', GRX0, GRY0, GRX1 - GRX0, GRY1 - GRY0);
      }

      const glow = st.glow, snow = st.snow, love = st.love;
      const lit = Math.max(0, Math.min(1, (t - st.lightsAt) / 1.6));      // 开灯的「波」从树顶走到树底用 1.6 秒

      // 星星：平时柔和地亮；开灯后更亮，还会闪一下
      STAR_LIGHT.intensity = 0.65 + 0.75 * glow + 0.06 * Math.sin(ts * 1.7);
      STAR_LIGHT.color = mixLin(hexToLinear(0xffd27a), PINKL, love * 0.5);
      r.addLight(STAR_LIGHT);
      TREE_GLOW.intensity = 0.1 + 0.6 * glow * (1 - 0.3 * Math.min(1, st.garland * 2));
      TREE_GLOW.color = mixLin(LAMP, PINKL, love * 0.8);
      GROUND_GLOW.intensity = 0.1 + 0.13 * glow + 0.1 * love;
      GROUND_GLOW.color = mixLin(LAMP, PINKL, love);
      if (TREE_GLOW.intensity > 0.01) r.addLight(TREE_GLOW);
      if (GROUND_GLOW.intensity > 0.01) r.addLight(GROUND_GLOW);
      for (let i = 0; i < SPOT_L.length; i++) { SPOT_L[i].intensity = 0.22 + 0.06 * Math.sin(step(t, 4) * SPOTS[i].f + SPOTS[i].ph); r.addLight(SPOT_L[i]); }

      // 林子里的暖色光斑（2×2，慢慢呼吸）
      for (const s of SPOTS) {
        const v = 0.5 + 0.5 * Math.sin(step(t, 4) * s.f + s.ph);
        b.style(v > 0.35 ? ST_SPOT : ST_SPOT_DIM);
        b.rect(s.x, s.y, 2, 2, WARM[2]);
      }

      // 小灯：开灯时从上往下一颗颗亮；彩虹 / 比心时一颗颗换颜色
      let shown = 0;
      for (let i = 0; i < BULBS.length; i++) {
        const L = BULBS[i];
        const on = st.lightsOn ? lit >= L.down * 0.92 : glow > 0.05 + L.down * 0.9;
        if (!on) continue;
        shown++;
        const tw = 0.5 + 0.5 * Math.sin(ts * (1.2 + L.n * 0.9) + L.ph * TAU);
        let col = BULB_WARM[L.col];
        if (st.rainbowMix > L.th) col = BULB_RAIN[(L.hue + Math.floor(step(t, 2))) % BULB_RAIN.length];
        if (love > L.lth) col = BULB_LOVE[i % 3];
        b.style(tw > 0.25 ? ST_BULB : ST_BULB_DIM);
        b.rect(L.x, L.y, 2, 2, col);
      }
      for (let i = 0; i < SMALL.length; i++) {
        const L = BULBS[Math.floor(((i + 0.5) * BULBS.length) / SMALL.length)], s = SMALL[i];
        s.x = L.x + 1; s.y = L.y + 1;
        s.intensity = shown ? 0.32 * glow : 0;
        s.color = love > 0.3 ? PINKL : LAMP;
        if (s.intensity > 0.01) r.addLight(s);
      }

      // 灯带：按 garland（0~1）螺旋长上去；一串亮点沿着灯带往上走
      const gp = st.garland;
      if (gp > 0.001) {
        const chase = step(t, 10) * 0.35;
        let tipX = 0, tipY = 0, li = 0;
        for (let i = 0; i < GARL.length; i++) {
          const g = GARL[i];
          if (g.s > gp) break;
          tipX = g.x; tipY = g.y;
          if (g.front < -0.12) continue;
          let col;
          if (st.rainbowMix > 0.5 || (st.rainbowMix > 0.02 && hash1(i >> 3, 801) < st.rainbowMix)) col = RAINBOW[(Math.floor(g.s * 42 + step(t, 3) * 2) % HUES.length) * 3];
          else col = g.front > 0.5 ? WARM[4] : GOLD[5];
          const hi = ((g.s * 9 - chase) % 1 + 1) % 1 < 0.08;
          b.style(hi ? ST_GARL_HI : ST_GARL);
          b.rect(g.x, g.y, 2, 2, hi ? WARM[5] : col);
          if (li < GARL_L.length && i % Math.floor(GARL.length / GARL_L.length) === 0 && g.front > 0.3) {
            const l = GARL_L[li++]; l.x = g.x + 1; l.y = g.y + 1; l.intensity = 0.22;
            l.color = st.rainbowMix > 0.5 ? hexToLinear(HUES[li % HUES.length]) : LAMP;
            r.addLight(l);
          }
        }
        // 正在长的那一头闪着光
        if (gp < 0.999) {
          r.fx.style({ blend: 'add', lit: false, z: 0 });
          r.fx.star(tipX + 1, tipY + 1, px(6), WARM[5], 0.8, 1);
        }
      }

      // 积雪：下雪时一块块长出来（整像素地变宽）
      if (snow > 0.02) {
        b.style(ST_SNOWCAP);
        for (const c of CAPS) {
          const k = Math.max(0, Math.min(1, (snow - c.th) / 0.35));
          if (k <= 0) continue;
          const w = Math.max(2, Math.round(c.w * k)), h = Math.max(1, Math.round(c.h * (0.5 + 0.5 * k)));
          b.style({ z: c.z });
          b.ellipse(c.x, c.y, w, h, 0, SNOW[11]);
        }
      }

      // 星空：闪烁（分段，不是每帧乱跳）
      r.fx.style({ blend: 'add', lit: false, z: 0.99 });
      for (const s of TWINKLE) {
        const v = 0.5 + 0.5 * Math.sin(step(t, 6) * s.f + s.ph);
        if (v > 0.55) {
          r.fx.rect(s.x, s.y, 1, 1, SNOW[11], v);
          if (v > 0.93) { r.fx.rect(s.x - 1, s.y, 3, 1, SNOW[9], 0.5); r.fx.rect(s.x, s.y - 1, 1, 3, SNOW[9], 0.5); }
        }
      }
      // 雪地闪光（只在雪地上：on 深度带）
      r.fx.style({ blend: 'add', lit: false, z: 0, on: [Z_GROUND - 0.03, Z_GROUND + 0.01] });
      for (const g of GLINTS) {
        const v = Math.sin(step(t, 5) * g.f + g.ph);
        if (v < 0.8) continue;
        const a = 0.35 + 0.4 * (1 + 0.6 * snow) * (v - 0.8) / 0.2;
        r.fx.rect(g.x, g.y, 2, 1, SNOW[11], a);
        if (g.big && v > 0.93) { r.fx.rect(g.x, g.y - 1, 1, 3, SNOW[11], a * 0.8); r.fx.rect(g.x - 1, g.y, 4, 1, SNOW[10], a * 0.5); }
      }
      r.fx.style({ on: null });
      // 下雪：雪地慢慢变白（新雪盖上去），只加在雪地那一层深度上
      if (snow > 0.02) {
        r.fx.style({ blend: 'add', lit: false, z: 0, on: [Z_GROUND - 0.005, Z_GROUND + 0.01] });
        r.fx.rect(0, HORIZON - px(6), W, H - HORIZON + px(6), SNOW[6], 0.12 * Math.round(snow * 4) / 4);
        r.fx.style({ on: null });
      }
      // 下雪时天空稍微亮一点（雪夜的天光）
      if (snow > 0.02) {
        r.fx.style({ blend: 'add', lit: false, z: 0.99, on: [0.97, 1] });
        r.fx.rect(0, 0, W, Math.round(H * 0.72), NIGHT[16], 0.18 * snow);
        r.fx.style({ on: null });
      }
      // 开灯：星星发出一下十字光
      const sinceOn = t - st.lightsAt;
      if (st.lightsOn && sinceOn < 0.8) {
        r.fx.style({ blend: 'add', lit: false, z: 0 });
        r.fx.star(CX, STAR_Y, px(18) * Math.sin((Math.floor(sinceOn * 12) / 12 / 0.8) * Math.PI), WARM[5], 0.8, 1);
      } else if (glow > 0.5) {
        const g = (t % 5) / 5;
        if (g < 0.1) { r.fx.style({ blend: 'add', lit: false, z: 0 }); r.fx.star(CX, STAR_Y, px(11) * Math.sin(Math.floor(g * 120) / 12 * Math.PI), WARM[5], 0.5, 1); }
      }

      // 比心：粉色像素爱心从树上飘起来，往上走、左右轻轻摆，最后一格一格地淡掉
      let hl = 0;
      for (const hrt of st.hearts) {
        const age = t - hrt.t0;
        if (age < 0 || age > 4.2) continue;
        const k = hrt.k;
        const sx = CX + Math.round((hash1(k, 901) * 2 - 1) * HALF * 0.75), sy = Math.round(TOP + (BASE - TOP) * (0.25 + hash1(k, 902) * 0.5));
        const a4 = Math.floor(age * 8) / 8;
        const x = Math.round(sx + Math.sin(a4 * 2.2 + k) * px(5)), y = Math.round(sy - a4 * H * 0.09);
        const alpha = age < 0.3 ? 0.5 : age > 3 ? Math.max(0, Math.ceil((4.2 - age) / 1.2 * 4) / 4) : 1;
        const sc = Math.max(2, Math.round(px(2.4)));
        r.fx.style({ blend: 'alpha', lit: false, z: 0 });
        for (let row = 0; row < HEART.length; row++) for (let col = 0; col < 7; col++) {
          if (HEART[row][col] !== '1') continue;
          const c = row === 1 && col < 3 ? LOVE[5] : row > 3 ? LOVE[2] : LOVE[3];
          r.fx.rect(x + (col - 3) * sc, y + (row - 3) * sc, sc, sc, c, alpha);
        }
        r.fx.style({ blend: 'add', lit: false, z: 0 });
        r.fx.glow(x, y, px(14), LOVE[3], 0.25 * alpha, 2);
        if (hl < HEART_L.length) { const l = HEART_L[hl++]; l.x = x; l.y = y; l.intensity = 0.5 * alpha; r.addLight(l); }
      }

      // 下雪：远的在树后面，近的在所有东西前面；下雪时越来越密
      for (const F of FLAKES) {
        const dens = F.base + (1 - F.base) * snow, cut = Math.round(F.p.count * dens);
        r.fx.style({ blend: 'alpha', lit: false, air: true, z: F.z });
        F.p.each(step(t, 30), (/** @type {number} */ i, /** @type {number} */ age, /** @type {number} */ r1, /** @type {number} */ r2) => {
          if (i >= cut) return;
          const x = Math.round(r1 * (W + 20) - 10 + loopWind(r1 * 300, t + r2 * LOOP, LOOP, F.sway)), y = Math.round(-6 + age * (H + 12));
          r.fx.rect(x, y, F.size, F.size, F.col, F.a);
        });
      }
    },
  });

  const app = await createApp({
    canvas, width: W, height: H, seed: 1, scenes: { pixel: scene }, initial: 'pixel',
    params, pageContract, pointer: false,
    input: { keys: {}, padButtons: {} },
    rendererOptions: { depth: STACK.depth, letterbox: [0.02, 0.016, 0.06], ...(scale ? { scale } : {}) },
  });
  return app;
}
