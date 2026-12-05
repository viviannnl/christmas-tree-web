// ASCII 风格：完全照用户的「ASCII Christmas Tree.html」画（银河背景、点云做的树、彩色礼物、金色螺旋、彩灯、星星、飘雪）。
// 和 3D 版只共用一件东西：镜头。HTML 里的树按 3D 树的尺寸放到世界里（地面 y=0，树尖 ≈ 2.95），用同一个镜头投影，
// 所以两种风格切换时树的大小和位置完全一样（剪辑可以无缝切换），转镜头时字符树也跟着转。
// 四个手势模式：开灯 = 小灯亮起 + 星星爆火花；下雪 = 雪更密；灯带 = 金色螺旋和珠子一圈圈长出来、小灯变彩色；比心 = ASCII 爱心 + 小灯变粉。
// 画在一张 2D canvas 上（盖在 3D 画面上面，不挡鼠标），字符用 fillText 画；整体发光 = 缩小、模糊、叠加回去。

import { Matrix4 } from 'three';

const _m = new Matrix4();   // 镜头矩阵相乘用（避免每帧 new）
const FONT = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
const C = (s) => s.charCodeAt(0);
const STR = []; for (let i = 0; i < 128; i++) STR[i] = String.fromCharCode(i);
const RAMP = [...'.:-=+*x#%@'].map(C), ALT = [...',;~=+x*%#&'].map(C);
const TRUNK = [...':!|I#'].map(C), SNOWR = [...'.,:-~='].map(C), SKYR = [...'.:-~=+*x%'].map(C);
const TAU = Math.PI * 2;
// 形状匹配（参考 Alex Harri《ASCII characters are not pixels》）：每个字格分成 SX×SY 个小区域，
// 比较「这一格哪里亮」和「这个字哪里有墨」，挑形状最像的字 → 物体的轮廓又锐又清楚（不是只按亮度挑字）
const SX = 2, SY = 3, SK = SX * SY, QL = 8;               // QL：查表时每个分量分几档
// 只用符号和少数线条感强的字母（全部字母都用的话，整棵树像一页乱码文字）
// 两套字：里面按亮度用一串由疏到密的字（像 p5.asciify 的亮度层）；边上（轮廓、每层下沿、格子里亮暗突然变化）按形状挑线条字
const EDGE_GLYPHS = [...".,'-_~^|/\\()"].map(C), FILL_GLYPHS = [...".,:-=+*x#"].map(C);   // @ 留给彩球
const DIR_EXP = 2.2, GLOBAL_EXP = 1.6, GAIN = 0.5;          // 方向对比增强、整体对比增强的指数；亮度放大
/** 固定种子的随机数（mulberry32）：同一个种子每次给出同样的一串数 → 星星不会因为改窗口大小而乱跳，截图可以逐像素对比 */
const seeded = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

// ---------- 场景（HTML 的单位：地面 y = -1，树尖 1.30），只建一次 ----------
// 底 y、顶 y、半径。HTML 原来是 [[-0.60, 0.16, 1.00], [-0.24, 0.54, 0.80], [0.12, 0.92, 0.60], [0.50, 1.26, 0.40]]；
// 为了和 3D 树的轮廓对上（无缝剪辑），每层的底边落在 3D 树的圆锥线上：最下面一层伸到接近地面、稍微窄一点
const TIERS = [[-0.86, 0.05, 1.00], [-0.45, 0.45, 0.85], [-0.02, 0.85, 0.65], [0.40, 1.26, 0.45]];
const TOP = 1.30, GROUND = -1.0, GR = 1.45, FLARE = 2.3;
const S = 2.95 / (TOP - GROUND);   // HTML 单位 → 3D 世界（3D 树：地面 0，树尖约 2.95）
const SHADE_PITCH = 0.45, SHADE_CP = Math.cos(SHADE_PITCH), SHADE_SP = Math.sin(SHADE_PITCH);   // 算光照时额外往下看的角度
const LIGHT = (() => { const v = [-0.45, 0.6, 0.66], l = Math.hypot(...v); return v.map((a) => a / l); })();

function build() {
  let seed = 11;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const cloud = (n) => ({ n, x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n),
    nx: new Float32Array(n), ny: new Float32Array(n), nz: new Float32Array(n), tex: new Float32Array(n), k: new Float32Array(n) });
  const setP = (c, i, x, y, z, nx, ny, nz) => {
    const l = Math.hypot(nx, ny, nz) || 1;
    c.x[i] = x; c.y[i] = y; c.z[i] = z; c.nx[i] = nx / l; c.ny[i] = ny / l; c.nz[i] = nz / l; c.tex[i] = rnd();
  };
  const outerR = (y) => {
    let m = 0;
    for (const [y0, y1, R] of TIERS) if (y >= y0 && y <= y1) m = Math.max(m, R * ((y1 - y) / (y1 - y0)) ** FLARE);
    return m;
  };
  // 树叶：四层下垂的圆锥，枝尖一扇一扇的
  const area = TIERS.map(([y0, y1, r]) => r * Math.hypot(r, y1 - y0)), totA = area.reduce((a, b) => a + b);
  const NF = 72000, fol = cloud(NF);   // 密一点：每个字格分成 2×3 个小格采样，点太少会有洞
  {
    let i = 0;
    TIERS.forEach(([y0, y1, R], t) => {
      const m = t === 3 ? NF - i : Math.round(NF * area[t] / totA), hg = y1 - y0;
      for (let j = 0; j < m; j++, i++) {
        const th = rnd() * TAU, h = rnd() ** (1 / (FLARE + 1)), ph = 9 * th + t * 1.7, tip = Math.max(0, Math.sin(ph));
        const r = R * h ** FLARE * (1 + 0.10 * Math.sin(ph) + 0.03 * Math.sin(23 * th + t));
        const y = y1 - h * hg - 0.10 * tip * h ** 4;
        setP(fol, i, r * Math.cos(th), y, r * Math.sin(th),
          Math.cos(th) + (rnd() - 0.5) * 0.6, R * FLARE * h ** (FLARE - 1) / hg + (rnd() - 0.5) * 0.6, Math.sin(th) + (rnd() - 0.5) * 0.6);
        fol.k[i] = h;
      }
    });
  }
  // 金色螺旋 + 反方向的一串珠子
  const NG = 1700, gar = cloud(NG);
  for (let i = 0; i < NG; i++) {
    const u = i / (NG - 1), y = 1.16 - u * 1.94, th = u * TAU * 4.25 + 0.6, r = outerR(y) * 1.03 + 0.02;
    setP(gar, i, r * Math.cos(th), y, r * Math.sin(th), Math.cos(th), 0.4, Math.sin(th)); gar.k[i] = u;
  }
  const NB = 96, bead = cloud(NB);
  for (let i = 0; i < NB; i++) {
    const u = (i + 0.5) / NB, y = 1.05 - u * 1.82, th = -u * TAU * 3.6 + 2.4, r = outerR(y) * 1.04 + 0.025;
    setP(bead, i, r * Math.cos(th), y, r * Math.sin(th), Math.cos(th), 0.3, Math.sin(th)); bead.k[i] = u;
  }
  // 小灯和彩球
  // 前 96 颗和 HTML 一模一样；后面多加的 360 颗用另一串随机数（不影响后面彩球、礼物的位置），让开灯更明显
  const NL0 = 96, NL = 456, lit = cloud(NL), lf = new Float32Array(NL), lph = new Float32Array(NL), lon = new Float32Array(NL);
  for (let i = 0; i < NL0; i++) {
    const y = -0.80 + rnd() * 1.96, th = rnd() * TAU, r = outerR(y) * 1.01 + 0.01;
    setP(lit, i, r * Math.cos(th), y, r * Math.sin(th), Math.cos(th), 0.3, Math.sin(th));
    lf[i] = 0.8 + 1.8 * rnd(); lph[i] = rnd() * TAU; lon[i] = rnd() * 0.9;
  }
  {
    let s2 = 4242; const rnd2 = () => (s2 = s2 * 16807 % 2147483647) / 2147483647;
    for (let i = NL0; i < NL; i++) {
      const y = -0.80 + rnd2() * 1.96, th = rnd2() * TAU, r = outerR(y) * 1.01 + 0.01;
      const l = Math.hypot(Math.cos(th), 0.3, Math.sin(th));
      lit.x[i] = r * Math.cos(th); lit.y[i] = y; lit.z[i] = r * Math.sin(th);
      lit.nx[i] = Math.cos(th) / l; lit.ny[i] = 0.3 / l; lit.nz[i] = Math.sin(th) / l; lit.tex[i] = rnd2();
      lf[i] = 0.8 + 1.8 * rnd2(); lph[i] = rnd2() * TAU; lon[i] = rnd2() * 0.9;
    }
  }
  const NO = 28, orn = cloud(NO);
  for (let i = 0; i < NO; i++) {
    const y = -0.78 + rnd() * 1.82, th = rnd() * TAU, r = outerR(y) * 1.02 + 0.03;
    setP(orn, i, r * Math.cos(th), y, r * Math.sin(th), Math.cos(th), 0.2, Math.sin(th)); orn.k[i] = i % 4;
  }
  // 树干
  const NT = 2400, trunk = cloud(NT);
  for (let i = 0; i < NT; i++) {
    const th = rnd() * TAU, y = GROUND + rnd() * 0.48;
    setP(trunk, i, 0.14 * Math.cos(th), y, 0.14 * Math.sin(th), Math.cos(th), 0, Math.sin(th));
  }
  // 树下一小圈雪，树影里暗一点
  const NGD = 9000, gnd = cloud(NGD), gbase = new Float32Array(NGD);
  for (let i = 0; i < NGD; i++) {
    const r = GR * Math.sqrt(rnd()), th = rnd() * TAU;
    setP(gnd, i, r * Math.cos(th), GROUND, r * Math.sin(th), 0, 1, 0); gnd.k[i] = r;
    gbase[i] = (0.62 + 0.12 * Math.sin(th * 7 + r * 9)) * (0.4 + 0.6 * smooth((r - 0.3) / 0.9)) * (1 - smooth((r - 1.12) / 0.33));
  }
  // 礼物：[x, z, 宽, 高, 深, 转角, 盒子颜色, 丝带颜色]
  // 礼物颜色：暖色一家（红、金、玫红、橙）+ 对比的丝带。不用蓝（和淡紫蓝的雪地混在一起）、不用绿（和树混在一起）
  // —— 照 papercraft skill palettes.md 的规则：地面比上面的东西暗、淡；颜色淡的东西放在淡的地面上会看不见
  const GIFTS = [[0.88, 0.62, 0.34, 0.26, 0.30, 0.4, [235, 45, 60], [255, 210, 95]],
    [-0.92, 0.52, 0.30, 0.22, 0.30, -0.3, [255, 70, 160], [255, 235, 200]],
    [0.10, -1.12, 0.36, 0.30, 0.32, 0.2, [255, 190, 50], [235, 45, 60]],
    [-0.28, 1.12, 0.26, 0.20, 0.26, 0.9, [255, 120, 40], [255, 235, 200]]];
  const PER = 1600, gift = cloud(PER * GIFTS.length);
  {
    let i = 0;
    GIFTS.forEach(([gx, gz, w, h, d, yaw], gi) => {
      const faces = [w * d, w * h, w * h, d * h, d * h], tot = faces.reduce((s, f) => s + f, 0);
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      for (let j = 0; j < PER; j++, i++) {
        let q = rnd() * tot, f = 0; while (q > faces[f]) { q -= faces[f]; f++; }
        const a = rnd() - 0.5, b = rnd() - 0.5; let x, y, z, nx = 0, ny = 0, nz = 0, rib;
        if (f === 0) { x = a * w; z = b * d; y = h; ny = 1; rib = Math.abs(a) < 0.07 || Math.abs(b) < 0.07; }
        else if (f < 3) { x = a * w; y = (b + 0.5) * h; z = (f === 1 ? 0.5 : -0.5) * d; nz = f === 1 ? 1 : -1; rib = Math.abs(a) < 0.07; }
        else { z = a * d; y = (b + 0.5) * h; x = (f === 3 ? 0.5 : -0.5) * w; nx = f === 3 ? 1 : -1; rib = Math.abs(a) < 0.07; }
        setP(gift, i, gx + x * cy - z * sy, GROUND + y, gz + x * sy + z * cy, nx * cy - nz * sy, ny, nx * sy + nz * cy);
        gift.k[i] = gi + (rib ? 0.5 : 0);
      }
    });
  }
  // 雪花（比 HTML 的范围大：我们的镜头看得更宽）；星星亮起时甩出的火花
  const NS = 1400, fx = new Float32Array(NS), fz = new Float32Array(NS), fv = new Float32Array(NS), fp = new Float32Array(NS), fl = new Float32Array(NS);
  for (let i = 0; i < NS; i++) { fx[i] = (rnd() - 0.5) * 11; fz[i] = (rnd() - 0.5) * 8; fv[i] = 0.08 + 0.16 * rnd(); fp[i] = rnd(); fl[i] = rnd(); }
  const NSP = 150, spA = new Float32Array(NSP), spV = new Float32Array(NSP), spL = new Float32Array(NSP), spH = new Float32Array(NSP);
  for (let i = 0; i < NSP; i++) { spA[i] = rnd() * TAU; spV[i] = 160 + 380 * rnd(); spL[i] = 0.9 + 1.1 * rnd(); spH[i] = rnd(); }
  const NOISE = new Float32Array(64 * 64); for (let i = 0; i < NOISE.length; i++) NOISE[i] = rnd();
  return { fol, gar, bead, lit, lf, lph, lon, orn, trunk, gnd, gbase, GIFTS, gift, fx, fz, fv, fp, fl, spA, spV, spL, spH, NOISE };
}

const WARM = [[255, 226, 160], [255, 200, 110], [255, 236, 190], [255, 190, 60]];       // 开灯：暖金色
const LPAL = [[255, 226, 160], [255, 70, 80], [110, 165, 255], [255, 190, 60], [190, 255, 200]];  // 灯带：彩色（HTML 原来的）
const PINK = [[255, 150, 190], [255, 110, 160], [255, 200, 220], [240, 130, 200]];      // 比心
// 蝴蝶结（象牙白）：上面两个圈，中间一个结，下面两条飘带
const BOW_BIG = [            // ~ = 挖空（圈里面露出背景，轮廓更清楚）
  ' .-.   .-. ',
  '(~~~\\o/~~~)',
  " '-'/~\\'-' ",
  '   /   \\   '];
const BOW_SMALL = [
  '(\\o/)',
  ' / \\ '];
const HEART_BIG = [
  ' .:::.   .:::. ',
  ':::::::.:::::::',
  ':::::::::::::::',
  "':::::::::::::'",
  "  ':::::::::'  ",
  "    ':::::'    ",
  "      ':'      "];
const HEART_SMALL = [
  ' .:. .:. ',
  ':::::::::',
  "':::::::'",
  "  ':::'  ",
  "    '    "];
const OPAL = [[235, 40, 55], [255, 200, 70], [200, 215, 240], [205, 70, 210]];
const SPAL = [[255, 255, 255], [215, 195, 255], [255, 200, 240], [180, 200, 255]];
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function createAsciiTree({ camera, container = document.body }) {
  const D = build();
  const { fol, gar, bead, lit, orn, trunk, gnd, gbase, GIFTS, gift } = D;
  const NF = fol.n, NG = gar.n, NB = bead.n, NL = lit.n, NO = orn.n, NT = trunk.n, NGD = gnd.n, NS = D.fx.length, NSP = D.spA.length;

  const cv = document.createElement('canvas');
  cv.id = 'ascii-tree';
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;display:none;z-index:0';
  container.appendChild(cv);
  const ctx = cv.getContext('2d');
  const trail = document.createElement('canvas'), tx = trail.getContext('2d');
  const g1 = document.createElement('canvas'), g1x = g1.getContext('2d');
  const g2 = document.createElement('canvas'), g2x = g2.getContext('2d');
  const hasFilter = typeof g1x.filter === 'string';

  // ---------- 字符网格 ----------
  let W, H, dpr, fs, cw, ch, cols, rows, N, unit = 100, bgGrad = null;
  const halo = { x: 0, y: 0, r: 0, a: 0, col: [255, 228, 150] };   // 星星背后的光晕（像灯塔的灯）
  let zb, chr, cr, cg, cb, mov, lay, hash, acc, cnt, bacc, stars = [];
  // 「表面」层（树叶、树干、礼物、雪地）：先把点画进更细的小格，再按形状挑字
  const NQ = NF + NT + gift.n + NGD;
  const qt = new Uint8Array(NQ), qs = new Int32Array(NQ), qz = new Float32Array(NQ), qv = new Float32Array(NQ), qr = new Float32Array(NQ), qg = new Float32Array(NQ), qb = new Float32Array(NQ);
  let SW = 0, SH = 0, subT, subE, blurV, subZ, subV, subR, subG, subB, subN, nq = 0;
  // 调试视图（?view=value / depth / type / edge）：一次只看一步，画面不对时能看出是哪一步出的问题
  const VIEW = new URLSearchParams(location.search).get('view');
  let dbgK;   // 每个字格是怎么挑的字：0 没有表面，1 里面（密度阶梯），2 边（形状匹配），3 礼物
  const vec = new Float32Array(SK), ext = new Float32Array(SK);

  // ---------- 每个字的「形状」：在 SX×SY 个小区域里各有多少墨（按整套可打印字里最浓的归一化） ----------
  let edgeSet = null, fillSet = null;
  function buildGlyphs() {
    const w = Math.ceil(cw), h = ch, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.font = `700 ${fs}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    const area = new Float32Array(SK);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) area[Math.min(SY - 1, y * SY / h | 0) * SX + Math.min(SX - 1, x * SX / w | 0)]++;
    const shapeOf = (code) => {
      const v = new Float32Array(SK); if (code === 32) return v;
      g.clearRect(0, 0, w, h); g.fillText(STR[code], w / 2, h / 2);
      const d = g.getImageData(0, 0, w, h).data;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = d[(y * w + x) * 4 + 3]; if (a) v[Math.min(SY - 1, y * SY / h | 0) * SX + Math.min(SX - 1, x * SX / w | 0)] += a / 255;
      }
      for (let k = 0; k < SK; k++) v[k] /= area[k];
      return v;
    };
    let mx = 0; for (let k = 33; k < 127; k++) for (const x of shapeOf(k)) mx = Math.max(mx, x);
    const makeSet = (list) => {
      const codes = [32, ...list], V = new Float32Array(codes.length * SK), dens = [];
      codes.forEach((code, n) => { const v = shapeOf(code); let m = 0; for (let k = 0; k < SK; k++) { V[n * SK + k] = v[k] / mx; m += v[k] / mx; } dens.push(m / SK); });
      return { codes, V, dens, LUT: new Uint8Array(QL ** SK) };
    };
    edgeSet = makeSet(EDGE_GLYPHS); fillSet = makeSet(FILL_GLYPHS);
  }
  /** 边上：v（SK 个 0~1）→ 形状最像的字（结果存表，同样的输入只算一次） */
  function pickGlyph(set, v) {
    let key = 0; for (let k = SK - 1; k >= 0; k--) key = key * QL + Math.min(QL - 1, Math.max(0, v[k] * QL | 0));
    let hit = set.LUT[key];
    if (!hit) {
      let best = 0, bd = 1e9, kk = key;
      const q = []; for (let k = 0; k < SK; k++) { q.push(((kk % QL) + 0.5) / QL); kk = kk / QL | 0; }
      for (let n = 0; n < set.codes.length; n++) {
        let d = 0; for (let k = 0; k < SK; k++) { const e = q[k] - set.V[n * SK + k]; d += e * e; }
        if (d < bd) { bd = d; best = n; }
      }
      hit = set.LUT[key] = best + 1;
    }
    return set.codes[hit - 1];
  }
  /** 里面：平均亮度 → 浓淡最接近的字 */
  function pickFill(lum) {   // lum 0~1 → 均匀地分到一串由疏到密的字上（空格 . , : - = + * x #）
    const n = fillSet.codes.length;
    return fillSet.codes[Math.max(0, Math.min(n - 1, Math.round(Math.pow(Math.max(0, lum), 1.15) * (n - 1))))];
  }
  /** 把一个点（刚用 P 投影过）画进小格：value = 亮度 0~1，R/G/B = 颜色 */
  let surfType = 0;   // 0 = 树叶/树干/雪地，1 = 礼物盒，2 = 丝带
  function surf(value, R, G, B) {
    const x = Math.floor(PX / cw * SX), y = Math.floor(PY / ch * SY);
    if (x < 0 || y < 0 || x >= SW || y >= SH || PZ < -1e8) return;
    const sIdx = y * SW + x;
    qt[nq] = surfType; qs[nq] = sIdx; qz[nq] = PZ; qv[nq] = value; qr[nq] = R; qg[nq] = G; qb[nq] = B; nq++;
    if (PZ > subZ[sIdx]) subZ[sIdx] = PZ;
  }
  const FOL_LO = [8, 58, 30], FOL_MID = [40, 150, 70], FOL_HI = [150, 235, 140];

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
    cv.width = trail.width = Math.round(W * dpr); cv.height = trail.height = Math.round(H * dpr);
    g1.width = Math.max(1, W / 3 | 0); g1.height = Math.max(1, H / 3 | 0);
    g2.width = Math.max(1, W / 9 | 0); g2.height = Math.max(1, H / 9 | 0);
    fs = Math.round(Math.min(15, Math.max(9, H / 66)));
    ctx.font = `700 ${fs}px ${FONT}`; cw = ctx.measureText('M').width || fs * 0.6; ch = Math.round(fs * 1.15);
    cols = Math.ceil(W / cw); rows = Math.ceil(H / ch); N = cols * rows;
    zb = new Float32Array(N); dbgK = new Uint8Array(N); chr = new Uint8Array(N); cr = new Float32Array(N); cg = new Float32Array(N); cb = new Float32Array(N);
    mov = new Uint8Array(N); lay = new Uint8Array(N); acc = new Float32Array(N); cnt = new Uint16Array(N); bacc = new Float32Array(N);
    const rh = seeded(1225); hash = new Uint8Array(N); for (let i = 0; i < N; i++) hash[i] = rh() * 256;
    SW = cols * SX; SH = rows * SY; const NSUB = SW * SH;
    subT = new Uint8Array(NSUB); subE = new Uint8Array(NSUB); blurV = new Float32Array(NSUB); subZ = new Float32Array(NSUB); subV = new Float32Array(NSUB); subR = new Float32Array(NSUB); subG = new Float32Array(NSUB); subB = new Float32Array(NSUB); subN = new Float32Array(NSUB);
    buildGlyphs();
    stars = [];
    // 星星的位置按屏幕的比例存（0~1），用固定种子：改窗口大小时同一颗星还在同一个地方，只是多几颗少几颗
    const rs = seeded(20261205);
    for (let i = 0, n = Math.round(N * 0.014); i < n; i++) {
      const u = rs(), w = rs(), b = 0.25 + 0.5 * rs(), f = 0.4 + 1.6 * rs(), p = rs() * TAU, col = SPAL[rs() * 4 | 0], big = rs() < 0.06;
      stars.push({ c: u * cols | 0, r: w * rows | 0, b, f, p, col, big });
    }
    bgGrad = ctx.createRadialGradient(W * 0.68, H * 0.26, 0, W * 0.68, H * 0.26, Math.max(W, H) * 0.85);
    bgGrad.addColorStop(0, '#1a0f3a'); bgGrad.addColorStop(0.45, '#0d0822'); bgGrad.addColorStop(1, '#040209');
    tx.setTransform(1, 0, 0, 1, 0, 0); tx.fillStyle = '#000'; tx.fillRect(0, 0, trail.width, trail.height);
  }
  resize();
  addEventListener('resize', resize);
  document.fonts?.load?.(`700 14px "JetBrains Mono"`).then(resize, () => {});

  // ---------- 投影：用 3D 场景的镜头 ----------
  let PX = 0, PY = 0, PZ = 0, NZ = 0;
  let e = null, v = null;
  function P(x, y, z) {
    const X = x * S, Y = (y - GROUND) * S, Z = z * S;
    const w = e[3] * X + e[7] * Y + e[11] * Z + e[15];
    if (w < 0.05) { PX = -1e5; PY = -1e5; PZ = -1e9; return; }
    PX = ((e[0] * X + e[4] * Y + e[8] * Z + e[12]) / w + 1) * 0.5 * W;
    PY = (1 - (e[1] * X + e[5] * Y + e[9] * Z + e[13]) / w) * 0.5 * H;
    PZ = -w / S;                      // 越大越靠近镜头（HTML 的单位）
  }
  /** 和 P 一样，但输入是 3D 世界坐标（3D 模型的装饰用） */
  function PW(X, Y, Z) { P(X / S, Y / S + GROUND, Z / S); }
  function shade(nx, ny, nz) {        // 朝向 (nx, ny, nz) 的面有多亮；NZ = 有多朝着镜头
    const x1 = v[0] * nx + v[4] * ny + v[8] * nz, yv = v[1] * nx + v[5] * ny + v[9] * nz, zv = v[2] * nx + v[6] * ny + v[10] * nz;
    // 光照按 HTML 那样「从上往下看」来算（我们的镜头是低角度仰拍，直接算的话朝上的树叶都背光、树会很暗）
    const y2 = yv * SHADE_CP - zv * SHADE_SP, z2 = yv * SHADE_SP + zv * SHADE_CP;
    NZ = z2; return Math.max(0, x1 * LIGHT[0] + y2 * LIGHT[1] + z2 * LIGHT[2]);
  }
  function put(c, r, code, R, G, B, z, m, l) {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const i = r * cols + c; if (z <= zb[i]) return;
    zb[i] = z; chr[i] = code; cr[i] = R; cg[i] = G; cb[i] = B; mov[i] = m; lay[i] = l;
  }
  function top(c, r, code, R, G, B, m) {   // 画在最上面，但只在比原来的字更亮时
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const i = r * cols + c;
    if (chr[i] && Math.max(cr[i], cg[i], cb[i]) >= Math.max(R, G, B)) return;
    zb[i] = 1e9; chr[i] = code; cr[i] = R; cg[i] = G; cb[i] = B; mov[i] = m; lay[i] = 9;
  }
  function force(c, r, code, R, G, B) {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const i = r * cols + c; zb[i] = 1e9; chr[i] = code; cr[i] = R; cg[i] = G; cb[i] = B; mov[i] = 0; lay[i] = 9;
  }
  const cellC = () => Math.floor(PX / cw), cellR = () => Math.floor(PY / ch);
  function slopeChar(dx, dyUp) {
    const a = ((Math.atan2(dyUp, dx) * 180 / Math.PI) % 180 + 180) % 180;
    return a < 22.5 || a >= 157.5 ? 45 : a < 67.5 ? 47 : a < 112.5 ? 124 : 92;   // - / | \
  }

  // ---------- 银河夜空 ----------
  const NOISE = D.NOISE;
  function vn(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const a = xi & 63, b = yi & 63, a1 = (a + 1) & 63, b1 = (b + 1) & 63;
    const u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
    const t0 = NOISE[b * 64 + a] + (NOISE[b * 64 + a1] - NOISE[b * 64 + a]) * u;
    const t1 = NOISE[b1 * 64 + a] + (NOISE[b1 * 64 + a1] - NOISE[b1 * 64 + a]) * u;
    return t0 + (t1 - t0) * w;
  }
  const fbm = (x, y) => 0.5 * vn(x, y) + 0.3 * vn(x * 2.1 + 5.2, y * 2.1 + 1.3) + 0.2 * vn(x * 4.3 + 9.1, y * 4.3 + 7.7);
  function sky(t) {
    const gx0 = W * (W > H ? 0.75 : 0.72), gy0 = H * 0.2, gs = Math.min(W, H) * 0.58, tl = -0.45, ct = Math.cos(tl), st = Math.sin(tl);
    const ns = 1 / (Math.max(W, H) * 0.2), drift = t * 0.012, rot = t * 0.12, cr_ = Math.cos(rot), sr_ = Math.sin(rot);   // 银河慢慢转：约 52 秒一圈
    for (let r = 0; r < rows; r++) {
      const py = (r + 0.5) * ch;
      for (let c = 0; c < cols; c++) {
        const px = (c + 0.5) * cw, dx = (px - gx0) / gs, dy = (py - gy0) / gs;
        const u = dx * ct + dy * st, w = (-dx * st + dy * ct) / 0.42, rr = Math.hypot(u, w) + 1e-4;
        const n = fbm(px * ns + drift, py * ns - drift * 0.5);
        // 在银河自己的平面里转（旋臂和上面的云纹一起转，不是只有花纹在滑）
        const ur = u * cr_ + w * sr_, wr = -u * sr_ + w * cr_, ng = fbm(ur * 2.2 + 3.1, wr * 2.2 + 7.7);
        const arm = Math.max(0, Math.cos(2 * (Math.atan2(wr, ur) - 2.3 * Math.log(rr)))) ** 2;
        const arms = 1.3 * arm * Math.exp(-rr * 1.15) * smooth((rr - 0.04) / 0.2) * (0.55 + 0.7 * ng);
        const core = 1.3 * Math.exp(-((rr / 0.15) ** 2)) + 0.35 * Math.exp(-rr / 0.3);
        const g = arms + core, i = r * cols + c;
        if (g > 0.16) {
          const k = Math.min(1, g), wc = Math.min(1, core * 1.2);
          let R = 70 + 120 * k, G = 40 + 90 * k, B = 150 + 105 * k;
          R += (245 - R) * wc; G += (215 - G) * wc; B += (255 - B) * wc;
          const dim = 0.45 + 0.6 * k;
          put(c, r, SKYR[Math.min(8, (g - 0.16) * 7 | 0)], R * dim, G * dim, B * dim, -1e8, 0, 7);
        } else {
          const h = smooth((n - 0.42) / 0.35) * 0.55 + g;
          if (hash[i] / 255 < h * h) {
            const k = 0.35 + 0.5 * h;
            put(c, r, h > 0.45 && hash[i] < 40 ? 58 : 46, 120 * k, 80 * k, 210 * k, -1e8, 0, 7);
          }
        }
      }
    }
    for (const s of stars) {
      const tw = 0.5 + 0.5 * Math.sin(t * s.f + s.p), b = s.b * (0.4 + 0.6 * tw * tw) + (s.big ? 0.35 * tw : 0);
      const code = b > 0.75 ? 42 : b > 0.45 ? 43 : 46, col = s.col;
      put(s.c, s.r, code, col[0] * b, col[1] * b, col[2] * b, -5e7, 0, 7);
      if (s.big && tw > 0.7) {
        const f = 0.35 * b;
        for (const [dx, dy, c_] of [[1, 0, 45], [-1, 0, 45], [2, 0, 45], [-2, 0, 45], [0, 1, 124], [0, -1, 124]]) {
          const k = f * (Math.abs(dx) === 2 ? 0.5 : 1);
          put(s.c + dx, s.r + dy, c_, col[0] * k, col[1] * k, col[2] * k, -6e7, 0, 7);
        }
      }
    }
  }

  // ---------- 和手势模式连起来的状态 ----------
  let t = 0;
  let lightsOn = false, lightsAt = -99, starBurstAt = -99, glow = 0;
  let snow = 0, snowTarget = 0;
  let garP = 0, rainbow = false;
  let love = 0, loveUntil = -99;
  const hearts = [];

  /** 每帧从 3D 版的状态读：lightsOn / snowing / garlandColor，garland = 灯带长到了几成（0~1） */
  function sync({ state, garland }) {
    if (state.lightsOn !== lightsOn) {
      lightsOn = state.lightsOn;
      if (lightsOn) { lightsAt = t; starBurstAt = t; }
    }
    snowTarget = state.snowing ? 1 : 0;
    garP = garland;
    rainbow = state.garlandColor === 'rainbow';
  }
  /** 比心：飘起几颗 ASCII 爱心，小灯变粉 4 秒 */
  let heartRng = seeded(14);           // 爱心的随机位置也用固定种子（reset 时重新开始，同样的操作得到同样的画面）
  function heart() {
    loveUntil = t + 4;
    for (let i = 0; i < 6; i++) {
      hearts.push({ t0: t + i * 0.12, x: (heartRng() - 0.5) * 2.4, y: 0.3 + heartRng() * 0.9, z: (heartRng() - 0.5) * 0.6 + 0.9,
        size: heartRng(), vy: 0.22 + heartRng() * 0.15, life: 3.2 + heartRng() * 1.2, ph: heartRng() * TAU });
    }
  }

  // ---------- 一帧 ----------
  function frame() {
    if (VIEW) dbgK.fill(0);
    zb.fill(-1e9); chr.fill(0); mov.fill(0); lay.fill(0);
    sky(t);
    const wph = (t - starBurstAt - 0.2) % 9, yw = lightsOn && t > starBurstAt + 0.2 && wph < 1.8 ? TOP + 0.1 - (TOP + 1.1) * wph / 1.4 : -99;

    // ---------- 表面层：树叶、树干、礼物、雪地 → 小格 → 按形状挑字 ----------
    nq = 0; subT.fill(0); subZ.fill(-1e9); subV.fill(0); subR.fill(0); subG.fill(0); subB.fill(0); subN.fill(0);
    // 树下一小圈雪
    for (let i = 0; i < NGD; i++) {
      const lum = gbase[i] * (0.85 + 0.3 * snow); if (lum < 0.05) continue;
      P(gnd.x[i], gnd.y[i], gnd.z[i]);
      surf(lum * 0.62, 150, 152, 195);   // 雪地暗一点、淡一点，礼物才站得出来
    }
    // 树干
    for (let i = 0; i < NT; i++) {
      const d = shade(trunk.nx[i], trunk.ny[i], trunk.nz[i]); if (NZ < -0.2) continue;
      const lum = 0.22 + 0.78 * d; P(trunk.x[i], trunk.y[i], trunk.z[i]);
      surf(lum * 0.8, 170, 110, 62);
    }
    // 礼物（HTML 的四个彩色小盒）：丝带比盒子亮一点，形状上就是一条线
    for (let i = 0; i < gift.n; i++) {
      const d = shade(gift.nx[i], gift.ny[i], gift.nz[i]); if (NZ < -0.05) continue;
      const k = gift.k[i], gi = k | 0, rib = k - gi > 0.1, col = GIFTS[gi][rib ? 7 : 6];
      const lum = 0.3 + 0.7 * d; P(gift.x[i], gift.y[i], gift.z[i]);
      surfType = rib ? 2 : 1; surf(rib ? 1 : Math.min(1, 0.45 + lum * 0.6), col[0], col[1], col[2]); surfType = 0;
    }
    // 树叶：亮度 = 光照 + 一点纹理 + 枝尖亮、靠里暗；开灯后一道光从上往下扫过、整体带暖金色
    for (let i = 0; i < NF; i++) {
      // 用平滑的圆锥法线算光（不用点上随机抖动的法线），亮度从受光面到背光面慢慢变 → 里面是平滑的浓淡，不是噪点
      const y = fol.y[i], rr = Math.hypot(fol.x[i], fol.z[i]) || 1;
      const d = shade(fol.x[i] / rr, 0.75, fol.z[i] / rr);   // 不按朝向剔除：被挡住的点交给深度测试（之前剔掉会在树中间留下洞）
      P(fol.x[i], y, fol.z[i]);
      const lum = Math.min(1, (0.08 + 0.86 * d + 0.06 * fol.tex[i]) * (0.35 + 0.65 * smooth((fol.k[i] - 0.15) / 0.7)));
      const b = yw > -90 ? 0.8 * Math.exp(-(((y - yw) / 0.09) ** 2)) : 0;
      const u = 0.3 + 0.7 * lum;                      // 颜色不要跟着亮度一起变太暗（暗的地方靠字变稀来表现）
      const A = u < 0.6 ? FOL_LO : FOL_MID, Bc = u < 0.6 ? FOL_MID : FOL_HI, f = u < 0.6 ? u / 0.6 : (u - 0.6) / 0.4;
      let R = A[0] + (Bc[0] - A[0]) * f, G = A[1] + (Bc[1] - A[1]) * f, B = A[2] + (Bc[2] - A[2]) * f;
      R += (230 - R) * b; G += (255 - G) * b; B += (235 - B) * b;
      const wg = 0.45 * glow * (0.35 + 0.65 * lum);
      R += (255 - R) * wg; G += (214 - G) * wg; B += (140 - B) * wg;
      surf(Math.min(1, lum + 0.5 * b), R, G, B);
    }
    // 每个小格只算最前面那一层（后面的点被挡住）
    for (let n = 0; n < nq; n++) {
      const j = qs[n]; if (qz[n] < subZ[j] - 0.07) continue;
      if (qt[n]) subT[j] = qt[n];
      subV[j] += qv[n]; subR[j] += qr[n]; subG[j] += qg[n]; subB[j] += qb[n]; subN[j]++;
    }
    for (let j = 0; j < SW * SH; j++) if (subN[j]) { const k = 1 / subN[j]; subV[j] *= k; subR[j] *= k; subG[j] *= k; subB[j] *= k; subN[j] = 1; }
    // 补洞：空的小格如果上下左右至少 3 个有东西（而且差不多一样远），就用它们的平均
    for (let y = 1; y < SH - 1; y++) for (let x = 1; x < SW - 1; x++) {
      const j = y * SW + x; if (subN[j]) continue;
      let m = 0, v_ = 0, R = 0, G = 0, B = 0, z = -1e9;
      for (const o of [j - 1, j + 1, j - SW, j + SW]) if (subN[o] === 1) { m++; v_ += subV[o]; R += subR[o]; G += subG[o]; B += subB[o]; z = Math.max(z, subZ[o]); }
      if (m >= 3) { subV[j] = v_ / m; subR[j] = R / m; subG[j] = G / m; subB[j] = B / m; subZ[j] = z; subN[j] = 2; }
    }
    // 抹平：点云本身有随机的亮暗（纹理），直接挑字的话每格形状乱跳。只和「差不多一样远」的邻居平均（不会把轮廓抹掉）
    blurV.set(subV); subE.fill(0);
    for (let y = 1; y < SH - 1; y++) for (let x = 1; x < SW - 1; x++) {
      const j = y * SW + x; if (!subN[j]) continue;
      let a = subV[j] * 2, w = 2;
      for (const o of [j - 1, j + 1, j - SW, j + SW, j - SW - 1, j - SW + 1, j + SW - 1, j + SW + 1]) if (subN[o] && Math.abs(subZ[o] - subZ[j]) < 0.1) { a += subV[o]; w++; }
      blurV[j] = a / w;
    }
    subV.set(blurV);
    // 层次：上面一层的下沿盖在下面一层前面（深度突然变近）→ 下面紧挨着的小格压暗，像一道阴影线，树一层层分得开
    for (let y = SH - 1; y >= 1; y--) for (let x = 0; x < SW; x++) {
      const j = y * SW + x, up = j - SW;
      if (subN[j] && subN[up] && subZ[up] > subZ[j] + 0.2) { subV[j] *= 0.2; if (y + 1 < SH && subN[j + SW]) subV[j + SW] *= 0.5; }
    }
    // 每个字格：取 SX×SY 个小格的亮度 → 方向对比增强（和格子外面相邻的小格比）→ 整体对比增强 → 挑字
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c, x0 = c * SX, y0 = r * SY;
      let cov = 0, front = -1e9, R = 0, G = 0, B = 0, m = 0, edge = false, lo = 9, hi = 0, mean = 0;
      for (let ky = 0; ky < SY; ky++) for (let kx = 0; kx < SX; kx++) {
        const j = (y0 + ky) * SW + x0 + kx, k = ky * SX + kx;
        if (subN[j]) { cov++; vec[k] = Math.min(1, subV[j] * GAIN); front = Math.max(front, subZ[j]); R += subR[j]; G += subG[j]; B += subB[j]; if (subE[j]) edge = true; }
        else vec[k] = 0;
      }
      if (!cov || front <= zb[i]) continue;
      if (VIEW) dbgK[i] = 1;
      for (let k = 0; k < SK; k++) { lo = Math.min(lo, vec[k]); hi = Math.max(hi, vec[k]); mean += vec[k] / SK; }
      if (cov < SK || hi - lo > 0.6) edge = true;
      // 礼物格：只用礼物自己的颜色（不和旁边的雪、树叶平均），字密一点、亮一点；丝带用 =
      let gN = 0, rN = 0, gR = 0, gG = 0, gB = 0;
      for (let ky = 0; ky < SY; ky++) for (let kx = 0; kx < SX; kx++) {
        const j = (y0 + ky) * SW + x0 + kx; if (!subN[j] || !subT[j]) continue;
        gN++; if (subT[j] === 2) rN++; gR += subR[j]; gG += subG[j]; gB += subB[j];
      }
      if (gN * 2 >= cov) {
        gR /= gN; gG /= gN; gB /= gN;
        const code = rN >= gN * 0.6 ? 61 : edge && cov < SK ? pickGlyph(edgeSet, vec) : pickFill(Math.max(0.95, mean / GAIN));
        if (VIEW) dbgK[i] = 3;
        zb[i] = front + 0.02; chr[i] = code === 32 ? 46 : code; cr[i] = gR; cg[i] = gG; cb[i] = gB; mov[i] = 0; lay[i] = 5; acc[i] = 1;
        continue;
      }
      R /= cov; G /= cov; B /= cov;
      if (!edge) { zb[i] = front; chr[i] = pickFill(mean / GAIN); cr[i] = R; cg[i] = G; cb[i] = B; mov[i] = 0; lay[i] = 1; acc[i] = 1; continue; }
      // 方向对比：每个小区域和它外侧紧挨着的小格（别的字格里）比，外面更亮 → 这里压暗，边界更清楚
      for (let ky = 0; ky < SY; ky++) for (let kx = 0; kx < SX; kx++) {
        const k = ky * SX + kx, X = x0 + kx, Y = y0 + ky; let M = vec[k];
        const look = (xx, yy) => { if (xx >= 0 && yy >= 0 && xx < SW && yy < SH) { const j = yy * SW + xx; if (subN[j]) M = Math.max(M, Math.min(1, subV[j] * GAIN)); } };
        if (kx === 0) look(X - 1, Y); if (kx === SX - 1) look(X + 1, Y);
        if (ky === 0) look(X, Y - 1); if (ky === SY - 1) look(X, Y + 1);
        ext[k] = M > 0 ? Math.pow(vec[k] / M, DIR_EXP) * M : 0;
      }
      for (let k = 0; k < SK; k++) m = Math.max(m, ext[k]);
      for (let k = 0; k < SK; k++) vec[k] = m > 0 ? Math.pow(ext[k] / m, GLOBAL_EXP) * m : 0;
      const code = pickGlyph(edgeSet, vec);
      if (cov < SK) { const f = 0.12 + 0.4 * snow; R += (235 - R) * f; G += (245 - G) * f; B += (255 - B) * f; }   // 边上带一点霜白，下雪时更白
      if (VIEW) dbgK[i] = 2;
      zb[i] = front; chr[i] = code; cr[i] = R; cg[i] = G; cb[i] = B; mov[i] = 0; lay[i] = 1; acc[i] = cov / SK;
    }
    // 雪地里偶尔一闪的小星
    for (let i = 0; i < NGD; i++) {
      if (gnd.tex[i] <= 0.985 || gbase[i] < 0.05) continue;
      if (Math.sin(t * 2.3 + gnd.tex[i] * 900) > 0.8) { P(gnd.x[i], gnd.y[i], gnd.z[i]); put(cellC(), cellR(), 42, 255, 255, 255, PZ + 0.02, 0, 3); }
    }

    // 3D 模型的装饰：白色蝴蝶结、金球（挪到字符树的表面）、香槟色礼物 + 丝带、灯笼 + 蜡烛
    if (decor) drawDecor();

    // 金色螺旋：灯带一圈圈长出来（头上一个亮点）；换颜色时变成彩虹色
    for (let i = 0; i < NG - 1; i++) {
      const u = gar.k[i]; if (u > garP) break;
      shade(gar.nx[i], gar.ny[i], gar.nz[i]); if (NZ < -0.15) continue;
      P(gar.x[i + 1], gar.y[i + 1], gar.z[i + 1]); const x2 = PX, y2 = PY;
      P(gar.x[i], gar.y[i], gar.z[i]);
      const head = garP < 1 && garP - u < 0.012;
      const s = 0.55 + 0.45 * Math.sin(u * 80 - t * 5) ** 2;
      let col = [255, 196, 78];
      if (rainbow) { const h = (u * 3 + t * 0.15) % 1; col = [255 * (0.6 + 0.4 * Math.cos(TAU * h)), 255 * (0.6 + 0.4 * Math.cos(TAU * (h - 0.33))), 255 * (0.6 + 0.4 * Math.cos(TAU * (h - 0.67)))]; }
      if (head) put(cellC(), cellR(), 42, 255, 250, 230, PZ + 0.06, 1, 2);
      else put(cellC(), cellR(), slopeChar(x2 - PX, PY - y2), col[0] * s, col[1] * s, col[2] * s, PZ + 0.04, 0, 2);
    }
    for (let i = 0; i < NB; i++) {
      if (bead.k[i] > garP) break;
      shade(bead.nx[i], bead.ny[i], bead.nz[i]); if (NZ < -0.1) continue;
      P(bead.x[i], bead.y[i], bead.z[i]);
      const red = i % 2 === 0;
      put(cellC(), cellR(), 111, red ? 240 : 215, red ? 60 : 225, red ? 70 : 245, PZ + 0.05, 0, 2);
    }
    // 彩球
    for (let i = 0; i < NO; i++) {
      const d = shade(orn.nx[i], orn.ny[i], orn.nz[i]); if (NZ < -0.1) continue;
      const col = OPAL[orn.k[i]], lum = 0.5 + 0.6 * d;
      P(orn.x[i], orn.y[i], orn.z[i]);
      put(cellC(), cellR(), i % 3 ? 64 : 79, col[0] * lum, col[1] * lum, col[2] * lum, PZ + 0.06, 0, 2);
    }
    // 小灯：开灯后一颗颗亮起（刚亮时闪一下），各自按自己的节奏闪
    const colorMix = smooth(garP * 3);
    for (let i = 0; lightsOn && i < NL; i++) {
      const on = lightsAt + D.lon[i]; if (t < on) continue;
      shade(lit.nx[i], lit.ny[i], lit.nz[i]); if (NZ < -0.1) continue;
      const flash = Math.max(0, 1 - (t - on) / 0.5);
      const b = Math.min(1.4, 0.6 + 0.6 * (0.5 + 0.5 * Math.sin(t * D.lf[i] + D.lph[i])) ** 2 + flash);
      let col = mixc(WARM[i % WARM.length], LPAL[i % LPAL.length], colorMix);
      col = mixc(col, PINK[i % PINK.length], love);
      P(lit.x[i], lit.y[i], lit.z[i]); const c = cellC(), r = cellR();
      put(c, r, b > 0.8 ? 42 : b > 0.5 ? 111 : 46, col[0] * b * 1.2, col[1] * b * 1.2, col[2] * b * 1.2, PZ + 0.08, 0, 2);
      if (b > 0.92 && r >= 0 && r < rows && c >= 0 && c < cols && zb[r * cols + c] === PZ + 0.08) {
        const k = 0.45 * b; top(c - 1, r, 45, col[0] * k, col[1] * k, col[2] * k, 0); top(c + 1, r, 45, col[0] * k, col[1] * k, col[2] * k, 0);
      }
    }

    // 飘雪：在同一个 3D 空间里（树会挡住后面的雪）；平时少一点，下雪模式全部
    const nSnow = Math.round(NS * (0.3 + 0.7 * snow));
    for (let i = 0; i < NS; i++) {
      if (D.fl[i] * NS > nSnow) continue;
      const y = 2.6 - ((t * D.fv[i] * (1 + 0.5 * snow) + D.fp[i] * 4.2) % 4.2);
      const x = D.fx[i] + 0.08 * Math.sin(t * 0.7 + D.fp[i] * 40);
      if (y < GROUND + 0.02) continue;
      P(x, y, D.fz[i]); if (PZ < -1e8) continue;
      const near = smooth((PZ + 7) / 4), k = 0.3 + 0.5 * near;
      put(cellC(), cellR(), near > 0.75 ? 42 : near > 0.35 ? 43 : 46, 225 * k, 215 * k, 255 * k, PZ, 1, 6);
    }

      // ASCII 爱心：经典的字符爱心图案，往上飘、慢慢消失（远的用小的图案）
    for (let h = hearts.length - 1; h >= 0; h--) {
      const o = hearts[h], age = t - o.t0;
      if (age > o.life) { hearts.splice(h, 1); continue; }
      if (age < 0) continue;
      const a = smooth(age / 0.4) * (1 - smooth((age - o.life + 0.9) / 0.9));
      P(o.x + 0.06 * Math.sin(age * 1.6 + o.ph), o.y + o.vy * age, o.z); if (PZ < -1e8) continue;
      const tpl = o.size > 0.5 ? HEART_BIG : HEART_SMALL;
      const c0 = Math.floor(PX / cw) - (tpl[0].length >> 1), r0 = Math.floor(PY / ch) - (tpl.length >> 1);
      tpl.forEach((row, rr) => {
        for (let cc = 0; cc < row.length; cc++) {
          const code = row.charCodeAt(cc); if (code === 32) continue;
          const hl = 1 - 0.35 * (rr / tpl.length) + (cc < row.length / 2 && rr < 3 ? 0.15 : 0);   // 左上亮一点
          const k = a * hl;
          top(c0 + cc, r0 + rr, code, 255 * k, (130 + 50 * hl) * k, (180 + 30 * hl) * k, 1);
        }
      });
    }

    // 星星：一直亮着、慢慢呼吸；开灯时爆一下 + 甩出火花
    P(0, TOP + 0.06, 0); const sc = cellC(), sr = cellR(), sx = PX, sy = PY;
    halo.a = 0;
    if (PZ > -1e8) {
      const sa_ = t - starBurstAt;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2), flash = Math.max(0, 1 - sa_ / 0.8);
      const s = Math.min(1.5, 0.75 + 0.25 * pulse + flash), lv = Math.round(2 + 1.5 * pulse + 3 * flash), lh = Math.round(lv * 1.8);
      const SG = mixc([255, 228, 150], [255, 170, 210], love * 0.6);
      // 光晕：画在背景上、字的下面；平时淡淡地呼吸，开灯后更大更亮，开灯那一下闪一下
      halo.x = sx; halo.y = sy; halo.col = SG;
      halo.r = cw * (8 + 3 * glow + 1.5 * pulse + 6 * flash);
      halo.a = Math.min(0.7, 0.2 + 0.07 * pulse + 0.09 * glow + 0.35 * flash);
      // 光束：开灯后两道暗暗的光像灯塔一样绕着树尖慢慢扫（约 10 秒一圈），越远越淡、越散
      if (glow > 0.02) {
        const STAR_Y = TOP + 0.06, ang = t * 0.63, L = 1.7;
        for (let k = 0; k < 2; k++) {
          const a0 = ang + k * Math.PI, dx = Math.cos(a0), dz = Math.sin(a0);
          P(dx * 0.1, STAR_Y, dz * 0.1); const x0 = PX, y0 = PY;
          P(dx * 0.3, STAR_Y, dz * 0.3); const ln = slopeChar(PX - x0, y0 - PY);
          for (let d = 0.16; d < L; d += 0.045) {
            const f = glow * 0.9 * (1 - d / L) ** 1.2;
            const wd = d * 0.14;                       // 光束越远越宽
            for (const o of [0, -wd, wd]) {
              P(dx * d - dz * o, STAR_Y, dz * d + dx * o); if (PZ < -1e8) continue;
              const core = o === 0, k2 = core ? f : f * 0.55;
              put(cellC(), cellR(), core && d < L * 0.55 ? ln : 46, SG[0] * k2, SG[1] * k2, SG[2] * k2, PZ, 1, 2);
            }
          }
        }
      }
      const arm = (dx, dy, len, code) => { for (let j = 1; j <= len; j++) { const f = (1 - j / (len + 1)) * s; top(sc + dx * j, sr + dy * j, code, SG[0] * f, SG[1] * f, SG[2] * f, 0); } };
      arm(1, 0, lh, 45); arm(-1, 0, lh, 45); arm(0, 1, lv, 124); arm(0, -1, lv, 124);
      const dg = Math.max(1, Math.round(lv * 0.55));
      arm(1, -1, dg, 47); arm(-1, 1, dg, 47); arm(-1, -1, dg, 92); arm(1, 1, dg, 92);
      top(sc, sr, 42, 255 * s * 1.2, 250 * s * 1.2, 235 * s * 1.2, 0);
      if (sa_ >= 0 && sa_ < 2.2) {
        const scl = unit / 250;
        for (let i = 0; i < NSP; i++) {
          if (sa_ > D.spL[i]) continue;
          const g = (1 - Math.exp(-2.4 * sa_)) / 2.4;
          const x = sx + Math.cos(D.spA[i]) * D.spV[i] * scl * g, y = sy - Math.sin(D.spA[i]) * D.spV[i] * scl * g + 150 * scl * sa_ * sa_;
          const cool = smooth(sa_ / 0.6), fade = (1 - sa_ / D.spL[i]) ** 1.2;
          const fl = sa_ > 0.65 * D.spL[i] ? ((sa_ * 18 + D.spH[i] * 7 | 0) % 2) * 0.7 + 0.3 : 1;
          const to = D.spH[i] > 0.5 ? [255, 180, 60] : [255, 80, 70], k = fade * fl;
          top(Math.floor(x / cw), Math.floor(y / ch), sa_ < 0.35 ? 42 : sa_ < 0.9 ? 43 : 46,
            (300 + (to[0] - 300) * cool) * k, (295 + (to[1] - 295) * cool) * k, (280 + (to[2] - 280) * cool) * k, 1);
        }
      }
    }
  }

  /** 调试视图：value = 每个小格的亮度（挑字之前的输入），depth = 小格的远近，type = 礼物 / 丝带 / 其他表面，
   *  edge = 每个字格走的是哪条路（灰 = 里面用密度阶梯，青 = 边上用形状匹配，橙 = 礼物）。只画表面，不画星星、灯、雪 */
  function renderDebug() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const sw = cw / SX, sh = ch / SY;
    if (VIEW === 'edge') {
      ctx.font = `700 ${fs}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const COL = [null, 'rgb(120,120,130)', 'rgb(90,255,230)', 'rgb(255,150,60)'];
      for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i++) {
        const k = dbgK[i]; if (!k || !chr[i] || lay[i] === 9) continue;
        ctx.fillStyle = COL[k]; ctx.fillText(STR[chr[i]], (c + 0.5) * cw, (r + 0.5) * ch);
      }
      return;
    }
    let zmin = 1e9, zmax = -1e9;
    if (VIEW === 'depth') for (let j = 0; j < SW * SH; j++) if (subN[j]) { zmin = Math.min(zmin, subZ[j]); zmax = Math.max(zmax, subZ[j]); }
    for (let y = 0, j = 0; y < SH; y++) for (let x = 0; x < SW; x++, j++) {
      if (!subN[j]) continue;
      let col;
      if (VIEW === 'depth') { const g = 40 + 215 * (subZ[j] - zmin) / Math.max(1e-6, zmax - zmin) | 0; col = `rgb(${g},${g},${g})`; }
      else if (VIEW === 'type') col = subT[j] === 2 ? 'rgb(255,220,60)' : subT[j] === 1 ? 'rgb(235,60,70)' : 'rgb(70,90,80)';
      else { const g = Math.min(255, subV[j] * GAIN * 255) | 0; col = `rgb(${g},${g},${g})`; }
      ctx.fillStyle = col; ctx.fillRect(x * sw, y * sh, sw + 0.5, sh + 0.5);
    }
  }

  function render() {
    if (VIEW) { renderDebug(); return; }
    tx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tx.globalCompositeOperation = 'source-over'; tx.fillStyle = 'rgba(0,0,0,0.55)'; tx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    // 变身时（clipTop > 0）：clipTop 上面是透明的，露出下面另一种风格的画面
    const clipped = clipTop > 0;
    if (clipped) { ctx.clearRect(0, 0, W, H); ctx.save(); ctx.beginPath(); ctx.rect(0, clipTop, W, H - clipTop); ctx.clip(); }
    ctx.fillStyle = bgGrad; ctx.fillRect(0, 0, W, H);
    const font = `700 ${fs}px ${FONT}`;
    for (const g of [ctx, tx]) { g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; }
    const col = (i) => `rgb(${Math.min(255, cr[i]) | 0},${Math.min(255, cg[i]) | 0},${Math.min(255, cb[i]) | 0})`;
    // 会动的东西（雪花、火花）留下短短的拖尾；其他的字清清楚楚画在上面
    for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i++) {
      if (!chr[i] || !mov[i]) continue;
      tx.fillStyle = col(i); tx.fillText(STR[chr[i]], (c + 0.5) * cw, (r + 0.5) * ch);
    }
    ctx.drawImage(trail, 0, 0, W, H);
    if (halo.a > 0.005 && halo.r > 1) {          // 星星的光晕（加在背景和拖尾层上面、清晰的字下面；拖尾层是不透明的黑底，放它下面会被盖住）
      const [hr, hg, hb] = halo.col.map(v => Math.min(255, v) | 0);
      const hgr = ctx.createRadialGradient(halo.x, halo.y, 0, halo.x, halo.y, halo.r);
      hgr.addColorStop(0, `rgba(${hr},${hg},${hb},${halo.a})`);
      hgr.addColorStop(0.3, `rgba(${hr},${hg},${hb},${halo.a * 0.5})`);
      hgr.addColorStop(1, `rgba(${hr},${hg},${hb},0)`);
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = hgr;
      ctx.fillRect(halo.x - halo.r, halo.y - halo.r, halo.r * 2, halo.r * 2);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (clipped) ctx.restore();
    for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i++) {
      if (!chr[i] || mov[i]) continue;
      ctx.fillStyle = col(i); ctx.fillText(STR[chr[i]], (c + 0.5) * cw, (r + 0.5) * ch);
    }
    // 出场时往下掉的字（不在网格上，位置是连续的）
    for (let k = 0; k < nFall; k++) {
      const o = k * 6;
      ctx.globalAlpha = fall[o + 5];
      ctx.fillStyle = `rgb(${fall[o + 2] | 0},${fall[o + 3] | 0},${fall[o + 4] | 0})`;
      ctx.fillText(STR[fallCode[k]], fall[o], fall[o + 1]);
    }
    ctx.globalAlpha = 1;
    // 发光：小模糊 + 大模糊，叠加回去
    g1x.filter = hasFilter ? 'blur(1.5px)' : 'none'; g1x.clearRect(0, 0, g1.width, g1.height); g1x.drawImage(cv, 0, 0, g1.width, g1.height);
    g2x.filter = hasFilter ? 'blur(2px)' : 'none'; g2x.clearRect(0, 0, g2.width, g2.height); g2x.drawImage(g1, 0, 0, g2.width, g2.height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.75; ctx.drawImage(g1, 0, 0, W, H);
    ctx.globalAlpha = 0.8; ctx.drawImage(g2, 0, 0, W, H);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }


  // ---------- 3D 模型的装饰（从模型表面取点） ----------
  let decor = null;
  const DECOR_SUNK = 0.86;
  const DECOR = [
    // [名字, 类型, 每平方米多少个点]
    [/^Ornaments_/, 'ball', 0]   // 只要金球。礼物、灯笼（太抢眼）和蝴蝶结（字符图案）用户试过后都不要
  ];
  /** HTML 树在高度 Y（世界坐标）处的外半径（世界坐标），取附近的最大值，免得掉进两层之间的缝里 */
  function htmlR(Y) {
    let m = 0;
    for (const dy of [-0.1, -0.05, 0, 0.05, 0.1]) {
      const y = (Y + dy) / S + GROUND;
      for (const [y0, y1, R] of TIERS) if (y >= y0 && y <= y1) m = Math.max(m, R * ((y1 - y) / (y1 - y0)) ** FLARE);
    }
    return m * S;
  }
  let balls = [], bows = [];
  /** 把一个网格拆成一块块（连在一起的顶点算一块）：每块的中心、大小、顶点数 */
  function components(mesh, THREE) {
    const pos = mesh.geometry.attributes.position, n = pos.count;
    const parent = new Int32Array(n).map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const idx = mesh.geometry.index ? mesh.geometry.index.array : Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < idx.length; i += 3) { const a = find(idx[i]); parent[find(idx[i + 1])] = a; parent[find(idx[i + 2])] = a; }
    const weld = new Map();
    for (let i = 0; i < n; i++) {
      const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
      if (weld.has(key)) parent[find(i)] = find(weld.get(key)); else weld.set(key, i);
    }
    const groups = new Map(), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const r = find(i); let g = groups.get(r); if (!g) groups.set(r, g = { x: 0, y: 0, z: 0, n: 0, pts: [] });
      g.x += v.x; g.y += v.y; g.z += v.z; g.n++; if (g.pts.length < 60) g.pts.push(v.clone());
    }
    return [...groups.values()].map((g) => {
      const c = { x: g.x / g.n, y: g.y / g.n, z: g.z / g.n, n: g.n, rad: 0 };
      for (const q of g.pts) c.rad = Math.max(c.rad, Math.hypot(q.x - c.x, q.y - c.y, q.z - c.z));
      return c;
    });
  }
  /** 离得近的块合成一个（一个蝴蝶结是好几块：两个圈、结、两条飘带） */
  function clusters(parts, dist) {
    const out = [];
    for (const p of parts.sort((a, b) => b.n - a.n)) {
      const c = out.find((o) => Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z) < dist);
      if (!c) { out.push({ ...p }); continue; }
      const w = c.n + p.n;
      c.rad = Math.max(c.rad, Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z) + p.rad);
      c.x = (c.x * c.n + p.x * p.n) / w; c.y = (c.y * c.n + p.y * p.n) / w; c.z = (c.z * c.n + p.z * p.n) / w; c.n = w;
    }
    return out;
  }
  /** 按高度从 3D 树的表面挪到字符树的表面（两棵树形状不完全一样），记下朝外的方向和颜色 */
  function onSurface(c, col) {
    const r3 = Math.max(0.15, 1.42 * (2.95 - c.y) / 2.7), f = (htmlR(c.y) * 1.03 + 0.03) / r3;
    const rr = Math.hypot(c.x, c.z) || 1;
    return { x: c.x * f, y: c.y, z: c.z * f, nx: c.x / rr, nz: c.z / rr, rad: c.rad, col: [col.r * 255, col.g * 255, col.b * 255] };
  }
  /** 从 3D 模型里取装饰的点。root = 加载好的模型 */
  function setDecor(root, THREE) {
    if (!root) { decor = null; return; }
    balls = []; bows = [];
    let seed = 99; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const pts = { x: [], y: [], z: [], nx: [], ny: [], nz: [], r: [], g: [], b: [], kind: [] };
    const KINDS = ['bow', 'ball', 'box', 'ribbon', 'lantern', 'candle', 'flame'];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh) return;
      const rule = DECOR.find(([re]) => re.test(o.name)); if (!rule) return;
      const kind = KINDS.indexOf(rule[1]);
      const col = o.material?.color ? o.material.color.clone().convertLinearToSRGB() : new THREE.Color(1, 0.8, 0.5);
      if (rule[1] === 'ball') { for (const b of components(o, THREE)) balls.push(onSurface(b, col)); return; }   // 金球：每个球只画一个字
      if (rule[1] === 'bow') { for (const b of clusters(components(o, THREE), 0.24)) bows.push(onSurface(b, col)); return; }   // 蝴蝶结：每个画一个字符图案
      const pos = o.geometry.attributes.position, idx = o.geometry.index;
      const tri = (i) => idx ? idx.getX(i) : i;
      const T = (idx ? idx.count : pos.count) / 3;
      // 每个三角形的面积（世界坐标），按面积随机取点
      const areas = new Float32Array(T); let total = 0;
      for (let t = 0; t < T; t++) {
        a.fromBufferAttribute(pos, tri(t * 3)).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(pos, tri(t * 3 + 1)).applyMatrix4(o.matrixWorld);
        c.fromBufferAttribute(pos, tri(t * 3 + 2)).applyMatrix4(o.matrixWorld);
        total += areas[t] = e1.subVectors(b, a).cross(e2.subVectors(c, a)).length() / 2;
      }
      const count = Math.min(14000, Math.max(60, Math.round(total * rule[2])));
      for (let k = 0; k < count; k++) {
        let q = rnd() * total, t = 0; while (t < T - 1 && q > areas[t]) { q -= areas[t]; t++; }
        a.fromBufferAttribute(pos, tri(t * 3)).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(pos, tri(t * 3 + 1)).applyMatrix4(o.matrixWorld);
        c.fromBufferAttribute(pos, tri(t * 3 + 2)).applyMatrix4(o.matrixWorld);
        let u = rnd(), w = rnd(); if (u + w > 1) { u = 1 - u; w = 1 - w; }
        p.copy(a).addScaledVector(e1.subVectors(b, a), u).addScaledVector(e2.subVectors(c, a), w);
        n.crossVectors(e1, e2).normalize();
        if (kind <= 1) {
          // 树上的装饰：按高度从 3D 树的表面挪到字符树的表面（两棵树的形状不完全一样）
          const r3 = Math.max(0.15, 1.42 * (2.95 - p.y) / 2.7), r = Math.hypot(p.x, p.z);
          if (r < r3 * DECOR_SUNK) continue;   // 在 3D 版里埋在针叶里看不见的部分不要（不然金球会把绿树盖满）
          const f = (htmlR(p.y) * 1.03 + 0.03) / r3;
          p.x *= f; p.z *= f;
          if (r > 1e-3 && n.x * p.x + n.z * p.z < 0) n.negate();   // 法线朝外
        }
        pts.x.push(p.x); pts.y.push(p.y); pts.z.push(p.z); pts.nx.push(n.x); pts.ny.push(n.y); pts.nz.push(n.z);
        pts.r.push(col.r * 255); pts.g.push(col.g * 255); pts.b.push(col.b * 255); pts.kind.push(kind);
      }
    });
    const F = (arr) => Float32Array.from(arr);
    decor = { balls, n: pts.x.length, x: F(pts.x), y: F(pts.y), z: F(pts.z), nx: F(pts.nx), ny: F(pts.ny), nz: F(pts.nz), r: F(pts.r), g: F(pts.g), b: F(pts.b), kind: Uint8Array.from(pts.kind) };
  }
  const BALL = [...'.oO@'].map(C), BOW = [...'.:-=+*%&8'].map(C), BOX = [...'.:-=+*x#%@'].map(C);
  function drawDecor() {
    const dz = decor;
    // 金球：一个球一个字，按在屏幕上的大小用 o O @，朝光的一面亮
    for (const b of dz.balls) {
      const d = shade(b.nx * 0.8, 0.45, b.nz * 0.8); if (NZ < -0.05) continue;
      PW(b.x, b.y, b.z); const px = b.rad * unit / S;
      const code = px > cw * 0.9 ? 64 : px > cw * 0.55 ? 79 : 111;
      const lum = 0.45 + 0.75 * d, gold = [Math.min(255, b.col[0] * 1.08), b.col[1] * 0.9, b.col[2] * 0.55];
      put(cellC(), cellR(), code, gold[0] * lum, gold[1] * lum, gold[2] * lum, PZ + 0.08, 0, 2);
    }
    // 蝴蝶结：字符图案（两个圈 + 中间的结 + 两条飘带），按在屏幕上的大小选大的或小的；朝光的一面亮
    for (const b of bows) {
      const d = shade(b.nx * 0.85, 0.35, b.nz * 0.85); if (NZ < 0.3) continue;   // 只画正面朝着镜头的（侧面的画出来只剩半个）
      PW(b.x, b.y, b.z); if (PZ < -1e8) continue;
      const px = b.rad * unit / S;
      const tpl = px > cw * 3.2 ? BOW_BIG : BOW_SMALL;
      const c0 = Math.floor(PX / cw) - (tpl[0].length >> 1), r0 = Math.floor(PY / ch) - 1;
      const lum = Math.min(1.1, (0.85 + 0.4 * d) * Math.min(1, NZ * 2 + 0.4));
      tpl.forEach((row, rr) => {
        for (let cc = 0; cc < row.length; cc++) {
          const code = row.charCodeAt(cc); if (code === 32) continue;
          if (code === 126) { force(c0 + cc, r0 + rr, 0, 0, 0, 0); continue; }
          const k = lum * (rr === 0 || code === 111 ? 1.05 : 0.85);
          force(c0 + cc, r0 + rr, code, 255 * k, 242 * k, 215 * k);   // 一定画在树叶上面（top 只在更亮时才盖，绿色树叶常常更亮）
        }
      });
    }
    for (let i = 0; i < dz.n; i++) {
      const kind = dz.kind[i];
      const d = shade(dz.nx[i], dz.ny[i], dz.nz[i]);
      if (NZ < (kind <= 1 ? 0.05 : -0.05) && kind !== 6) continue;
      PW(dz.x[i], dz.y[i], dz.z[i]); const c = cellC(), r = cellR();
      let lum = 0.3 + 0.75 * d, code, R = dz.r[i], G = dz.g[i], B = dz.b[i], zOff = 0;
      if (kind === 0) { code = BOW[Math.min(8, lum * 9 | 0)]; zOff = 0.07; }                       // 白色蝴蝶结
      else if (kind === 1) {                                                                         // 金球（金色加饱和，亮面有高光）
        code = BALL[Math.min(3, lum * 4 | 0)]; zOff = 0.08;
        R = Math.min(255, R * 1.05); G *= 0.92; B *= 0.62;
        if (d > 0.85) { R = G = 255; B = 230; }
      }
      else if (kind === 2) code = BOX[Math.min(9, lum * 10 | 0)];                                     // 礼物盒
      else if (kind === 3) { code = 61; lum = Math.min(1.1, lum + 0.15); zOff = 0.01; }              // 丝带 =
      else if (kind === 4) { code = d > 0.5 ? 124 : 35; lum *= 0.85; }                               // 灯笼 | #
      else if (kind === 5) { code = 73; }                                                            // 蜡烛 I
      else { code = 42; lum = 1.3 + 0.25 * Math.sin(t * 9 + i); R = 255; G = 200; B = 120; zOff = 0.2; } // 烛火 *
      put(c, r, code, R * lum, G * lum, B * lum, PZ + zOff, 0, 5);
    }
  }

  // ---------- 入场动画：黑屏光标 → 扫描线从下往上「解码」出整个画面 → 扫到树尖时星星点燃 + 一圈字符冲击波 ----------
  const INTRO_LEN = 4.4, SCAN_FROM = 0.8, SCAN_TO = 3.1, BAND = 4;
  const SCRAMBLE = '*+=-:/\\|x#%<>^~'.split('').map((ch) => ch.charCodeAt(0));
  let introAt = -99, introWait = false, ignited = true, igniteAt = -99;
  // over = true：变身用的入场（不黑屏、没有光标；扫描线上面是透明的，露出下面的 3D 画面）
  let introOver = false, clipTop = 0;
  // 出场：一条乱码带从上往下扫，扫过的字往下掉，上面变透明（露出下一个风格）
  const GRAV = 2600;
  let OUTRO_SCAN = 1.5, FALL_LIFE = 0.9, OUTRO_LEN = 2.6;   // outro({ scan, fall }) 可以改快
  let scanDur = SCAN_TO - SCAN_FROM, introLen = INTRO_LEN;   // intro({ scan }) 可以改快
  let outroAt = -99;
  let fall = new Float32Array(6 * 4096), fallCode = new Uint8Array(4096), nFall = 0;
  const ihash = (n) => { n = (n ^ 61) ^ (n >>> 16); n = Math.imul(n, 9); n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); return (n ^ (n >>> 15)) >>> 0; };
  function outroMask() {
    nFall = 0;
    if (outroAt < 0) return;
    const ot = t - outroAt;
    const speed = (rows + 2 * BAND) / OUTRO_SCAN;                // 每秒扫过多少行（匀速）
    const band = -BAND + speed * ot;                              // 乱码带的下沿（行）：它上面的字都在往下掉
    clipTop = Math.max(0, Math.min(H, Math.floor(band) * ch));
    const tick = Math.floor(t * 18);
    for (let r = 0, i = 0; r < rows; r++) {
      const d = band - r;                                         // > 0：带已经扫到这一行
      if (d <= 0) { i += cols; continue; }
      for (let c = 0; c < cols; c++, i++) {
        if (!chr[i]) continue;
        if (d < BAND) {                                           // 带里：字乱跳，偏亮青白
          const k = d / BAND;
          chr[i] = SCRAMBLE[ihash(i * 131 + tick) % SCRAMBLE.length];
          cr[i] += (170 - cr[i]) * k * 0.6; cg[i] += (255 - cg[i]) * k * 0.6; cb[i] += (225 - cb[i]) * k * 0.6;
          mov[i] = 0; zb[i] = 1e9;
          continue;
        }
        // 带扫过去以后：这个字开始往下掉（加速），一边掉一边轻轻左右飘、变淡
        const age = (d - BAND) / speed, h = ihash(i * 7919);
        const y = (r + 0.5) * ch + 0.5 * GRAV * age * age * (0.75 + 0.5 * (h & 255) / 255);
        const a = Math.max(0, 1 - age / FALL_LIFE);
        chr[i] = 0;
        if (y > H + ch || a <= 0.02 || nFall >= fallCode.length) continue;
        const o = nFall * 6;
        fall[o] = (c + 0.5) * cw + Math.sin(age * 5 + (h >> 8 & 63)) * cw * 0.6 * age;
        fall[o + 1] = y; fall[o + 2] = cr[i] + 40; fall[o + 3] = cg[i] + 40; fall[o + 4] = cb[i] + 40; fall[o + 5] = a;
        fallCode[nFall++] = SCRAMBLE[(h >> 4) % SCRAMBLE.length];
      }
    }
    if (ot > OUTRO_LEN) { clipTop = H; }
  }
  function introMask() {
    const it = introWait ? 0 : t - introAt;
    const ringAge = t - igniteAt;
    if (outroAt < 0 && introOver && it > introLen) clipTop = 0;
    if (!introWait && it > introLen && ringAge > 1.6) return;
    P(0, GROUND, 0); const bc = cellC(), br = cellR();
    P(0, TOP + 0.06, 0); const sx = PX, sy = PY, starRow = cellR();
    if (introWait || it <= introLen) {
      // 扫描线的位置（行号）：它下面的行已经解码好，上面的还是黑的
      const p = introWait ? 0 : smooth(Math.min(1, Math.max(0, (it - SCAN_FROM) / scanDur)));
      const scan = rows + 2 - (rows + 2 + BAND + 2) * p;
      if (introOver) clipTop = Math.max(0, Math.min(H, Math.floor(scan) * ch));
      if (!ignited && scan <= starRow + 0.5) { ignited = true; igniteAt = t; starBurstAt = t; }
      if (!ignited) halo.a = 0;
      const tick = Math.floor(t * 18);
      for (let r = 0, i = 0; r < rows; r++) {
        const d = scan - r;                           // > 0：还在扫描线上面
        if (d <= 0) { i += cols; continue; }
        for (let c = 0; c < cols; c++, i++) {
          if (d < BAND && chr[i]) {                   // 刚扫到的一条：字在乱跳，颜色偏亮青白，正在「解码」
            const k = 1 - d / BAND;
            chr[i] = SCRAMBLE[ihash(i * 131 + tick) % SCRAMBLE.length];
            cr[i] += (170 - cr[i]) * k * 0.7 + 40 * k; cg[i] += (255 - cg[i]) * k * 0.7 + 40 * k; cb[i] += (225 - cb[i]) * k * 0.7 + 40 * k;
            mov[i] = 1;
          } else chr[i] = 0;
        }
      }
      // 扫描线本身：一条淡淡的青色细线
      const sr = Math.floor(scan);
      if (p > 0 && p < 1 && sr >= 0 && sr < rows) for (let c = 0, i = sr * cols; c < cols; c++, i++) {
        if (chr[i]) continue;
        const f = 0.35 + 0.25 * ((ihash(c * 7 + tick) & 3) === 0 ? 1 : 0);
        chr[i] = 95; cr[i] = 90 * f; cg[i] = 255 * f; cb[i] = 210 * f; mov[i] = 1; zb[i] = 1e9;
      }
      // 开头只有一个闪烁的光标，在树根的位置
      if (!introOver && (introWait || it < SCAN_FROM + 0.25) && (Math.floor(t * 2.6) % 2 === 0)) force(bc, br, 95, 190, 255, 225);
    }
    // 星星点燃时的冲击波：一圈字符从星星往外扩散、变淡
    if (ringAge >= 0 && ringAge < 1.6) {
      const SG = [255, 228, 150], maxR = Math.hypot(W, H) * 0.55;
      for (let w = 0; w < 2; w++) {
        const a = ringAge - w * 0.22; if (a < 0) continue;
        const R = (1 - Math.exp(-2.6 * a)) * maxR * (1 - 0.25 * w), fade = Math.max(0, 1 - a / 1.4) ** 1.5 * (w ? 0.55 : 1);
        if (fade <= 0.01) continue;
        const code = a < 0.35 ? 42 : a < 0.8 ? 43 : 46;
        const n = Math.ceil(TAU * R / (cw * 0.9));
        for (let j = 0; j < n; j++) {
          const ang = j / n * TAU, x = sx + Math.cos(ang) * R, y = sy + Math.sin(ang) * R;
          const k = fade * (0.75 + 0.25 * Math.sin(j * 2.3 + t * 9));
          top(Math.floor(x / cw), Math.floor(y / ch), code, SG[0] * k, SG[1] * k, SG[2] * k, 1);
        }
      }
    }
  }

  let active = false;
  return {
    canvas: cv,
    get active() { return active; },
    /** on：切到 ASCII。wait = 先只留一个闪烁的光标，等 intro() 再播入场动画（页面刚打开时）；否则直接是完整的画面（按 V 切换，方便无缝剪辑） */
    setActive(on, { wait = false } = {}) {
      active = on; cv.style.display = on ? 'block' : 'none';
      if (on) { tx.setTransform(1, 0, 0, 1, 0, 0); tx.fillStyle = '#000'; tx.fillRect(0, 0, trail.width, trail.height); }
      if (on && wait) { introWait = true; ignited = false; }
      if (on) { outroAt = -99; nFall = 0; if (!introOver || t - introAt > introLen) clipTop = 0; }
      if (!on) { introOver = false; clipTop = 0; outroAt = -99; }
    },
    /** 播放（重播）入场动画。over = true：变身用（扫描线上面透明，露出下面的风格；开头没有黑屏和光标） */
    intro({ over = false, scan = SCAN_TO - SCAN_FROM } = {}) {
      scanDur = scan; introLen = SCAN_FROM + scan + 1.3;
      introWait = false; introAt = over ? t - SCAN_FROM : t; ignited = false; igniteAt = -99; outroAt = -99;
      introOver = over; clipTop = over ? H : 0;
    },
    /** 出场：乱码带从上往下扫，字掉下去，扫过的地方变透明 */
    outro({ scan = 1.5, fall = 0.9 } = {}) { OUTRO_SCAN = scan; FALL_LIFE = fall; OUTRO_LEN = scan + fall + 0.2; outroAt = t; introWait = false; introAt = -99; ignited = true; },
    get introPlaying() { return introWait || t - introAt < introLen; },
    /** 下面要不要画另一个风格（变身中：有透明的地方） */
    get needsUnder() { return clipTop > 0; },
    get outroDone() { return outroAt >= 0 && t - outroAt >= OUTRO_LEN; },
    sync,
    heart,
    /** 加上 / 去掉 3D 模型的装饰（root = 模型；null = 去掉） */
    setDecor,
    /** 每帧调用（只在 ASCII 风格时画） */
    update(dt) {
      t += Math.min(0.05, Math.max(0, dt));
      snow += (snowTarget - snow) * Math.min(1, dt * 1.5);
      glow += ((lightsOn ? 1 : 0) - glow) * Math.min(1, dt * 2);
      love = t < loveUntil ? Math.min(1, love + dt * 3) : Math.max(0, love - dt * 0.8);
      if (!active) return;
      camera.updateMatrixWorld();
      _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      e = _m.elements; v = camera.matrixWorldInverse.elements;
      // 树高在屏幕上多少像素（火花、爱心按它缩放）
      P(0, GROUND, 0); const yb = PY; P(0, TOP, 0); unit = Math.max(20, (yb - PY) / (TOP - GROUND));
      frame();
      introMask();
      outroMask();
      render();
    },
    reset() { glow = 0; hearts.length = 0; love = 0; loveUntil = -99; lightsOn = false; lightsAt = -99; starBurstAt = -99; snow = 0; garP = 0; heartRng = seeded(14); if (active) this.intro(); },
    dispose() { removeEventListener('resize', resize); cv.remove(); }
  };
}
