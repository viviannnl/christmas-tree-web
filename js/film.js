// 宣传片的「拍片模式」（?film）：一棵树、三种形态，无缝变身（脚本见 video/SCRIPT.md）。
//
// 网页不再按真实时间跑：录制程序（video/scripts/record.mjs）每一帧调用 window.__film.seek(秒)，
// 网页按固定的小步长（1/120 秒）推进到那个时间：到了时间点就触发脚本里的动作（开灯、变身……），
// 镜头按下面的路线走（慢慢绕树转 + 四次快转一圈）。所以录多少次、录多慢，画面都一模一样。
// 三种风格用同一个镜头，任何一帧切换，树的大小和位置都对得上。

import { CONFIG } from './config.js';

// v2（2026-12-05）：22 秒，配用户的歌（video/public/song.wav，约 152 BPM，一拍约 0.4 秒）。
// 时间点是用户听歌定的（3.00 / 4.16 / 6.03 / 7.28 / 9.09 / 15.23 / 约 19），对到歌里最近的拍子 / 重音。
export const FILM = {
  duration: 22,
  fps: 30,
  slow: 0.15,          // 慢慢转：每秒多少弧度
  garlandGrowMs: 350,  // 灯带绕一圈的时间（网页默认 1 秒，片子里要快）
  // 快转的时间段 [开始, 结束, 圈数]：变身都在快转里
  spins: [[2.95, 4.16, 1], [4.85, 6.03, 1], [7.28, 9.09, 2], [14.0, 15.23, 1], [18.1, 19.27, 1]],
  cues: [
    [0.0, 'reveal-in', { scale: 1.087 }],   // 3D 入场，星星在 2.88 秒的重音上亮
    [2.9, 'lights:toggle'],                 // 开灯（拍子 2.90）
    [2.95, 'to:ascii', { scan: 1.2 }],      // 变身 A：扫描线 1.2 秒扫完，4.15 秒全部变成字符
    [4.85, 'to:paper', { outro: 0.9, fall: 0.5, paperSpeed: 2.6 }],   // 变身 B：字掉下去，纸世界 2.6 倍速弹起来，6.03 前树立好
    // 7.28 节奏变快：飞速快转，每半拍换一种形态，最后落在 3D（8.89 拍子）
    [7.50, 'cut:original'], [7.71, 'cut:ascii'], [7.90, 'cut:paper'],
    [8.10, 'cut:original'], [8.30, 'cut:ascii'], [8.50, 'cut:paper'], [8.89, 'cut:original'],
    // 9.09 起 3D 展示：灯带长出来、下雪、彩虹灯带、比心
    [9.29, 'circle:loop'], [10.50, 'snow:toggle'], [12.07, 'circle:loop'], [13.28, 'heart'],
    [14.0, 'to:ascii', { scan: 1.2 }],      // 15.2 秒全部变成字符
    // ASCII 展示
    [16.09, 'heart'], [17.28, 'circle:loop'],
    [18.1, 'to:paper', { outro: 0.9, fall: 0.5, paperSpeed: 2.6 }],   // 19.27 秒（重音）纸树立好
    // 纸艺展示到 22 秒
    [20.09, 'heart'], [20.87, 'circle:loop']
  ]
};

const STEP = 1 / 240;   // 和录制的最细网格一样（飞速快转每帧录 8 张）
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/** 镜头绕树转了多少（弧度，和 OrbitControls 自动旋转同一个方向） */
export function filmAngle(t) {
  let a = FILM.slow * t;
  for (const [s, e, turns = 1] of FILM.spins) a += Math.PI * 2 * turns * easeInOut(Math.max(0, Math.min(1, (t - s) / (e - s))));
  return -a;
}

export function createFilm({ view, bus, store, effects, tick }) {
  const { THREE, camera, controls } = view;
  const home = view.homeView;
  const off = home.position.clone().sub(home.target);
  const sph = new THREE.Spherical().setFromVector3(off);
  const theta0 = sph.theta;
  let t = 0, next = 0;

  function placeCamera(time) {
    sph.theta = theta0 + filmAngle(time);
    camera.position.setFromSpherical(sph).add(home.target);
    controls.target.copy(home.target);
    camera.lookAt(home.target);
    camera.updateMatrixWorld();
  }
  function run(action, opts = {}) {
    if (action === 'reveal-in') view.reveal.play('in', opts);
    else if (action === 'reveal-out') view.reveal.play('out');
    else if (action.startsWith('to:')) view.transitionTo(action.slice(3), opts);
    else if (action.startsWith('cut:')) view.setStyle(action.slice(4));
    else if (action === 'reset-fx') { store.reset(); for (const e of effects) e.reset(); view.asciiTree.reset(); }
    else bus.emit(action, { source: 'film', confidence: 1 });
  }
  function stepTo(target) {
    while (t + STEP / 2 < target) {
      t += STEP;
      while (next < FILM.cues.length && FILM.cues[next][0] <= t + 1e-6) { const c = FILM.cues[next++]; run(c[1], c[2]); }
      placeCamera(t);
      tick(t * 1000, STEP, t + STEP * 1.5 > target);   // 只画最后一小步
    }
  }

  CONFIG.effects.garlandGrowMs = FILM.garlandGrowMs;
  view.setStyle('original');
  placeCamera(0);
  window.__film = {
    FILM,
    get time() { return t; },
    get style() { return view.style; },
    /** 推进到 time 秒（只能往后），画好这一帧 */
    seek(time) { stepTo(time); return t; }
  };
}
