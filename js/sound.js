// 合成音效（Web Audio API，不用音频文件）。声音都很短、很轻。
// 浏览器规定：用户和页面互动（按键/点击）之前不能出声，所以第一次互动时才真正启用 AudioContext。
// 任何音频错误都只会被吞掉，不影响画面。

export function createSound() {
  let ctx = null, master = null, chimeStep = 0;

  function ensure() {
    try {
      if (!ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.55;
        // 柔和一点：滤掉刺耳的高频
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 6500;
        master.connect(lp).connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch { return null; }
  }

  const unlock = () => ensure();
  addEventListener('keydown', unlock);
  addEventListener('pointerdown', unlock);

  function tone({ freq, type = 'sine', at = 0, attack = 0.005, decay = 0.3, gain = 0.1, slideTo }) {
    const c = ensure();
    if (!c || c.state !== 'running') return;
    const t0 = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + decay * 0.6);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    o.connect(g).connect(master);
    o.start(t0);
    o.stop(t0 + attack + decay + 0.05);
  }

  const sounds = {
    // 开/关灯：短促的「啵」
    pop(on = true) {
      tone({ freq: on ? 520 : 420, slideTo: on ? 880 : 220, decay: 0.09, gain: 0.12 });
      tone({ freq: 2400, type: 'triangle', decay: 0.025, gain: 0.025 });
    },
    // 灯串长一段：小铃铛。每段音高沿五声音阶上升一点
    chime() {
      const scale = [1318.5, 1480, 1661.2, 1975.5, 2217.5, 2637];
      const f = scale[chimeStep++ % scale.length];
      tone({ freq: f, decay: 0.9, gain: 0.06 });
      tone({ freq: f * 2.76, decay: 0.35, gain: 0.015 });
      tone({ freq: f * 1.5, at: 0.06, decay: 0.6, gain: 0.025 });
    },
    // 比心：柔和的魔法和弦（琶音）
    love() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ freq: f, type: 'triangle', at: i * 0.07, attack: 0.04, decay: 1.1, gain: 0.04 }));
      tone({ freq: 2093, at: 0.3, decay: 0.8, gain: 0.012 });
    }
  };

  function play(name, ...args) {
    try { sounds[name]?.(...args); } catch { /* 音频失败不影响特效 */ }
  }

  function reset() { chimeStep = 0; }

  function dispose() {
    removeEventListener('keydown', unlock);
    removeEventListener('pointerdown', unlock);
    try { ctx?.close(); } catch { /* ignore */ }
    ctx = null;
  }

  return { play, reset, dispose, get state() { return ctx?.state ?? 'none'; } };
}
