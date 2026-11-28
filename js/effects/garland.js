// F3 灯串：沿着树冠外轮廓、从树顶往下螺旋绕 6 圈的金色细线 + 一串发光小灯泡。
// 几何体只在开始时生成一次（CatmullRomCurve3 + TubeGeometry），之后只改 drawRange 和灯泡缩放，
// 不会反复创建/销毁几何体。每画一圈手势长出一段（约 1 秒动画）；满 6 段后再画圈切换暖白 / 彩虹配色。

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { createGlowMaterial } from './glowMaterial.js';

const SAMPLES_PER_TURN = 72, TUBE_SEG_PER_TURN = 160, RADIAL = 6, BULBS_PER_TURN = 26;
const WARM = new THREE.Color(1.0, 0.78, 0.45);
const RAINBOW = [0xff3344, 0xff9922, 0xffe14d, 0x44dd66, 0x3399ff, 0xc266ff].map((h) => new THREE.Color(h));

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeInOut = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const easeOutBack = (u) => { const c = 2.2; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };

export function createGarland({ scene, bus, store, profile, cfg = CONFIG.effects }) {
  const turns = cfg.maxGarlandLoops;
  const top = Math.min(2.8, profile.maxY - 0.08), bottom = Math.max(0.55, profile.minY + 0.15);
  const margin = 0.05; // 比树冠外轮廓再往外 5cm，保证不钻进树枝

  // ---------- 螺旋路径（从树顶开始） ----------
  const pts = [];
  const total = turns * SAMPLES_PER_TURN;
  for (let i = 0; i <= total; i++) {
    const s = i / total;
    const theta = s * turns * Math.PI * 2 + 0.6;
    const sag = 0.035 * Math.sin(theta * 1.5) ** 2;          // 每圈 3 个自然下垂的弧
    const yy = top - (top - bottom) * s - sag;
    const r = profile.radiusAt(yy) + margin + 0.02 * s;
    pts.push(new THREE.Vector3(r * Math.cos(theta), yy, r * Math.sin(theta)));
  }
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
  curve.arcLengthDivisions = total * 4;

  // 每一段（一圈）结束时在整条曲线上的弧长比例
  const lens = curve.getLengths(total);
  const sectionEnd = [0];
  for (let k = 1; k <= turns; k++) sectionEnd.push(lens[Math.round((k / turns) * total)] / lens[lens.length - 1]);

  const tubeSegs = turns * TUBE_SEG_PER_TURN;
  const tubeGeo = new THREE.TubeGeometry(curve, tubeSegs, 0.009, RADIAL, false);
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x8a6a28, metalness: 0.75, roughness: 0.35, emissive: 0x2a1a05, emissiveIntensity: 0.6 });
  const wire = new THREE.Mesh(tubeGeo, wireMat);
  wire.name = 'GarlandWire';
  wire.frustumCulled = false;
  tubeGeo.setDrawRange(0, 0);
  scene.add(wire);

  // ---------- 灯泡 ----------
  const nb = turns * BULBS_PER_TURN;
  const bulbGeo = new THREE.SphereGeometry(0.02, 12, 8);
  const bulbMat = createGlowMaterial({ baseColor: 0x222222, intensity: 2.2, roughness: 0.3 });
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, nb);
  bulbs.name = 'GarlandBulbs';
  bulbs.frustumCulled = false;
  bulbs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(nb * 3), 3).setUsage(THREE.DynamicDrawUsage);
  bulbs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const bulbPos = [], bulbFrac = new Float32Array(nb);
  for (let i = 0; i < nb; i++) {
    bulbFrac[i] = (i + 0.5) / nb;
    bulbPos.push(curve.getPointAt(bulbFrac[i]).add(new THREE.Vector3(0, -0.018, 0)));
  }
  scene.add(bulbs);

  const color = Array.from({ length: nb }, () => WARM.clone());
  const mtx = new THREE.Matrix4(), scl = new THREE.Vector3(), quat = new THREE.Quaternion();
  let grown = 0, anim = null, time = 0, colorMode = 'warm', colorBlend = 0; // colorBlend: 0 = 暖白, 1 = 彩虹

  function onLoop() {
    const loops = store.get('garlandLoops');
    const target = sectionEnd[Math.min(loops, turns)];
    if (target > grown + 1e-6) anim = { from: grown, to: target, start: time };
    colorMode = store.get('garlandColor');
  }
  const unsub = bus.on('circle:loop', onLoop);

  function update(dt) {
    time += dt;
    if (anim) {
      const u = clamp01((time - anim.start) / (cfg.garlandGrowMs / 1000));
      grown = anim.from + (anim.to - anim.from) * easeInOut(u);
      if (u >= 1) anim = null;
    }
    tubeGeo.setDrawRange(0, Math.round(grown * tubeSegs) * RADIAL * 6);
    wire.visible = grown > 0;

    const targetBlend = colorMode === 'rainbow' ? 1 : 0;
    colorBlend += (targetBlend - colorBlend) * Math.min(1, dt * 4);

    const col = bulbs.instanceColor.array;
    for (let i = 0; i < nb; i++) {
      const pop = clamp01((grown - bulbFrac[i]) / 0.015);  // 线长到这里时灯泡「啵」地出现
      const s = pop > 0 ? Math.max(0, easeOutBack(pop)) : 0;
      mtx.compose(bulbPos[i], quat, scl.set(s, s, s));
      bulbs.setMatrixAt(i, mtx);
      const rb = RAINBOW[i % RAINBOW.length];
      color[i].setRGB(WARM.r + (rb.r - WARM.r) * colorBlend, WARM.g + (rb.g - WARM.g) * colorBlend, WARM.b + (rb.b - WARM.b) * colorBlend);
      // 暖白：轻轻闪烁；彩虹：亮度沿灯串流动
      const twinkle = (1 - colorBlend) * (1 + 0.15 * Math.sin(time * 3 + i * 0.7)) + colorBlend * (0.75 + 0.4 * Math.sin(time * 4 - i * 0.45));
      const v = pop > 0 ? twinkle * (0.6 + 0.4 * pop) : 0;
      col[i * 3] = color[i].r * v; col[i * 3 + 1] = color[i].g * v; col[i * 3 + 2] = color[i].b * v;
    }
    bulbs.instanceMatrix.needsUpdate = true;
    bulbs.instanceColor.needsUpdate = true;
  }

  function reset() { grown = 0; anim = null; colorMode = 'warm'; colorBlend = 0; update(0); }

  function dispose() {
    unsub();
    scene.remove(wire, bulbs);
    tubeGeo.dispose(); wireMat.dispose(); bulbGeo.dispose(); bulbMat.dispose(); bulbs.dispose();
  }

  reset();
  return { update, reset, dispose, stats: () => ({ grownFraction: grown, sections: sectionEnd.filter((f, k) => k > 0 && grown >= f - 1e-4).length, colorMode, bulbs: nb }) };
}
