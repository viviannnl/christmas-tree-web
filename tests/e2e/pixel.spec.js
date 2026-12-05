// 像素风格（?style=pixel）：页面能打开、画面不是空的、开灯前后画面不一样、没有报错
import { test, expect } from '@playwright/test';
import { openApp, perf, sceneShot, imageStats, imageDiff, expectRendered } from './helpers/app.js';

test('pixel style: loads, renders, lights-on differs from base, no errors', async ({ page }) => {
  const errors = await openApp(page, '?style=pixel&still&nocam');
  await page.waitForFunction(() => window.__app.getPerformance().pixel?.ready === true, null, { timeout: 30_000 });
  await page.waitForTimeout(800);
  const p = await perf(page);
  expect(p.style).toBe('pixel');
  expect(p.pixel.active).toBe(true);
  expect(p.renderer.calls).toBe(0);   // 像素风格时不渲染 3D

  // 铺满全屏（没有黑边），树的位置是用 3D 镜头投影出来的（和别的风格一样大，方便无缝剪辑）
  await page.waitForFunction(() => window.__app.getPerformance().pixel?.layout, null, { timeout: 15_000 });
  await page.waitForTimeout(1500);   // 镜头就位后会按投影重建一次
  const cover = await page.evaluate(() => { const r = document.getElementById('pixel-tree').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight }; });
  expect(cover.l).toBeLessThanOrEqual(0); expect(cover.t).toBeLessThanOrEqual(0);
  expect(cover.r).toBeGreaterThanOrEqual(cover.w); expect(cover.b).toBeGreaterThanOrEqual(cover.h);
  const L = (await perf(page)).pixel.layout;
  expect(L.base - L.top, 'tree height from the 3D camera').toBeGreaterThan(50);

  // 换窗口大小：重建以后还是铺满、画面还在动（以前换 canvas 的 bug 会让画面停住）
  await page.setViewportSize({ width: 900, height: 1000 });
  await page.waitForTimeout(2500);
  const cover2 = await page.evaluate(() => { const r = document.getElementById('pixel-tree').getBoundingClientRect(); return r.right >= innerWidth && r.bottom >= innerHeight && document.querySelectorAll('#pixel-tree').length; });
  expect(cover2).toBe(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(2500);

  const base = await sceneShot(page, 'tests/e2e/screenshots/pixel-base.png');
  expectRendered(await imageStats(page, base), 'pixel base');

  await page.keyboard.press('l');
  await page.waitForTimeout(2500);   // 小灯从上往下一颗颗亮
  const lit = await sceneShot(page, 'tests/e2e/screenshots/pixel-lights.png');
  const d = await imageDiff(page, base, lit);
  expect(d.changedFrac, 'lights-on frame should differ from base').toBeGreaterThan(0.01);

  // V 切回原版 3D：像素画布藏起来
  await page.keyboard.press('v');
  await page.waitForTimeout(300);
  expect((await perf(page)).style).toBe('original');
  expect((await perf(page)).pixel.active).toBe(false);
  expect(errors, errors.join('\n')).toEqual([]);
});
