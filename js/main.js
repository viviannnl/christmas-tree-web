// 入口：把所有模块接起来。
//
//   摄像头 / 回放（原始帧）        麦克风（「啪」的时间，换算成帧的时钟）
//        ↓ toGestureFrame（镜像，只做一次）   ↓
//   手势检测（5 个纯逻辑检测器，打响指要同时用到画面和声音）
//        ↓ 事件
//   事件总线  ←  键盘（L/S/O/H）
//        ↓
//   状态（store，先收到）→ 特效（灯/雪/灯串/爱心）、声音、文字反馈
//
// 网址参数：?debug 调试面板；?replay=文件.json 回放录制数据；&speed=0.5|1|2 回放速度

import './filmSeed.js';   // 拍片模式（?film）：先把随机数换成固定种子，必须是第一个 import
import { CONFIG } from './config.js';
import { createEventBus } from './events.js';
import { createStore } from './state.js';
import { createLifecycle } from './lifecycle.js';
import { createScene } from './scene.js';
import { createCameraInput } from './camera.js';
import { createReplayInput } from './replay.js';
import { createMicInput } from './mic.js';
import { createCameraPanel } from './cameraPanel.js';
import { createSound } from './sound.js';
import { createDebug } from './debug.js';
import { createGestureEngine, toGestureFrame } from './gestures/index.js';
import { createLights } from './effects/lights.js';
import { createSnowfall } from './effects/snowfall.js';
import { createGarland } from './effects/garland.js';
import { createHearts } from './effects/hearts.js';
import { createFilm } from './film.js';

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const REPLAY = params.get('replay');
const SPEED = Number(params.get('speed') ?? 1);
const FILM = params.has('film');   // 拍片模式：时间由录制程序一帧一帧推进，镜头按宣传片的脚本走（js/film.js）
const STILL = params.has('still') || FILM; // 关掉自动旋转（测试截图用，保证每张图视角一样）
const NOCAM = params.has('nocam') || FILM; // 不开摄像头和麦克风（截图检查画面用，只用键盘 L/S/O/H）
const STYLE = params.get('style'); // 画面风格：original / ascii / paper（键盘 V 切换）；pixel 先收起来，只能用 ?style=pixel 打开

const bus = createEventBus({ historyLimit: CONFIG.debug.eventHistory });
const store = createStore();
store.attach(bus); // 必须第一个接到总线上：特效收到事件时，状态已经更新好了
const lifecycle = createLifecycle();
const ui = document.getElementById('ui');
const loading = document.getElementById('loading');

// ---------- 3D 场景 + 渲染循环（和手势识别互相独立） ----------
const view = createScene(document.body);
if (STYLE) view.setStyle(STYLE, { wait: params.get('intro') !== '0' }); // 纸艺：先平躺着，加载好以后播放入场动画（?intro=0 不播）
const effects = [];
// 转镜头：鼠标拖动（上下左右）、滚轮缩放、键盘方向键。自己转的时候先停下自动旋转，松手 4 秒后再继续
const AUTO_ROTATE_RESUME_MS = 4000;
const heldArrows = new Set();
let autoRotatePausedUntil = 0;
view.controls.addEventListener('start', () => { autoRotatePausedUntil = Infinity; });
view.controls.addEventListener('end', () => { autoRotatePausedUntil = performance.now() + AUTO_ROTATE_RESUME_MS; });
let ready = false;
let fps = 0, frames = 0, fpsWindow = performance.now(), lastTick = performance.now();

function tick(now, dt, draw = true) {
  if (heldArrows.size) {
    const step = 1.3 * dt; // 每秒约 75°
    const has = (k) => (heldArrows.has(k) ? 1 : 0);
    view.orbit((has('arrowleft') - has('arrowright')) * step, (has('arrowdown') - has('arrowup')) * step);
    autoRotatePausedUntil = now + AUTO_ROTATE_RESUME_MS;
  }
  view.controls.autoRotate = !STILL && now >= autoRotatePausedUntil;
  if (!FILM) view.controls.update();
  view.env.update(dt);
  for (const e of effects) e.update(dt);
  // ASCII 风格：字符树跟着同一套状态走（开灯、下雪、灯带长到几成、颜色）
  view.asciiTree.sync({ state: store.getState(), garland: effects.find((e) => e.name === 'garland')?.stats().grownFraction ?? 0 });
  view.asciiTree.update(dt);
  view.paperTree.sync({ state: store.getState(), garland: effects.find((e) => e.name === 'garland')?.stats().grownFraction ?? 0 });
  view.paperTree.update(dt);
  view.pixelTree.sync({ state: store.getState(), garland: effects.find((e) => e.name === 'garland')?.stats().grownFraction ?? 0 });
  view.pixelTree.update(dt);
  view.tick(dt);
  if (draw) view.render();
}
view.renderer.setAnimationLoop(FILM ? null : (now) => {
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  tick(now, dt);
  frames++;
  if (now - fpsWindow >= 1000) {
    fps = (frames * 1000) / (now - fpsWindow);
    frames = 0; fpsWindow = now;
    store.update({ fps: Math.round(fps * 10) / 10 });
  }
});

// ---------- 界面 ----------
const panel = createCameraPanel(ui, { debug: DEBUG });
const sound = createSound();
let debug = null;

// ---------- 手势输入：回放优先，其次摄像头 ----------
const engine = createGestureEngine();
let input, mic = null;
let frameClockOffset = null;   // performance.now() - 帧时间：把麦克风的时间换算成摄像头帧的时钟
let lastOwnSoundAt = -Infinity; // 网页自己最后一次播放音效的时间（麦克风会听到它，要忽略）

function emitAll(events, source) {
  for (const e of events) bus.emit(e.type, { timestamp: e.timestamp, confidence: e.confidence, source });
}

function onRawFrame(raw) {
  if (!REPLAY) frameClockOffset = performance.now() - raw.t;
  debug?.capture(raw);
  const frame = toGestureFrame(raw);
  if (!frame) return;
  debug?.drawHands(frame);
  if (!ready) return;
  emitAll(engine.processFrame(frame), REPLAY ? 'replay' : 'gesture');
}

/** 一声「啪」（t 是摄像头帧的时钟） */
function onAudioOnset(onset) {
  debug?.captureAudio(onset);
  if (!ready) return;
  emitAll(engine.processAudio(onset), REPLAY ? 'replay' : 'gesture');
}

if (REPLAY) {
  input = createReplayInput({
    url: REPLAY, speed: SPEED, onRawFrame, onAudio: onAudioOnset,
    onStatus: (s) => panel.setStatus(s),
    onFinished: () => engine.reset()
  });
} else {
  input = createCameraInput({ video: panel.video, onRawFrame, onStatus: (s) => panel.setStatus(s) });
  mic = createMicInput({
    onOnset: ({ perfT, strength }) => {
      const sinceOwn = perfT - lastOwnSoundAt;
      if (sinceOwn > -50 && sinceOwn < CONFIG.audio.ignoreOwnSoundMs) return; // 是自己的音效
      if (frameClockOffset === null) return; // 还没有摄像头画面，打响指需要画面配合
      onAudioOnset({ t: perfT - frameClockOffset, strength });
    }
  });
}
const play = (...args) => { lastOwnSoundAt = performance.now(); sound.play(...args); };

// ---------- 事件反馈：只有声音（画面上不显示任何文字） ----------
let prevLoops = 0;
let chimeTimers = [];
const feedback = {
  'lights:toggle': () => play('pop', store.get('lightsOn')),
  'circle:loop': () => {
    const loops = store.get('garlandLoops');
    if (loops > prevLoops) {
      // 灯串一圈一圈绕上去：每绕一圈响一声铃
      const n = loops - prevLoops, step = CONFIG.effects.garlandGrowMs;
      for (let i = 0; i < n; i++) chimeTimers.push(setTimeout(() => play('chime'), i * step));
    } else {
      play('chime');
    }
    prevLoops = loops;
  },
  heart: () => play('love')
};
const feedbackUnsubs = Object.entries(feedback).map(([type, fn]) => bus.on(type, fn));

// ---------- 键盘 ----------
const KEY_EVENTS = { l: 'lights:toggle', s: 'snow:toggle', o: 'circle:loop', h: 'heart' };
function onKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return; // 不抢浏览器快捷键（比如 Cmd+R 刷新）
  const k = e.key.toLowerCase();
  if (k.startsWith('arrow')) { heldArrows.add(k); e.preventDefault(); return; }
  if (k === 'r' && e.shiftKey) {
    if (DEBUG && debug && !REPLAY) debug.toggleRecording({ videoWidth: panel.video.videoWidth, videoHeight: panel.video.videoHeight });
    return;
  }
  if (e.repeat) return;
  if (k === 'c') { panel.toggle(); return; }
  if (k === 'v') { const i = view.STYLES.indexOf(view.style); view.setStyle(view.STYLES[(i + 1) % view.STYLES.length]); return; }
  if (k === 'n') { const i = view.STYLES.indexOf(view.style); if (i >= 0) view.transitionTo(view.STYLES[(i + 1) % view.STYLES.length]); return; } // 带出场 / 入场动画地变身
  if (k === 'x') { view.playOutro(); return; }   // 当前风格的出场动画
  if (k === 'r') { lifecycle.reset(); return; }
  if (k === 'i') { view.playIntro(); return; } // 重播当前风格的入场动画（3D / ASCII / 纸艺）
  if (k === 'p' && REPLAY) { input.togglePause?.(); return; }
  // 'T' 预留给第二阶段（空中画星星），第一阶段不使用
  if (KEY_EVENTS[k] && ready) bus.emit(KEY_EVENTS[k], { source: 'keyboard', confidence: 1 });
}
function onKeyUp(e) { heldArrows.delete(e.key.toLowerCase()); }
function onBlur() { heldArrows.clear(); }
addEventListener('keydown', onKey);
addEventListener('keyup', onKeyUp);
addEventListener('blur', onBlur);

// ---------- 只读测试接口 ----------
function getPerformance() {
  const info = view.renderer.info;
  const stat = (name) => effects.find((e) => e.name === name)?.stats() ?? {};
  return {
    fps: Math.round(fps * 10) / 10,
    style: view.style,
    pixel: view.pixelTree.stats(),
    recognitionFps: input.getStatus().recognitionFps ?? 0,
    renderer: { geometries: info.memory.geometries, textures: info.memory.textures, calls: info.render.calls, triangles: info.render.triangles, programs: info.programs?.length ?? 0 },
    heapMB: performance.memory ? Math.round((performance.memory.usedJSHeapSize / 1048576) * 10) / 10 : null,
    snowParticles: stat('snow').particles ?? 0,
    snow: stat('snow'),
    maxSnowParticles: CONFIG.effects.maxSnowParticles,
    hearts: stat('hearts').active ?? 0,
    garland: stat('garland'),
    lights: stat('lights'),
    listeners: bus.listenerCount(),
    sceneObjects: countObjects(view.scene)
  };
}
function countObjects(root) { let n = 0; root.traverse(() => n++); return n; }
function getCameraStatus() { return { ...input.getStatus(), panelVisible: panel.visible, mic: mic?.getStatus() ?? null }; }

window.__app = Object.freeze({
  getState: () => store.getState(),
  getEvents: () => bus.getHistory(),
  getPerformance,
  getCameraStatus,
  isReady: () => ready,
  debug: DEBUG
});

// ---------- 生命周期 ----------
const clearChimes = () => { chimeTimers.forEach(clearTimeout); chimeTimers = []; };
lifecycle.register('store', { reset: () => { store.reset(); prevLoops = 0; clearChimes(); }, dispose: () => store.detach() });
lifecycle.register('bus', { reset: () => bus.clearHistory(), dispose: () => bus.clear() });
lifecycle.register('gestures', { reset: () => engine.reset() });
lifecycle.register('ui', {
  reset: () => { debug?.reset(); sound.reset(); },
  dispose: () => { clearChimes(); feedbackUnsubs.forEach((u) => u()); panel.dispose(); debug?.dispose(); sound.dispose(); removeEventListener('keydown', onKey); removeEventListener('keyup', onKeyUp); removeEventListener('blur', onBlur); }
});
if (DEBUG) {
  debug = createDebug({ root: ui, overlay: panel.overlay, store, bus, getPerformance, getCameraStatus });
  lifecycle.register('debug', { start: () => debug.start() });
}
bus.on('heart', () => { view.asciiTree.heart(); view.paperTree.heart(); view.pixelTree.heart(); });
lifecycle.register('scene', { reset: () => { view.asciiTree.reset(); view.paperTree.reset(); view.pixelTree.reset(); view.resetView(); if (view.style === 'original' && params.get('intro') !== '0') view.reveal.play('in'); heldArrows.clear(); autoRotatePausedUntil = 0; }, dispose: () => view.dispose() });
// 摄像头在后台启动：等待用户授权时不能挡住其他模块。
// 回放要等圣诞树加载好再开始，否则开头的帧会被丢掉。
// 麦克风在摄像头准备好之后再请求（打响指需要两者配合；没有摄像头就不用麦克风）
lifecycle.register('input', {
  start: () => { if (!REPLAY && !NOCAM) input.start().then(() => { if (input.getStatus().status === 'running') mic?.start(); }); },
  dispose: () => { input.dispose(); mic?.dispose(); }
});
lifecycle.start();
addEventListener('pagehide', () => lifecycle.dispose());

// ---------- 加载圣诞树，然后创建特效 ----------
view.load().then((tree) => {
  const ctx = { scene: view.scene, camera: view.camera, renderer: view.renderer, bus, store, profile: tree.profile, env: view.env };
  const parts = [
    ['lights', createLights({ ...ctx, bulbsMesh: tree.bulbs, bulbCenters: tree.bulbCenters, treeGlow: view.treeGlow, needles: tree.needles, env: view.env })],
    ['snow', createSnowfall({ ...ctx, branches: tree.branches, tufts: tree.tufts, needles: tree.needles })],
    ['garland', createGarland(ctx)],
    ['hearts', createHearts(ctx)]
  ];
  for (const [name, fx] of parts) {
    fx.name = name;
    effects.push(fx);
    lifecycle.register(`fx:${name}`, { reset: fx.reset, dispose: fx.dispose });
  }
  ready = true;
  if (REPLAY) { engine.reset(); input.start(); } // 回放前先清空手势检测器的状态
  loading.classList.add('done');
  if (view.style === 'paper' && view.paperTree.introPlaying) view.paperTree.intro(); // 纸艺入场动画
  if (view.style === 'ascii' && view.asciiTree.introPlaying) view.asciiTree.intro(); // ASCII 入场动画
  if (view.style === 'original' && !FILM && params.get('intro') !== '0') view.reveal.play('in'); // 3D 入场动画（?intro=0 不播）
  if (FILM) createFilm({ view, bus, store, effects, tick });
  setTimeout(() => loading.remove(), 900);
}).catch((err) => {
  console.error('[main] model failed to load', err);
  // 不在画面上显示文字；原因在控制台里（要用本地服务器打开：python3 -m http.server 8000）
});
