// F2 下雪（参考：夜里的雪景照片——近处大片模糊的雪花、树枝上一团团积雪、地上一道雪堆、背景是深蓝色的夜）。
//
//  1. 雪花（THREE.Points）：带「景深」——离对焦距离（树）越远越大、越模糊、越透明，树附近的雪花小而清晰
//  2. 前景散景：挂在相机上的一小群特别大、特别虚的雪花（像镜头前飘过的雪），绕着树转也一直在前面
//  3. 夜景氛围：下雪时背景慢慢变成深蓝，远处浮现模糊的蓝色光斑；停雪后慢慢恢复
//  4. 树枝积雪：每根树枝上面一团雪（1 个 InstancedMesh），随下雪时间一团团慢慢长出来；树枝朝上的面也落一层薄雪
//  5. 地面雪堆：1 个网格，越下越厚
// 雪花总数（1 + 2）不超过 3000。停雪后积雪保留，按 R 清空。

import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';

const SPAWN_TOP = 4.8, AREA_R = 4.2, GROUND_R = 3.6, MAX_THICK = 0.18;
const FOREGROUND = 70, BACKDROP = 70;
const BASE_SNOW = 0.45;   // 不下雪时树上也有的一层薄雪（背景是雪夜森林）

/** 地面雪堆的透明度贴图：alphaMap 读绿色通道，画成「中间白、边缘黑」的灰度图 */
function radialAlphaMap(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.35, '#fff');
  grad.addColorStop(0.7, '#777');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// 雪花着色器：景深。uFocus = 相机到树的距离；离它越远，点越大、边缘越虚、越透明
const FLAKE_VERT = /* glsl */`
  attribute float aSize; attribute float aAlpha;
  uniform float uScale, uFocus, uBlur;
  varying float vAlpha; varying float vSoft;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float d = max(0.1, -mv.z);
    float coc = clamp(abs(d - uFocus) / uFocus * uBlur, 0.0, 1.0);   // 弥散程度 0~1
    gl_PointSize = aSize * uScale / d * (1.0 + coc * 2.5);
    gl_Position = projectionMatrix * mv;
    vSoft = coc;
    vAlpha = aAlpha * (1.0 - 0.55 * coc);
  }`;
const FLAKE_FRAG = /* glsl */`
  uniform vec3 uColor;
  varying float vAlpha; varying float vSoft;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float edge = mix(0.55, 0.0, vSoft);                 // 清晰的雪花边缘硬一点，虚的雪花整片都很柔
    float a = (1.0 - smoothstep(edge, 1.0, d)) * vAlpha;
    a *= mix(1.0, 0.75 + 0.25 * smoothstep(0.5, 0.95, d), vSoft); // 散景：边缘略亮一圈
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }`;

export function createSnowfall({ scene, camera, renderer, bus, store, branches, tufts = [], env = null, needles = null, cfg = CONFIG.effects }) {
  const N = cfg.maxSnowParticles - FOREGROUND; // 世界里的雪花 + 前景散景 ≤ 3000
  const flakeColor = new THREE.Color(0.93, 0.96, 1.0).multiplyScalar(1.1);
  const scaleU = { value: 500 }, focusU = { value: 6 };
  const focusTarget = new THREE.Vector3(0, 1.5, 0);

  // ---------- 1. 雪花 ----------
  const positions = new Float32Array(N * 3), sizes = new Float32Array(N), alphas = new Float32Array(N);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    uniforms: { uScale: scaleU, uFocus: focusU, uBlur: { value: 0.7 }, uColor: { value: flakeColor } },  // 景深弱一点：大多数雪花小而清晰（参考效果图）
    vertexShader: FLAKE_VERT, fragmentShader: FLAKE_FRAG, transparent: true, depthWrite: false
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'Snowfall';
  points.frustumCulled = false;
  scene.add(points);

  const alive = new Uint8Array(N), bx = new Float32Array(N), bz = new Float32Array(N), y = new Float32Array(N);
  const vy = new Float32Array(N), amp = new Float32Array(N), freq = new Float32Array(N), ph = new Float32Array(N), age = new Float32Array(N);
  let active = 0, spawnDebt = 0, time = 0;

  function spawn(i) {
    const r = AREA_R * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
    bx[i] = r * Math.cos(a); bz[i] = r * Math.sin(a);
    y[i] = SPAWN_TOP + Math.random() * 0.6;
    vy[i] = 0.25 + Math.random() * 0.4;
    amp[i] = 0.04 + Math.random() * 0.2;
    freq[i] = 0.4 + Math.random() * 0.9;
    ph[i] = Math.random() * Math.PI * 2;
    sizes[i] = 0.018 + Math.random() * Math.random() * 0.045;
    age[i] = 0;
    alive[i] = 1;
    active++;
  }

  // ---------- 2. 前景散景（挂在相机上，坐标是相机空间） ----------
  const fgPos = new Float32Array(FOREGROUND * 3), fgSize = new Float32Array(FOREGROUND), fgAlpha = new Float32Array(FOREGROUND);
  const fgGeo = new THREE.BufferGeometry();
  fgGeo.setAttribute('position', new THREE.BufferAttribute(fgPos, 3).setUsage(THREE.DynamicDrawUsage));
  fgGeo.setAttribute('aSize', new THREE.BufferAttribute(fgSize, 1));
  fgGeo.setAttribute('aAlpha', new THREE.BufferAttribute(fgAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  const fgMat = new THREE.ShaderMaterial({
    uniforms: { uScale: scaleU, uFocus: focusU, uBlur: { value: 1.25 }, uColor: { value: flakeColor } },
    vertexShader: FLAKE_VERT, fragmentShader: FLAKE_FRAG, transparent: true, depthWrite: false, depthTest: false
  });
  const foreground = new THREE.Points(fgGeo, fgMat);
  foreground.name = 'SnowForeground';
  foreground.frustumCulled = false;
  foreground.renderOrder = 10;
  camera.add(foreground);
  const fgVy = new Float32Array(FOREGROUND), fgPh = new Float32Array(FOREGROUND), fgZ = new Float32Array(FOREGROUND);
  const halfH = (z) => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * -z;
  const fgPlace = (i, anywhere) => {
    const z = -(0.7 + Math.random() * 1.6);
    const h = halfH(z);
    fgZ[i] = z;
    fgPos[i * 3] = (Math.random() * 2 - 1) * h * camera.aspect * 1.1;
    fgPos[i * 3 + 1] = anywhere ? (Math.random() * 2 - 1) * h : h * (1.05 + Math.random() * 0.3);
    fgPos[i * 3 + 2] = z;
    fgVy[i] = (0.08 + Math.random() * 0.12) * -z;
    fgPh[i] = Math.random() * 6.28;
    fgSize[i] = 0.008 + Math.random() * 0.014;
  };
  for (let i = 0; i < FOREGROUND; i++) fgPlace(i, true);

  // ---------- 3. 夜景氛围：远处模糊的蓝色光斑 ----------
  const bdPos = new Float32Array(BACKDROP * 3), bdSize = new Float32Array(BACKDROP), bdAlpha = new Float32Array(BACKDROP), bdBase = new Float32Array(BACKDROP);
  for (let i = 0; i < BACKDROP; i++) {
    const z = -(16 + Math.random() * 14);
    const h = halfH(z);
    bdPos.set([(Math.random() * 2 - 1) * h * 2.0, (Math.random() * 1.6 - 0.5) * h, z], i * 3);
    bdSize[i] = 1.2 + Math.random() * 2.2;
    bdBase[i] = 0.12 + Math.random() * 0.22;
  }
  const bdGeo = new THREE.BufferGeometry();
  bdGeo.setAttribute('position', new THREE.BufferAttribute(bdPos, 3));
  bdGeo.setAttribute('aSize', new THREE.BufferAttribute(bdSize, 1));
  bdGeo.setAttribute('aAlpha', new THREE.BufferAttribute(bdAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  const bdMat = new THREE.ShaderMaterial({
    uniforms: { uScale: scaleU, uFocus: focusU, uBlur: { value: 0.6 }, uColor: { value: new THREE.Color(0.16, 0.3, 0.55) } },
    vertexShader: FLAKE_VERT, fragmentShader: FLAKE_FRAG, transparent: true, depthWrite: false
  });
  const backdrop = new THREE.Points(bdGeo, bdMat);
  backdrop.name = 'SnowNightBackdrop';
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  camera.add(backdrop);

  // ---------- 4. 树枝积雪团 ----------
  const pick = tufts.filter(() => Math.random() < 0.7);              // 不是每根树枝都有雪
  const nClumps = Math.max(1, pick.length);
  // 雪团：圆滑的小团（细分多一点 + 顶点合并，法线平滑），表面有几个小鼓包，底部平
  const clumpGeo = mergeVertices(new THREE.IcosahedronGeometry(1, 2).deleteAttribute('normal').deleteAttribute('uv'));
  const cp = clumpGeo.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i);
    const k = 0.85 + 0.1 * Math.sin(x * 4.1 + z * 2.7) * Math.cos(y * 3.3) + 0.05 * Math.sin(x * 9.7 - z * 8.3);
    cp.setXYZ(i, x * k, Math.max(y * k, -0.3), z * k);
  }
  clumpGeo.computeVertexNormals();
  const clumpMat = new THREE.MeshStandardMaterial({ color: 0xf2f6fc, roughness: 0.92, emissive: 0x6b7c99, emissiveIntensity: 0.12 });
  const clumps = new THREE.InstancedMesh(clumpGeo, clumpMat, nClumps);
  clumps.name = 'SnowClumps';
  clumps.frustumCulled = false;
  const clumpBase = [], clumpTh = new Float32Array(nClumps);
  const up = new THREE.Vector3(0, 1, 0), mtx = new THREE.Matrix4(), scl = new THREE.Vector3();
  pick.forEach((tf, i) => {
    const along = 0.3 + Math.random() * 0.4;
    const pos = tf.base.clone().addScaledVector(tf.axis, tf.length * along);
    const thick = tf.thickness * (1 - along * 0.8);
    pos.y += thick * 0.9;
    const dirH = new THREE.Vector3(tf.axis.x, 0, tf.axis.z).normalize();
    const side = new THREE.Vector3().crossVectors(dirH, up).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(dirH, up, side));
    q.multiply(new THREE.Quaternion().setFromAxisAngle(up, (Math.random() - 0.5) * 0.6));
    // 比原来小一半：一小团一小团落在针叶上，而不是一大片白色的板
    clumpBase.push({ pos, q, s: new THREE.Vector3(tf.length * (0.14 + Math.random() * 0.1), thick * (0.45 + Math.random() * 0.25), thick * (0.8 + Math.random() * 0.4)) });
    clumpTh[i] = Math.min(0.95, Math.random() * 0.75 + (1 - Math.min(1, pos.y / 2.9)) * 0.25); // 上面的树枝先积雪
  });
  clumps.count = pick.length;
  scene.add(clumps);
  let clumpLevel = -1;
  function layoutClumps(level) {
    for (let i = 0; i < pick.length; i++) {
      const g = THREE.MathUtils.smoothstep(level, clumpTh[i], clumpTh[i] + 0.12);
      const b = clumpBase[i];
      clumps.setMatrixAt(i, mtx.compose(b.pos, b.q, scl.copy(b.s).multiplyScalar(g)));
    }
    clumps.instanceMatrix.needsUpdate = true;
  }

  // ---------- 5. 地面雪堆 ----------
  const groundGeo = new THREE.RingGeometry(0.001, GROUND_R, 128, 32);
  groundGeo.rotateX(-Math.PI / 2);
  const gp = groundGeo.attributes.position;
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i), r = Math.hypot(x, z) / GROUND_R;
    const lumps = 0.6 + 0.2 * Math.sin(x * 3.1 + z * 1.7) + 0.12 * Math.sin(x * 7.3 - z * 5.9) + 0.08 * Math.sin(x * 13.1 + z * 11.7);
    gp.setY(i, lumps * (1 - Math.pow(r, 2.5)));     // 中间厚、边缘薄，表面一团团起伏
  }
  groundGeo.computeVertexNormals();
  const edgeTex = radialAlphaMap(256);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0xeef3fa, roughness: 0.9, emissive: 0x5d6e8c, emissiveIntensity: 0.1,
    transparent: true, opacity: 0, alphaMap: edgeTex, depthWrite: false });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.name = 'SnowGround';
  ground.position.y = 0.002;
  ground.scale.y = 0.0001;
  ground.visible = false;
  scene.add(ground);

  // ---------- 树枝朝上的面落一层薄雪（uSnow=0 时和原来完全一样） ----------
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

  let accumulation = 0, lastReported = -1, mood = 0, fgActive = 0;

  // 开始下雪时先在高空撒一批雪花，不用等好几秒才看到第一片（开/关状态本身由 store 维护）
  const unsub = bus.on('snow:toggle', () => {
    if (!store.get('snowing')) return;
    let n = 0;
    for (let i = 0; i < N && n < N * 0.2; i++) {
      if (alive[i]) continue;
      spawn(i);
      y[i] = 1.6 + Math.random() * (SPAWN_TOP - 1.6);
      age[i] = Math.random() * 0.3;
      n++;
    }
  });

  function update(dt) {
    dt = Math.min(dt, 0.1);
    time += dt;
    const snowing = store.get('snowing');

    if (snowing) {
      spawnDebt += dt * N / 10;
      for (let i = 0; i < N && spawnDebt >= 1; i++) if (!alive[i]) { spawn(i); spawnDebt--; }
      spawnDebt = Math.min(spawnDebt, 50);
      accumulation = Math.min(1, accumulation + dt / cfg.snowAccumulateSeconds);
    }
    mood += ((snowing ? 1 : 0) - mood) * Math.min(1, dt / 2.5);

    // 雪花
    const groundY = 0.002 + accumulation * MAX_THICK * 0.5;
    for (let i = 0; i < N; i++) {
      const k = i * 3;
      if (!alive[i]) { alphas[i] = 0; continue; }
      age[i] += dt;
      y[i] -= vy[i] * dt;
      if (y[i] <= groundY) { alive[i] = 0; active--; alphas[i] = 0; continue; }
      positions[k] = bx[i] + amp[i] * Math.sin(time * freq[i] + ph[i]) + 0.05 * Math.sin(time * 0.3);
      positions[k + 1] = y[i];
      positions[k + 2] = bz[i] + amp[i] * Math.cos(time * freq[i] * 0.8 + ph[i]);
      alphas[i] = 0.9 * Math.min(1, age[i] * 2) * Math.min(1, (y[i] - groundY) * 8);
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.aAlpha.needsUpdate = true;

    // 前景散景：在相机空间里往下飘，飘出画面后（下雪时）从上面重新出现
    fgActive = 0;
    for (let i = 0; i < FOREGROUND; i++) {
      const k = i * 3;
      fgPos[k + 1] -= fgVy[i] * dt;
      fgPos[k] += Math.sin(time * 0.7 + fgPh[i]) * 0.02 * dt * -fgZ[i];
      if (fgPos[k + 1] < -halfH(fgZ[i]) * 1.1) {
        if (snowing) fgPlace(i, false);
        else { fgAlpha[i] = 0; continue; }
      }
      fgAlpha[i] = 0.38 * mood;
      if (fgAlpha[i] > 0.01) fgActive++;
    }
    fgGeo.attributes.position.needsUpdate = true;
    fgGeo.attributes.aAlpha.needsUpdate = true;

    // 夜景氛围
    for (let i = 0; i < BACKDROP; i++) bdAlpha[i] = bdBase[i] * mood * (0.8 + 0.2 * Math.sin(time * 0.3 + i));
    bdGeo.attributes.aAlpha.needsUpdate = true;
    backdrop.visible = mood > 0.005;
    foreground.visible = fgActive > 0;
    env?.setNight(mood); // 窗外的天空变成更深的蓝色夜晚

    scaleU.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    focusU.value = camera.position.distanceTo(focusTarget);

    // 积雪外观
    ground.visible = accumulation > 0;
    ground.scale.y = Math.max(0.0001, accumulation * MAX_THICK);
    groundMat.opacity = Math.min(1, accumulation * 2.2) * 0.96;
    dust.value = accumulation * 0.25;
    needles?.setSnow(BASE_SNOW + (1 - BASE_SNOW) * accumulation); // 雪一小块一小块落在针叶上（平时也有一层，像雪夜森林里的树）
    clumps.visible = accumulation > 0;
    if (Math.abs(accumulation - clumpLevel) > 0.01 || (accumulation === 0 && clumpLevel !== 0)) {
      clumpLevel = accumulation;
      layoutClumps(accumulation * 1.1);
    }
    if (Math.abs(accumulation - lastReported) > 0.002 || (accumulation === 0 && lastReported !== 0)) {
      lastReported = accumulation;
      store.update({ snowAccumulation: accumulation });
    }
  }

  function reset() {
    alive.fill(0); alphas.fill(0); fgAlpha.fill(0);
    needles?.setSnow(BASE_SNOW);
    active = 0; spawnDebt = 0; accumulation = 0; lastReported = -1; mood = 0; clumpLevel = -1;
    for (let i = 0; i < FOREGROUND; i++) fgPlace(i, true);
    update(0);
  }

  function dispose() {
    unsub();
    scene.remove(points, ground, clumps);
    camera.remove(foreground, backdrop);
    env?.setNight(0);
    for (const o of [geometry, material, fgGeo, fgMat, bdGeo, bdMat, groundGeo, groundMat, edgeTex, clumpGeo, clumpMat]) o.dispose();
    clumps.dispose();
    if (branchMat) { branchMat.onBeforeCompile = origCompile ?? (() => {}); branchMat.customProgramCacheKey = THREE.Material.prototype.customProgramCacheKey; branchMat.needsUpdate = true; }
  }

  reset();
  return {
    update, reset, dispose,
    stats: () => ({ particles: active + fgActive, worldFlakes: active, foregroundFlakes: fgActive, maxParticles: N + FOREGROUND, accumulation, clumps: pick.length, mood })
  };
}
