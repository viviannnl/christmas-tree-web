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
  return { frames, skipped, metadata: data.metadata ?? {} };
}

export function createReplayInput({ url, speed = 1, onRawFrame, onStatus, onFinished }) {
  speed = SPEEDS.includes(speed) ? speed : 1;
  let frames = [], cursor = 0, raf = 0, status = 'idle', failure = null, skipped = 0;
  let playhead = 0, lastNow = null, paused = false, stopped = false;

  function set(s) { status = s; try { onStatus?.(s); } catch (err) { console.error(err); } }

  async function start() {
    set('replay');
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = parseRecording(await res.json());
      frames = parsed.frames; skipped = parsed.skipped;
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
    // 只送出「到时间了」的帧，保留原始时间戳
    while (cursor < frames.length && frames[cursor].t - t0 <= playhead) {
      try { onRawFrame(frames[cursor]); } catch (err) { console.error('[replay] frame failed', err); }
      cursor++;
    }
    if (cursor >= frames.length) { set('replay-finished'); onFinished?.(); return; }
    raf = requestAnimationFrame(tick);
  }

  function togglePause() { paused = !paused; return paused; }

  function dispose() { stopped = true; cancelAnimationFrame(raf); frames = []; }

  function getStatus() {
    return { mode: 'replay', status, url, speed, paused, frame: cursor, totalFrames: frames.length, skipped, failure, recognitionFps: 0 };
  }

  return { start, dispose, getStatus, togglePause };
}
