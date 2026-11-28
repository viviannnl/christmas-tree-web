// 调试模式（只在网址带 ?debug 时启用）：
//  - 左上角小面板：每只手的手势和可信度、最近 10 个事件、识别帧率、渲染帧率、摄像头状态、录制状态
//  - 摄像头小窗上叠一张独立透明画布，画手部骨架和关键点（原始视频本身不动）
//  - Shift+R 开始/停止录制手部数据，停止时下载 JSON

import { CONFIG } from './config.js';

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

export function createRecorder() {
  let frames = null, audio = null, t0 = 0, startedAt = null;
  return {
    get recording() { return frames !== null; },
    get length() { return frames?.length ?? 0; },
    start() { frames = []; audio = []; startedAt = new Date(); t0 = null; },
    capture(raw) {
      if (!frames) return;
      if (t0 === null) t0 = raw.t;
      // 深拷贝，保留原始时间（相对开始时刻）、关键点、左右手、手势、可信度
      frames.push({ t: Math.round((raw.t - t0) * 10) / 10, hands: raw.hands.map((h) => ({ ...h, landmarks: h.landmarks.map((p) => ({ x: p.x, y: p.y, z: p.z })) })) });
    },
    /** 麦克风听到的「啪」（时间已经是摄像头帧的时钟），回放时会和帧一起按时间送进去 */
    captureAudio(onset) {
      if (!frames || t0 === null) return;
      audio.push({ t: Math.round((onset.t - t0) * 10) / 10, strength: Math.round(onset.strength * 10) / 10 });
    },
    stop(meta = {}) {
      const fr = frames ?? [];
      const au = audio ?? [];
      frames = null; audio = null;
      const dur = fr.length > 1 ? fr[fr.length - 1].t - fr[0].t : 0;
      return {
        version: 1,
        metadata: { recordedAt: (startedAt ?? new Date()).toISOString(), frameRate: dur > 0 ? Math.round(((fr.length - 1) * 1000) / dur) : 0,
          startTime: t0, coordinateSpace: 'raw-mediapipe', ...meta },
        frames: fr,
        audio: au
      };
    }
  };
}

export function download(obj, name) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export function createDebug({ root, overlay, store, bus, getPerformance, getCameraStatus, cfg = CONFIG }) {
  const panel = document.createElement('div');
  panel.id = 'debug-panel';
  panel.className = 'debug-panel';
  root.append(panel);
  const ctx = overlay?.getContext('2d');
  let lastFrame = null, timer = 0;
  const recorder = createRecorder();

  function drawHands(frame) {
    lastFrame = frame;
    if (!ctx) return;
    const w = overlay.width, h = overlay.height;
    ctx.clearRect(0, 0, w, h);
    // frame 是镜像后的坐标，视频也是镜像显示的，所以直接画就能对上
    frame.hands.forEach((hand, k) => {
      const L = hand.landmarks;
      ctx.strokeStyle = k ? 'rgba(120,220,255,.9)' : 'rgba(255,210,120,.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const [a, b] of BONES) { ctx.moveTo(L[a].x * w, L[a].y * h); ctx.lineTo(L[b].x * w, L[b].y * h); }
      ctx.stroke();
      ctx.fillStyle = '#fff';
      for (const p of L) { ctx.beginPath(); ctx.arc(p.x * w, p.y * h, 2.5, 0, Math.PI * 2); ctx.fill(); }
      ctx.font = '600 14px ui-monospace, monospace';
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      ctx.fillRect(L[0].x * w - 4, L[0].y * h + 6, 150, 20);
      ctx.fillStyle = '#ffe9b0';
      ctx.fillText(`${hand.gesture} ${(hand.score * 100).toFixed(0)}%`, L[0].x * w, L[0].y * h + 21);
    });
  }

  function render() {
    const s = store.getState();
    const p = getPerformance();
    const cam = getCameraStatus();
    const hands = lastFrame?.hands ?? [];
    const recFps = cam.recognitionFps ?? 0;
    const lines = [
      `<b>DEBUG</b>  render <span class="${p.fps < 50 ? 'warn' : ''}">${p.fps.toFixed(0)} fps</span>` +
        `  recog <span class="${cam.status === 'running' && recFps < cfg.camera.minRecognitionFPS ? 'warn' : ''}">${recFps.toFixed(0)} fps</span>`,
      `input: ${cam.mode} · ${cam.status}${cam.delegate ? ` · ${cam.delegate}` : ''}${cam.mode === 'replay' ? ` · ${cam.frame}/${cam.totalFrames}${cam.paused ? ' · paused' : ''} · ${cam.speed}x` : ''}`,
      `mic: ${cam.mic ? `${cam.mic.status} · snaps heard ${cam.mic.onsets} · level ${(cam.mic.level * 1e4).toFixed(1)} / floor ${(cam.mic.floor * 1e4).toFixed(1)}` : '—'}`,
      `hands: ${hands.length ? hands.map((h) => `${h.gesture} ${(h.score * 100).toFixed(0)}%`).join(' | ') : '—'}`,
      `lights ${s.lightsOn ? 'ON' : 'off'} · snow ${s.snowing ? 'ON' : 'off'} (${(s.snowAccumulation * 100).toFixed(0)}%) · garland ${s.garlandLoops}/6 ${s.garlandColor} · hearts ${s.heartCount}`,
      `snow particles ${p.snowParticles} · draw calls ${p.renderer.calls} · geo ${p.renderer.geometries} · tex ${p.renderer.textures}`,
      recorder.recording ? `<span class="rec">● REC ${recorder.length} frames — Shift+R to stop</span>` : 'Shift+R: record hands',
      '<b>events</b>',
      ...bus.getHistory().slice().reverse().map((e) => `${e.type.padEnd(14)} ${e.source.padEnd(8)} ${(e.confidence * 100).toFixed(0)}%`)
    ];
    panel.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  }

  function start() { render(); timer = setInterval(render, cfg.debug.overlayRefreshMs); }

  function toggleRecording(meta) {
    if (!recorder.recording) { recorder.start(); render(); return 'started'; }
    const data = recorder.stop(meta);
    download(data, `hands-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    render();
    return 'stopped';
  }

  function reset() { ctx?.clearRect(0, 0, overlay.width, overlay.height); lastFrame = null; }
  function dispose() { clearInterval(timer); panel.remove(); }

  return { start, drawHands, capture: (raw) => recorder.capture(raw), captureAudio: (o) => recorder.captureAudio(o), toggleRecording, reset, dispose, get recording() { return recorder.recording; } };
}
