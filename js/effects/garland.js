// F3 灯带（参考：一串密密麻麻的小光点绕成螺旋，周围飘着闪粉和光斑，绕满后地上亮起一圈光）。
// 四层，全部是 THREE.Points（每层 1 次绘制），几何体在开始时一次生成，之后只改 uniform：
//   1. 光点：沿螺旋按弧长均匀排列的小灯，带光晕、轻轻闪烁
//   2. 闪粉：贴着螺旋散开的细小亮粉，随机一闪一闪
//   3. 漂浮光斑：树周围慢慢往上飘的柔和光点（灯带越长越多）
//   4. 地面光圈：灯带绕满 6 圈后，树下一圈光点依次亮起
// 每搅拌一圈，灯带从树顶往下长一段（约 1 秒）；满 6 段后再搅拌，在暖白 / 彩虹两种配色之间切换。

import * as THREE from 'three';
import { CONFIG } from '../config.js';

const SAMPLES_PER_TURN = 72, DOTS_PER_TURN = 84, GLITTER = 5000, FLOATERS = 260, RING_DOTS = 120;
const WARM = new THREE.Color(1.0, 0.7, 0.36); // 金色（参考效果图）
const RAINBOW = [0xff3344, 0xff9922, 0xffe14d, 0x44dd66, 0x3399ff, 0xc266ff].map((h) => new THREE.Color(h));

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeInOut = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, Math.random()))) * Math.cos(2 * Math.PI * Math.random());

// 所有层共用的着色器：kind 决定外观
const VERT = /* glsl */`
  attribute float aFrac;    // 在灯带上的位置 0（树顶）~ 1（底部）；漂浮光斑/地面光圈用作出现顺序
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;    // 彩虹模式下的颜色
  uniform float uGrow, uTime, uScale, uRainbow, uRing, uKind;
  varying vec3 vColor; varying float vAlpha;
  void main() {
    vec3 p = position;
    float show;
    float tw;
    if (uKind < 0.5) {            // 光点
      show = smoothstep(aFrac, aFrac + 0.012, uGrow);
      float head = (1.0 - smoothstep(0.0, 0.03, uGrow - aFrac)) * step(aFrac, uGrow) * step(uGrow, 0.999);
      tw = 0.85 + 0.15 * sin(uTime * 3.0 + aPhase) + head * 1.5;        // 正在长的那一头更亮
      tw *= mix(1.0, 0.7 + 0.45 * sin(uTime * 4.0 - aFrac * 60.0), uRainbow); // 彩虹模式：亮度沿灯带流动
    } else if (uKind < 1.5) {     // 闪粉
      show = smoothstep(aFrac, aFrac + 0.04, uGrow);
      float s = sin(uTime * (2.0 + fract(aPhase) * 4.0) + aPhase * 7.0);
      tw = 0.25 + 1.6 * pow(max(0.0, s), 12.0);                         // 偶尔「闪」一下
    } else if (uKind < 2.5) {     // 漂浮光斑
      show = smoothstep(aFrac, aFrac + 0.1, uGrow);
      p.y += mod(uTime * (0.05 + 0.08 * fract(aPhase)) + aPhase, 1.0) * 1.2 - 0.6;
      p.x += 0.08 * sin(uTime * 0.4 + aPhase);
      p.z += 0.08 * cos(uTime * 0.35 + aPhase);
      tw = 0.6 + 0.4 * sin(uTime * 1.5 + aPhase * 3.0);
    } else {                      // 地面光圈
      show = smoothstep(aFrac, aFrac + 0.05, uRing);
      tw = 0.85 + 0.15 * sin(uTime * 2.5 + aPhase);
    }
    vec3 warm = vec3(${WARM.r.toFixed(3)}, ${WARM.g.toFixed(3)}, ${WARM.b.toFixed(3)});
    vColor = mix(warm, aColor, uKind < 0.5 || uKind > 2.5 ? uRainbow : uRainbow * 0.35) * tw;
    vAlpha = show;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aSize * uScale / max(0.1, -mv.z) * (0.4 + 0.6 * show);
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = /* glsl */`
  uniform float uIntensity;
  varying vec3 vColor; varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0 || vAlpha < 0.01) discard;
    float core = smoothstep(0.32, 0.0, d);          // 亮核
    float halo = exp(-d * d * 5.0) * 0.45;           // 光晕
    gl_FragColor = vec4(vColor * (core * 2.2 + halo) * uIntensity * vAlpha, 1.0);
  }`;

export function createGarland({ scene, camera, renderer, bus, store, profile, cfg = CONFIG.effects }) {
  const turns = cfg.maxGarlandLoops;
  const top = Math.min(2.8, profile.maxY - 0.08), bottom = Math.max(0.55, profile.minY + 0.15);
  const margin = 0.07; // 比树冠外轮廓再往外一点，保证不钻进树枝

  // ---------- 螺旋路径（从树顶开始） ----------
  const pts = [];
  const total = turns * SAMPLES_PER_TURN;
  for (let i = 0; i <= total; i++) {
    const s = i / total;
    const theta = s * turns * Math.PI * 2 + 0.6;
    const yy = top - (top - bottom) * s - 0.03 * Math.sin(theta * 1.5) ** 2; // 轻轻下垂
    const r = profile.radiusAt(yy) + margin + 0.05 * s;
    pts.push(new THREE.Vector3(r * Math.cos(theta), yy, r * Math.sin(theta)));
  }
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
  curve.arcLengthDivisions = total * 4;
  const lens = curve.getLengths(total);
  const sectionEnd = [0];
  for (let k = 1; k <= turns; k++) sectionEnd.push(lens[Math.round((k / turns) * total)] / lens[lens.length - 1]);

  const uniforms = {
    uGrow: { value: 0 }, uTime: { value: 0 }, uScale: { value: 500 }, uRainbow: { value: 0 }, uRing: { value: 0 }
  };
  const layers = [];
  function layer(name, kind, intensity, fill, n) {
    const pos = new Float32Array(n * 3), frac = new Float32Array(n), size = new Float32Array(n), phase = new Float32Array(n), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) fill(i, pos, frac, size, phase, col);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aFrac', new THREE.BufferAttribute(frac, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    const m = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uKind: { value: kind }, uIntensity: { value: intensity } },
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const p = new THREE.Points(g, m);
    p.name = name;
    p.frustumCulled = false;
    p.renderOrder = 2;
    scene.add(p);
    layers.push(p);
    return p;
  }
  const v = new THREE.Vector3();
  const setColor = (col, i, c) => { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; };

  // 1. 光点
  const nDots = turns * DOTS_PER_TURN;
  layer('GarlandDots', 0, 1.1, (i, pos, frac, size, phase, col) => {
    frac[i] = (i + 0.5) / nDots;
    curve.getPointAt(frac[i], v);
    pos.set([v.x, v.y, v.z], i * 3);
    size[i] = 0.066 + Math.random() * 0.014;
    phase[i] = Math.random() * 6.28;
    setColor(col, i, RAINBOW[i % RAINBOW.length]);
  }, nDots);

  // 2. 闪粉：沿螺旋随机取点，向外、上下随机散开
  layer('GarlandGlitter', 1, 0.6, (i, pos, frac, size, phase, col) => {
    frac[i] = Math.random();
    curve.getPointAt(frac[i], v);
    const out = new THREE.Vector3(v.x, 0, v.z).normalize();
    const spread = 0.035 + 0.05 * Math.random() ** 2;
    v.addScaledVector(out, Math.abs(gauss()) * spread * 0.8 + gauss() * spread * 0.3);
    v.y += gauss() * spread;
    v.x += gauss() * 0.02; v.z += gauss() * 0.02;
    pos.set([v.x, v.y, v.z], i * 3);
    size[i] = 0.018 + Math.random() * 0.02;
    phase[i] = Math.random() * 50;
    setColor(col, i, RAINBOW[Math.floor(Math.random() * RAINBOW.length)]);
  }, GLITTER);

  // 3. 漂浮光斑：树周围的空间里
  layer('GarlandFloaters', 2, 0.55, (i, pos, frac, size, phase, col) => {
    const y = 0.3 + Math.random() * 3.2;
    const a = Math.random() * Math.PI * 2;
    const r = profile.radiusAt(Math.min(y, profile.maxY)) * (y > profile.maxY ? 0.3 : 1) + 0.15 + Math.random() * 1.1;
    pos.set([r * Math.cos(a), y, r * Math.sin(a)], i * 3);
    frac[i] = Math.random() * 0.9;
    size[i] = 0.05 + Math.random() * 0.08;
    phase[i] = Math.random() * 6.28;
    setColor(col, i, WARM);
  }, FLOATERS);

  // 4. 地面光圈
  const ringR = 1.7;
  layer('GarlandRing', 3, 1.3, (i, pos, frac, size, phase, col) => {
    const a = (i / RING_DOTS) * Math.PI * 2;
    pos.set([ringR * Math.cos(a), 0.03, ringR * Math.sin(a)], i * 3);
    frac[i] = i / RING_DOTS;
    size[i] = 0.062;
    phase[i] = Math.random() * 6.28;
    setColor(col, i, RAINBOW[i % RAINBOW.length]);
  }, RING_DOTS);

  // 5. 发光的金色光带（参考效果图：一条连续的光带绕着树螺旋往下）：沿螺旋的细管子，加法混合发光，跟着灯带一起长
  const tubeGeo = new THREE.TubeGeometry(curve, total * 2, 0.016, 8, false);
  const tubeMat = new THREE.ShaderMaterial({
    uniforms: { uGrow: uniforms.uGrow, uTime: uniforms.uTime, uRainbow: uniforms.uRainbow },
    vertexShader: /* glsl */`
      varying float vFrac; varying float vEdge;
      void main() {
        vFrac = uv.x;
        vec3 n = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vEdge = abs(dot(n, normalize(-mv.xyz)));        // 正对镜头的中间亮，边缘柔
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uGrow, uTime, uRainbow; varying float vFrac; varying float vEdge;
      void main() {
        if (vFrac > uGrow) discard;
        float head = 1.0 + 1.5 * (1.0 - smoothstep(0.0, 0.03, uGrow - vFrac)) * step(uGrow, 0.999);
        float flow = 0.75 + 0.25 * sin(vFrac * 90.0 - uTime * 4.0);   // 光沿着光带流动
        vec3 gold = vec3(1.0, 0.6, 0.18);
        vec3 rb = 0.5 + 0.5 * cos(6.2831 * (vFrac * 3.0 - uTime * 0.2 + vec3(0.0, 0.33, 0.67)));
        vec3 c = mix(gold, rb, uRainbow) * flow * head * (0.35 + 0.9 * pow(vEdge, 1.5));
        gl_FragColor = vec4(c * 0.75, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const tube = new THREE.Mesh(tubeGeo, tubeMat);
  tube.name = 'GarlandRibbon';
  tube.frustumCulled = false;
  tube.renderOrder = 2;
  scene.add(tube);
  layers.push(tube);

  let grown = 0, anim = null, time = 0, colorMode = 'warm', rainbow = 0, ring = 0;

  // 一次搅拌 → 从现在长到的那一圈开始，一圈一圈往下绕，直到目标圈数（每圈 garlandGrowMs）
  function onLoop() {
    const loops = Math.min(store.get('garlandLoops'), turns);
    const done = sectionEnd.filter((f, k) => k > 0 && grown >= f - 1e-4).length;
    if (loops > done && !anim) anim = { from: done, to: loops, start: time };
    else if (anim) anim.to = Math.max(anim.to, loops);
    colorMode = store.get('garlandColor');
  }
  const unsub = bus.on('circle:loop', onLoop);

  function update(dt) {
    time += dt;
    if (anim) {
      // 第几圈 + 这一圈里的进度（每圈单独缓入缓出，看起来是一圈一圈绕上去的）
      const u = (time - anim.start) / (cfg.garlandGrowMs / 1000);
      const k = Math.min(anim.to - anim.from, Math.floor(u));
      const sec = anim.from + k;
      if (sec >= anim.to) { grown = sectionEnd[anim.to]; anim = null; }
      else grown = sectionEnd[sec] + (sectionEnd[sec + 1] - sectionEnd[sec]) * easeInOut(clamp01(u - k));
    }
    rainbow += ((colorMode === 'rainbow' ? 1 : 0) - rainbow) * Math.min(1, dt * 3);
    const full = grown >= 0.999 && !anim;
    ring = full ? Math.min(1.05, ring + dt / 1.2) : Math.max(0, ring - dt * 2);
    uniforms.uGrow.value = grown;
    uniforms.uTime.value = time;
    uniforms.uRainbow.value = rainbow;
    uniforms.uRing.value = ring;
    uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    for (const l of layers) l.visible = grown > 0;
  }

  function reset() { grown = 0; anim = null; colorMode = 'warm'; rainbow = 0; ring = 0; update(0); }

  function dispose() {
    unsub();
    for (const l of layers) { scene.remove(l); l.geometry.dispose(); l.material.dispose(); }
  }

  reset();
  return {
    update, reset, dispose,
    stats: () => ({ growing: !!anim, grownFraction: grown, sections: sectionEnd.filter((f, k) => k > 0 && grown >= f - 1e-4).length, colorMode, dots: nDots, glitter: GLITTER, ring })
  };
}
