// 麦克风：只用来听「响指」。声音在 AudioWorklet 里实时分析（只算音量），不录音、不保存、不上传。
// 麦克风不可用（拒绝 / 没有设备 / 浏览器不支持）时什么都不影响，只是打响指不起作用（握拳→张手、L 键照样能开关灯）。
// 浏览器规定：用户和页面互动（点击 / 按键）之前，音频可能不会启动；这时状态是 waiting-click，第一次互动后自动开始。

import { CONFIG } from './config.js';

export function createMicInput({ onOnset, onStatus, cfg = CONFIG }) {
  let stream = null, ctx = null, node = null, sink = null, stopped = false;
  let status = 'idle', failure = null, onsetCount = 0, level = 0, floor = 0;

  function set(s) { status = s; try { onStatus?.(s); } catch (err) { console.error(err); } }

  function unlock() {
    if (!ctx || ctx.state === 'running') return;
    ctx.resume().then(() => { if (ctx?.state === 'running' && status === 'waiting-click') set('running'); }).catch(() => {});
  }

  async function start() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!navigator.mediaDevices?.getUserMedia || !AC || !globalThis.AudioWorkletNode) { failure = 'unsupported'; set('no-device'); return; }
    set('requesting');
    try {
      // 关掉浏览器的降噪 / 自动增益 / 回声消除：它们会把「啪」这种短促的声音削掉
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
    } catch (err) {
      failure = `${err?.name}: ${err?.message}`;
      console.warn('[mic] getUserMedia failed', err);
      set(err?.name === 'NotAllowedError' || err?.name === 'SecurityError' ? 'denied' : 'no-device');
      return;
    }
    if (stopped) { stopTracks(); return; }
    try {
      ctx = new AC({ latencyHint: 'interactive' });
      await ctx.audioWorklet.addModule(new URL('./audio/snapWorklet.js', import.meta.url));
      if (stopped) return;
      const src = ctx.createMediaStreamSource(stream);
      node = new AudioWorkletNode(ctx, 'snap-onset', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
      sink = ctx.createGain();
      sink.gain.value = 0; // 接到输出上（有的浏览器不接输出就不处理），但音量为 0，不会听到自己
      src.connect(node).connect(sink).connect(ctx.destination);
      node.port.onmessage = (e) => {
        const m = e.data;
        if (m?.type === 'level') { level = m.level; floor = m.floor; return; }
        if (m?.type !== 'onset' || !ctx) return;
        // 音频时钟 → performance.now() 时钟
        const ts = ctx.getOutputTimestamp?.();
        const perf = ts && Number.isFinite(ts.performanceTime) && ts.performanceTime > 0
          ? ts.performanceTime + (m.t - ts.contextTime) * 1000
          : performance.now() - (ctx.currentTime - m.t) * 1000;
        onsetCount++;
        try { onOnset?.({ perfT: perf, strength: m.strength }); } catch (err) { console.error('[mic] onset handler failed', err); }
      };
    } catch (err) {
      failure = `audio: ${err?.message ?? err}`;
      console.warn('[mic] audio setup failed', err);
      set('error');
      return;
    }
    if (ctx.state !== 'running') {
      try { await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))]); } catch { /* 需要用户互动 */ }
    }
    set(ctx.state === 'running' ? 'running' : 'waiting-click');
  }

  addEventListener('pointerdown', unlock);
  addEventListener('keydown', unlock);

  function stopTracks() {
    if (!stream) return;
    for (const t of stream.getTracks()) t.stop();
    stream = null;
  }

  function dispose() {
    stopped = true;
    removeEventListener('pointerdown', unlock);
    removeEventListener('keydown', unlock);
    try { node?.port && (node.port.onmessage = null); node?.disconnect(); sink?.disconnect(); } catch { /* ignore */ }
    stopTracks();
    ctx?.close().catch(() => {});
    ctx = null; node = null;
  }

  function getStatus() {
    return { status, failure, onsets: onsetCount, level: Math.round(level * 1e6) / 1e6, floor: Math.round(floor * 1e6) / 1e6, ignoreOwnSoundMs: cfg.audio.ignoreOwnSoundMs };
  }

  return { start, dispose, getStatus };
}
