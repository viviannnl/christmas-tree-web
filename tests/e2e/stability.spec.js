// 5 分钟稳定性测试（单独运行：npm run test:stability）。
// 循环触发所有特效，每 10 秒采样一次 FPS 和资源数量：
//  - FPS 不能持续下降：最后一分钟的平均 FPS ≥ 第一分钟的 70%
//  - 几何体、贴图、着色器程序、场景物体、监听器数量不能持续增长
//  - JS 堆内存只作参考（不单独依赖它判断泄漏），但增长超过 2 倍视为失败
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openApp, press, perf } from './helpers/app.js';

const DURATION = Number(process.env.STABILITY_MS ?? 5 * 60_000);

test('stability: five minutes of continuous use', async ({ page }) => {
  test.setTimeout(DURATION + 120_000);
  const errors = await openApp(page, '?debug&still');
  const keys = ['l', 's', 'o', 'h', 'o', 'h', 'l', 's'];
  const samples = [];
  const start = Date.now();
  let i = 0, nextSample = 0;
  while (Date.now() - start < DURATION) {
    await press(page, keys[i % keys.length], 400);
    i++;
    if (i % 40 === 0) await press(page, 'r', 200);
    if (Date.now() - start >= nextSample) {
      nextSample += 10_000;
      await page.waitForTimeout(1100); // 等 FPS 统计窗口刷新
      const p = await perf(page);
      samples.push({ t: Math.round((Date.now() - start) / 1000), fps: p.fps, geo: p.renderer.geometries, tex: p.renderer.textures,
        programs: p.renderer.programs, objects: p.sceneObjects, listeners: p.listeners, heap: p.heapMB, snow: p.snowParticles, hearts: p.hearts });
    }
  }
  const avg = (arr) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
  const firstMin = samples.filter((s) => s.t <= 60).map((s) => s.fps);
  const lastMin = samples.filter((s) => s.t >= samples[samples.length - 1].t - 60).map((s) => s.fps);
  const result = { durationS: Math.round((Date.now() - start) / 1000), presses: i, firstMinuteFps: avg(firstMin), lastMinuteFps: avg(lastMin), samples };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/stability.json', JSON.stringify(result, null, 2));
  console.log(`stability: ${result.durationS}s, fps first minute ${result.firstMinuteFps.toFixed(1)} → last minute ${result.lastMinuteFps.toFixed(1)}, ` +
    `geo ${samples[0].geo}→${samples.at(-1).geo}, tex ${samples[0].tex}→${samples.at(-1).tex}, heap ${samples[0].heap}→${samples.at(-1).heap} MB`);

  expect(result.lastMinuteFps).toBeGreaterThanOrEqual(result.firstMinuteFps * 0.7);
  const range = (k) => Math.max(...samples.map((s) => s[k])) - Math.min(...samples.map((s) => s[k]));
  expect(range('geo')).toBeLessThanOrEqual(2);
  expect(range('tex')).toBeLessThanOrEqual(2);
  expect(range('objects')).toBe(0);
  expect(range('listeners')).toBe(0);
  expect(samples.at(-1).programs).toBeLessThanOrEqual(samples[0].programs + 1);
  if (samples[0].heap && samples.at(-1).heap) expect(samples.at(-1).heap).toBeLessThan(samples[0].heap * 2 + 20);
  expect(errors, errors.join('\n')).toEqual([]);
});
