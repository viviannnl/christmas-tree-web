// 背景森林：自然的雪夜云杉 / 冷杉林（只是背景，不能抢圣诞树的风头）
//
// 每棵树是一张 canvas 画的「广告牌」（永远竖着朝向镜头），画法像真的云杉：
//  - 先画一团深绿（不是黑色）的树身，边缘参差
//  - 再一根一根画枝条：高度、长度、角度、下垂程度都随机，左右不对称；枝条上挂着往下垂的小枝和细针
//  - 雪只落在一部分枝条朝上的那一面，一团一团、厚薄不一，露出深绿色的针
// 一共 6 种画法（6 张图、6 次绘制），再加上随机的高矮胖瘦和左右翻转，看不出重复。
//
// 分层摆放（默认镜头从 +Z 往 -Z 看）：
//  - 近处：左右两边几棵大树（离树 14~19 米），颜色深一点
//  - 中间：中等大小的树，一簇一簇的
//  - 远处：很多小树，模糊、偏蓝、对比度低（像隔着一层薄雾）
//  - 圣诞树正后方留出空地，主角突出
// 远近效果在着色器里做：越远 → 贴图越模糊（取更小的 mipmap）、颜色越往雾的蓝色靠、对比越低。

import * as THREE from 'three';

const VARIANTS = 6;
const TEX_W = 512, TEX_H = 1024;

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** 画一棵积雪的云杉（透明背景）。seed 决定这棵树的样子 */
function spruceTexture(seed) {
  const c = document.createElement('canvas');
  c.width = TEX_W; c.height = TEX_H;
  const g = c.getContext('2d');
  const r = rng(seed);
  const cx = TEX_W / 2 + (r() - 0.5) * 20;
  const top = 14, bottom = TEX_H - 40;
  const H = bottom - top;
  // 左右各自的轮廓宽度（不对称、有起伏）
  const lean = (r() - 0.5) * 0.25;
  const wobL = [r() * 6, r() * 6], wobR = [r() * 6, r() * 6];
  const halfW = (t, side) => {
    const wob = side < 0 ? wobL : wobR;
    const base = TEX_W * 0.46 * Math.pow(t, 0.85);
    return base * (1 + side * lean * t + 0.12 * Math.sin(t * 9 + wob[0]) + 0.07 * Math.sin(t * 23 + wob[1]));
  };
  const yAt = (t) => top + H * t;

  const DEEP = ['#172f27', '#1a332b', '#1d372f', '#1f3931'];       // 深常绿（不是黑）
  const MID = ['#264640', '#2b4b45', '#2e504a', '#32554e'];        // 带一点蓝的绿
  const LIGHT = ['#3a5a55', '#40615b', '#466760'];                  // 枝条上面被月光照到的地方
  const pick = (a) => a[Math.floor(r() * a.length)];

  // 树干（只在最下面露出一点）
  g.fillStyle = '#2a2420';
  g.fillRect(cx - 7, bottom - 30, 14, 70);

  // 1. 树身：一团深绿，边缘是一簇簇的锯齿（这样枝条之间不会透出天空）
  g.fillStyle = DEEP[1];
  g.beginPath();
  g.moveTo(cx, top);
  for (let k = 0; k <= 60; k++) {
    const t = k / 60;
    g.lineTo(cx + halfW(t, 1) * (0.8 + 0.1 * r()), yAt(t) + r() * 6);
  }
  for (let k = 60; k >= 0; k--) {
    const t = k / 60;
    g.lineTo(cx - halfW(t, -1) * (0.8 + 0.1 * r()), yAt(t) + r() * 6);
  }
  g.closePath();
  g.fill();

  // 2. 枝条：随机生成，按「远近」排序（深的先画，亮的后画盖在上面）
  const branches = [];
  const N = 210 + Math.floor(r() * 50);
  for (let i = 0; i < N; i++) {
    const t = Math.pow(r(), 0.8) * 0.97 + 0.02;                  // 下面的枝条多一点
    const side = r() < 0.5 ? -1 : 1;
    const front = r();                                            // 0 = 在树后面（暗），1 = 在前面（亮）
    const reach = halfW(t, side) * (0.75 + 0.35 * r()) * (front < 0.3 ? 0.75 : 1);
    branches.push({ t, side, front, reach,
      up: (0.25 - t) * 0.6 + (r() - 0.5) * 0.35,                  // 上面的枝条微微上扬，下面的往下垂
      droop: 0.15 + 0.35 * t + r() * 0.2,
      snow: r() < 0.78 ? 0.45 + r() * 0.75 : 0 });                  // 不是每根枝条都有雪
  }
  branches.sort((a, b) => a.front - b.front);

  for (const b of branches) {
    const x0 = cx + b.side * halfW(b.t, b.side) * 0.08, y0 = yAt(b.t);
    const len = b.reach;
    // 枝条路径：先往外伸，再下垂，枝尖稍微上翘（云杉的样子）
    const P = (u) => [
      x0 + b.side * len * u,
      y0 - b.up * len * u + b.droop * len * u * u * 0.9 - 0.12 * len * Math.max(0, u - 0.8) * (u - 0.8) * 5
    ];
    const shade = b.front;                                        // 0~1：越靠前越亮
    const col = shade < 0.35 ? DEEP : shade < 0.75 ? MID : LIGHT;
    // 下垂的小枝（云杉的枝条下面挂着一排往下垂的小枝，上面布满细针）
    const twigs = Math.max(6, Math.floor(len / 5));
    for (let k = 0; k < twigs; k++) {
      const u = (k + r()) / twigs;
      const [x, y] = P(u);
      const tl = (6 + 18 * r()) * (1 - 0.5 * u) * (0.7 + 0.5 * b.t);
      const ang = Math.PI / 2 + b.side * (-0.35 - 0.5 * r());       // 斜着往下、往外
      const ex = x + Math.cos(ang) * tl * 0.6 * b.side * -1 + b.side * tl * 0.25, ey = y + Math.sin(ang) * tl;
      g.strokeStyle = pick(col);
      g.lineWidth = 2.2 + r() * 2.2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
      // 细针：沿着小枝两边很短的斜线
      for (let n = 0; n < 7; n++) {
        const f = r();
        const nx = x + (ex - x) * f, ny = y + (ey - y) * f;
        const na = Math.atan2(ey - y, ex - x) + (r() < 0.5 ? 1 : -1) * (0.6 + 0.4 * r());
        const nl = 4 + 6 * r();
        g.strokeStyle = pick(r() < 0.25 ? LIGHT : col);
        g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx + Math.cos(na) * nl, ny + Math.sin(na) * nl); g.stroke();
      }
    }
    // 枝条本身（细、暗）
    g.strokeStyle = '#1b2a24';
    g.lineWidth = 1.6;
    g.beginPath();
    for (let k = 0; k <= 10; k++) { const [x, y] = P(k / 10); k ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();

    // 3. 雪：只在枝条上面的一段（随机起止），一团一团的，有厚有薄，下面带一点蓝色阴影
    if (b.snow > 0 && b.front > 0.15) {
      const u0 = r() * 0.25, u1 = u0 + 0.4 + r() * 0.5;
      for (let u = u0; u < Math.min(0.95, u1); u += 0.012 + r() * 0.02) {   // 一团挨着一团，连成一段一段的雪堆
        if (r() < 0.06) u += 0.06 + r() * 0.08;                    // 偶尔断开，露出下面的绿色
        const [x, y] = P(u);
        const rad = (4 + 9 * r()) * b.snow * (1 - 0.4 * u) * (0.7 + 0.5 * b.t);
        if (rad < 1.5) continue;
        const sy = y - rad * 0.35;
        const grd = g.createRadialGradient(x - rad * 0.2, sy - rad * 0.3, rad * 0.1, x, sy, rad * 1.2);
        grd.addColorStop(0, 'rgba(226,233,244,0.95)');
        grd.addColorStop(0.55, 'rgba(198,210,230,0.9)');
        grd.addColorStop(0.85, 'rgba(146,166,198,0.6)');
        grd.addColorStop(1, 'rgba(120,140,175,0)');
        g.fillStyle = grd;
        g.beginPath();
        const tilt = Math.atan2(P(Math.min(1, u + 0.02))[1] - y, b.side * len * 0.02);   // 顺着枝条的方向
        g.ellipse(x, sy, rad * (1.5 + 0.9 * r()), rad * (0.4 + 0.25 * r()), tilt + (r() - 0.5) * 0.25, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  // 树尖：细细的一根，顶上一点雪
  g.strokeStyle = MID[2];
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(cx, top - 6); g.lineTo(cx, top + 40); g.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

/**
 * 摆树的位置（极坐标，角度 0 = +X，-π/2 = 默认镜头正前方的远处）。
 * 返回 [{ x, z, h, w, variant, flip }]
 */
function layout(r, groundHeight) {
  const BACK = -Math.PI / 2;                    // 默认镜头看过去，圣诞树正后方的方向
  const angDist = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const trees = [];
  const tooClose = (x, z, minD) => trees.some((t) => Math.hypot(t.x - x, t.z - z) < minD);
  function place(rMin, rMax, count, hMin, hMax, opts = {}) {
    // 先撒几个「树簇」的中心，再在每个簇周围放树：疏密不均，像真的林子
    const clusters = Array.from({ length: Math.max(3, Math.floor(count / 5)) }, () => ({
      a: r() * Math.PI * 2, rad: rMin + r() * (rMax - rMin)
    }));
    let tries = 0;
    for (let placed = 0; placed < count && tries < count * 60; tries++) {
      const cl = clusters[Math.floor(r() * clusters.length)];
      const spread = r() < 0.25 ? 1 : 0.35;     // 偶尔有零散的树
      const a = cl.a + (r() - 0.5) * spread * (rMax - rMin) / cl.rad * 2.2;
      const rad = THREE.MathUtils.clamp(cl.rad + (r() - 0.5) * spread * (rMax - rMin), rMin, rMax);
      if (opts.keepClear && angDist(a, BACK) < opts.keepClear) continue;   // 圣诞树后面留空
      if (opts.maxFromBack && angDist(a, BACK) > opts.maxFromBack) continue;
      const h = hMin + r() * (hMax - hMin);
      const x = rad * Math.cos(a), z = rad * Math.sin(a);
      if (tooClose(x, z, h * (opts.gap ?? 0.18))) continue;
      trees.push({ x, z, y: groundHeight(x, z) - 0.2, h, w: h * (0.55 + r() * 0.2), variant: Math.floor(r() * VARIANTS), flip: r() < 0.5 });
      placed++;
    }
  }
  // 近处的大树：默认画面的左右两边（偏离正后方 33°~60°，正好在画面边上）
  place(15, 19, 7, 6.5, 8.5, { keepClear: 0.58, maxFromBack: 1.05, gap: 0.22 });
  // 画面最左右两边各一棵更大、更近的树，被画面边缘切掉一部分（像参考图那样框住画面；两边大小、位置不一样）
  for (const [a, rad, h] of [[BACK - 0.97, 14.0, 9.5], [BACK + 0.9, 15.0, 8.5]]) {
    const x = rad * Math.cos(a), z = rad * Math.sin(a);
    trees.push({ x, z, y: groundHeight(x, z) - 0.2, h, w: h * 0.6, variant: Math.floor(r() * VARIANTS), flip: r() < 0.5 });
  }
  // 绕一圈也有一些大树（转镜头时其它方向也是林子）
  place(15, 19, 12, 6, 8, { keepClear: 1.05, gap: 0.3 });
  // 中间层：中等大小、一簇一簇，正后方稍微留空
  place(19, 32, 190, 4.5, 7, { keepClear: 0.15, gap: 0.13 });
  // 远处：很多小树，连成一片
  place(32, 60, 280, 4, 6.5, { gap: 0.12 });
  return trees;
}

export function createForest({ groundHeight, fogColor, seed = 21, reveal = null, revealGlsl = '' }) {
  const r = rng(seed);
  const group = new THREE.Group();
  group.name = 'Forest';
  const textures = Array.from({ length: VARIANTS }, (_, i) => spruceTexture(seed * 31 + i * 7 + 1));
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.translate(0, 0.5, 0);
  const haze = { value: new THREE.Color(fogColor).lerp(new THREE.Color('#3d5280'), 0.4) };
  const trees = layout(r, groundHeight);
  const meshes = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();

  textures.forEach((tex, v) => {
    const mine = trees.filter((t) => t.variant === v);
    if (!mine.length) return;
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.4, color: 0xa8b4cc });  // 被蓝色的夜光照着
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHaze = haze;
      if (reveal) shader.uniforms.uReveal = reveal;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vDepth;\nvarying float vRevD;')
        .replace('#include <project_vertex>', `
          vRevD = length((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz);
          // 广告牌：中心在 instanceMatrix 的位置，水平方向对着镜头，竖直方向保持朝上
          vec3 bc = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float bw = instanceMatrix[0][0], bh = length(instanceMatrix[1].xyz);   // bw 可以是负数（左右翻转）
          vec3 camRight = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
          vec3 wp = bc + camRight * transformed.x * bw + vec3(0.0, 1.0, 0.0) * transformed.y * bh;
          vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          vDepth = smoothstep(12.0, 45.0, -mvPosition.z);           // 0 = 近处，1 = 远处`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vDepth;\nvarying float vRevD;\nuniform vec3 uHaze;' + (reveal ? revealGlsl : ''))
        .replace('#include <fog_fragment>', '#include <fog_fragment>' + (reveal ? '\n  gl_FragColor.rgb *= revealK(vRevD);' : ''))
        // 越远越模糊：取更模糊的 mipmap 层
        .replace('#include <map_fragment>', `
          vec4 sampledDiffuseColor = texture2D(map, vMapUv, 0.8 + vDepth * 2.4);   // 整体都柔一点，越远越模糊
          diffuseColor *= sampledDiffuseColor;`)
        // 近处深一点；越远越往雾的蓝色靠、对比度越低
        .replace('#include <color_fragment>', `#include <color_fragment>`)
        .replace('#include <opaque_fragment>', `
          outgoingLight *= mix(0.8, 1.0, vDepth);                               // 近处的树深一点（前景）
          float lum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
          outgoingLight = mix(outgoingLight, vec3(lum), vDepth * 0.35);           // 远处颜色淡一点
          outgoingLight = mix(outgoingLight, uHaze, 0.15 + vDepth * 0.5);               // 远处蒙一层蓝雾
          #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'forest-billboard';
    const mesh = new THREE.InstancedMesh(geo, mat, mine.length);
    mesh.name = `Forest${v}`;
    mesh.frustumCulled = false;
    mine.forEach((t, i) => {
      mesh.setMatrixAt(i, m4.compose(p.set(t.x, t.y, t.z), q.identity(), s.set(t.flip ? -t.w : t.w, t.h, 1)));
    });
    group.add(mesh);
    meshes.push(mesh);
  });

  return {
    group,
    count: trees.length,
    dispose() {
      for (const m of meshes) { m.material.dispose(); m.dispose(); }
      for (const t of textures) t.dispose();
      geo.dispose();
    }
  };
}
