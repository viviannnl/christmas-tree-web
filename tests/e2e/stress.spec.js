// 16.7 压力测试：60 秒内反复触发所有第一阶段特效，检查数量上限和资源有没有持续增长。
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openApp, press, perf } from './helpers/app.js';

test('stress: 60 seconds of repeated effects stays bounded', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = await openApp(page, '?debug&still');
  const base = await perf(page);
  const keys = ['l', 's', 'o', 'h', 'h', 'o', 'l', 's', 'h'];
  const samples = [];
  const start = Date.now();
  let i = 0, max = { snow: 0, hearts: 0, loops: 0, events: 0 };
  while (Date.now() - start < 60_000) {
    await press(page, keys[i % keys.length], 120);
    i++;
    if (i % 60 === 0) await press(page, 'r', 120); // 偶尔重置
    if (i % 10 === 0) {
      const [p, s] = await Promise.all([perf(page), page.evaluate(() => window.__app.getState())]);
      samples.push({ t: Date.now() - start, fps: p.fps, geo: p.renderer.geometries, tex: p.renderer.textures, programs: p.renderer.programs,
        objects: p.sceneObjects, listeners: p.listeners, heap: p.heapMB, snow: p.snowParticles, hearts: p.hearts });
      max = { snow: Math.max(max.snow, p.snowParticles), hearts: Math.max(max.hearts, p.hearts), loops: Math.max(max.loops, s.garlandLoops), events: Math.max(max.events, s.events.length) };
      expect(p.snowParticles).toBeLessThanOrEqual(3000);
      expect(p.hearts).toBeLessThanOrEqual(40);
      expect(s.garlandLoops).toBeLessThanOrEqual(6);
      expect(s.events.length).toBeLessThanOrEqual(10);
      expect((await page.evaluate(() => window.__app.getEvents())).length).toBeLessThanOrEqual(10);
    }
  }
  const last = samples[samples.length - 1];
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/stress.json', JSON.stringify({ base: { geo: base.renderer.geometries, tex: base.renderer.textures, objects: base.sceneObjects, listeners: base.listeners }, max, presses: i, samples }, null, 2));

  // 资源数量不增长（几何体、贴图、着色器程序、场景物体、监听器）
  // 几何体/贴图：Bloom 和雪地在第一次用到时会创建少量 GPU 资源，所以允许比初始多一点点，但整个过程中不能持续增加
  const geoSeries = samples.map((s) => s.geo), texSeries = samples.map((s) => s.tex);
  expect(Math.max(...geoSeries) - Math.min(...geoSeries)).toBeLessThanOrEqual(2);
  expect(Math.max(...texSeries) - Math.min(...texSeries)).toBeLessThanOrEqual(2);
  expect(last.programs).toBeLessThanOrEqual(samples[0].programs + 1);
  expect(new Set(samples.map((s) => s.objects)).size).toBe(1);
  expect(new Set(samples.map((s) => s.listeners))).toEqual(new Set([base.listeners]));
  expect(errors, errors.join('\n')).toEqual([]);
  console.log(`stress: ${i} key presses, max ${JSON.stringify(max)}, geo ${base.renderer.geometries}→${last.geo}, tex ${base.renderer.textures}→${last.tex}, heap ${samples[0].heap}→${last.heap} MB, fps ${samples[0].fps}→${last.fps}`);
});
