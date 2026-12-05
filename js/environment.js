// 圣诞树周围的环境：雪夜森林（参考用户给的四张效果图）
//  - 深蓝夜空（地平线附近亮一点）+ 星星
//  - 起伏的雪地（树附近是平的）
//  - 背景森林：自然的雪夜云杉林（forest.js），远处慢慢隐进蓝色的雾里
//  - 林子里暖黄色的光斑（像远处的灯，带散景的柔光）
//  - 空中一直飘着的小雪（GPU 里算位置）
//  - 树下的光：礼物周围一圈发光的小光点 + 一片暖色的地面光晕（比心时会变成粉色：setAccent）
//  - 灯光：蓝色的夜空环境光、月光、照亮树下雪地的暖光、灯笼里的蜡烛
// 坐标：Three.js 里 Y 朝上；树在原点；默认镜头在 +Z 方向

import * as THREE from 'three';
import { createForest } from './forest.js';

const SKY_TOP = new THREE.Color('#0a1533');
const SKY_HORIZON = new THREE.Color('#2a4170');
const FOG = new THREE.Color('#1d2d50');
const WARM = new THREE.Color(1.0, 0.72, 0.38);
const PINK = new THREE.Color(1.0, 0.35, 0.6);
// 灯笼的位置（和 christmas_tree.py 里 lantern(...) 一样，已换成网页坐标）和蜡烛火焰的高度
const LANTERNS = [[0.62, 0.19, 1.75], [-1.55, 0.16, 1.05], [1.62, 0.21, -0.12]];
const CLEAR_R = 11;    // 树周围空出来的一片雪地（这里面没有松树）

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** 雪地的起伏高度：树附近（r < 3）是平的，越远起伏越大 */
function groundHeight(x, z) {
  const r = Math.hypot(x, z);
  const k = THREE.MathUtils.smoothstep(r, 3, 9);
  return k * (0.35 * Math.sin(x * 0.23 + 1.3) * Math.cos(z * 0.19) + 0.2 * Math.sin(x * 0.61 - z * 0.47) + 0.08 * Math.sin(x * 1.7 + z * 1.3) + 0.3);
}

/** 柔和的圆形光晕贴图（地面光晕用） */
function glowTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grd.addColorStop(0.7, 'rgba(255,255,255,0.12)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

export function createEnvironment({ scene, renderer }) {
  const disposables = [];
  const track = (o) => { disposables.push(o); return o; };
  const r = rng(5);
  const group = new THREE.Group();
  group.name = 'SnowyForest';
  // 入场 / 出场（reveal3d.js）：x = rIn（离树比它远的地方才亮：从远到近亮起来），y = rOut（比它近的才亮：从远到近暗下去），z = 天空亮度
  const reveal = { value: new THREE.Vector3(-100, 1e4, 1) };
  const REVEAL_GLSL = `
    uniform vec3 uReveal;
    float revealK(float d) { return smoothstep(uReveal.x - 6.0, uReveal.x, d) * (1.0 - smoothstep(uReveal.y, uReveal.y + 6.0, d)); }`;
  /** 给一个普通材质加上「按离树的距离亮 / 暗」（在雾之后乘，雾的颜色也一起变暗） */
  function addReveal(mat) {
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, r) => {
      prev?.call(mat, shader, r);
      shader.uniforms.uReveal = reveal;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vRevD;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n  vRevD = length((modelMatrix * vec4(transformed, 1.0)).xz);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vRevD;' + REVEAL_GLSL)
        .replace('#include <fog_fragment>', '#include <fog_fragment>\n  gl_FragColor.rgb *= revealK(vRevD);');
    };
  }

  // ---------- 夜空 ----------
  const skyMat = track(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: { value: SKY_TOP.clone() }, uHorizon: { value: SKY_HORIZON.clone() }, uNight: { value: 0 }, uReveal: reveal },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHorizon, uReveal; uniform float uNight;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 c = mix(uHorizon, uTop, smoothstep(0.0, 0.6, pow(h, 0.6)));
        c = mix(c, c * vec3(1.15, 1.2, 1.3) + vec3(0.02, 0.03, 0.06), uNight * 0.6);  // 下雪时天空亮一点、更蓝（被雪反光照亮）
        gl_FragColor = vec4(c * uReveal.z, 1.0);
        #include <colorspace_fragment>
      }`
  }));
  const sky = new THREE.Mesh(track(new THREE.SphereGeometry(90, 32, 16)), skyMat);   // 相机最远看 100 米，天空要在这之内
  sky.name = 'Sky';
  sky.renderOrder = -2;
  group.add(sky);

  const STARS = 900;
  const sp = new Float32Array(STARS * 3), ss = new Float32Array(STARS);
  for (let i = 0; i < STARS; i++) {
    const a = r() * Math.PI * 2, e = 0.08 + Math.acos(1 - r()) * 0.95;
    sp.set([85 * Math.cos(e) * Math.cos(a), 85 * Math.sin(e), 85 * Math.cos(e) * Math.sin(a)], i * 3);
    ss[i] = r() < 0.05 ? 3.5 + r() * 2 : 1 + r() * 1.6;
  }
  const starGeo = track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  starGeo.setAttribute('size', new THREE.BufferAttribute(ss, 1));
  const starMat = track(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uReveal: reveal },
    vertexShader: /* glsl */`
      attribute float size; uniform float uTime, uPx; varying float vTw;
      void main() {
        vTw = 0.7 + 0.3 * sin(uTime * 1.3 + position.x * 0.37 + position.z * 0.11);
        gl_PointSize = size * uPx;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uReveal; varying float vTw;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * 2.0 * vTw * smoothstep(0.5, 0.0, d) * uReveal.z, 1.0);
      }`
  }));
  const stars = new THREE.Points(starGeo, starMat);
  stars.name = 'Stars';
  stars.frustumCulled = false;
  group.add(stars);

  // ---------- 雪地 ----------
  const groundGeo = track(new THREE.PlaneGeometry(220, 220, 180, 180));
  groundGeo.rotateX(-Math.PI / 2);
  const gp = groundGeo.attributes.position;
  for (let i = 0; i < gp.count; i++) gp.setY(i, groundHeight(gp.getX(i), gp.getZ(i)));
  groundGeo.computeVertexNormals();
  const groundMat = track(new THREE.MeshStandardMaterial({ color: 0xd2ddef, roughness: 0.85, metalness: 0 }));
  addReveal(groundMat);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.name = 'SnowField';
  ground.position.y = -0.005;
  group.add(ground);

  // ---------- 背景森林（自然的雪夜云杉林，见 forest.js） ----------
  const forest = createForest({ groundHeight, fogColor: FOG, reveal, revealGlsl: REVEAL_GLSL });
  group.add(forest.group);

  // ---------- 林子里的暖色光斑（远处的灯，柔和的散景） ----------
  const BOKEH = 160;
  const bp = new Float32Array(BOKEH * 3), bs = new Float32Array(BOKEH), bph = new Float32Array(BOKEH);
  for (let i = 0; i < BOKEH; i++) {
    const a = r() * Math.PI * 2, rad = 14 + Math.pow(r(), 2) * 18;   // 挂在林子里（林子从 14 米开始）
    const x = rad * Math.cos(a), z = rad * Math.sin(a);
    bp.set([x, groundHeight(x, z) + 0.2 + Math.pow(r(), 2.2) * 4.5, z], i * 3);
    bs[i] = 0.12 + r() * 0.22;
    bph[i] = r() * 6.28;
  }
  const bokehGeo = track(new THREE.BufferGeometry());
  bokehGeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  bokehGeo.setAttribute('aSize', new THREE.BufferAttribute(bs, 1));
  bokehGeo.setAttribute('aPhase', new THREE.BufferAttribute(bph, 1));
  const bokehMat = track(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uScale: { value: 500 }, uReveal: reveal },
    vertexShader: /* glsl */`
      attribute float aSize, aPhase; uniform float uTime, uScale; varying float vA;` + REVEAL_GLSL + `
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / -mv.z;
        vA = (0.75 + 0.25 * sin(uTime * 0.8 + aPhase)) * clamp(16.0 / -mv.z, 0.4, 1.0) * revealK(length(position.xz));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = smoothstep(0.45, 0.0, d), halo = exp(-d * d * 4.0);   // 亮核 + 柔和的光晕（会被 Bloom 晕开）
        gl_FragColor = vec4(vec3(1.0, 0.62, 0.25) * (core * 2.6 + halo * 0.7) * vA, 1.0);
      }`
  }));
  const bokeh = new THREE.Points(bokehGeo, bokehMat);
  bokeh.name = 'ForestLights';
  bokeh.frustumCulled = false;
  group.add(bokeh);

  // ---------- 一直在飘的小雪 ----------
  const OUT = 1600;
  const op = new Float32Array(OUT * 3), oseed = new Float32Array(OUT);
  for (let i = 0; i < OUT; i++) {
    const a = r() * Math.PI * 2, rad = 1.5 + Math.sqrt(r()) * 26;
    op.set([rad * Math.cos(a), r() * 14, rad * Math.sin(a)], i * 3);
    oseed[i] = r();
  }
  const outGeo = track(new THREE.BufferGeometry());
  outGeo.setAttribute('position', new THREE.BufferAttribute(op, 3));
  outGeo.setAttribute('seed', new THREE.BufferAttribute(oseed, 1));
  const flurryMat = track(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uScale: { value: 600 }, uAmount: { value: 1 } },
    vertexShader: /* glsl */`
      attribute float seed; uniform float uTime, uScale, uAmount; varying float vA;
      void main() {
        vec3 p = position;
        p.y = mod(p.y - uTime * (0.35 + 0.4 * seed), 14.0) - 0.5;
        p.x += sin(uTime * 0.5 + seed * 40.0) * 0.4;
        p.z += cos(uTime * 0.4 + seed * 23.0) * 0.3;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(uScale * (0.022 + 0.02 * seed) / -mv.z, 1.0, 9.0);
        vA = (0.45 + 0.4 * seed) * uAmount;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (vA < 0.01) discard;
        gl_FragColor = vec4(vec3(0.95, 0.97, 1.0), smoothstep(0.5, 0.1, d) * vA);
      }`
  }));
  const flurry = new THREE.Points(outGeo, flurryMat);
  flurry.name = 'Flurries';
  flurry.frustumCulled = false;
  group.add(flurry);

  // ---------- 树下的光：一圈小光点 + 地面光晕（暖色；比心时变粉） ----------
  const accent = { value: 0 };
  const glowTex = track(glowTexture());
  const poolMat = track(new THREE.MeshBasicMaterial({
    map: glowTex, color: WARM.clone(), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, fog: false
  }));
  const pool = new THREE.Mesh(track(new THREE.PlaneGeometry(7.5, 7.5)), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.012;
  pool.name = 'GroundGlow';
  group.add(pool);

  const RING = 220, RING_R = 2.05;
  const rp = new Float32Array(RING * 3), rs = new Float32Array(RING), rph = new Float32Array(RING);
  for (let i = 0; i < RING; i++) {
    const a = (i / RING) * Math.PI * 2 + (r() - 0.5) * 0.01;
    const rad = RING_R + (r() - 0.5) * 0.06;
    rp.set([rad * Math.cos(a), 0.03 + r() * 0.03, rad * Math.sin(a)], i * 3);
    rs[i] = i % 3 === 0 ? 0.05 : 0.028;
    rph[i] = r() * 6.28;
  }
  const ringGeo = track(new THREE.BufferGeometry());
  ringGeo.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  ringGeo.setAttribute('aSize', new THREE.BufferAttribute(rs, 1));
  ringGeo.setAttribute('aPhase', new THREE.BufferAttribute(rph, 1));
  const ringMat = track(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uScale: { value: 500 }, uAccent: accent, uWarm: { value: WARM }, uPink: { value: PINK }, uGlow: { value: 1 } },
    vertexShader: /* glsl */`
      attribute float aSize, aPhase; uniform float uTime, uScale; varying float vTw;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vTw = 0.7 + 0.3 * sin(uTime * 2.0 + aPhase);
        gl_PointSize = aSize * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uAccent, uGlow; uniform vec3 uWarm, uPink; varying float vTw;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        vec3 c = mix(uWarm, uPink, uAccent);
        gl_FragColor = vec4(c * (smoothstep(0.4, 0.0, d) * 2.0 + exp(-d * d * 4.0) * 0.5) * vTw * uGlow, 1.0);
      }`
  }));
  const ring = new THREE.Points(ringGeo, ringMat);
  ring.name = 'GroundRing';
  ring.frustumCulled = false;
  group.add(ring);

  // ---------- 灯光 ----------
  const hemi = new THREE.HemisphereLight(0x7d93c4, 0x2c3858, 0.75);         // 夜空的蓝色环境光
  const moon = new THREE.DirectionalLight(0xa9bfe8, 0.55);                   // 月光：从后上方照，林子的雪边会亮
  moon.position.set(-12, 18, -20);
  const warmPool = new THREE.PointLight(0xffa860, 2.0, 7, 1.3);              // 树的灯光照亮树下的雪地
  warmPool.position.set(0, 0.6, 0.4);
  const front = new THREE.PointLight(0xffc89a, 0.35, 8, 1.5);               // 礼物正面的补光：奶油色不要被夜色压成灰蓝
  front.position.set(0, 0.9, 3.2);
  group.add(hemi, moon, warmPool, front);
  const candles = LANTERNS.map(([x, y, z], i) => {
    const l = new THREE.PointLight(0xffa860, 0.2, 1.2, 1.8);
    l.position.set(x, y, z);
    l.userData.phase = i * 2.1;
    group.add(l);
    return l;
  });

  scene.add(group);
  scene.fog = new THREE.Fog(FOG.clone(), 8, 70);   // 远处的林子隐进蓝色的雾里（像参考图里的景深）
  const prevBg = scene.background;
  scene.background = SKY_TOP.clone();

  let time = 0, night = 0;
  // 入场 / 出场的亮度（1 = 正常）：lights = 天光和月光，glow = 树下的暖光和光点，flurry = 空中的小雪
  const rv = { lights: 1, glow: 1, flurry: 1 };
  const fogBase = scene.fog.color.clone();
  function update(dt) {
    time += dt;
    hemi.intensity = (0.75 + 0.35 * night) * rv.lights;
    moon.intensity = 0.55 * rv.lights;
    scene.fog.color.copy(fogBase).multiplyScalar(Math.min(reveal.value.z, rv.lights));
    warmPool.intensity = 2.0 * rv.glow;
    front.intensity = 0.35 * rv.glow;
    poolMat.opacity = 0.22 * rv.glow;
    ringMat.uniforms.uGlow.value = rv.glow;
    flurryMat.uniforms.uAmount.value = (1 + 0.8 * night) * rv.flurry;
    const h = renderer.domElement.height;
    starMat.uniforms.uTime.value = time;
    starMat.uniforms.uPx.value = Math.min(devicePixelRatio, 2);
    bokehMat.uniforms.uTime.value = time;
    bokehMat.uniforms.uScale.value = h;
    flurryMat.uniforms.uTime.value = time;
    flurryMat.uniforms.uScale.value = h;
    ringMat.uniforms.uTime.value = time;
    ringMat.uniforms.uScale.value = h;
    poolMat.color.copy(WARM).lerp(PINK, accent.value);
    warmPool.color.setHex(0xffa860).lerp(PINK, accent.value * 0.8);
    for (const l of candles) l.intensity = rv.glow * 0.2 * (0.9 + 0.07 * Math.sin(time * 9.7 + l.userData.phase) + 0.04 * Math.sin(time * 15.3 + l.userData.phase));
  }

  return {
    update,
    /** 下雪的氛围 0~1：天空亮一点、雾更白、空中的小雪变密 */
    setNight(m) {
      night = m;
      skyMat.uniforms.uNight.value = m;
      fogBase.copy(FOG).lerp(new THREE.Color('#3a5080'), m * 0.6);   // 下雪时空中的小雪更密、更亮（update 里用）
    },
    /** 入场 / 出场（reveal3d.js）：{ rIn, rOut, sky, lights, glow, flurry }，不给的保持不变 */
    setReveal(o) {
      const v = reveal.value;
      if (o.rIn !== undefined) v.x = o.rIn;
      if (o.rOut !== undefined) v.y = o.rOut;
      if (o.sky !== undefined) v.z = o.sky;
      for (const k of ['lights', 'glow', 'flurry']) if (o[k] !== undefined) rv[k] = o[k];
    },
    /** 树下光的颜色：0 = 暖金色，1 = 粉色（比心时） */
    setAccent(k) { accent.value = THREE.MathUtils.clamp(k, 0, 1); },
    get accent() { return accent.value; },
    dispose() {
      scene.remove(group);
      for (const d of disposables) d.dispose();
      forest.dispose();
      scene.fog = null;
      scene.background = prevBg;
    }
  };
}
