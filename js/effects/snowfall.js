// F2 下雪：最多 3000 个 THREE.Points 粒子（1 次绘制），柔和的圆形贴图，大小/速度随机，左右轻轻飘。
// 下雪时：地上一块积雪慢慢变厚、变白；树枝朝上的面也慢慢落上一层薄雪。
// 停止下雪：不再生成新雪花，空中的雪花自然落完；积雪保留。按 R 清空。

import * as THREE from 'three';
import { CONFIG } from '../config.js';

const SPAWN_TOP = 4.8, AREA_R = 4.2, GROUND_R = 2.6, MAX_THICK = 0.09;

function softDiscTexture(size = 64, stops = [[0, 1], [0.45, 0.85], [1, 0]]) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, a] of stops) grad.addColorStop(o, `rgba(255,255,255,${a})`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** 地面积雪的透明度贴图：alphaMap 读的是绿色通道，所以画成「中间白、边缘黑」的灰度图，边缘柔和渐隐 */
function radialAlphaMap(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.45, '#fff');
  grad.addColorStop(0.8, '#555');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export function createSnowfall({ scene, camera, renderer, bus, store, branches, cfg = CONFIG.effects }) {
  const N = cfg.maxSnowParticles;

  // ---------- 粒子 ----------
  const positions = new Float32Array(N * 3);
  const sizes = new Float32Array(N);
  const alphas = new Float32Array(N);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage));
  const flakeTex = softDiscTexture();
  const material = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: flakeTex }, uScale: { value: 500 } },
    vertexShader: /* glsl */`
      attribute float aSize; attribute float aAlpha; varying float vAlpha; uniform float uScale;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / max(0.1, -mv.z);
        gl_Position = projectionMatrix * mv;
        vAlpha = aAlpha;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap; varying float vAlpha;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(1.12), a);   // 略高于 1，Bloom 会给雪花一点柔光
      }`,
    transparent: true, depthWrite: false
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'Snowfall';
  points.frustumCulled = false;
  scene.add(points);

  // 每个粒子的运动参数（纯数组，不在动画循环里创建对象）
  const alive = new Uint8Array(N), bx = new Float32Array(N), bz = new Float32Array(N), y = new Float32Array(N);
  const vy = new Float32Array(N), amp = new Float32Array(N), freq = new Float32Array(N), ph = new Float32Array(N), age = new Float32Array(N);
  let active = 0, spawnDebt = 0, time = 0;

  function spawn(i) {
    const r = AREA_R * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
    bx[i] = r * Math.cos(a); bz[i] = r * Math.sin(a);
    y[i] = SPAWN_TOP + Math.random() * 0.6;
    vy[i] = 0.28 + Math.random() * 0.45;
    amp[i] = 0.04 + Math.random() * 0.2;
    freq[i] = 0.4 + Math.random() * 0.9;
    ph[i] = Math.random() * Math.PI * 2;
    sizes[i] = 0.018 + Math.random() * Math.random() * 0.05;
    age[i] = 0;
    alive[i] = 1;
    active++;
  }

  // ---------- 地面积雪：1 个网格，按积雪程度变厚、变不透明 ----------
  const groundGeo = new THREE.RingGeometry(0.001, GROUND_R, 96, 24);
  groundGeo.rotateX(-Math.PI / 2);
  const gp = groundGeo.attributes.position;
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i), r = Math.hypot(x, z) / GROUND_R;
    const drift = 0.65 + 0.2 * Math.sin(x * 3.1 + z * 1.7) + 0.15 * Math.sin(x * 7.3 - z * 5.9);
    gp.setY(i, drift * (1 - Math.pow(r, 3)));     // 中间厚、边缘薄，带一点起伏
  }
  groundGeo.computeVertexNormals();
  const edgeTex = radialAlphaMap(256);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0xc9d2de, roughness: 0.9, transparent: true, opacity: 0, alphaMap: edgeTex, depthWrite: false });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.name = 'SnowGround';
  ground.position.y = 0.002;
  ground.scale.y = 0.0001;
  ground.visible = false;
  scene.add(ground);

  // ---------- 树枝落雪：在树枝材质上加一个「朝上的面变白」的混合，uSnow=0 时和原来完全一样 ----------
  const dust = { value: 0 };
  let branchMat = null, origCompile = null;
  if (branches?.material) {
    branchMat = branches.material;
    origCompile = branchMat.onBeforeCompile;
    branchMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSnow = dust;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vUp;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUp = normalize(mat3(modelMatrix) * objectNormal).y;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vUp;\nuniform float uSnow;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.86, 0.92), uSnow * smoothstep(0.55, 0.95, vUp));');
    };
    branchMat.customProgramCacheKey = () => 'needles-snow';
    branchMat.needsUpdate = true;
  }

  let accumulation = 0, lastReported = -1;
  // 开始下雪时先在高空撒一批雪花，不用等好几秒才看到第一片（开/关状态本身由 store 维护）
  const unsub = bus.on('snow:toggle', () => {
    if (!store.get('snowing')) return;
    let n = 0;
    for (let i = 0; i < N && n < N * 0.15; i++) {
      if (alive[i]) continue;
      spawn(i);
      y[i] = 2.2 + Math.random() * (SPAWN_TOP - 2.2);
      age[i] = Math.random() * 0.3;
      n++;
    }
  });

  function update(dt) {
    dt = Math.min(dt, 0.1); // 切回标签页时 dt 可能很大，限制一下
    time += dt;
    const snowing = store.get('snowing');

    // 生成新雪花：稳定状态下大约保持满 N 个
    if (snowing) {
      spawnDebt += dt * N / 10;
      for (let i = 0; i < N && spawnDebt >= 1; i++) if (!alive[i]) { spawn(i); spawnDebt--; }
      spawnDebt = Math.min(spawnDebt, 50);
      accumulation = Math.min(1, accumulation + dt / cfg.snowAccumulateSeconds);
    }

    const groundY = 0.002 + accumulation * MAX_THICK * 0.6;
    for (let i = 0; i < N; i++) {
      const k = i * 3;
      if (!alive[i]) { alphas[i] = 0; continue; }
      age[i] += dt;
      y[i] -= vy[i] * dt;
      if (y[i] <= groundY) { alive[i] = 0; active--; alphas[i] = 0; continue; }
      positions[k] = bx[i] + amp[i] * Math.sin(time * freq[i] + ph[i]) + 0.05 * Math.sin(time * 0.3);
      positions[k + 1] = y[i];
      positions[k + 2] = bz[i] + amp[i] * Math.cos(time * freq[i] * 0.8 + ph[i]);
      alphas[i] = 0.85 * Math.min(1, age[i] * 2) * Math.min(1, (y[i] - groundY) * 8);
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.aAlpha.needsUpdate = true;
    material.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));

    // 积雪外观
    ground.visible = accumulation > 0;
    ground.scale.y = Math.max(0.0001, accumulation * MAX_THICK);
    groundMat.opacity = Math.min(1, accumulation * 1.6) * 0.92;   // 一开始只是薄薄一层，慢慢变白
    dust.value = accumulation * 0.4;
    if (Math.abs(accumulation - lastReported) > 0.002 || (accumulation === 0 && lastReported !== 0)) {
      lastReported = accumulation;
      store.update({ snowAccumulation: accumulation });
    }
  }

  function reset() {
    alive.fill(0); alphas.fill(0);
    active = 0; spawnDebt = 0; accumulation = 0; lastReported = -1;
    update(0);
  }

  function dispose() {
    unsub();
    scene.remove(points, ground);
    geometry.dispose(); material.dispose(); flakeTex.dispose();
    groundGeo.dispose(); groundMat.dispose(); edgeTex.dispose();
    if (branchMat) { branchMat.onBeforeCompile = origCompile ?? (() => {}); branchMat.customProgramCacheKey = THREE.Material.prototype.customProgramCacheKey; branchMat.needsUpdate = true; }
  }

  reset();
  return { update, reset, dispose, stats: () => ({ particles: active, maxParticles: N, accumulation }) };
}
