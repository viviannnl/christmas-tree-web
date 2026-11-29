// F1 圣诞灯：接管模型里原来的 450 颗小灯泡，改成 1 个 InstancedMesh（1 次绘制）。
// 初始是关着的（暗色玻璃灯泡）；开灯时从下往上依次亮起（约 0.8 秒），亮起时带一点「弹一下」的过冲；
// 关灯时从上往下快速熄灭。树里的暖色点光源跟着亮度一起变化，开灯后的样子和原来完全一样。

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { createGlowMaterial } from './glowMaterial.js';

const WARM = new THREE.Color(0xffb861); // 和原来灯泡的发光颜色一样
const OFF_GLOW = 0.3;
// 灯带绕好之后，小灯变成彩色（参考效果图）；比心时整体偏粉
const MULTI = [0xff3b3b, 0x3bd16f, 0x3b8cff, 0xff5fb0, 0xb86bff, 0xffc23b, 0xffb861].map((h) => new THREE.Color(h));
const PINK = new THREE.Color(0xff6fa8);                   // 关灯时树内暖光保留的比例

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOutBack = (u) => { const c = 1.9; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };

export function createLights({ scene, bus, store, bulbsMesh, bulbCenters, treeGlow, needles = null, env = null, cfg = CONFIG.effects }) {
  if (bulbsMesh) bulbsMesh.visible = false; // 原来的合并网格不再显示（仍随模型一起释放）

  const n = bulbCenters.length;
  const geometry = new THREE.IcosahedronGeometry(0.022, 1);
  // 关灯时是浅色的透明玻璃灯泡（太暗会在树和蝴蝶结上变成一个个黑点）
  const material = createGlowMaterial({ baseColor: 0x8a7a64, intensity: 4, roughness: 0.15, metalness: 0.1 });
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, n));
  mesh.name = 'ChristmasLights';
  mesh.frustumCulled = false;
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 3), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  const m = new THREE.Matrix4();
  let minY = Infinity, maxY = -Infinity;
  for (const c of bulbCenters) { minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y); }
  const height = new Float32Array(n), phase = new Float32Array(n), jitter = new Float32Array(n);
  const multi = Array.from({ length: n }, () => MULTI[Math.floor(Math.random() * MULTI.length)]);
  let colorMix = 0;   // 0 = 暖白，1 = 彩色
  const c = new THREE.Color();
  bulbCenters.forEach((c, i) => {
    mesh.setMatrixAt(i, m.makeTranslation(c.x, c.y, c.z));
    height[i] = (c.y - minY) / Math.max(1e-3, maxY - minY);
    phase[i] = Math.random() * Math.PI * 2;
    jitter[i] = Math.random();
  });
  mesh.count = n;
  scene.add(mesh);

  // 金色闪粉：开灯后树的周围飘着一层细小的金色亮点（参考效果图），跟着灯一起亮起来
  const DUST = 1400;
  const dp = new Float32Array(DUST * 3), dph = new Float32Array(DUST), dsz = new Float32Array(DUST);
  const dustH = new Float32Array(DUST);
  for (let i = 0; i < DUST; i++) {
    const c = bulbCenters[Math.floor(Math.random() * Math.max(1, n))] ?? new THREE.Vector3(0, 1.5, 0);
    const out = Math.hypot(c.x, c.z) || 1;
    const push = 0.03 + Math.random() ** 2 * 0.45;
    dp.set([c.x + (c.x / out) * push + (Math.random() - 0.5) * 0.12, c.y + (Math.random() - 0.5) * 0.25, c.z + (c.z / out) * push + (Math.random() - 0.5) * 0.12], i * 3);
    dph[i] = Math.random() * 50;
    dsz[i] = 0.014 + Math.random() * 0.02;
    dustH[i] = (c.y - minY) / Math.max(1e-3, maxY - minY);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dph, 1));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dsz, 1));
  dustGeo.setAttribute('aH', new THREE.BufferAttribute(dustH, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 500 }, uLevel: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.78, 0.42) } },
    vertexShader: /* glsl */`
      attribute float aPhase, aSize, aH; uniform float uTime, uScale, uLevel; varying float vA;
      void main() {
        vec3 p = position;
        p.y += 0.03 * sin(uTime * 0.7 + aPhase);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float s = sin(uTime * (1.5 + fract(aPhase) * 3.0) + aPhase);
        vA = (0.2 + 1.1 * pow(max(0.0, s), 6.0)) * smoothstep(aH, aH + 0.15, uLevel * 1.15);
        gl_PointSize = aSize * uScale / max(0.1, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0 || vA < 0.01) discard;
        gl_FragColor = vec4(uColor * (smoothstep(0.5, 0.0, d) * 1.8 + exp(-d * d * 4.0) * 0.4) * vA, 1.0);
      }`
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.name = 'GoldDust';
  dust.frustumCulled = false;
  scene.add(dust);

  const level = new Float32Array(n);   // 当前亮度 0~1（不含闪烁）
  const from = new Float32Array(n);
  let transition = null;               // { on, start }
  let time = 0;

  function onToggle() {
    from.set(level);
    transition = { on: store.get('lightsOn'), start: time };
  }
  const unsub = bus.on('lights:toggle', onToggle);

  function update(dt) {
    time += dt;
    colorMix += ((store.get('garlandLoops') > 0 ? 1 : 0) - colorMix) * Math.min(1, dt * 1.5);
    const pink = env?.accent ?? 0;
    const on = transition ? transition.on : false;
    let sum = 0;
    const col = mesh.instanceColor.array;
    for (let i = 0; i < n; i++) {
      if (transition) {
        const total = (transition.on ? cfg.lightsOnDurationMs : cfg.lightsOffDurationMs) / 1000;
        const dur = total * 0.3;
        // 开灯：从下往上（底部 delay 小）；关灯：从上往下
        const delay = (transition.on ? height[i] : 1 - height[i]) * (total - dur) * (0.85 + 0.15 * jitter[i]);
        const u = clamp01((time - transition.start - delay) / dur);
        const k = transition.on ? easeOutBack(u) : 1 - (1 - u) * (1 - u);
        level[i] = from[i] + ((transition.on ? 1 : 0) - from[i]) * k;
      }
      sum += Math.min(1, level[i]);
      const twinkle = on ? 1 + 0.12 * Math.sin(time * 2.2 + phase[i]) : 1;
      const v = Math.max(0, level[i] * twinkle);
      c.copy(WARM).lerp(multi[i], colorMix).lerp(PINK, pink * 0.55);
      col[i * 3] = c.r * v; col[i * 3 + 1] = c.g * v; col[i * 3 + 2] = c.b * v;
    }
    mesh.instanceColor.needsUpdate = true;
    const avg = n ? sum / n : 0;
    dustMat.uniforms.uTime.value = time;
    dustMat.uniforms.uLevel.value = avg;
    dustMat.uniforms.uScale.value = innerHeight * Math.min(devicePixelRatio, 2) * 1.37; // 屏幕高度 / (2·tan(视角/2))，和其它光点一样的换算
    dust.visible = avg > 0.01;
    needles?.setGlow(avg * 0.4);
    for (const g of treeGlow) g.light.intensity = g.base * (OFF_GLOW + (1 - OFF_GLOW) * avg);
  }

  function reset() {
    transition = null;
    level.fill(0); from.fill(0);
    colorMix = 0;
    update(0);
  }

  function dispose() {
    unsub();
    scene.remove(mesh, dust);
    dustGeo.dispose(); dustMat.dispose();
    geometry.dispose();
    material.dispose();
    mesh.dispose();
  }

  reset();
  return { update, reset, dispose, stats: () => ({ bulbs: n, litFraction: n ? level.reduce((a, b) => a + Math.min(1, b), 0) / n : 0 }) };
}
