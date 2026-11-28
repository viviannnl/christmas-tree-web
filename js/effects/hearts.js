// F5 爱心：1 个 InstancedMesh（最多 40 颗）。每次比心，在树周围（偏向镜头这一侧）飞出一小群立体爱心，
// 粉色/红色/玫瑰色，发光带辉光；往上飘、左右轻摆、慢慢转，2~3 秒后淡出。满了就回收最老的。

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { createGlowMaterial } from './glowMaterial.js';

const COLORS = [0xff3d6e, 0xff1f3d, 0xff7aa8, 0xff5c8a].map((h) => new THREE.Color(h));
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOutBack = (u) => { const c = 2.4; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };

function heartGeometry() {
  const s = new THREE.Shape();
  s.moveTo(5, 5);
  s.bezierCurveTo(5, 5, 4, 0, 0, 0);
  s.bezierCurveTo(-6, 0, -6, 7, -6, 7);
  s.bezierCurveTo(-6, 11, -3, 15.4, 5, 19);
  s.bezierCurveTo(12, 15.4, 16, 11, 16, 7);
  s.bezierCurveTo(16, 7, 16, 0, 10, 0);
  s.bezierCurveTo(7, 0, 5, 5, 5, 5);
  const g = new THREE.ExtrudeGeometry(s, { depth: 4, bevelEnabled: true, bevelSegments: 3, bevelSize: 1.5, bevelThickness: 1.5, curveSegments: 10 });
  g.center();
  g.rotateZ(Math.PI);           // 原始形状是倒着的，翻过来
  g.scale(0.0062, 0.0062, 0.0062); // 大约 13cm 高
  return g;
}

export function createHearts({ scene, camera, bus, store, profile, cfg = CONFIG.effects }) {
  const N = cfg.maxHearts;
  const geometry = heartGeometry();
  const alphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aAlpha', alphaAttr);
  const material = createGlowMaterial({ baseColor: 0x330814, intensity: 2.6, roughness: 0.35, alpha: true });
  const mesh = new THREE.InstancedMesh(geometry, material, N);
  mesh.name = 'Hearts';
  mesh.frustumCulled = false;
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);

  // 每颗爱心的状态（预先分配，不在动画里创建对象）
  const alive = new Uint8Array(N), born = new Float64Array(N), delay = new Float32Array(N), life = new Float32Array(N);
  const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N), vy = new Float32Array(N);
  const sway = new Float32Array(N), ph = new Float32Array(N), spin = new Float32Array(N), size = new Float32Array(N), ci = new Uint8Array(N);
  let time = 0, active = 0, lastReported = -1;
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3(), eul = new THREE.Euler(), mtx = new THREE.Matrix4();

  function slot() {
    let oldest = 0;
    for (let i = 0; i < N; i++) {
      if (!alive[i]) return i;
      if (born[i] < born[oldest]) oldest = i;
    }
    active--; // 回收最老的一颗
    return oldest;
  }

  function burst() {
    const camAngle = Math.atan2(camera.position.x, camera.position.z);
    for (let k = 0; k < cfg.heartsPerBurst; k++) {
      const i = slot();
      const y0 = 0.5 + Math.random() * 1.9;
      const a = camAngle + (Math.random() - 0.5) * 2.4;
      const r = profile.radiusAt(y0) + 0.25 + Math.random() * 0.45;
      px[i] = r * Math.sin(a); pz[i] = r * Math.cos(a); py[i] = y0;
      vy[i] = 0.3 + Math.random() * 0.3;
      sway[i] = 0.04 + Math.random() * 0.08; ph[i] = Math.random() * Math.PI * 2;
      spin[i] = (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.8);
      size[i] = 0.7 + Math.random() * 0.6;
      ci[i] = Math.floor(Math.random() * COLORS.length);
      born[i] = time; delay[i] = k * 0.03;
      const [lo, hi] = cfg.heartLifeMs;
      life[i] = (lo + Math.random() * (hi - lo)) / 1000 - delay[i];
      alive[i] = 1; active++;
    }
  }
  const unsub = bus.on('heart', burst);

  function update(dt) {
    time += dt;
    const camYaw = Math.atan2(camera.position.x, camera.position.z); // 爱心大体朝向镜头，只轻轻摆动（侧面看像一根棒子）
    const col = mesh.instanceColor.array, al = alphaAttr.array;
    for (let i = 0; i < N; i++) {
      if (!alive[i]) { mesh.setMatrixAt(i, mtx.makeScale(0, 0, 0)); al[i] = 0; continue; }
      const t = time - born[i] - delay[i];
      if (t > life[i]) { alive[i] = 0; active--; mesh.setMatrixAt(i, mtx.makeScale(0, 0, 0)); al[i] = 0; continue; }
      const u = Math.max(0, t);
      const grow = t < 0 ? 0 : Math.max(0, easeOutBack(clamp01(u / 0.3)));
      const fade = clamp01((life[i] - u) / 0.7);
      pos.set(px[i] + sway[i] * Math.sin(u * 2.2 + ph[i]), py[i] + vy[i] * u, pz[i] + sway[i] * Math.cos(u * 1.7 + ph[i]));
      eul.set(0.15 * Math.sin(u * 1.5 + ph[i]), camYaw + 0.55 * Math.sin(spin[i] * u + ph[i]), 0.2 * Math.sin(u * 2 + ph[i]));
      const s = size[i] * grow * (0.85 + 0.15 * fade);
      mesh.setMatrixAt(i, mtx.compose(pos, quat.setFromEuler(eul), scl.set(s, s, s)));
      const c = COLORS[ci[i]];
      const glow = 0.8 + 0.2 * Math.sin(u * 6 + ph[i]);
      col[i * 3] = c.r * glow; col[i * 3 + 1] = c.g * glow; col[i * 3 + 2] = c.b * glow;
      al[i] = fade * (t < 0 ? 0 : 1);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    if (active !== lastReported) { lastReported = active; store.update({ heartCount: active }); }
  }

  function reset() { alive.fill(0); active = 0; lastReported = -1; update(0); }

  function dispose() {
    unsub();
    scene.remove(mesh);
    geometry.dispose(); material.dispose(); mesh.dispose();
  }

  reset();
  return { update, reset, dispose, stats: () => ({ active, max: N }) };
}
