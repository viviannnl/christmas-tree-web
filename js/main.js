// 入口：把所有模块接起来。
//
//   摄像头 / 回放（原始帧）
//        ↓ toGestureFrame（镜像，只做一次）
//   手势检测（4 个纯逻辑检测器）
//        ↓ 事件
//   事件总线  ←  键盘（L/S/O/H）
//        ↓
//   状态（store，先收到）→ 特效（灯/雪/灯串/爱心）、声音、文字反馈
//
// 网址参数：?debug 调试面板；?replay=文件.json 回放录制数据；&speed=0.5|1|2 回放速度

import { CONFIG } from './config.js';
import { createEventBus } from './events.js';
import { createStore } from './state.js';
import { createLifecycle } from './lifecycle.js';
import { createScene } from './scene.js';
import { createCameraInput } from './camera.js';
import { createReplayInput } from './replay.js';
import { createCameraPanel } from './cameraPanel.js';
import { createSound } from './sound.js';
import { createHints } from './hints.js';
import { createDebug } from './debug.js';
import { createGestureEngine, toGestureFrame } from './gestures/index.js';
import { createLights } from './effects/lights.js';
import { createSnowfall } from './effects/snowfall.js';
import { createGarland } from './effects/garland.js';
import { createHearts } from './effects/hearts.js';

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const REPLAY = params.get('replay');
const SPEED = Number(params.get('speed') ?? 1);
const STILL = params.has('still'); // 关掉自动旋转（测试截图用，保证每张图视角一样）

const bus = createEventBus({ historyLimit: CONFIG.debug.eventHistory });
const store = createStore();
store.attach(bus); // 必须第一个接到总线上：特效收到事件时，状态已经更新好了
const lifecycle = createLifecycle();
const ui = document.getElementById('ui');
const loading = document.getElementById('loading');

// ---------- 3D 场景 + 渲染循环（和手势识别互相独立） ----------
const view = createScene(document.body);
if (STILL) view.controls.autoRotate = false;
const effects = [];
let ready = false;
let fps = 0, frames = 0, fpsWindow = performance.now(), lastTick = performance.now();

view.renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  view.controls.update();
  for (const e of effects) e.update(dt);
  view.render();
  frames++;
  if (now - fpsWindow >= 1000) {
    fps = (frames * 1000) / (now - fpsWindow);
    frames = 0; fpsWindow = now;
    store.update({ fps: Math.round(fps * 10) / 10 });
  }
});

// ---------- 界面 ----------
const panel = createCameraPanel(ui, { debug: DEBUG });
const hints = createHints(ui);
const sound = createSound();
let debug = null;

// ---------- 手势输入：回放优先，其次摄像头 ----------
const engine = createGestureEngine();
let input;

function onRawFrame(raw) {
  debug?.capture(raw);
  const frame = toGestureFrame(raw);
  if (!frame) return;
  debug?.drawHands(frame);
  if (!ready) return;
  const source = REPLAY ? 'replay' : 'gesture';
  for (const e of engine.processFrame(frame)) bus.emit(e.type, { timestamp: e.timestamp, confidence: e.confidence, source });
}

if (REPLAY) {
  input = createReplayInput({
    url: REPLAY, speed: SPEED, onRawFrame,
    onStatus: (s) => panel.setStatus(s),
    onFinished: () => engine.reset()
  });
} else {
  input = createCameraInput({ video: panel.video, onRawFrame, onStatus: (s) => panel.setStatus(s) });
}

// ---------- 事件反馈：文字 + 声音 ----------
let prevLoops = 0;
const feedback = {
  'lights:toggle': () => { const on = store.get('lightsOn'); hints.flash(on ? 'Lights On!' : 'Lights Off'); sound.play('pop', on); },
  'snow:toggle': () => hints.flash(store.get('snowing') ? 'Let It Snow!' : 'Snow Stops'),
  'circle:loop': () => {
    const loops = store.get('garlandLoops');
    if (loops > prevLoops) hints.flash(loops === CONFIG.effects.maxGarlandLoops ? 'Garland Complete!' : 'Garland!');
    else hints.flash(store.get('garlandColor') === 'rainbow' ? 'Rainbow Lights!' : 'Warm Glow');
    prevLoops = loops;
    sound.play('chime');
  },
  heart: () => { hints.flash('Sending Love!'); sound.play('love'); }
};
const feedbackUnsubs = Object.entries(feedback).map(([type, fn]) => bus.on(type, fn));

// ---------- 键盘 ----------
const KEY_EVENTS = { l: 'lights:toggle', s: 'snow:toggle', o: 'circle:loop', h: 'heart' };
function onKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return; // 不抢浏览器快捷键（比如 Cmd+R 刷新）
  const k = e.key.toLowerCase();
  if (k === 'r' && e.shiftKey) {
    if (DEBUG && debug && !REPLAY) debug.toggleRecording({ videoWidth: panel.video.videoWidth, videoHeight: panel.video.videoHeight });
    return;
  }
  if (e.repeat) return;
  if (k === 'c') { panel.toggle(); return; }
  if (k === 'r') { lifecycle.reset(); return; }
  if (k === 'p' && REPLAY) { input.togglePause?.(); return; }
  // 'T' 预留给第二阶段（空中画星星），第一阶段不使用
  if (KEY_EVENTS[k] && ready) bus.emit(KEY_EVENTS[k], { source: 'keyboard', confidence: 1 });
}
addEventListener('keydown', onKey);

// ---------- 只读测试接口 ----------
function getPerformance() {
  const info = view.renderer.info;
  const stat = (name) => effects.find((e) => e.name === name)?.stats() ?? {};
  return {
    fps: Math.round(fps * 10) / 10,
    recognitionFps: input.getStatus().recognitionFps ?? 0,
    renderer: { geometries: info.memory.geometries, textures: info.memory.textures, calls: info.render.calls, triangles: info.render.triangles, programs: info.programs?.length ?? 0 },
    heapMB: performance.memory ? Math.round((performance.memory.usedJSHeapSize / 1048576) * 10) / 10 : null,
    snowParticles: stat('snow').particles ?? 0,
    maxSnowParticles: CONFIG.effects.maxSnowParticles,
    hearts: stat('hearts').active ?? 0,
    garland: stat('garland'),
    lights: stat('lights'),
    listeners: bus.listenerCount(),
    sceneObjects: countObjects(view.scene)
  };
}
function countObjects(root) { let n = 0; root.traverse(() => n++); return n; }
function getCameraStatus() { return { ...input.getStatus(), panelVisible: panel.visible }; }

window.__app = Object.freeze({
  getState: () => store.getState(),
  getEvents: () => bus.getHistory(),
  getPerformance,
  getCameraStatus,
  isReady: () => ready,
  debug: DEBUG
});

// ---------- 生命周期 ----------
lifecycle.register('store', { reset: () => { store.reset(); prevLoops = 0; }, dispose: () => store.detach() });
lifecycle.register('bus', { reset: () => bus.clearHistory(), dispose: () => bus.clear() });
lifecycle.register('gestures', { reset: () => engine.reset() });
lifecycle.register('ui', {
  start: () => hints.start(),
  reset: () => { hints.reset(); debug?.reset(); sound.reset(); },
  dispose: () => { feedbackUnsubs.forEach((u) => u()); hints.dispose(); panel.dispose(); debug?.dispose(); sound.dispose(); removeEventListener('keydown', onKey); }
});
if (DEBUG) {
  debug = createDebug({ root: ui, overlay: panel.overlay, store, bus, getPerformance, getCameraStatus });
  lifecycle.register('debug', { start: () => debug.start() });
}
lifecycle.register('scene', { reset: () => view.resetView(), dispose: () => view.dispose() });
// 摄像头在后台启动：等待用户授权时不能挡住其他模块。
// 回放要等圣诞树加载好再开始，否则开头的帧会被丢掉。
lifecycle.register('input', { start: () => { if (!REPLAY) input.start(); }, dispose: () => input.dispose() });
lifecycle.start();
addEventListener('pagehide', () => lifecycle.dispose());

// ---------- 加载圣诞树，然后创建特效 ----------
view.load().then((tree) => {
  const ctx = { scene: view.scene, camera: view.camera, renderer: view.renderer, bus, store, profile: tree.profile };
  const parts = [
    ['lights', createLights({ ...ctx, bulbsMesh: tree.bulbs, bulbCenters: tree.bulbCenters, treeGlow: view.treeGlow })],
    ['snow', createSnowfall({ ...ctx, branches: tree.branches })],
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
  setTimeout(() => loading.remove(), 900);
}).catch((err) => {
  console.error('[main] model failed to load', err);
  loading.textContent = 'The tree could not be loaded. Please open this page through a local server (python3 -m http.server 8000).';
});
