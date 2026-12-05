// 3D 场景：渲染器、灯光、相机、鼠标控制、Bloom 辉光、加载圣诞树模型。
// 外观参数和原来的 index.html 完全一样（灯光强度、辉光、礼物外移、低角度构图）。

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { createEnvironment } from './environment.js';
import { applyGiftMaterials } from './giftMaterials.js';
import { createNeedles } from './needles.js';
import { createAsciiTree } from './styles/asciiTree.js';
import { createPaperTree } from './styles/paperTree.js';
import { createPixelTree } from './styles/pixelTree.js';
import { createReveal3D } from './styles/reveal3d.js';

export const MODEL_URL = 'christmas_tree.glb';
/** 属于「圣诞树 + 礼物」的物体（用来对准镜头） */
const TREE_PARTS = /^(Trunk|TreeInner|Branches|FairyLights|Ornaments_|Bows|Star|TreeSkirt|Gift_|Ribbon_)/;

export function createScene(container) {
  // ---------- 渲染器 ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false; // 一帧里 Bloom 会渲染好几次，手动清零才能统计整帧
  renderer.domElement.id = 'scene';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  if (new URLSearchParams(location.search).has('debug')) window.__scene = scene; // 调试用：在控制台里检查场景
  scene.background = new THREE.Color(0x0b0806);

  // 柔和的环境反射，让金属彩球有光泽（Blender 的灯光不会被导出）
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.25;
  pmrem.dispose();

  // 树里面的暖光：代表小灯泡照亮树枝的光。灯光特效会在开/关灯时调节它们（base 是开灯时的强度）
  const treeGlow = [[0.8, 1.9], [1.4, 1.6], [2.0, 1.25], [2.5, 1.0]].map(([y, i]) => {
    const l = new THREE.PointLight(0xffb366, i, 4, 1.5);
    l.position.set(0, y, 0);
    scene.add(l);
    return { light: l, base: i };
  });
  const front = new THREE.PointLight(0xffc080, 1.2, 6, 1.5);
  front.position.set(0, 1.4, 1.6);
  scene.add(front);
  // 照亮树下礼物的暖光
  const giftLight = new THREE.PointLight(0xffb070, 0.7, 4.5, 1.5);
  giftLight.position.set(0, 1.5, 2.6); // 从斜上方照：礼物盒的纸纹和丝带的光泽才看得出来
  scene.add(giftLight);
  // 暖色环境光 + 灯笼里的蜡烛光在 environment.js
  const env = createEnvironment({ scene, renderer });

  // ---------- 相机和鼠标控制 ----------
  const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 100);
  scene.add(camera); // 相机放进场景，挂在相机上的东西（前景/背景的散景雪花）才会被渲染
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.autoRotate = true;          // 自动慢慢旋转；拖动鼠标可以自己转
  controls.autoRotateSpeed = 0.6;
  controls.maxPolarAngle = Math.PI * 0.55; // 最低：稍微从下往上看（默认视角就在这附近）
  controls.minPolarAngle = Math.PI * 0.12; // 最高：不要转到正上方往下看
  let homeView = null;

  // 键盘方向键转镜头：dTheta 左右（弧度），dPhi 上下（弧度，正 = 往下转）
  const _off = new THREE.Vector3(), _sph = new THREE.Spherical();
  function orbit(dTheta, dPhi) {
    _off.copy(camera.position).sub(controls.target);
    _sph.setFromVector3(_off);
    _sph.theta += dTheta;
    _sph.phi = THREE.MathUtils.clamp(_sph.phi + dPhi, controls.minPolarAngle, controls.maxPolarAngle);
    _sph.makeSafe();
    _off.setFromSpherical(_sph);
    camera.position.copy(controls.target).add(_off);
    camera.lookAt(controls.target);
  }

  // ---------- 辉光（Bloom）：让灯泡、星星、灯串、爱心发光 ----------
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.4, 1.0);
  const outputPass = new OutputPass();
  // 整体变暗（3D 出场的最后一步）
  const fadePass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uFade: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; uniform float uFade; varying vec2 vUv; void main() { vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(c.rgb * uFade, c.a); }'
  });
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(fadePass);
  composer.addPass(outputPass);
  const reveal = createReveal3D({ scene, env, treeGlow, front, giftLight, bloom, fade: fadePass });
  // 风格：'original'（原版 3D）或 'ascii'（照用户的 ASCII Christmas Tree.html 画的字符树，用同一个镜头，盖在 3D 画面上面）
  const asciiTree = createAsciiTree({ camera, container });
  const paperTree = createPaperTree({ renderer, camera, controls });   // 纸艺风格：第一次切过去时才建（印刷纸片要花一点时间）
  const pixelTree = createPixelTree({ camera, container });            // 像素风格：第一次切过去时才加载 pixelcore 引擎
  const STYLES = ['original', 'ascii', 'paper'];            // V 键轮换的风格
  const HIDDEN = ['pixel'];   // 像素画先收起来（用户觉得不够好）：V 不会切到，只有 ?style=pixel 能打开
  let style = 'original';
  function setStyle(name, opts = {}) {
    if (!STYLES.includes(name) && !HIDDEN.includes(name)) return style;
    trans = null; keepAscii = false; underStyle = 'original'; fader.style.opacity = '0';
    style = name;
    asciiTree.setActive(name === 'ascii', opts);
    paperTree.setActive(name === 'paper', opts);
    pixelTree.setActive(name === 'pixel');
    return style;
  }

  // ---------- 变身：带出场 / 入场动画地换到下一个风格（N 键 / 宣传片） ----------
  //   3D → ASCII：ASCII 的扫描线从下往上扫，线上面还是 3D（ASCII 画布上面透明）
  //   ASCII → 纸艺：乱码带从上往下扫、字掉下去，露出下面正在弹起来的纸世界（镜头不俯冲）
  //   纸艺 → 3D：纸片从远到近倒下去 → 很快黑一下 → 3D 入场（暖光从树根往上亮）
  let trans = null, keepAscii = false, underStyle = 'original';
  const fader = document.createElement('div');
  fader.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:1';
  container.appendChild(fader);
  const FADE_LEN = 0.35;
  /** opts（宣传片用来对上音乐的节拍）：scan = ASCII 扫描线几秒，outro = ASCII 字掉下去的带几秒，fall = 字掉多久，paperSpeed = 纸艺入场的倍速 */
  function transitionTo(next, opts = {}) {
    if (trans || keepAscii || next === style) return false;
    const from = style;
    if (from === 'original' && next === 'ascii') {
      setStyle('ascii');
      asciiTree.intro({ over: true, ...(opts.scan ? { scan: opts.scan } : {}) });
      underStyle = 'original';
    } else if (from === 'ascii' && next === 'paper') {
      style = 'paper';
      paperTree.setActive(true, { wait: true });
      paperTree.intro({ swoop: false, speed: opts.paperSpeed ?? 1 });
      asciiTree.outro({ scan: opts.outro ?? 1.5, fall: opts.fall ?? 0.9 });
      keepAscii = true;   // ASCII 画布留着，直到字都掉完
    } else if (from === 'paper' && next === 'original') {
      paperTree.outro();
      trans = { kind: 'paper-out', t: 0 };
    } else {
      // 其他组合：黑一下再入场
      trans = { kind: 'fade', t: 0, next };
    }
    return true;
  }
  /** 每帧调用（在各个风格 update 之后、render 之前） */
  function tick(dt) {
    reveal.update(dt);
    if (keepAscii && asciiTree.outroDone) { keepAscii = false; asciiTree.setActive(false); }
    if (!trans) return;
    trans.t += dt;
    const out = trans.kind === 'paper-out' ? paperTree.OUTRO_LEN - 0.4 : 0;   // 纸片快倒完的时候开始变黑
    const k = Math.max(0, Math.min(1, (trans.t - out) / FADE_LEN));
    fader.style.opacity = String(k);
    if (k >= 1) {
      const next = trans.kind === 'paper-out' ? 'original' : trans.next;
      setStyle(next);
      if (next === 'original') reveal.play('in');
      else if (next === 'ascii') asciiTree.intro();
      else if (next === 'paper') paperTree.intro({ swoop: false });
    }
  }
  /** 当前风格的入场 / 出场动画（I 键 / X 键） */
  function playIntro() {
    if (style === 'original') reveal.play('in');
    else if (style === 'ascii') asciiTree.intro();
    else if (style === 'paper') paperTree.intro();
  }
  function playOutro() {
    if (style === 'original') reveal.play('out');
    else if (style === 'ascii') asciiTree.outro();
    else if (style === 'paper') paperTree.outro();
  }

  function onResize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    paperTree.setSize(innerWidth, innerHeight);
  }
  addEventListener('resize', onResize);

  // ---------- 加载模型 ----------
  let model = null;
  let giftMats = null;
  let needles = null;
  function load(url = MODEL_URL) {
    return new Promise((resolve, reject) => {
      new GLTFLoader().load(url, (gltf) => {
        model = gltf.scene;
        let bulbs = null;
        let branches = null;
        model.traverse((o) => {
          if (!o.isMesh) return;
          const name = o.material.name || '';
          if (name.includes('Star')) {
            o.material = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffcc77, emissiveIntensity: 3 });
            reveal.setStar(o.material);
          }
          if (name.includes('FairyLights')) bulbs = o;   // 交给灯光特效接管
          if (o.name === 'Branches') branches = o;
          // Blender 渲染用的发光强度（蜡烛 30）在网页里太亮，加上 Bloom 会变成一大团白光，压低一点
          if (o.material?.emissiveIntensity > 4 && !/Star|FairyLights/.test(name)) {
            o.material = o.material.clone();
            o.material.emissiveIntensity = 3;
          }
        });
        giftMats = applyGiftMaterials(model); // 礼物盒换成哑光纸 / 亚麻，丝带换成缎面 / 丝绒
        scene.add(model);

        model.updateMatrixWorld(true);

        // 自动对准圣诞树（树、礼物、树裙），稍微仰视
        const box = new THREE.Box3();
        model.traverse((o) => { if (o.isMesh && TREE_PARTS.test(o.name)) box.expandByObject(o); });
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        // 按视野角度算出能装下整棵树（含礼物）的距离，再留一点边
        const fitH = Math.max(size.y, size.x / camera.aspect);
        const dist = (fitH / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.25;
        controls.target.set(center.x, center.y * 0.95, center.z);
        camera.position.set(center.x, box.min.y + 0.2, center.z + dist);   // 贴近地面，从树枝下面看到礼物
        controls.minDistance = size.y * 0.6;
        controls.maxDistance = size.y * 4;
        controls.update();
        homeView = { position: camera.position.clone(), target: controls.target.clone() };

        const tufts = branches ? meshComponents(branches).map(tuftInfo) : [];
        // 树枝：每根小圆锥换成真实的针叶片（needles.js）
        if (branches) {
          needles = createNeedles({ scene, tufts });
          branches.visible = false; // 原来的小圆锥不画了（位置数据还在：积雪、灯串都靠它）
          // 彩球往外挪一点，挂在针叶表面上（不然会被针叶片挡住）
          model.traverse((o) => { if (o.isMesh && /^Ornaments_/.test(o.name)) pushComponentsOut(o, 0.07); });
        }
        // ASCII 风格：把 3D 模型的装饰（蝴蝶结、金球、礼物、灯笼）加到字符树上（?decor=0 = 只要 HTML 原样的树）
        if (new URLSearchParams(location.search).get('decor') !== '0') asciiTree.setDecor(model, THREE);
        paperTree.setGifts(model);   // 纸盒礼物放在 3D 礼物同样的位置
        resolve({
          model, box, bulbs, branches, tufts, needles,
          // 小灯泡也往外挪一点，挂在针叶表面上
          bulbCenters: bulbs ? meshComponents(bulbs).map(centroid).map((c) => (needles ? pushOut(c, 0.085) : c)) : [],
          profile: treeProfile(model)
        });
      }, undefined, reject);
    });
  }

  /** 回到初始视角（按 R 时用） */
  function resetView() {
    if (!homeView) return;
    camera.position.copy(homeView.position);
    controls.target.copy(homeView.target);
    controls.update();
  }

  function render() {
    renderer.info.reset();
    // 字符树自己画在 2D canvas 上，3D 画面被盖住了，不用再渲染；只有变身时（ASCII 画布上有透明的地方）才画下面的风格
    const base = style === 'ascii' ? (asciiTree.needsUnder ? underStyle : null) : style;
    if (base === 'paper') { paperTree.render(); return; }
    if (base !== 'original') return;   // 像素画由 pixelcore 引擎自己画在自己的 canvas 上
    renderer.toneMapping = THREE.ACESFilmicToneMapping;   // 纸艺的镜头会把它关掉，切回来时恢复
    reveal.apply();
    composer.render();
  }

  function dispose() {
    removeEventListener('resize', onResize);
    controls.dispose();
    if (model) disposeObject(model);
    giftMats?.dispose();
    needles?.dispose();
    envRT.dispose();
    env.dispose();
    bloom.dispose();
    fadePass.dispose();
    outputPass.dispose();
    fader.remove();
    asciiTree.dispose();
    paperTree.dispose();
    pixelTree.dispose();
    composer.dispose();
    renderer.setAnimationLoop(null);
    renderer.dispose();
    renderer.domElement.remove();
  }

  return { THREE, renderer, scene, camera, controls, composer, bloom, treeGlow, env, asciiTree, paperTree, pixelTree, reveal, STYLES, setStyle, transitionTo, tick, playIntro, playOutro, get transitioning() { return !!trans || keepAscii; }, get style() { return style; }, get homeView() { return homeView; }, load, render, resetView, orbit, dispose };
}

/** 释放一个物体树下所有几何体、材质、贴图 */
export function disposeObject(root) {
  root.traverse((o) => {
    o.geometry?.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
      m.dispose();
    }
  });
}

/** 把一个由很多小物体合并成的网格拆开，返回每个小物体的顶点（世界坐标）。用并查集找连通的顶点 */
function meshComponents(mesh) {
  const g = mesh.geometry;
  const pos = g.attributes.position;
  const n = pos.count;
  const parent = new Int32Array(n).map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const idx = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < idx.length; i += 3) {
    const a = find(idx[i]), b = find(idx[i + 1]), c = find(idx[i + 2]);
    parent[b] = a; parent[find(c)] = a;
  }
  // 平面着色导出的网格，每个面的顶点是分开的（位置相同但不共享）：位置相同的顶点也要连起来
  const weld = new Map();
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    const j = weld.get(key);
    if (j === undefined) weld.set(key, i);
    else { const a = find(i), b = find(j); if (a !== b) parent[a] = b; }
  }
  const groups = new Map();
  mesh.updateWorldMatrix(true, false);
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  }
  return [...groups.values()];
}

/** 把点沿着水平方向往外（离开树干）挪 d 米 */
function pushOut(c, d) {
  const r = Math.hypot(c.x, c.z) || 1;
  c.x += (c.x / r) * d; c.z += (c.z / r) * d;
  return c;
}

/** 把一个合并网格里的每个小物体（比如每个彩球）各自往外挪 d 米（模型的物体都在原点，局部坐标 = 世界坐标） */
function pushComponentsOut(mesh, d) {
  const pos = mesh.geometry.attributes.position;
  const n = pos.count;
  const parent = new Int32Array(n).map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const idx = mesh.geometry.index ? mesh.geometry.index.array : Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < idx.length; i += 3) {
    const a = find(idx[i]), b = find(idx[i + 1]), c = find(idx[i + 2]);
    parent[b] = a; parent[find(c)] = a;
  }
  const sum = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i), e = sum.get(r) ?? [0, 0, 0];
    e[0] += pos.getX(i); e[1] += pos.getZ(i); e[2]++;
    sum.set(r, e);
  }
  for (let i = 0; i < n; i++) {
    const [sx, sz, k] = sum.get(find(i));
    const cx = sx / k, cz = sz / k, r = Math.hypot(cx, cz) || 1;
    pos.setX(i, pos.getX(i) + (cx / r) * d);
    pos.setZ(i, pos.getZ(i) + (cz / r) * d);
  }
  pos.needsUpdate = true;
  mesh.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingSphere();
}

function centroid(verts) {
  const c = new THREE.Vector3();
  for (const v of verts) c.add(v);
  return c.divideScalar(verts.length);
}

/** 一根树枝（小圆锥）：根部、尖端、粗细。尖端 = 离树干最远的顶点，根部 = 最近的那一圈 */
function tuftInfo(verts) {
  let tip = verts[0], base = verts[0];
  const rad = (v) => Math.hypot(v.x, v.z);
  for (const v of verts) { if (rad(v) > rad(tip)) tip = v; if (rad(v) < rad(base)) base = v; }
  const baseRing = verts.filter((v) => v.distanceTo(base) < tip.distanceTo(base) * 0.35);
  const b = centroid(baseRing.length ? baseRing : [base]);
  const axis = tip.clone().sub(b);
  const len = axis.length();
  axis.normalize();
  let thick = 0;
  for (const v of baseRing) thick = Math.max(thick, v.clone().sub(b).sub(axis.clone().multiplyScalar(v.clone().sub(b).dot(axis))).length());
  return { base: b, tip: tip.clone(), axis, length: len, thickness: Math.max(0.02, thick) };
}

/**
 * 树冠的外轮廓：每个高度上树枝/彩球/灯泡离树干最远的距离（取 96% 分位，忽略个别特别长的枝）。
 * 灯串沿着这个轮廓外面绕，保证不会钻进树枝里。返回 radiusAt(y)。
 */
function treeProfile(model) {
  const BIN = 0.05;
  const bins = new Map();
  const v = new THREE.Vector3();
  model.traverse((o) => {
    if (!o.isMesh || !/^(Branches|Ornaments_|FairyLights)/.test(o.name)) return;
    const pos = o.geometry.attributes.position;
    o.updateWorldMatrix(true, false);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const b = Math.floor(v.y / BIN);
      if (!bins.has(b)) bins.set(b, []);
      bins.get(b).push(Math.hypot(v.x, v.z));
    }
  });
  const keys = [...bins.keys()].sort((a, b) => a - b);
  const raw = keys.map((k) => {
    const arr = bins.get(k).sort((a, b) => a - b);
    return { y: (k + 0.5) * BIN, r: arr[Math.floor(arr.length * 0.96)] ?? 0 };
  });
  // 平滑：取相邻 ±2 个高度段里的最大值，避免灯串忽进忽出
  const smooth = raw.map((p, i) => ({ y: p.y, r: Math.max(...raw.slice(Math.max(0, i - 2), i + 3).map((q) => q.r)) }));
  const minY = smooth[0]?.y ?? 0, maxY = smooth[smooth.length - 1]?.y ?? 3;
  function radiusAt(y) {
    if (!smooth.length) return 1;
    if (y <= minY) return smooth[0].r;
    if (y >= maxY) return smooth[smooth.length - 1].r;
    const f = (y - minY) / BIN;
    const i = Math.floor(f), t = f - i;
    const a = smooth[i], b = smooth[Math.min(i + 1, smooth.length - 1)];
    return a.r + (b.r - a.r) * t;
  }
  return { radiusAt, minY, maxY };
}
