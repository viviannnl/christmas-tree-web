// F5 爱心：1 个 InstancedMesh（最多 40 颗）。每次比心，在树周围（偏向镜头这一侧）飞出一小群立体爱心，
// 粉色/红色/玫瑰色，发光带辉光；往上飘、左右轻摆、慢慢转，2~3 秒后淡出。满了就回收最老的。

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { createGlowMaterial } from './glowMaterial.js';

const COLORS = [0xff6f9a, 0xff8fb3, 0xff5c8a, 0xffa3c4].map((h) => new THREE.Color(h)); // 柔和的粉色（参考效果图）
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

export function createHearts({ scene, camera, renderer, bus, store, profile, env = null, cfg = CONFIG.effects }) {
  // 粉色光轨：两条绕着树螺旋上升的粉色光点（比心时亮起，约 4 秒后慢慢淡掉）+ 地上的光圈变粉（env.setAccent）
  const TRAIL = 900;
  const tp = new Float32Array(TRAIL * 3), tf = new Float32Array(TRAIL), ts = new Float32Array(TRAIL), tph = new Float32Array(TRAIL);
  const top = Math.min(2.7, profile.maxY), bot = Math.max(0.3, profile.minY);
  for (let i = 0; i < TRAIL; i++) {
    const strand = i % 2, f = Math.random();
    const y = bot + (top - bot) * f;
    const a = f * Math.PI * 2 * 3.2 + strand * Math.PI;
    const r = profile.radiusAt(y) + 0.22 + 0.12 * Math.random() + 0.05 * Math.sin(f * 40);
    tp.set([r * Math.cos(a), y + (Math.random() - 0.5) * 0.06, r * Math.sin(a)], i * 3);
    tf[i] = f; ts[i] = i % 7 === 0 ? 0.05 : 0.018 + Math.random() * 0.02; tph[i] = Math.random() * 50;
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(tp, 3));
  trailGeo.setAttribute('aFrac', new THREE.BufferAttribute(tf, 1));
  trailGeo.setAttribute('aSize', new THREE.BufferAttribute(ts, 1));
  trailGeo.setAttribute('aPhase', new THREE.BufferAttribute(tph, 1));
  const trailMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uLevel: { value: 0 }, uScale: { value: 500 } },
    vertexShader: /* glsl */`
      attribute float aFrac, aSize, aPhase; uniform float uTime, uLevel, uScale; varying float vA;
      void main() {
        float ang = uTime * 0.6;                         // 整条光轨绕着树慢慢转
        vec3 p = vec3(position.x * cos(ang) - position.z * sin(ang), position.y, position.x * sin(ang) + position.z * cos(ang));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float s = sin(uTime * 3.0 + aPhase);
        vA = uLevel * smoothstep(aFrac - 0.15, aFrac, uLevel * 1.2) * (0.5 + 0.8 * pow(max(0.0, s), 4.0));
        gl_PointSize = aSize * uScale / max(0.1, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0 || vA < 0.01) discard;
        gl_FragColor = vec4(vec3(1.0, 0.3, 0.55) * (smoothstep(0.5, 0.0, d) * 1.4 + exp(-d * d * 4.0) * 0.4) * vA, 1.0);
      }`
  });
  const trail = new THREE.Points(trailGeo, trailMat);
  trail.name = 'HeartTrails';
  trail.frustumCulled = false;
  scene.add(trail);
  let love = 0, loveTarget = 0, loveHold = 0;

  const N = cfg.maxHearts;
  const geometry = heartGeometry();
  const alphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aAlpha', alphaAttr);
  const material = createGlowMaterial({ baseColor: 0x3a0c1c, intensity: 1.8, roughness: 0.35, alpha: true });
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
      size[i] = 0.9 + Math.random() * 1.1;   // 大大小小（参考效果图）
      ci[i] = Math.floor(Math.random() * COLORS.length);
      born[i] = time; delay[i] = k * 0.03;
      const [lo, hi] = cfg.heartLifeMs;
      life[i] = (lo + Math.random() * (hi - lo)) / 1000 - delay[i];
      alive[i] = 1; active++;
    }
  }
  const unsub = bus.on('heart', () => { burst(); loveHold = 4; });

  function update(dt) {
    time += dt;
    loveHold = Math.max(0, loveHold - dt);
    loveTarget = loveHold > 0 ? 1 : 0;
    love += (loveTarget - love) * Math.min(1, dt * (loveTarget ? 2.5 : 0.8));
    trailMat.uniforms.uTime.value = time;
    trailMat.uniforms.uLevel.value = love;
    trailMat.uniforms.uScale.value = (renderer?.domElement.height ?? innerHeight) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    trail.visible = love > 0.01;
    env?.setAccent(love);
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

  function reset() { alive.fill(0); active = 0; lastReported = -1; love = 0; loveHold = 0; update(0); }

  function dispose() {
    unsub();
    scene.remove(mesh, trail);
    trailGeo.dispose(); trailMat.dispose();
    env?.setAccent(0);
    geometry.dispose(); material.dispose(); mesh.dispose();
  }

  reset();
  return { update, reset, dispose, stats: () => ({ active, max: N }) };
}
