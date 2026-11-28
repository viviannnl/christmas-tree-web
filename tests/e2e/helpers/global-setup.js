// E2E 开始前：用 tests/unit/synth.js 生成回放文件（原始 MediaPipe 坐标），放到 tests/e2e/replays/。
import { mkdirSync, writeFileSync } from 'node:fs';
import * as S from '../../unit/synth.js';

export const REPLAYS = {
  'lights_valid.json': () => S.concat(S.empty({ durationMs: 300 }), S.fistToOpen({ delayMs: 450, seed: 101 })),
  'snow_valid.json': () => S.concat(S.empty({ durationMs: 300 }), S.swipe({ dy: 0.38, durationMs: 260, y: 0.3, seed: 102 })),
  'circle_3loops.json': () => S.concat(S.empty({ durationMs: 300 }), S.circle({ loops: 3, loopMs: 900, seed: 103 })),
  'heart_valid.json': () => S.concat(S.empty({ durationMs: 300 }), S.heart({ holdMs: 700, seed: 104 })),
  'noise_idle.json': () => S.concat(S.hold({ pose: 'open', durationMs: 1500, drift: 0.01, seed: 105 }), S.randomMotion({ durationMs: 3000, seed: 106 }))
};

export default async function globalSetup() {
  mkdirSync('tests/e2e/replays', { recursive: true });
  mkdirSync('tests/e2e/screenshots', { recursive: true });
  for (const [name, make] of Object.entries(REPLAYS)) {
    writeFileSync(`tests/e2e/replays/${name}`, JSON.stringify(S.toRawRecording(make(), { name })));
  }
}
