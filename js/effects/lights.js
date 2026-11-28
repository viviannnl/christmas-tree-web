// F1 圣诞灯：接管模型里原来的 450 颗小灯泡，改成 1 个 InstancedMesh（1 次绘制）。
// 初始是关着的（暗色玻璃灯泡）；开灯时从下往上依次亮起（约 0.8 秒），亮起时带一点「弹一下」的过冲；
// 关灯时从上往下快速熄灭。树里的暖色点光源跟着亮度一起变化，开灯后的样子和原来完全一样。

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { createGlowMaterial } from './glowMaterial.js';

const WARM = new THREE.Color(0xffb861); // 和原来灯泡的发光颜色一样
const OFF_GLOW = 0.3;                   // 关灯时树内暖光保留的比例

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOutBack = (u) => { const c = 1.9; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };

export function createLights({ scene, bus, store, bulbsMesh, bulbCenters, treeGlow, cfg = CONFIG.effects }) {
  if (bulbsMesh) bulbsMesh.visible = false; // 原来的合并网格不再显示（仍随模型一起释放）

  const n = bulbCenters.length;
  const geometry = new THREE.IcosahedronGeometry(0.019, 1);
  // 关灯时是很暗的玻璃灯泡，几乎融进树里（太亮会像树上的斑点）
  const material = createGlowMaterial({ baseColor: 0x0e0b08, intensity: 4, roughness: 0.2, metalness: 0.3 });
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, n));
  mesh.name = 'ChristmasLights';
  mesh.frustumCulled = false;
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 3), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  const m = new THREE.Matrix4();
  let minY = Infinity, maxY = -Infinity;
  for (const c of bulbCenters) { minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y); }
  const height = new Float32Array(n), phase = new Float32Array(n), jitter = new Float32Array(n);
  bulbCenters.forEach((c, i) => {
    mesh.setMatrixAt(i, m.makeTranslation(c.x, c.y, c.z));
    height[i] = (c.y - minY) / Math.max(1e-3, maxY - minY);
    phase[i] = Math.random() * Math.PI * 2;
    jitter[i] = Math.random();
  });
  mesh.count = n;
  scene.add(mesh);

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
      col[i * 3] = WARM.r * v; col[i * 3 + 1] = WARM.g * v; col[i * 3 + 2] = WARM.b * v;
    }
    mesh.instanceColor.needsUpdate = true;
    const avg = n ? sum / n : 0;
    for (const g of treeGlow) g.light.intensity = g.base * (OFF_GLOW + (1 - OFF_GLOW) * avg);
  }

  function reset() {
    transition = null;
    level.fill(0); from.fill(0);
    update(0);
  }

  function dispose() {
    unsub();
    scene.remove(mesh);
    geometry.dispose();
    material.dispose();
    mesh.dispose();
  }

  reset();
  return { update, reset, dispose, stats: () => ({ bulbs: n, litFraction: n ? level.reduce((a, b) => a + Math.min(1, b), 0) / n : 0 }) };
}
