// 真实录制数据测试：扫描 tests/fixtures/*.json，按文件名推断期望的事件和次数。
// 没有录制文件时，整组测试标记为 SKIPPED（不会算作通过）。
//
// 文件名规则：<手势>_<期望>_<编号>.json
//   手势：lights / snap / snow / stir（circle 也可以）/ heart / noise（snap 录制文件里有麦克风的 audio 数组）
//   期望：valid → 1 次；3loops / 2x / 3 → 对应次数；其他词（half, upward, slow, invalid…）→ 0 次
//   noise_*：任何事件都不能出现

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createGestureEngine, toGestureFrame } from '../../js/gestures/index.js';
import { runEngine } from './synth.js';

const DIR = 'tests/fixtures';
const TYPE = { lights: 'lights:toggle', snap: 'lights:toggle', snow: 'snow:toggle', stir: 'circle:loop', circle: 'circle:loop', heart: 'heart' };

export function expectationFromName(name) {
  const [kind, what = ''] = name.replace(/\.json$/, '').split('_');
  if (kind === 'noise') return { type: null, count: 0 };
  const type = TYPE[kind];
  if (!type) return null;
  if (what === 'valid') return { type, count: 1 };
  const m = what.match(/^(\d+)(loops?|x|times)?$/);
  if (m) return { type, count: Number(m[1]) };
  return { type, count: 0 };
}

const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.json')).sort() : [];

test('fixtures: filename convention parser', () => {
  assert.deepEqual(expectationFromName('circle_3loops_01.json'), { type: 'circle:loop', count: 3 });
  assert.deepEqual(expectationFromName('circle_half_01.json'), { type: 'circle:loop', count: 0 });
  assert.deepEqual(expectationFromName('lights_valid_01.json'), { type: 'lights:toggle', count: 1 });
  assert.deepEqual(expectationFromName('snow_upward_01.json'), { type: 'snow:toggle', count: 0 });
  assert.deepEqual(expectationFromName('noise_idle_01.json'), { type: null, count: 0 });
  assert.deepEqual(expectationFromName('snap_valid_01.json'), { type: 'lights:toggle', count: 1 });
  assert.equal(expectationFromName('readme.json'), null);
});

if (files.length === 0) {
  test('fixtures: real recorded hand data', { skip: 'no recordings in tests/fixtures/ yet — see tests/fixtures/README.md' }, () => {});
} else {
  for (const f of files) {
    const exp = expectationFromName(f);
    test(`fixture ${f}`, { skip: exp ? false : 'filename does not follow the naming convention' }, () => {
      const data = JSON.parse(readFileSync(join(DIR, f), 'utf8'));
      assert.ok(Array.isArray(data.frames), 'recording must contain frames[]');
      const engine = createGestureEngine();
      const counts = {};
      const frames = data.frames.map(toGestureFrame).filter(Boolean);
      const audio = Array.isArray(data.audio) ? data.audio.filter((a) => Number.isFinite(a?.t)) : [];
      for (const e of runEngine(engine, frames, audio)) counts[e.type] = (counts[e.type] ?? 0) + 1;
      if (exp.type === null) assert.deepEqual(counts, {}, `noise recording triggered ${JSON.stringify(counts)}`);
      else assert.equal(counts[exp.type] ?? 0, exp.count, `${f}: expected ${exp.count}× ${exp.type}, got ${JSON.stringify(counts)}`);
    });
  }
}
