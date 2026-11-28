// E2E 开始前：用 tests/unit/synth.js 生成回放文件（原始 MediaPipe 坐标），放到 tests/e2e/replays/。
import { mkdirSync, writeFileSync } from 'node:fs';
import * as S from '../../unit/synth.js';

export const REPLAYS = {
  'lights_valid.json': () => S.concat(S.empty({ durationMs: 300 }), S.fistToOpen({ delayMs: 450, seed: 101 })),
  'snow_valid.json': () => S.concat(S.empty({ durationMs: 300 }), S.swipe({ dy: 0.38, durationMs: 260, y: 0.3, seed: 102 })),
  'stir_3loops.json': () => S.concat(S.empty({ durationMs: 300 }), S.stir({ loops: 3, loopMs: 900, seed: 103 })),
  'heart_valid.json': () => S.concat(S.empty({ durationMs: 300 }), S.heart({ holdMs: 700, seed: 104 })),
  // 打响指：画面 + 麦克风的「啪」（回放文件里的 audio 数组）
  'snap_valid.json': () => { const seq = S.snap({ start: 300, seed: 107 }); return { frames: [...S.empty({ durationMs: 250 }), ...seq.frames], audio: seq.audio }; },
  // 只有声音（拍手），手只是随便动 → 不应该开灯
  'claps_only.json': () => ({ frames: S.randomMotion({ durationMs: 3000, seed: 108 }), audio: [{ t: 900, strength: 90 }, { t: 2100, strength: 120 }] }),
  'noise_idle.json': () => S.concat(S.hold({ pose: 'open', durationMs: 1500, drift: 0.01, seed: 105 }), S.randomMotion({ durationMs: 3000, seed: 106 }))
};

/** 合成一段「麦克风声音」：背景噪声 + 几声很短的「啪」（16 位单声道 WAV），给假麦克风播放 */
export function snapWav({ seconds = 6, at = [1.0, 2.5, 4.0, 5.2], seed = 1 } = {}) {
  const sr = 48000, n = sr * seconds, rng = S.createRng(seed);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = rng.gauss(0.002);
  for (const a of at) {
    const i0 = Math.round(a * sr);
    for (let i = i0; i < Math.min(n, i0 + sr / 10); i++) x[i] += rng.gauss(0.3) * Math.exp(-(i - i0) / sr / 0.008);
  }
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  return buf;
}

export default async function globalSetup() {
  mkdirSync('tests/e2e/replays', { recursive: true });
  writeFileSync('tests/e2e/replays/snaps.wav', snapWav());
  mkdirSync('tests/e2e/screenshots', { recursive: true });
  for (const [name, make] of Object.entries(REPLAYS)) {
    const out = make();
    const { frames, audio = [] } = Array.isArray(out) ? { frames: out } : out;
    writeFileSync(`tests/e2e/replays/${name}`, JSON.stringify(S.toRawRecording(frames, { name }, audio)));
  }
}
