// 回放：?replay=文件.json。读取录制好的手部数据，按原始时间节奏一帧一帧送进和摄像头完全相同的处理流程
// （镜像 → 手势检测 → 事件总线 → 特效 → 状态）。绝不一次性灌进去，也不直接发事件。
// 支持 ?speed=0.5 / 1 / 2，按 P 暂停/继续。

export const SPEEDS = [0.5, 1, 2];

export function parseRecording(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.frames)) throw new Error('recording must have a frames[] array');
  const frames = [];
  let lastT = -Infinity, skipped = 0;
  for (const f of data.frames) {
    if (!f || typeof f !== 'object' || !Number.isFinite(f.t) || f.t < lastT) { skipped++; continue; }
    frames.push({ t: f.t, hands: Array.isArray(f.hands) ? f.hands : [] });
    lastT = f.t;
  }
  // 可选：麦克风听到的「啪」（和帧用同一个时钟）
  const audio = (Array.isArray(data.audio) ? data.audio : [])
    .filter((a) => a && Number.isFinite(a.t))
    .map((a) => ({ t: a.t, strength: Number.isFinite(a.strength) ? a.strength : 1 }))
    .sort((a, b) => a.t - b.t);
  return { frames, audio, skipped, metadata: data.metadata ?? {} };
}

export function createReplayInput({ url, speed = 1, onRawFrame, onAudio, onStatus, onFinished }) {
  speed = SPEEDS.includes(speed) ? speed : 1;
  let frames = [], audio = [], audioCursor = 0, cursor = 0, raf = 0, status = 'idle', failure = null, skipped = 0;
  let playhead = 0, lastNow = null, paused = false, stopped = false;

  function set(s) { status = s; try { onStatus?.(s); } catch (err) { console.error(err); } }

  async function start() {
    set('replay');
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = parseRecording(await res.json());
      frames = parsed.frames; audio = parsed.audio; skipped = parsed.skipped;
    } catch (err) {
      failure = `replay load failed: ${err.message}`;
      console.warn('[replay]', failure);
      set('error');
      return;
    }
    if (stopped) return;
    if (!frames.length) { set('replay-finished'); onFinished?.(); return; }
    raf = requestAnimationFrame(tick);
  }

  function tick(now) {
    if (stopped) return;
    if (lastNow !== null && !paused) playhead += (now - lastNow) * speed;
    lastNow = now;
    const t0 = frames[0].t;
    // 只送出「到时间了」的帧和声音，保留原始时间戳，按时间先后交错送出
    for (;;) {
      const f = cursor < frames.length && frames[cursor].t - t0 <= playhead ? frames[cursor] : null;
      const a = audioCursor < audio.length && audio[audioCursor].t - t0 <= playhead ? audio[audioCursor] : null;
      if (!f && !a) break;
      if (a && (!f || a.t <= f.t)) {
        try { onAudio?.(a); } catch (err) { console.error('[replay] audio failed', err); }
        audioCursor++;
      } else {
        try { onRawFrame(f); } catch (err) { console.error('[replay] frame failed', err); }
        cursor++;
      }
    }
    if (cursor >= frames.length) { set('replay-finished'); onFinished?.(); return; }
    raf = requestAnimationFrame(tick);
  }

  function togglePause() { paused = !paused; return paused; }

  function dispose() { stopped = true; cancelAnimationFrame(raf); frames = []; audio = []; }

  function getStatus() {
    return { mode: 'replay', status, url, speed, paused, frame: cursor, totalFrames: frames.length, skipped, failure, recognitionFps: 0 };
  }

  return { start, dispose, getStatus, togglePause };
}
