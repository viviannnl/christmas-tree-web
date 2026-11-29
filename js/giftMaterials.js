// 礼物的材质：让盒子和丝带看起来是两种不同的东西（参考：亚麻布纹礼盒、带金色碎点的手工纸、缎面 / 丝绒丝带）
//  - 盒子：哑光、不反光。三种纸：亚麻布纹（看得到经纬线）、带香槟金碎点的手工纸、细颗粒卡纸
//  - 奶油色丝带：缎面，柔和的丝光（sheen），细密的纹路，两边各一条细金边
//  - 香槟金丝带：丝绒，边缘有一圈柔光，不再是金属
// 纹理都用 canvas 现画（不需要图片文件）。盒子没有 UV，在这里按面「投影」出 UV；缎带的 UV 在 Blender 里做好了。
// 只换 Gift_* 和 Ribbon_*，颜色保持 Blender 里的颜色不变。

import * as THREE from 'three';

const SIZE = 512;
const TILE_M = 0.3;   // 一张纹理在盒子上铺多大（米）

// ---------- 工具：可重复的随机数 + 平滑噪声（保证纹理能无缝平铺） ----------
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
/** 可平铺的值噪声：cells 个格子一圈，返回 (x, y) → 0~1 */
function tileNoise(cells, seed) {
  const r = rng(seed), g = Float32Array.from({ length: cells * cells }, r);
  const at = (i, j) => g[((j % cells + cells) % cells) * cells + ((i % cells + cells) % cells)];
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = (x / SIZE) * cells, fy = (y / SIZE) * cells;
    const i = Math.floor(fx), j = Math.floor(fy), u = sm(fx - i), v = sm(fy - j);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
    return a + (b - a) * v;
  };
}

/**
 * 画三张图：color（乘在原来的颜色上，接近白色）、bump（凹凸，灰度）、orm（G = 粗糙度，B = 金属度）
 * fn(x, y) 返回 { c: [r,g,b] 0~1, h: 0~1, rough, metal }
 */
function paint(fn) {
  const make = () => { const c = document.createElement('canvas'); c.width = c.height = SIZE; return c; };
  const cc = make(), bc = make(), oc = make();
  const [ci, bi, oi] = [cc, bc, oc].map((c) => c.getContext('2d').createImageData(SIZE, SIZE));
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const p = fn(x, y), k = (y * SIZE + x) * 4;
      ci.data[k] = p.c[0] * 255; ci.data[k + 1] = p.c[1] * 255; ci.data[k + 2] = p.c[2] * 255; ci.data[k + 3] = 255;
      bi.data[k] = bi.data[k + 1] = bi.data[k + 2] = p.h * 255; bi.data[k + 3] = 255;
      oi.data[k] = 255; oi.data[k + 1] = p.rough * 255; oi.data[k + 2] = p.metal * 255; oi.data[k + 3] = 255;
    }
  }
  const tex = (canvas, img, srgb) => {
    canvas.getContext('2d').putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(cc, ci, true), bump: tex(bc, bi, false), orm: tex(oc, oi, false) };
}

// ---------- 三种纸 + 两种丝带 ----------
function linen(seed) {           // 亚麻布纹：一上一下交织的经纬线，每根线粗细、深浅都不一样
  const P = 5, r = rng(seed);
  const row = Float32Array.from({ length: SIZE / P }, () => r()), col = Float32Array.from({ length: SIZE / P }, () => r());
  const slub = tileNoise(64, seed + 1), mott = tileNoise(6, seed + 2);
  return paint((x, y) => {
    const i = Math.floor(x / P), j = Math.floor(y / P), fx = (x % P) / P, fy = (y % P) / P;
    const over = (i + j) & 1;                       // 这一格是横线在上还是竖线在上
    const t = over ? Math.sin(Math.PI * fy) : Math.sin(Math.PI * fx);
    const tone = over ? row[j] : col[i];
    const h = 0.25 + 0.55 * t * (0.8 + 0.2 * tone) + 0.2 * slub(x, y);
    const v = 0.86 + 0.08 * h + 0.05 * (tone - 0.5) + 0.04 * (mott(x, y) - 0.5);
    return { c: [v, v * 0.995, v * 0.985], h, rough: 0.93, metal: 0 };
  });
}
function flecked(seed) {        // 手工纸：纤维 + 斑驳 + 稀疏的香槟金碎点（碎点比纸面亮一点、稍微有光泽）
  const fiber = tileNoise(128, seed), mott = tileNoise(8, seed + 1), grain = tileNoise(256, seed + 2);
  const r = rng(seed + 3), dots = new Uint8Array(SIZE * SIZE);
  for (let n = 0; n < 380; n++) {
    const cx = Math.floor(r() * SIZE), cy = Math.floor(r() * SIZE), rad = 0.6 + r() * 1.6;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dy * dy <= rad * rad) dots[((cy + dy + SIZE) % SIZE) * SIZE + ((cx + dx + SIZE) % SIZE)] = 1;
    }
  }
  return paint((x, y) => {
    if (dots[y * SIZE + x]) return { c: [0.95, 0.84, 0.62], h: 0.7, rough: 0.4, metal: 0.25 };
    const h = 0.45 + 0.3 * (fiber(x, y) - 0.5) + 0.25 * (grain(x, y) - 0.5);
    const v = 0.9 + 0.06 * (mott(x, y) - 0.5) + 0.05 * (fiber(x, y) - 0.5);
    return { c: [v, v, v * 0.99], h, rough: 0.9, metal: 0 };
  });
}
function cardstock(seed) {      // 细颗粒卡纸：很细的压纹 + 一点点明暗
  const grain = tileNoise(256, seed), pebble = tileNoise(48, seed + 1), mott = tileNoise(5, seed + 2);
  return paint((x, y) => {
    const h = 0.5 + 0.35 * (pebble(x, y) - 0.5) + 0.3 * (grain(x, y) - 0.5);
    const v = 0.91 + 0.05 * (mott(x, y) - 0.5) + 0.03 * (pebble(x, y) - 0.5);
    return { c: [v, v, v], h, rough: 0.86, metal: 0 };
  });
}
const EDGE = 0.075;             // 金边占缎带宽度的比例（两边各一条）
function satin(seed) {          // 缎面丝带：沿着缎带方向的细密织纹；两条边是一根细细的金线（纹理的上下边 = 缎带的两条边）
  const fine = tileNoise(256, seed), streak = tileNoise(24, seed + 1);
  return paint((x, y) => {
    const v01 = y / (SIZE - 1), d = Math.min(v01, 1 - v01);
    if (d < EDGE) {             // 金边：金属、稍微鼓起来一点（像织进去的金线）
      const g = 0.92 + 0.08 * fine(x, y);
      return { c: [0.93 * g, 0.78 * g, 0.5 * g], h: 0.8 - 0.3 * Math.abs(d / EDGE - 0.5), rough: 0.32, metal: 0.55 };
    }
    const h = 0.5 + 0.25 * Math.sin(y * Math.PI * 0.9) * (0.6 + 0.4 * fine(x, y)) + 0.15 * (streak(x, y) - 0.5);
    const v = 0.95 + 0.05 * (streak(x, y) - 0.5);
    return { c: [v, v, v], h: d < EDGE * 1.4 ? h * 0.6 : h, rough: 0.42 + 0.08 * fine(x, y), metal: 0 };
  });
}
function velvet(seed) {         // 丝绒：绒毛方向不一，深浅斑驳
  const nap = tileNoise(160, seed), patch = tileNoise(10, seed + 1);
  return paint((x, y) => {
    const h = 0.5 + 0.25 * (nap(x, y) - 0.5);
    const v = 0.93 + 0.05 * patch(x, y);
    return { c: [v, v, v], h, rough: 0.8, metal: 0 };
  });
}

// ---------- 没有 UV 的模型：按每个三角形朝向投影出 UV（圆帽盒的侧面绕一圈展开） ----------
function projectUV(geometry, round) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = g.attributes.position, n = pos.count;
  g.computeBoundingBox();
  const c = g.boundingBox.getCenter(new THREE.Vector3());
  const radius = Math.max(g.boundingBox.max.x - c.x, g.boundingBox.max.z - c.z);
  const ring = Math.max(1, Math.round((2 * Math.PI * radius) / TILE_M)); // 绕一圈正好铺整数张，接缝看不出来
  const uv = new Float32Array(n * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), fn = new THREE.Vector3();
  for (let t = 0; t < n; t += 3) {
    a.fromBufferAttribute(pos, t); b.fromBufferAttribute(pos, t + 1); d.fromBufferAttribute(pos, t + 2);
    fn.subVectors(b, a).cross(d.clone().sub(a)).normalize();
    const ax = Math.abs(fn.x), ay = Math.abs(fn.y), az = Math.abs(fn.z);
    const us = [];
    for (let k = 0; k < 3; k++) {
      const p = [a, b, d][k];
      let u, v;
      if (round && ay < 0.7) {           // 圆盒侧面：按角度展开
        u = ((Math.atan2(p.z - c.z, p.x - c.x) / (2 * Math.PI)) + 0.5) * ring;
        v = p.y / TILE_M;
      } else if (ay >= ax && ay >= az) { u = p.x / TILE_M; v = p.z / TILE_M; }
      else if (ax >= az) { u = p.z / TILE_M; v = p.y / TILE_M; }
      else { u = p.x / TILE_M; v = p.y / TILE_M; }
      us.push(u);
      uv[(t + k) * 2] = u; uv[(t + k) * 2 + 1] = v;
    }
    if (round && ay < 0.7 && Math.max(...us) - Math.min(...us) > ring / 2) {  // 跨过接缝的三角形：把小的那边加一圈
      for (let k = 0; k < 3; k++) if (uv[(t + k) * 2] < ring / 2) uv[(t + k) * 2] += ring;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** 给模型里的礼物换材质。返回 dispose()（释放纹理） */
export function applyGiftMaterials(model) {
  const sets = {
    linen: linen(11), linen2: linen(23), flecked: flecked(5), cardstock: cardstock(7),
    satin: satin(3), velvet: velvet(9)
  };
  // 缎带的 UV：u 方向 1 = 0.3 米，v 方向 0~1 = 缎带宽（约 4 厘米）。沿长度多铺几张，纹理才不会被拉长成「木纹」
  for (const k of ['satin', 'velvet']) for (const t of Object.values(sets[k])) t.repeat.set(7, 1);
  const paper = { GiftLinen: 'linen', GiftCream: 'linen2', GiftIvory: 'flecked', GiftWhite: 'cardstock' };
  const made = [];
  const build = (kind, color, opts) => {
    const t = sets[kind];
    const m = new THREE.MeshPhysicalMaterial({
      color, map: t.map, bumpMap: t.bump, roughnessMap: t.orm, metalnessMap: t.orm,
      roughness: 1, metalness: 1, ...opts
    });
    made.push(m);
    return m;
  };

  model.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material?.name || '';
    if (/^Gift_/.test(o.name)) {
      const round = o.userData.round ?? o.geometry.attributes.position.count > 200;
      o.geometry = projectUV(o.geometry, round);
      o.material = build(paper[name] ?? 'cardstock', o.material.color.clone(), {
        bumpScale: 1.2, envMapIntensity: 0.15   // 几乎不反射环境：纸是哑光的
      });
    } else if (/^Ribbon_/.test(o.name)) {
      if (!o.geometry.attributes.uv) o.geometry = projectUV(o.geometry, false); // Blender 里已经给缎带做了 UV（v = 两条边）
      if (name.includes('Gold')) {   // 香槟金丝绒：本身偏暗，侧面泛出一圈浅金色的光
        o.material = build('velvet', o.material.color.clone().multiplyScalar(0.8), {
          bumpScale: 0.6, envMapIntensity: 0.2, side: THREE.DoubleSide,
          sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xf6dfae)
        });
      } else {                       // 奶油色缎带：柔和的丝光
        o.material = build('satin', o.material.color.clone(), {
          bumpScale: 0.4, envMapIntensity: 0.45, side: THREE.DoubleSide, // 缎带是一层薄片，两面都要画
          sheen: 0.8, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xffffff),
          clearcoat: 0.25, clearcoatRoughness: 0.35
        });
      }
    }
  });

  return {
    dispose() {
      for (const m of made) m.dispose();
      for (const t of Object.values(sets)) { t.map.dispose(); t.bump.dispose(); t.orm.dispose(); }
    }
  };
}
