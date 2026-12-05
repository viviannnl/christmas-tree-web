// 纸艺风格（V 键 / ?style=paper）：用 papercraft skill 的工具包（js/papercraft/lib）做的「立体纸雕」圣诞树。
// 和 ASCII 一样只和 3D 版共用镜头：纸世界 = 3D 世界放大 K 倍（工具包按「厘米」设计，树 ≈ 30 单位），
// 纸镜头 = 3D 镜头的位置 × K、方向和视角一样 → 画面里树的大小、位置和 3D 版完全一样，切换风格可以无缝剪辑。
//
// 纸艺规格（skill 第 3 节）
// BRIEF   圣诞树主角；冬天傍晚（蓝调时刻）；舒适、手工感；基础状态 = 没开灯、没下雪
// SUBJECT 八片纸插成的立体纸树（经典「插片纸圣诞树」），层层叠的树冠，印着金色花环、红金彩球；树下纸盒礼物
// STOCK   卡纸（树、礼物），水彩纸（背景天空和山），纤维很轻
// PALETTE 雪地 #dcdde3 / #c9ccd8；树 #2f6b4f #3f805d #24543d；强调色 红 #b5413a 金 #d8a547 奶油 #f2e6cc；
//         墨线 #3a2a24；阴影 #6d6aa8（雪地上的淡紫蓝）；天空 #26355f → #8e8fbf
// LIGHT   主光暖白 #ffd8ae，从左前上方 45°；正面补光冷蓝 #c6d2f2 ≈ 1/3；阴影透出淡紫蓝
// LENS    和 3D 版同一个镜头（低角度仰拍，看得到地平线 → 用一圈纸做的远山和天空当背景，这是为了无缝剪辑放宽的一条规则）；
//         对焦在树上，前景和远处轻微虚化
// GROUND  雪地纸 + 树下一圈红色纸做的树裙 + 几堆纸雪堆
// LIFE    纸雪花（下雪）、纸爱心（比心）、彩纸屑（星星落下 / 开灯）、松树随风轻轻摆
// TYPES   树 = 8 片半卡插成一圈（cross family 的延伸）；星星 = 十字插片；礼物 = prismFold 方盒；背景松树 = crossCard；
//         远山 = 一圈一圈的平行卡片
import * as THREE from 'three';
import * as P2 from '../papercraft/lib/paperkit-2d.js';
import { paperTextures, paperMaterial, makeCard, clipHalf, crossCard, prismFold, paperLights, enableSoftShadows, PaperPost, PAPER_LIGHT, hinge, windSway } from '../papercraft/lib/paperkit-3d.js';

const K = 10;                                    // 纸世界 = 3D 世界 × 10
const { mix, shade } = P2;
const C = {
  snow: '#dcdde3', snowDark: '#c3c6d4', leaf: '#2f6b4f', leafB: '#3f805d', leafC: '#24543d',
  red: '#b5413a', gold: '#d8a547', cream: '#f2e6cc', ink: '#3a2a24', trunk: '#6b4a32',
  leak: '#6d6aa8', skyTop: '#1f2c52', skyLow: '#8e8fbf', far: '#7d84b0', pine: '#2c5550'
};
// 3D 树的轮廓（世界单位，和 asciiTree 的 TIERS 一样是对着 3D 树量出来的）：[底高, 顶高, 底半径]
const S = 2.95 / 2.3;
const TIERS = [[-0.86, 0.05, 1.00], [-0.45, 0.45, 0.85], [-0.02, 0.85, 0.65], [0.40, 1.26, 0.45]]
  .map(([y0, y1, r]) => [(y0 + 1) * S * K, (y1 + 1) * S * K, r * S * K]);
const TIP = TIERS[3][1];

/** 树的剪影（左右对称，底在 y = 0）：树干 + 4 层带一点下垂的树冠 */
function treeOutline() {
  const R = [[0.9, 0], [0.9, TIERS[0][0]]];
  TIERS.forEach(([y0, y1, r], i) => {
    const droop = 0.9 + i * 0.1;
    if (i === 0) R.push([r * 0.55, y0 - droop * 0.3]);
    else { const [py0, py1, pr] = TIERS[i - 1]; R.push([pr * (1 - (y0 - py0) / (py1 - py0)) * 1.02, y0 + 0.2]); }
    R.push([r * 0.82, y0 - droop * 0.6], [r, y0 - droop]);                   // 下垂的枝尖
    const k = i < 3 ? (TIERS[i + 1][0] - y0) / (y1 - y0) : 0.6;
    R.push([r * (1 - k * 0.5) * 0.98, y0 + (y1 - y0) * k * 0.5 - 0.15]);    // 边稍微往里凹
  });
  R.push([0, TIP]);
  const L = R.slice(0, -1).reverse().map(([x, y]) => [-x, y]);
  return [...R, ...L];
}

/** 树的印刷：一层一层贴上去的纸（从下往上），针叶短线、金色花环、彩球、小灯泡（灯泡标记成可以发光的地方） */
function paintTree(variant, outBulbs = []) {
  return (P) => {
    const { box, r } = P, cx = 0;
    P.fill(shade(C.leaf, -0.22)); P.felt(0.35);
    P.layer((g) => g.fillRect(-1.3, -1, 2.6, TIERS[0][0] + 2), C.trunk, { lip: 0.6 });
    const tones = variant ? [C.leafB, C.leaf, C.leafB, C.leaf] : [C.leaf, C.leafB, C.leaf, C.leafB];
    TIERS.forEach(([y0, y1, rad], i) => {
      const droop = 0.9 + i * 0.1, n = 5 + (3 - i), sw = rad * 2 / n, dep = Math.min(sw * 0.28, 0.9);
      P.layer((g) => {
        g.beginPath(); g.moveTo(-rad, y0 - droop);
        for (let k = 0; k < n; k++) { const x0 = -rad + k * sw; g.quadraticCurveTo(x0 + sw / 2, y0 - droop + dep * 2.2 - Math.cos((x0 + sw / 2) / rad * 1.4) * droop, x0 + sw, y0 - droop); }
        g.lineTo(cx, y1); g.closePath(); g.fill();
      }, tones[i], { rim: 1, lip: 0.8, depth: 2 });
      const pale = mix(tones[i], '#e8f0c8', 0.55), dark = shade(tones[i], -0.45);
      P.draw((g) => {                                           // 针叶短线（印上去的）
        for (const [col, m] of [[pale, 22 - i * 4], [dark, 14 - i * 3]]) {
          g.fillStyle = col;
          for (let k = 0; k < m; k++) {
            const v = r(), y = y0 + v * (y1 - y0) * 0.75, hw = rad * (1 - (y - y0) / (y1 - y0)), u = (r() - 0.5) * 1.7;
            P2.fillLeaf(g, u * hw * 0.85, y, 1.4 + r() * 0.8, -Math.PI / 2 + u * 0.7, 0.16);
          }
        }
      });
    });
    // 金色花环：每层一条往下垂的弧线（一条剪出来的纸带）+ 上面的小灯泡
    const bulbs = [];
    P.layer((g) => {
      TIERS.forEach(([y0, y1, rad], i) => {
        const yA = y0 + (y1 - y0) * 0.28, hw = rad * (1 - 0.28) * 0.92, sag = 1.6 - i * 0.2;
        g.beginPath();
        for (let k = 0; k <= 40; k++) {
          const u = k / 40, x = -hw + 2 * hw * u, y = yA + (variant ? 1 : -1) * (u - 0.5) * 2.2 - Math.sin(u * Math.PI) * sag;
          k ? g.lineTo(x, y) : g.moveTo(x, y);
          if (k % 7 === 3) bulbs.push([x, y + 0.75]);
        }
        g.lineWidth = 0.55; g.stroke();
      });
    }, C.gold, { lip: 0.7, shadow: 1.2 });
    // 彩球：红、金、奶油，每个一层纸 + 高光
    const balls = [];
    TIERS.forEach(([y0, y1, rad], i) => {
      const m = 4 - (i > 1 ? 1 : 0);
      for (let k = 0; k < m; k++) {
        const y = y0 + (y1 - y0) * (0.1 + r() * 0.12) + (k % 2) * 1.2, hw = rad * (1 - (y - y0) / (y1 - y0)) * 0.78;
        balls.push([-hw + 2 * hw * (k + 0.5 + (r() - 0.5) * 0.35) / m, y, 0.95 + r() * 0.35 - i * 0.08, [C.red, C.gold, C.cream, C.red][(k + i + variant) % 4]]);
      }
    });
    P.parts((g, ink) => {
      for (const [x, y, rr, col] of balls) { g.fillStyle = ink(shade(col, -0.05)); g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill(); }
    }, { depth: 1.6 });
    P.draw((g) => {
      for (const [x, y, rr, col] of balls) {
        g.fillStyle = mix(col, '#fff6e0', 0.6); g.beginPath(); g.arc(x - rr * 0.35, y + rr * 0.35, rr * 0.28, 0, Math.PI * 2); g.fill();
        g.fillStyle = shade(C.gold, -0.2); g.fillRect(x - rr * 0.28, y + rr * 0.85, rr * 0.56, rr * 0.4);   // 挂钩小帽
      }
    });
    // 小灯泡：只印一个深色小灯座；灯泡本身是贴在纸上的小圆片（InstancedMesh），开灯、变色、变粉都在那里做
    P.draw((g) => { g.fillStyle = shade(C.gold, -0.45); for (const [x, y] of bulbs) g.fillRect(x - 0.16, y + 0.28, 0.32, 0.26); });
    outBulbs.push(...bulbs);
    P.innerShade(shade(C.leaf, -0.65), { alpha: 0.28, blurPx: 14 });
  };
}

/** 五角星（底在 y = 0，胖胖的，不尖） */
function starOutline(R = 2.6) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? R * 0.5 : R;
    pts.push([Math.cos(a) * rr, Math.sin(a) * rr + R * 0.95]);
  }
  return pts.reverse();   // 逆时针
}
function paintStar(P) {
  P.fill(C.gold); P.felt(0.5);
  P.layer(starOutline(1.55).map(([x, y]) => [x, y + 0.55]), mix(C.gold, '#fff0b8', 0.35), { rim: 1, lip: 1 });
  P.layer((g) => { g.beginPath(); g.arc(0, 2.45, 0.55, 0, Math.PI * 2); g.fill(); }, '#f6dc8a', { lip: 1 });
  P.glow((g) => { g.beginPath(); for (const [x, y] of starOutline()) g.lineTo(x, y); g.fill(); });
}

/** 礼物盒的侧面 / 盖子：底色纸 + 一条丝带（单独一层）+ 小点花纹 */
function giftPaints(box, ribbon, pattern) {
  const wall = (P) => {
    const { box: b } = P, cx = (b.x0 + b.x1) / 2;
    P.fill(box); P.felt(0.3);
    const rw = Math.min(b.w, b.h) * 0.09;
    if (pattern === 'dots') P.marks('dot', { color: mix(box, '#fff3d8', 0.6), alpha: 0.75, size: 0.9, units: true, density: 0.35 });
    if (pattern === 'stripe') P.marks('hatch', { color: shade(box, -0.2), alpha: 0.45, size: 0.35, units: true, width: 3, angle: 0.6 });
    P.layer((g) => g.fillRect(cx - rw, b.y0 - 1, rw * 2, b.h + 2), ribbon, { lip: 0.8, depth: 0.8 });
  };
  const lid = (P) => {
    const { box: b } = P, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const rw = Math.min(b.w, b.h) * 0.09;
    P.fill(mix(box, '#fff3d8', 0.08)); P.felt(0.3);
    P.layer((g) => { g.fillRect(cx - rw, b.y0 - 1, rw * 2, b.h + 2); g.fillRect(b.x0 - 1, cy - rw, b.w + 2, rw * 2); }, ribbon, { lip: 0.8, depth: 0.8 });
  };
  return { wall, roof: lid };
}

/** 背景松树（自己设计的：三层胖胖的树冠，顶上落着雪） */
function pineOutline(r, h) {
  const w = h * 0.62, R = [[w * 0.07, 0], [w * 0.07, h * 0.1]];
  for (let i = 0; i < 3; i++) {
    const y = h * (0.1 + i * 0.27), hw = w / 2 * (1 - i * 0.28) * (0.95 + r() * 0.1);
    if (i) R.push([hw * 0.55, y + h * 0.03]);
    R.push([hw, y]);
  }
  R.push([0, h]);
  return [...R, ...R.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
}
function paintPine(col) {
  return (P) => {
    const { box, r } = P, h = box.h;
    P.fill(shade(col, -0.15)); P.felt(0.6);
    for (let i = 0; i < 3; i++) {
      const y = h * (0.1 + i * 0.27), hw = box.w / 2 * (1 - i * 0.28);
      P.layer([[-hw, y], [hw, y], [0, Math.min(h, y + h * 0.5)]], i % 2 ? mix(col, '#9fc4b4', 0.12) : col, { rim: 1, lip: 0.6, effects: 0 });
      // 积雪：每层上沿一小条奶油色的纸
      P.layer((g) => { g.beginPath(); g.moveTo(-hw * 0.5, y + h * 0.22); g.quadraticCurveTo(0, y + h * 0.36, hw * 0.5, y + h * 0.22); g.lineTo(0, Math.min(h, y + h * 0.5)); g.closePath(); g.fill(); }, '#eef0f4', { lip: 0.6 });
    }
    P.marks('tick', { color: shade(col, -0.4), alpha: 0.35, size: 0.06, density: 0.6 });
  };
}

/** 远山（一圈一圈的平行纸卡，近的更亮） */
function paintHill(col, snowcap) {
  return (P) => {
    P.fill(col); P.felt(0.5);
    const { box } = P;
    if (snowcap) P.layer((g) => { g.fillRect(box.x0 - 1, box.y1 - box.h * 0.22, box.w + 2, box.h); }, mix(col, '#f4f2ee', 0.55), { lip: 0.5, depth: 3 });
    P.marks('dab', { color: shade(col, -0.12), alpha: 0.35, size: 3, units: true, density: 0.25 });
  };
}

// ---------------------------------------------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------------------------------------------
const TAU = Math.PI * 2;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const easeInOut = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
/** 纸片「啪」地弹到位：0 → 1，冲过头约 13 %，抖两三下停住（和工具包的 FlapSpring 一样的感觉，但可以按时间直接算） */
const pop = (t) => (t <= 0 ? 0 : 1 - Math.exp(-7 * t) * Math.cos(11 * t));
const col3 = (hex) => new THREE.Color(hex);
const WARM_BULB = col3('#ffb84a'), OFF_BULB = col3('#cbbf9f'), PINK = col3('#ff6fa8');
const LPAL = ['#ff5a4e', '#ffc23a', '#5fd06e', '#4aa8ff', '#c47bff', '#ff8ad0'].map(col3);
const FLAG_WARM = [C.red, C.gold, C.cream, C.leafB].map(col3);
const FLAG_RAINBOW = ['#d9534f', '#ef9a3a', '#f0d04b', '#5bb56a', '#4a8fd6', '#8a5fc7'].map(col3);

/** 树的外包络（纸单位）：灯带螺旋走在它外面一点，不会穿进纸片 */
const envR = (y) => 1.2 + (28 - y) / 26 * 12.3 + 0.6;

function heartOutline(s = 0.2) {
  const pts = [];
  for (let i = 0; i < 64; i++) {
    const t = i / 64 * TAU;
    pts.push([16 * Math.sin(t) ** 3 * s, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * s + 17 * s]);
  }
  let a = 0; for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; a += x0 * y1 - x1 * y0; }
  return a < 0 ? pts.reverse() : pts;
}
function paintHeart(base, inner) {
  return (P) => {
    P.fill(base); P.felt(0.3);
    P.layer(heartOutline(0.12).map(([x, y]) => [x - 0.15, y + 1.0]), inner, { lip: 0.9, rim: 1 });
    P.draw((g) => { g.fillStyle = mix(base, '#fff3e6', 0.7); for (const [x, y] of [[-1.6, 4.6], [-2.1, 3.7]]) { g.beginPath(); g.arc(x, y, 0.32, 0, TAU); g.fill(); } });
  };
}
/** 纸雪花的贴图：六个枝杈，奶油白 + 一圈淡灰紫的边 */
function flakeTexture(paperSheet) {
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'); g.translate(S / 2, S / 2); g.lineCap = 'round';
  const arms = (w, col) => {
    g.strokeStyle = col; g.lineWidth = w;
    for (let k = 0; k < 6; k++) {
      g.save(); g.rotate(k * Math.PI / 3);
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -52);
      for (const [y, l] of [[-22, 14], [-38, 10]]) { g.moveTo(0, y); g.lineTo(-l, y - l); g.moveTo(0, y); g.lineTo(l, y - l); }
      g.stroke(); g.restore();
    }
  };
  arms(15, '#b9bcd2'); arms(9, '#f7f6f2');
  g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.15; g.fillStyle = g.createPattern(paperSheet, 'repeat'); g.fillRect(-S, -S, 2 * S, 2 * S);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function haloTexture() {
  const S = 64, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'), gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(cv);
}

// ---------------------------------------------------------------------------------------------------------------
// 纸艺圣诞树
// ---------------------------------------------------------------------------------------------------------------
export function createPaperTree({ renderer, camera, controls }) {
  let built = false, active = false;
  const scene = new THREE.Scene();
  const pcam = new THREE.PerspectiveCamera(camera.fov, camera.aspect, 0.5, 2000);
  let post = null, paper = null, lights = null, card = null, warmLamp = null, skyMat = null;
  let star = null, starMats = [];
  const hinges = [];          // { h, kind, x, z, delay, sway }：所有能弹起来的纸片
  const facing = [];          // 雪堆：一直转向镜头
  const extraDrifts = [];     // 下雪时才弹起来的雪堆
  const bulbSets = [];        // 每片树卡上的小灯泡 { mesh, halo, n, phase[] }
  let giftBoxes = [];         // 3D 礼物的位置和大小（世界单位）
  const giftGroup = new THREE.Group();

  // 状态（从 store 同步）
  let lightsOn = false, snowing = false, garP = 0, rainbow = false;
  let glowAmt = 0, snowAmt = 0, loveUntil = -1, loveAmt = 0, lightsAt = -99;
  let time = 0;
  // 入场动画
  let introT = -1, introWaiting = false, starLandAt = -1, flashAt = -99, swoop = true, introSpeed = 1;
  // 出场动画：所有纸片从远到近倒下去平躺，礼物摊平，树卡最后合上，星星转着飞走
  let outroT = -1;
  const OUTRO_LEN = 2.6;

  function addHinge(child, { x = 0, y = 0, z = 0, yaw = 0, size = 0.4, rest = 0, kind = 'piece', sway = 0, parent = scene }) {
    const h = hinge(child, { at: new THREE.Vector3(x, y, z), yaw, open: 1, size, rest });
    parent.add(h.group);
    const rec = { h, kind, x, z, delay: 0, sway, baseY: y };
    hinges.push(rec);
    return rec;
  }

  function build() {
    if (built) return;
    built = true;
    const t0 = performance.now();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.BasicShadowMap;
    PAPER_LIGHT.leak.value.set(C.leak);
    PAPER_LIGHT.transTint.value.set('#ffd2a0');
    paper = paperTextures(renderer, { color: '#f4efe6', unitsPerTile: 6 });
    card = (o) => ({ paper, thickness: 0.16, edgeWidth: 0.1, pxPerUnit: 40, ...o });
    const prevTone = renderer.toneMapping;

    // ---------- 光 ----------
    lights = paperLights(scene, {
      key: '#ffd8ae', keyIntensity: 2.6, keyDir: [-0.95, 0.8, 0.3], fill: '#c6d2f2', fillIntensity: 0.85, fillDir: [0.4, 0.45, 1.0],
      sky: '#d6dcf2', ground: '#8c8fb6', skyIntensity: 0.55, target: new THREE.Vector3(0, 10, 0), shadowExtent: 60, mapSize: 4096, distance: 140
    });
    enableSoftShadows(lights.key, { softness: 0.05, maxPenumbra: 0.7, minPenumbra: 0.04 });   // 纸世界比工具包默认大约 8 倍：半影要小，不然礼物的影子会被糊掉
    // 开灯时照亮礼物和雪地的暖光（一直在场景里，强度 0 → 开灯时变亮；先放好，免得开灯时重新编译材质）
    warmLamp = new THREE.PointLight('#ffb866', 0, 80, 1.6);
    warmLamp.position.set(0, 9, 0);
    scene.add(warmLamp);

    // ---------- 天空：一张围成一圈的水彩纸，印着星星 ----------
    {
      const W = 2048, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, C.skyTop); gr.addColorStop(0.55, '#3b4a7e'); gr.addColorStop(1, C.skyLow);
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      const r = P2.rng(11);
      for (let i = 0; i < 220; i++) {                   // 星星：奶油色的小点和四角星
        const x = r() * W, y = r() * H * 0.7, s = 1 + r() * 2.2;
        g.fillStyle = `rgba(250,240,210,${0.45 + r() * 0.5})`;
        if (r() < 0.15) { g.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, rr = k % 2 ? s * 0.8 : s * 3; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); }
        else { g.beginPath(); g.arc(x, y, s * 0.7, 0, Math.PI * 2); g.fill(); }
      }
      g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.5;
      g.fillStyle = g.createPattern(paper.sheet, 'repeat'); g.fillRect(0, 0, W, H);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.repeat.x = 3;
      skyMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false });
      const sky = new THREE.Mesh(new THREE.CylinderGeometry(700, 700, 520, 64, 1, true), skyMat);
      sky.position.y = 200;
      scene.add(sky);
      const moon = makeCard(P2.shape.ngon(48, 22, { phase: 0 }).map(([x, y]) => [x, y + 22]), card({ pxPerUnit: 6, paint: (P) => { P.fill('#f3e7c4'); P.felt(0.6); P.marks('dab', { color: '#ddcfa6', alpha: 0.5, size: 5, units: true, density: 0.3 }); }, back: false, contact: { amount: 0, height: 0.1 } }));
      moon.material.forEach((m) => { m.emissive?.set('#d8cfb2'); if (m.emissive) m.emissiveIntensity = 0.55; });
      moon.position.set(-260, 210, -560); moon.lookAt(0, 210, 0); scene.add(moon);
    }

    // ---------- 地面：雪地纸 + 红色树裙 ----------
    {
      const r = P2.rng(5), cv = P2.paperSheet({ size: 1024, color: C.snow, seed: 3, mottle: 0.05 });
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(60, 60);
      const ground = new THREE.Mesh(new THREE.CircleGeometry(800, 96), paperMaterial({ color: '#ffffff', map: tex }));
      ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
      scene.add(ground);
      const skirt = [];
      for (let i = 0; i < 160; i++) { const a = i / 160 * Math.PI * 2, rr = 15.5 + Math.sin(a * 14) * 0.7 + (r() - 0.5) * 0.1; skirt.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
      const sk = makeCard(skirt, card({ pxPerUnit: 24, back: false, contact: { amount: 0, height: 0.1 }, folds: [], paint: (P) => {
        P.fill(shade(C.red, -0.05)); P.felt(0.6);
        P.layer(P2.shape.ngon(64, 11.5), mix(C.red, '#e2695c', 0.35), { lip: 0.8, rim: 1 });
        P.draw((g) => { g.fillStyle = C.cream; for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; g.beginPath(); g.arc(Math.cos(a) * 13.5, Math.sin(a) * 13.5, 0.42, 0, Math.PI * 2); g.fill(); } });
      } }));
      sk.rotation.x = -Math.PI / 2; sk.position.y = 0.1; sk.receiveShadow = true;
      scene.add(sk);
    }

    // ---------- 树：8 片半卡围成一圈，每片在自己的折线上（入场时像花一样一片一片展开） ----------
    {
      const pts = treeOutline(), half = clipHalf(pts, 1), bulbXY = [[], []];
      const prints = [0, 1].map((v) => makeCard(pts, card({ geomPts: half, paint: paintTree(v, bulbXY[v]), back: 'mirror', seed: 21 + v, pxPerUnit: 42, folds: (x0, y0, x1, y1) => (Math.abs(x0) < 1e-3 && Math.abs(x1) < 1e-3) || (y0 < 0.01 && y1 < 0.01) })));
      const bulbGeo = new THREE.CircleGeometry(0.42, 14), haloGeo = new THREE.PlaneGeometry(3.4, 3.4), haloTex = haloTexture();
      for (let i = 0; i < 8; i++) {
        const src = prints[i % 2], m = i < 2 ? src : makeCard(pts, card({ geomPts: half, materials: src.material, back: 'mirror', seed: 30 + i }));
        m.castShadow = m.receiveShadow = true;
        addHinge(m, { yaw: i * Math.PI / 4, size: 0.8, kind: 'fin', y: 0 }).fin = i;
        // 小灯泡：正面 = 印刷里 x > 0 的那些；背面（镜像印刷）= x < 0 的那些
        const list = [];
        for (const [x, y] of bulbXY[i % 2]) { if (x > 0.35) list.push([x, y, 0.13]); else if (x < -0.35) list.push([-x, y, -0.13]); }
        const mesh = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), list.length);
        const halo = new THREE.InstancedMesh(haloGeo, new THREE.MeshBasicMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide, toneMapped: false }), list.length);
        const M4 = new THREE.Matrix4(), phase = [];
        list.forEach(([x, y, z], k) => {
          M4.makeTranslation(x, y + 0.75, z); mesh.setMatrixAt(k, M4);
          M4.makeTranslation(x, y + 0.75, z * 1.6); halo.setMatrixAt(k, M4);
          phase.push(((x * 7.3 + y * 3.1 + i * 1.7) % TAU + TAU) % TAU);
          mesh.setColorAt(k, OFF_BULB); halo.setColorAt(k, new THREE.Color(0, 0, 0));
        });
        halo.renderOrder = 2;
        m.add(mesh, halo);
        bulbSets.push({ mesh, halo, phase, ys: list.map((b) => b[1]), xs: list.map((b) => b[0]), fin: i });
      }
      // 星星：十字插片。入场时从天上转着掉下来
      star = crossCard(starOutline(), card({ paint: paintStar, pxPerUnit: 60, seed: 5, contact: { amount: 0, height: 0.1 }, folds: [] }));
      star.position.y = TIP - 1.3;
      star.traverse((o) => { if (o.isMesh) { o.castShadow = true; starMats.push(o); } });
      scene.add(star);
    }

    buildGifts();

    // ---------- 雪堆：低低的纸卡，一直转向镜头；放在镜头绕圈的半径（≈57）外面，不会挡住树和礼物 ----------
    {
      const r = P2.rng(41);
      for (let i = 0; i < 24; i++) {
        const a = r() * Math.PI * 2, rad = 64 + r() * 34, w = 12 + r() * 12, extra = i >= 14;
        const m = makeCard(P2.shape.mound(r, { w, h: w * (0.22 + r() * 0.1), lobes: 4 }), card({ pxPerUnit: 14, seed: 80 + i, paint: (P) => { P.fill('#eceef3'); P.felt(0.5); P.layer(P2.shape.mound(r, { w: w * 0.6, h: w * 0.14, lobes: 3 }).map(([x, y]) => [x + w * 0.1, y]), '#f7f7f8', { lip: 0.7, rim: 1 }); } }));
        m.castShadow = m.receiveShadow = true;
        const rec = addHinge(m, { x: Math.cos(a) * rad, z: Math.sin(a) * rad, size: 0.3, rest: (r() - 0.5) * 0.06, kind: 'drift' });
        facing.push(rec);
        if (extra) { extraDrifts.push(rec); rec.h.reset(0); }
      }
    }

    // ---------- 背景：一圈松树 + 三圈远山 ----------
    {
      const r = P2.rng(77);
      const pineCols = [C.pine, '#355e57', '#2a4b52'];
      const prints = pineCols.map((col, i) => ({ pts: pineOutline(P2.rng(90 + i), 30), paint: paintPine(col) }));
      const pineMats = prints.map((p, i) => crossCard(p.pts, card({ paint: p.paint, pxPerUnit: 14, seed: 100 + i, effects: 0 })));
      for (let i = 0; i < 56; i++) {
        const a = i / 56 * Math.PI * 2 + (r() - 0.5) * 0.08, rad = 95 + r() * 70, k = 0.55 + r() * 0.75, j = i % 3;
        const src = pineMats[j].children[0];
        const t = crossCard(prints[j].pts, card({ materials: src.material, pxPerUnit: 14, seed: 120 + i, effects: 0 }));
        t.scale.setScalar(k);
        t.traverse((o) => { if (o.isMesh) o.castShadow = true; });
        addHinge(t, { x: Math.cos(a) * rad, z: Math.sin(a) * rad, yaw: r() * Math.PI, size: 0.5, rest: (r() - 0.5) * 0.06, kind: 'pine', sway: 0.7 });
      }
      const rings = [[420, 95, '#6f78a8', 14, true], [330, 60, '#8a93bd', 16, true], [250, 34, '#aab2d2', 18, false]];
      rings.forEach(([rad, hh, col, n, cap], ri) => {
        const chord = 2 * rad * Math.sin(Math.PI / n) * 1.12;
        for (let i = 0; i < n; i++) {
          const pts = P2.shape.hill(P2.rng(200 + ri * 40 + i), { w: chord, h: hh * (0.75 + 0.5 * P2.rng(300 + i)()), bumps: 2 + (i % 3) });
          const m = makeCard(pts, card({ pxPerUnit: 2.5, paint: paintHill(col, cap), seed: 200 + ri * 40 + i, effects: 0, back: false, thickness: 0.8, contact: { amount: 0, height: 0.1 } }));
          const a = (i + ri * 0.37) / n * Math.PI * 2, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
          addHinge(m, { x, z, yaw: Math.atan2(-x, -z), size: 1, kind: 'hill' }).ring = ri;
        }
      });
    }

    buildEffects();

    // ---------- 镜头：PaperPost（轻微的移轴虚化 + 纸的调色） ----------
    post = new PaperPost(renderer, scene, pcam, {
      focusBand: 0.62, ramp: 0.4, maxBlur: 9, nearGain: 1.4, farGain: 1.0, depthWeight: 0.85,
      ao: 1.0, aoRadius: 3.5, aoBias: 0.2, aoTint: '#4a4478', edgeLine: 0.25, edgeLineColor: '#9d9cc0',
      exposure: 0.95, tint: [1.0, 0.99, 1.0], saturation: 0.98, contrast: 1.12, greenDesat: 0.15,
      shadowTint: '#2a2648', shadowLift: 0.03, haze: '#9aa0c8', hazeStart: 90, hazeEnd: 420, hazeAmount: 0.35,
      vignette: 0.06, vignetteColor: '#161a33', grain: 0.012, sharpen: 0.3, highlightBoost: 0.6
    });
    renderer.toneMapping = prevTone;   // PaperPost 会关掉色调映射；原版 3D 渲染时还要用
    post.focus.set(0, 13, 0);
    for (const m of starMats) m.userData.setGlow?.(0);
    console.info(`paper tree built in ${Math.round(performance.now() - t0)} ms`);
  }

  // ---------- 礼物：和 3D 礼物同样的位置和大小，纸折的方盒（模型加载以后会再按真实位置建一次） ----------
  function buildGifts() {
    if (!built) return;
    for (let i = hinges.length - 1; i >= 0; i--) if (hinges[i].kind === 'gift') hinges.splice(i, 1);
    giftGroup.traverse((o) => { o.geometry?.dispose(); });
    giftGroup.clear();
    if (!giftGroup.parent) scene.add(giftGroup);
    const looks = [[C.red, C.cream, 'dots'], [C.gold, C.red, 'stripe'], ['#34507a', C.cream, 'dots'], [C.cream, C.leaf, 'stripe'], [C.leaf, C.gold, 'dots'], ['#8e4a6e', C.cream, null]];
    const gifts = giftBoxes.length ? giftBoxes : [[1.1, 0.9, 0.42, 0.32, 0.38], [-1.15, 0.7, 0.36, 0.28, 0.34], [0.35, 1.35, 0.3, 0.22, 0.3], [-0.4, 1.4, 0.34, 0.26, 0.3]];
    gifts.forEach(([x, z, w, h, d], i) => {
      const [col, rib, pat] = looks[i % looks.length], W = w * K * 0.86, D = d * K * 0.86, Hh = h * K;
      const p = giftPaints(col, rib, pat);
      const box = prismFold([[-W / 2, 0], [W / 2, 0], [W / 2, -D], [-W / 2, -D]], { h: Hh, roof: 'flat', paper, seed: 60 + i * 7, thickness: 0.12, edgeWidth: 0.08, paints: { wall: p.wall, roof: p.roof }, print: { pxPerUnit: 36 }, center: true });
      box.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      const rec = addHinge(box, { x: x * K, z: z * K, yaw: Math.atan2(x, z) + (P2.rng(i + 3)() - 0.5) * 0.5, size: 0.3, kind: 'gift', parent: giftGroup });
      rec.order = i;
      if (introT >= 0 || introWaiting) { rec.h.reset(0); rec.delay = 1.25 + i * 0.08; rec.started = false; }
    });
  }

  // ---------- 四个效果用的纸片：灯带小旗、雪花、爱心、彩纸屑 ----------
  let flags = null, flagData = [], garString = null, garStringCount = 0, garSegs = 0;
  let flakes = null, flakeData = [];
  const hearts = [];
  let confetti = null, confData = [];
  let colorChangeAt = -99, flagColorMode = 'warm';
  const NS = 700, NC = 360;
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), E = new THREE.Euler(), SC = new THREE.Vector3(1, 1, 1), TMPC = new THREE.Color();

  function buildEffects() {
    // 灯带：一根奶油金色的纸绳绕 6 圈，挂着三角小旗
    {
      const pts = [], N = 600;
      for (let i = 0; i <= N; i++) {
        const u = i / N, y = 3.2 + u * 23.5, th = u * 6 * TAU + 0.6;
        pts.push(new THREE.Vector3(Math.cos(th) * envR(y), y, Math.sin(th) * envR(y)));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      garSegs = 900;
      garString = new THREE.Mesh(new THREE.TubeGeometry(curve, garSegs, 0.09, 5, false), paperMaterial({ color: '#e7cf96' }));
      garString.castShadow = true;
      garString.geometry.setDrawRange(0, 0);
      scene.add(garString);
      // 小旗：按弧长均匀排
      const len = curve.getLength(), n = Math.floor(len / 3.1);
      const shape = new THREE.Shape([new THREE.Vector2(-0.95, 0), new THREE.Vector2(0.95, 0), new THREE.Vector2(0, -2.0)].reverse());
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false });
      geo.translate(0, 0, -0.05);
      const mat = paperMaterial({ color: '#ffffff', map: paper.map, side: THREE.DoubleSide });
      flags = new THREE.InstancedMesh(geo, mat, n);
      flags.castShadow = true;
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n, t = curve.getUtoTmapping(u), p = curve.getPointAt(u), T = curve.getTangentAt(u);
        const x = T.clone().setY(0).normalize(), out = new THREE.Vector3(p.x, 0, p.z).normalize();
        let z = new THREE.Vector3().crossVectors(x, new THREE.Vector3(0, 1, 0));
        if (z.dot(out) < 0) { x.negate(); z.negate(); }
        const y = new THREE.Vector3().crossVectors(z, x);
        flagData.push({ u: t, p, basis: new THREE.Matrix4().makeBasis(x, y, z), shownAt: -1, ci: k });
        flags.setColorAt(k, FLAG_WARM[k % FLAG_WARM.length]);
        M4.makeScale(0, 0, 0); flags.setMatrixAt(k, M4);
      }
      scene.add(flags);
    }
    // 雪花：一张张小纸雪花，翻着跟头飘下来
    {
      const mat = paperMaterial({ color: '#ffffff', map: flakeTexture(paper.sheet), alphaTest: 0.5, side: THREE.DoubleSide, emissive: '#c9cfe6', emissiveIntensity: 0.45 });
      flakes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.6, 1.6), mat, NS);
      const r = P2.rng(321);
      for (let i = 0; i < NS; i++) {
        flakeData.push({ x: (r() - 0.5) * 150, y: -50, z: (r() - 0.5) * 150, vy: 3.2 + r() * 3, sw: 0.6 + r() * 1.4, ph: r() * TAU, sp: 0.8 + r() * 2, s: 0.6 + r() * 0.9, ax: r() * TAU, on: false });
        M4.makeScale(0, 0, 0); flakes.setMatrixAt(i, M4);
      }
      flakes.frustumCulled = false;
      scene.add(flakes);
    }
    // 爱心：三种印刷，18 张循环用
    {
      const looks = [[C.red, '#f39ab4'], ['#e8678f', C.cream], ['#f2a7bf', C.red]];
      const pts = heartOutline(0.22);
      const srcs = looks.map(([a, b], i) => makeCard(pts, card({ paint: paintHeart(a, b), back: 'mirror', folds: [], seed: 400 + i, pxPerUnit: 48, contact: { amount: 0, height: 0.1 } })));
      for (let i = 0; i < 18; i++) {
        const src = srcs[i % 3], m = i < 3 ? src : makeCard(pts, card({ materials: src.material, back: 'mirror', folds: [], seed: 410 + i }));
        const g = new THREE.Group(); g.add(m); m.position.y = -3.7;   // 绕爱心中间翻转
        g.visible = false; m.castShadow = true;
        scene.add(g);
        hearts.push({ g, m, t0: -1 });
      }
    }
    // 彩纸屑：金、红、奶油、绿的小纸片（星星落下、开灯时撒出来）
    {
      confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.55, 0.85), paperMaterial({ color: '#ffffff', side: THREE.DoubleSide }), NC);
      confetti.frustumCulled = false;
      const cols = [C.gold, C.gold, C.red, C.cream, '#f0c96a', C.leafB].map(col3);
      for (let i = 0; i < NC; i++) {
        confData.push({ x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, life: 0, ax: Math.random() * TAU, sp: 4 + Math.random() * 8, ph: Math.random() * TAU });
        confetti.setColorAt(i, cols[i % cols.length]);
        M4.makeScale(0, 0, 0); confetti.setMatrixAt(i, M4);
      }
      scene.add(confetti);
    }
  }

  let confNext = 0;
  function burst(x, y, z, n = 120, speed = 22) {
    for (let k = 0; k < n; k++) {
      const c = confData[confNext]; confNext = (confNext + 1) % NC;
      const a = Math.random() * TAU, up = 0.15 + Math.random() * 0.85, s = speed * (0.35 + Math.random() * 0.65);
      Object.assign(c, { x, y, z, vx: Math.cos(a) * Math.sqrt(1 - up * up) * s, vy: up * s * 0.9, vz: Math.sin(a) * Math.sqrt(1 - up * up) * s, life: 4 + Math.random() * 2.5 });
    }
  }

  // ---------- 入场动画 ----------
  const INTRO_LEN = 5.6;
  function scheduleIntro() {
    for (const rec of hinges) {
      rec.h.reset(0); rec.started = false;
      const ang = Math.atan2(rec.z, rec.x), rad = Math.hypot(rec.x, rec.z);
      if (rec.kind === 'fin') rec.delay = 0.45 + rec.fin * 0.11;
      else if (rec.kind === 'gift') rec.delay = 1.25 + (rec.order ?? 0) * 0.08;
      else if (rec.kind === 'drift') rec.delay = extraDrifts.includes(rec) ? 1e9 : 1.7 + (rad - 60) / 40 * 0.5 + ((ang + TAU) % TAU) / TAU * 0.25;
      else if (rec.kind === 'pine') rec.delay = 1.9 + (rad - 95) / 70 * 0.7 + ((ang + TAU) % TAU) / TAU * 0.5;
      else if (rec.kind === 'hill') rec.delay = 2.7 + rec.ring * -0.35 + 0.8 + ((ang + TAU) % TAU) / TAU * 0.35;
    }
    for (const h of hearts) { h.t0 = -1; h.g.visible = false; }
  }
  /** swoop = false：镜头不动（不从正上方俯冲下来），只有纸片弹起来 → 和别的风格的镜头一样，可以无缝衔接 */
  function startIntro({ swoop: sw = true, speed = 1 } = {}) {
    introSpeed = speed;   // 宣传片里要快一点（整个入场按这个倍数加速）
    if (!built) return;
    scheduleIntro();
    introT = 0; introWaiting = false; starLandAt = -1; outroT = -1; swoop = sw;
  }
  function startOutro() {
    if (!built) return;
    introT = -1; introWaiting = false; outroT = 0;
    let far = 1;
    for (const rec of hinges) far = Math.max(far, Math.hypot(rec.x, rec.z));
    for (const rec of hinges) {
      const rad = Math.hypot(rec.x, rec.z), ang = ((Math.atan2(rec.z, rec.x) + TAU) % TAU) / TAU;
      if (rec.kind === 'fin') rec.delay = 1.15 + rec.fin * 0.07;
      else if (rec.kind === 'gift') rec.delay = 0.95 + (rec.order ?? 0) * 0.06;
      else rec.delay = (1 - rad / far) * 0.9 + ang * 0.15;          // 远山先倒，然后松树、雪堆，一圈圈往里
      rec.started = true;
      rec.h.set(0, rec.delay);
    }
  }
  function openAll() {
    introT = -1; introWaiting = false;
    for (const rec of hinges) { rec.started = true; rec.h.reset(extraDrifts.includes(rec) && !snowing ? 0 : 1); }
  }

  // ---------- 同步、比心 ----------
  function sync({ state, garland }) {
    if (state.lightsOn !== lightsOn) {
      lightsOn = state.lightsOn;
      if (lightsOn) { lightsAt = time; if (built && introT < 0) burst(0, TIP + 1.5, 0, 140, 20); }
    }
    if (state.snowing !== snowing) {
      snowing = state.snowing;
      extraDrifts.forEach((rec, i) => { rec.started = true; rec.h.set(snowing ? 1 : 0, 0.3 + i * 0.12); });
    }
    garP = garland;
    const mode = state.garlandColor === 'rainbow' ? 'rainbow' : 'warm';
    if (mode !== flagColorMode) { flagColorMode = mode; colorChangeAt = time; }
    rainbow = mode === 'rainbow';
  }
  let heartNext = 0;
  function heart() {
    loveUntil = time + 4;
    if (!built) return;
    // 在镜头和树之间的前方，从地上翻起来，然后飘走
    const cx = pcam.position.x, cz = pcam.position.z, L = Math.hypot(cx, cz) || 1, fx = cx / L, fz = cz / L, sx = -fz, sz = fx;
    for (let k = 0; k < 6; k++) {
      const h = hearts[heartNext]; heartNext = (heartNext + 1) % hearts.length;
      const side = (k - 2.5) / 2.5 * 13 + (Math.random() - 0.5) * 3, fwd = 14 + Math.random() * 12;
      h.x = sx * side + fx * fwd; h.z = sz * side + fz * fwd; h.t0 = time + k * 0.14;
      h.vy = 6 + Math.random() * 3; h.ph = Math.random() * TAU; h.yaw = Math.atan2(fx, fz);
      h.s = 0.75 + Math.random() * 0.5;
    }
  }

  // ---------- 每帧 ----------
  const _sph = new THREE.Spherical(), _tgt = new THREE.Vector3(), _from = new THREE.Vector3();
  function syncCamera() {
    pcam.fov = camera.fov; pcam.aspect = camera.aspect; pcam.updateProjectionMatrix();
    pcam.position.copy(camera.position).multiplyScalar(K);
    pcam.quaternion.copy(camera.quaternion);
    if (swoop && introT >= 0 && introT < INTRO_LEN && controls) {
      // 入场：从正上方往下看（整个世界还平躺在纸面上），转着圈俯冲到 3D 版的低角度镜头
      const k = easeInOut(introT / (INTRO_LEN - 0.4));
      _tgt.copy(controls.target).multiplyScalar(K);
      _sph.setFromVector3(_from.copy(pcam.position).sub(_tgt));
      const r1 = _sph.radius, p1 = _sph.phi, th1 = _sph.theta;
      _sph.radius = r1 + (150 - r1) * (1 - k);
      _sph.phi = 0.1 + (p1 - 0.1) * k;
      _sph.theta = th1 - 1.35 * Math.PI * (1 - k);
      const ty = 2 + (_tgt.y - 2) * k;
      pcam.position.setFromSpherical(_sph).add(V.set(_tgt.x, ty, _tgt.z));
      pcam.lookAt(_tgt.x, ty, _tgt.z);
    }
    pcam.updateMatrixWorld();
    for (const rec of facing) rec.h.group.rotation.y = Math.atan2(pcam.position.x - rec.x, pcam.position.z - rec.z);
  }

  function update(dt) {
    dt = Math.min(0.05, Math.max(0, dt));
    time += dt;
    if (!built || !active) return;
    if (introT >= 0) introT += dt * introSpeed;
    if (introT > INTRO_LEN + 1) introT = -1;
    if (outroT >= 0) outroT += dt;

    // 纸片弹起来
    for (const rec of hinges) {
      if (!rec.started && introT >= 0 && introT >= rec.delay) { rec.started = true; rec.h.set(1, 0); }
      if (rec.sway) rec.h.sway = windSway(time, rec.x, rec.z, { amp: rec.sway, heroHeight: 6 });
      const p = rec.h.update(dt);
      if (rec.kind === 'fin') rec.h.group.position.y = 0.5 * (1 - Math.min(1, p)) + rec.fin * 0.03 * (1 - Math.min(1, p));   // 平躺时比礼物高一点，不会穿模
    }
    // 星星：入场时从天上转着掉下来，落到树顶时撒彩纸屑
    if (star) {
      const restY = TIP - 1.3;
      if (outroT >= 0) {
        // 出场：星星往上一跳，转着飞走
        const t = Math.max(0, outroT - 1.0);
        star.position.y = restY + 1.2 * Math.sin(Math.min(t, 0.3) / 0.3 * Math.PI * 0.5) + Math.max(0, t - 0.15) ** 2 * 70;
        star.rotation.y = t * t * 9 * Math.PI;
        star.visible = star.position.y < restY + 80;
      } else if (introT >= 0 && introT < INTRO_LEN + 1) {
        const t = introT - 1.85;
        if (t < 0) { star.visible = false; }
        else {
          star.visible = true;
          const fall = Math.min(1, t / 0.55), y = restY + 46 * (1 - fall * fall);
          star.position.y = fall < 1 ? y : restY + 0.8 * Math.exp(-6 * (t - 0.55)) * Math.abs(Math.sin((t - 0.55) * 14));
          star.rotation.y = (1 - pop(t * 0.9)) * 4 * Math.PI;
          if (fall >= 1 && starLandAt < 0) { starLandAt = time; flashAt = time; burst(0, restY + 2.5, 0, 220, 26); }
        }
      } else { star.visible = !introWaiting; star.position.y = restY; star.rotation.y = 0; }
    }

    // 开灯 / 比心 / 下雪的程度，慢慢跟上
    glowAmt += ((lightsOn ? 1 : 0) - glowAmt) * Math.min(1, dt * 2.5);
    loveAmt += ((time < loveUntil ? 1 : 0) - loveAmt) * Math.min(1, dt * 3);
    snowAmt += ((snowing ? 1 : 0) - snowAmt) * Math.min(1, dt * 0.8);
    const flash = Math.max(0, 1 - (time - flashAt) / 1.4);

    // 光：开灯时天色暗一点、暖光亮起来，小灯泡更显眼
    lights.key.intensity = 2.6 - 0.9 * glowAmt;
    lights.fill.intensity = 0.85 - 0.25 * glowAmt;
    lights.sky.intensity = 0.55 - 0.15 * glowAmt + 0.1 * snowAmt;
    warmLamp.intensity = 260 * glowAmt + 120 * flash;
    warmLamp.color.set('#ffb866').lerp(PINK, loveAmt * 0.7);
    skyMat.color.setScalar(1 - 0.18 * glowAmt + 0.12 * snowAmt);
    for (const m of starMats) m.userData.setGlow?.(Math.max(glowAmt * 1.3, flash * 1.6));

    // 小灯泡
    const colorMix = smooth(garP * 3);
    for (const set of bulbSets) {
      const n = set.phase.length;
      for (let k = 0; k < n; k++) {
        const y = set.ys[k], wave = clamp01((time - lightsAt) * 1.6 - (TIP - y) / TIP * 1.2);     // 开灯时从树顶往下一路亮下来
        const flashK = clamp01(flash * 1.4 - (TIP - y) / TIP * 0.8);
        const on = Math.max(lightsOn ? wave : glowAmt, flashK);
        const tw = 0.72 + 0.28 * Math.sin(time * 2.3 + set.phase[k] * 3);
        TMPC.copy(WARM_BULB).lerp(LPAL[(k + set.fin) % LPAL.length], colorMix).lerp(PINK, loveAmt);
        const b = on * (1.3 + 0.7 * tw);
        const c = V.set(OFF_BULB.r, OFF_BULB.g, OFF_BULB.b).multiplyScalar(0.85 * (1 - on)).addScaledVector(V.clone().set(TMPC.r, TMPC.g, TMPC.b), b);
        set.mesh.setColorAt(k, TMPC.setRGB(c.x, c.y, c.z));
        set.halo.setColorAt(k, TMPC.setRGB(c.x * 0.55 * on, c.y * 0.55 * on, c.z * 0.55 * on));
      }
      set.mesh.instanceColor.needsUpdate = true; set.halo.instanceColor.needsUpdate = true;
    }

    // 灯带：纸绳按长出来的比例画，小旗到了就「啪」地翻下来；换颜色时小旗一面一面翻过去
    {
      const g = clamp01(garP), treeUp = hinges.filter((r) => r.kind === 'fin').every((r) => r.h.p > 0.97);
      garString.geometry.setDrawRange(0, treeUp ? Math.floor(g * garSegs) * 5 * 6 : 0);
      const pal = flagColorMode === 'rainbow' ? FLAG_RAINBOW : FLAG_WARM, oldPal = flagColorMode === 'rainbow' ? FLAG_WARM : FLAG_RAINBOW;
      let colorDirty = false;
      flagData.forEach((f, k) => {
        if (treeUp && g >= f.u) { if (f.shownAt < 0) f.shownAt = time; } else f.shownAt = -1;
        if (f.shownAt < 0) { M4.makeScale(0, 0, 0); flags.setMatrixAt(k, M4); return; }
        const tc = time - colorChangeAt - f.u * 1.6, spin = tc > 0 && tc < 0.6 ? easeInOut(tc / 0.6) : 0;
        const fresh = colorChangeAt > f.shownAt;
        const wantPal = !fresh || tc >= 0.3 ? pal : oldPal;
        TMPC.copy(wantPal[k % wantPal.length]);
        flags.setColorAt(k, TMPC); colorDirty = true;
        const a = Math.PI * 0.95 * (1 - pop(time - f.shownAt)) + Math.sin(time * 1.7 + k) * 0.06 + spin * TAU;
        E.set(a, 0, 0); Q.setFromEuler(E);
        M4.compose(V.set(0, 0, 0), Q, SC).premultiply(f.basis);
        M4.setPosition(f.p);
        flags.setMatrixAt(k, M4);
      });
      flags.instanceMatrix.needsUpdate = true;
      if (colorDirty) flags.instanceColor.needsUpdate = true;
    }

    // 雪花
    {
      const want = Math.floor(NS * snowAmt);
      flakeData.forEach((f, i) => {
        if (!f.on) {
          if (i < want) { f.on = true; f.y = 45 + Math.random() * 40; }
          else { M4.makeScale(0, 0, 0); flakes.setMatrixAt(i, M4); return; }
        }
        f.y -= f.vy * dt;
        f.ph += dt * f.sp;
        const x = f.x + Math.sin(f.ph) * f.sw * 2, z = f.z + Math.cos(f.ph * 0.7) * f.sw;
        if (f.y < 0.2) { if (i < want) { f.y = 55 + Math.random() * 25; f.x = (Math.random() - 0.5) * 150; f.z = (Math.random() - 0.5) * 150; } else f.on = false; }
        // 大致朝着镜头，前后左右摆动、慢慢转圈（一直翻跟头的话常常侧着看成一条细线）
        E.set(Math.sin(f.ph) * 0.65, Math.cos(f.ph * 0.8) * 0.65, f.ph * 0.5 + f.ax); Q.setFromEuler(E).premultiply(pcam.quaternion);
        M4.compose(V.set(x, f.y, z), Q, SC.setScalar(f.on ? f.s : 0)); SC.setScalar(1);
        flakes.setMatrixAt(i, M4);
      });
      flakes.instanceMatrix.needsUpdate = true;
    }

    // 彩纸屑：先冲出去，空气阻力很大，然后左右摆着慢慢飘下来
    {
      confData.forEach((c, i) => {
        if (c.life <= 0) { M4.makeScale(0, 0, 0); confetti.setMatrixAt(i, M4); return; }
        c.life -= dt;
        const drag = Math.exp(-2.2 * dt);
        c.vx *= drag; c.vz *= drag; c.vy = c.vy * drag - 14 * dt; if (c.vy < -3.5) c.vy = -3.5;
        c.ph += dt * c.sp;
        c.x += (c.vx + Math.sin(c.ph) * 1.2) * dt; c.y += c.vy * dt; c.z += (c.vz + Math.cos(c.ph * 0.8) * 1.2) * dt;
        if (c.y < 0.15) { c.y = 0.15; c.vy = 0; c.vx = c.vz = 0; c.sp = 0; c.life = Math.min(c.life, 1.2); }
        E.set(c.ph + c.ax, c.ph * 0.7, c.ax); Q.setFromEuler(E);
        M4.compose(V.set(c.x, c.y, c.z), Q, SC.setScalar(c.life > 0 ? 1 : 0)); SC.setScalar(1);
        confetti.setMatrixAt(i, M4);
      });
      confetti.instanceMatrix.needsUpdate = true;
    }

    // 爱心：先从地上翻起来，再左右摇着往上飘，飘出画面
    for (const h of hearts) {
      if (h.t0 < 0 || time < h.t0) { h.g.visible = false; continue; }
      const t = time - h.t0;
      if (t > 7) { h.t0 = -1; h.g.visible = false; continue; }
      h.g.visible = true;
      const lift = Math.max(0, t - 0.45);
      h.g.position.set(h.x + Math.sin(t * 1.6 + h.ph) * 1.8, 3.7 * h.s + lift * h.vy + lift * lift * 0.6, h.z);
      h.g.rotation.set(-Math.PI / 2 * (1 - pop(t * 1.2)), h.yaw + Math.sin(t * 2.2 + h.ph) * 0.55, Math.sin(t * 1.6 + h.ph) * 0.15);
      h.g.scale.setScalar(h.s);
    }
  }

  return {
    scene,
    get active() { return active; },
    /** on：切到纸艺。wait = 先全部平躺着，等 intro() 再弹起来（页面刚打开时）；否则直接是立好的样子（按 V 切换，方便无缝剪辑） */
    setActive(on, { wait = false } = {}) {
      active = on;
      if (!on) return;
      build();
      if (wait) { scheduleIntro(); introWaiting = true; introT = -1; outroT = -1; star.visible = false; }
      else if ((introT < 0 && !introWaiting) || outroT >= 0) { outroT = -1; openAll(); }
    },
    /** 播放入场动画（页面加载好以后、按 R、按 I） */
    intro: (opts) => { if (active) startIntro(opts); },
    /** 出场：倒着收起来，从远到近（大约 OUTRO_LEN 秒） */
    outro: () => { if (active) startOutro(); },
    get introPlaying() { return introT >= 0 || introWaiting; },
    get outroDone() { return outroT >= OUTRO_LEN; },
    OUTRO_LEN,
    sync, heart, update,
    /** 3D 模型加载后：记下每个礼物的位置和大小（世界单位），按真实位置重建纸盒 */
    setGifts(model) {
      const out = [], box = new THREE.Box3(), c = new THREE.Vector3(), s = new THREE.Vector3();
      model.updateMatrixWorld(true);
      model.traverse((o) => {
        if (!o.isMesh || !/^Gift_/.test(o.name)) return;
        box.setFromObject(o); box.getCenter(c); box.getSize(s);
        out.push([c.x, c.z, s.x, s.y, s.z]);
      });
      giftBoxes = out;
      buildGifts();
    },
    render() {
      renderer.toneMapping = THREE.NoToneMapping;
      syncCamera();
      post.render(time);
    },
    setSize(w, h) { post?.setSize(w, h); },
    reset() {
      loveUntil = -1; garP = 0; colorChangeAt = -99;
      for (const c of confData) c.life = 0;
      for (const f of flakeData) f.on = false;
      for (const h of hearts) { h.t0 = -1; h.g.visible = false; }
      if (active && built) startIntro();
    },
    dispose() { post?.dispose(); scene.traverse((o) => { o.geometry?.dispose(); }); }
  };
}
