// 16.1 首次加载
import { test, expect } from '@playwright/test';
import { openApp, perf, state, imageStats, expectRendered } from './helpers/app.js';

test('loads: no errors, __app exists, GLB loaded, canvas rendered, camera panel bottom-right', async ({ page }) => {
  const errors = await openApp(page, '?still');

  // window.__app 存在，且是只读的
  const api = await page.evaluate(() => ({
    keys: Object.keys(window.__app),
    frozen: Object.isFrozen(window.__app),
    stateFrozen: Object.isFrozen(window.__app.getState()),
    mutationIgnored: (() => { const s = window.__app.getState(); try { s.lightsOn = true; } catch { /* frozen */ } return window.__app.getState().lightsOn === false; })()
  }));
  expect(api.keys).toEqual(expect.arrayContaining(['getState', 'getEvents', 'getPerformance', 'getCameraStatus']));
  expect(api.frozen).toBe(true);
  expect(api.stateFrozen).toBe(true);
  expect(api.mutationIgnored).toBe(true);

  // GLB 已加载：灯泡被灯光特效接管（450 颗），场景里有三角形在画
  const p = await perf(page);
  expect(p.lights.bulbs).toBeGreaterThan(400);
  expect(p.renderer.triangles).toBeGreaterThan(50_000);
  expect(p.renderer.calls).toBeGreaterThan(5);

  // 初始状态
  const s = await state(page);
  expect(s).toMatchObject({ lightsOn: false, snowing: false, garlandLoops: 0, garlandColor: 'warm', starCount: 0, heartCount: 0 });

  // 画面不是空白
  await page.waitForTimeout(800);
  const shot = await page.screenshot({ path: 'tests/e2e/screenshots/00-page-initial.png' });
  expectRendered(await imageStats(page, shot), 'initial page');

  // 摄像头小窗在右下角
  const box = await page.locator('#camera-panel').boundingBox();
  const vp = page.viewportSize();
  expect(box).not.toBeNull();
  expect(box.x + box.width).toBeGreaterThan(vp.width - 60);
  expect(box.y + box.height).toBeGreaterThan(vp.height - 60);
  expect(box.x).toBeGreaterThan(vp.width / 2);
  expect(box.y).toBeGreaterThan(vp.height / 2);

  // 加载提示已经消失
  await expect(page.locator('#loading')).toHaveCount(0, { timeout: 5000 });
  expect(errors, errors.join('\n')).toEqual([]);
});

test('no text on screen: no hint cards, no trigger messages, empty loading screen', async ({ page }) => {
  const errors = await openApp(page, '?still');
  await expect(page.locator('.hint, .toast, .camera-message')).toHaveCount(0);
  for (const k of ['l', 's', 'o', 'h']) await page.keyboard.press(k);
  await page.waitForTimeout(600);
  const text = await page.evaluate(() => [...document.querySelectorAll('body *')]
    .filter((el) => !['SCRIPT', 'STYLE'].includes(el.tagName) && el.offsetParent !== null)
    .map((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(''))
    .join(''));
  expect(text).toBe('');
  expect(errors, errors.join('\n')).toEqual([]);
});
