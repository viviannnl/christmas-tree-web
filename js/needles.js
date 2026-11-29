// 真实一点的松针：模型里每根树枝只是一个 5 个面的绿色小圆锥（看起来像色块）。
// 这里在每根树枝上叠 3 片「针叶片」（游戏里常用的做法）：一张画了冷杉小枝的透明图片，
// 主枝 + 侧枝，上面是一根根细针，深浅不一。3 片绕着树枝转开，从哪个角度看都有立体感。
//  - 原来的圆锥还在（变暗，当作树里面的阴影；下雪、灯串都还靠它们的位置）
//  - 下雪时：雪一点一点落在朝上的针叶上（用噪声做成斑驳的小块，而不是整面涂白）
// 一共约 1800 × 3 片，4.3 万个三角形，一次绘制。

import * as THREE from 'three';

const W = 256, H = 512;

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** 画一张冷杉小枝（透明背景，枝尖朝上）。返回 CanvasTexture */
function sprigTexture() {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const r = rng(42);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const DARK = ['#12301c', '#153621', '#183a24', '#1b3d29'];
  const MID = ['#234a2f', '#285236', '#2c5740', '#24503a'];
  const TIP = ['#3a6b45', '#43744b', '#4a7a55', '#3d6e52'];

  /** 一根针：从 (x, y) 朝 ang 方向，长 len，基部宽 w（细长的尖三角，基部深、尖端浅） */
  function needle(x, y, ang, len, w, layer) {
    const dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy, ny = dx;
    const ex = x + dx * len, ey = y + dy * len;
    const grd = g.createLinearGradient(x, y, ex, ey);
    grd.addColorStop(0, pick(DARK));
    grd.addColorStop(0.55, layer ? pick(MID) : pick(DARK));
    grd.addColorStop(1, layer ? pick(TIP) : pick(MID));
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(x + nx * w / 2, y + ny * w / 2);
    g.quadraticCurveTo(x + dx * len * 0.6 + nx * w * 0.45, y + dy * len * 0.6 + ny * w * 0.45, ex, ey);
    g.quadraticCurveTo(x + dx * len * 0.6 - nx * w * 0.45, y + dy * len * 0.6 - ny * w * 0.45, x - nx * w / 2, y - ny * w / 2);
    g.closePath();
    g.fill();
  }

  /** 一根小枝：从 (x0, y0) 朝 ang 方向长 len，两边长满针 */
  function shoot(x0, y0, ang, len, needleLen, layer) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const step = 2.6;
    for (let s = 0; s < len; s += step) {
      const f = s / len;
      const x = x0 + dx * s, y = y0 + dy * s;
      const nl = needleLen * (1 - 0.55 * f * f) * (0.8 + 0.4 * r());   // 越靠枝尖针越短
      for (const side of [-1, 1]) {
        const a = ang + side * (0.75 + 0.35 * r()) - (layer ? 0 : side * 0.25);  // 针朝枝尖方向斜着长
        needle(x, y, a, nl, layer ? 2.2 : 2.6, layer);
      }
      if (layer && r() < 0.35) needle(x, y, ang + (r() - 0.5) * 0.6, nl * 0.7, 2, layer);  // 中间也有几根朝前的针
    }
    // 枝条本身
    g.strokeStyle = '#3a3a20';
    g.lineWidth = layer ? 1.6 : 2.4;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + dx * len, y0 + dy * len); g.stroke();
  }

  const up = -Math.PI / 2;          // canvas 里 y 朝下，枝尖在上面
  for (const layer of [0, 1]) {     // 先画后面一层（深色），再画前面一层（亮一点）
    shoot(W / 2, H - 6, up, H - 26, layer ? 46 : 52, layer);
    for (const [t, side, len] of [[0.12, -1, 0.55], [0.2, 1, 0.52], [0.34, -1, 0.42], [0.42, 1, 0.4], [0.56, -1, 0.3], [0.64, 1, 0.26]]) {
      const y0 = H - 6 - t * (H - 26);
      shoot(W / 2, y0, up + side * (0.62 + 0.1 * r()), (H - 26) * len, layer ? 34 : 38, layer);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** 积雪用的斑驳噪声（灰度） */
function snowNoise(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, size, size);
  const r = rng(7);
  for (let i = 0; i < 260; i++) {
    const x = r() * size, y = r() * size, rad = 4 + r() * 18;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(255,255,255,${0.5 + 0.5 * r()})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function createNeedles({ scene, tufts, seed = 3 }) {
  const r = rng(seed);
  const CARDS = 3;
  const n = tufts.length * CARDS;
  const pos = new Float32Array(n * 6 * 3), nor = new Float32Array(n * 6 * 3), uv = new Float32Array(n * 6 * 2);
  const col = new Float32Array(n * 6 * 3), upA = new Float32Array(n * 6);
  const idx = new Uint32Array(n * 8 * 3);
  const UP = new THREE.Vector3(0, 1, 0), s0 = new THREE.Vector3(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const fn = new THREE.Vector3(), radial = new THREE.Vector3(), q = new THREE.Quaternion();
  let v = 0, k = 0;
  for (const tf of tufts) {
    const L = tf.length * 0.98, Wd = L * 0.5;
    // 每根树枝颜色稍微不同；下面的树枝暗一点
    const tint = 0.7 + 0.3 * r(), hue = (r() - 0.5) * 0.06, low = 0.85 + 0.15 * Math.min(1, tf.base.y / 2.5);
    s0.crossVectors(tf.axis, UP).normalize();
    for (let c = 0; c < CARDS; c++) {
      const psi = [0, 1.1, -1.1][c] + (r() - 0.5) * 0.4;
      s.copy(s0).applyQuaternion(q.setFromAxisAngle(tf.axis, psi));
      fn.crossVectors(s, tf.axis).normalize();
      const v0 = v;
      for (let j = 0; j < 3; j++) {
        const f = j / 2;
        for (const side of [-1, 1]) {
          p.copy(tf.base).addScaledVector(tf.axis, L * f).addScaledVector(s, side * Wd / 2);
          p.y -= L * 0.12 * f * f;                                   // 枝尖往下垂一点
          pos.set([p.x, p.y, p.z], v * 3);
          radial.set(p.x, 0, p.z).normalize().multiplyScalar(0.75).add(UP.clone().multiplyScalar(0.45)).normalize();
          nor.set([radial.x, radial.y, radial.z], v * 3);             // 法线朝外偏上：整棵树的光照柔和统一
          uv.set([side < 0 ? 0 : 1, f], v * 2);
          const depth = 0.4 + 0.6 * f;                               // 靠近树干的地方暗（树里面照不到光），枝尖亮
          col.set([tint * low * depth * (1 - hue), tint * low * depth, tint * low * depth * (1 + hue)], v * 3);
          upA[v] = Math.abs(fn.y);                                   // 这一片有多朝上（积雪用）
          v++;
        }
      }
      for (let j = 0; j < 2; j++) {
        const a = v0 + j * 2, b = a + 1, cc = a + 2, d = a + 3;
        idx.set([a, b, d, a, d, cc], k); k += 6;      // 正面
        idx.set([a, d, b, a, cc, d], k); k += 6;      // 背面（同样的法线，两面亮度一样）
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geometry.setAttribute('aUp', new THREE.BufferAttribute(upA, 1));
  geometry.setIndex(new THREE.BufferAttribute(idx, 1));
  geometry.computeBoundingSphere();

  const map = sprigTexture(), noise = snowNoise();
  const snowU = { value: 0 }, glowU = { value: 0 };
  const material = new THREE.MeshStandardMaterial({
    map, vertexColors: true, alphaTest: 0.4, alphaToCoverage: true, roughness: 0.78, metalness: 0
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = snowU;
    shader.uniforms.uGlow = glowU;
    shader.uniforms.uSnowNoise = { value: noise };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aUp;\nvarying float vUpA;\nvarying vec2 vSnowUv;\nvarying float vH;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvUpA = aUp;\nvSnowUv = uv * vec2(1.0, 2.0) + position.xz * 0.7;\nvH = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSnow;\nuniform float uGlow;\nuniform sampler2D uSnowNoise;\nvarying float vUpA;\nvarying vec2 vSnowUv;\nvarying float vH;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // 积雪：朝上的针叶片、上面的树枝先积；噪声让雪是一小块一小块的，针尖上多一点
        vec3 needleBase = diffuseColor.rgb;   // 积雪之前的针叶颜色（灯光的暖光只照亮针叶，雪不会自己发光）
        float nz = texture2D(uSnowNoise, vSnowUv).r;
        float want = uSnow * (0.35 + 0.9 * vUpA) * (0.75 + 0.25 * clamp(vH / 2.6, 0.0, 1.0)) * (0.6 + 0.6 * vMapUv.x * (1.0 - vMapUv.x) * 4.0);
        float snow = smoothstep(1.0 - want, 1.0 - want + 0.25, nz);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.97), snow * 0.95);`)
      // 小灯照亮针叶：灯光在树里面，从背面照不到朝外的针叶片，所以直接按灯的亮度加一层暖光（针尖、雪上更亮）
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += (needleBase * 2.2 + vec3(0.05, 0.04, 0.015)) * vec3(1.0, 0.68, 0.34) * uGlow * (0.3 + 0.7 * vMapUv.y);`);
  };
  material.customProgramCacheKey = () => 'needle-cards';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'NeedleCards';
  scene.add(mesh);

  return {
    mesh,
    /** 积雪程度 0~1（下雪特效调用） */
    setSnow(v01) { snowU.value = v01; },
    /** 小灯照在针叶上的暖光 0~1（灯光特效调用） */
    setGlow(v01) { glowU.value = v01; },
    dispose() {
      scene.remove(mesh);
      geometry.dispose(); material.dispose(); map.dispose(); noise.dispose();
    }
  };
}
