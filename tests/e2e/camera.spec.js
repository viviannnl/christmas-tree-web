// 16.2 摄像头小窗 + 16.5 拒绝摄像头权限
import { test, expect } from '@playwright/test';
import { openApp, press, state, camera, imageStats, expectRendered } from './helpers/app.js';

test('camera panel: placement, ~280px, aspect ratio, mirrored, C toggles', async ({ page }) => {
  const errors = await openApp(page, '?still');
  const panel = page.locator('#camera-panel');

  // 假摄像头的视频流到了
  await page.waitForFunction(() => document.getElementById('camera-video').videoWidth > 0, null, { timeout: 20_000 });
  const v = await page.evaluate(() => {
    const video = document.getElementById('camera-video');
    const r = document.getElementById('camera-panel').getBoundingClientRect();
    return { vw: video.videoWidth, vh: video.videoHeight, w: r.width, h: r.height, right: innerWidth - r.right, bottom: innerHeight - r.bottom,
      transform: getComputedStyle(video).transform, radius: getComputedStyle(document.getElementById('camera-panel')).borderRadius };
  });
  expect(v.w).toBeGreaterThan(270);
  expect(v.w).toBeLessThan(290);
  expect(Math.abs(v.w / v.h - v.vw / v.vh)).toBeLessThan(0.03);   // 保持视频原始宽高比
  expect(v.right).toBeLessThan(40);
  expect(v.bottom).toBeLessThan(40);
  expect(v.transform).toBe('matrix(-1, 0, 0, 1, 0, 0)');           // 水平镜像
  expect(parseFloat(v.radius)).toBeGreaterThan(6);
  // 普通模式下视频上面没有任何叠加画布
  await expect(page.locator('#camera-debug-overlay')).toHaveCount(0);

  await press(page, 'c', 450);
  await expect(panel).toHaveClass(/hidden/);
  expect((await camera(page)).panelVisible).toBe(false);
  expect(await panel.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
  await press(page, 'c', 450);
  await expect(panel).not.toHaveClass(/hidden/);
  expect((await camera(page)).panelVisible).toBe(true);

  expect(errors, errors.join('\n')).toEqual([]);
});

test('camera + MediaPipe start with the fake device (status reaches running)', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openApp(page, '?debug&still');
  await page.waitForFunction(() => ['running', 'error'].includes(window.__app.getCameraStatus().status), null, { timeout: 90_000 });
  const cam = await camera(page);
  expect(cam.status, `MediaPipe failed: ${cam.failure}`).toBe('running');
  expect(['GPU', 'CPU']).toContain(cam.delegate);
  // 识别循环在跑（假摄像头画面里没有手，所以不会有事件）
  await page.waitForTimeout(2500);
  const cam2 = await camera(page);
  expect(cam2.recognitionFps).toBeGreaterThan(0);
  // 调试模式下有独立的骨架画布叠在视频上
  await expect(page.locator('#camera-debug-overlay')).toHaveCount(1);
  expect((await state(page)).events).toEqual([]);
  expect(errors, errors.join('\n')).toEqual([]);
});

for (const [name, errName] of [['denied', 'NotAllowedError'], ['missing device', 'NotFoundError']]) {
  test(`camera ${name}: tree renders, camera panel hidden (no text), keyboard still works`, async ({ page }) => {
    await page.addInitScript((n) => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('simulated', n));
    }, errName);
    const errors = await openApp(page, '?still');
    await expect(page.locator('#camera-panel')).toHaveClass(/unavailable/);   // 摄像头小窗整个隐藏
    await expect(page.locator('#camera-panel')).toBeHidden();
    await expect(page.locator('body')).not.toContainText(errName);          // 不显示浏览器原始报错

    const shot = await page.screenshot();
    expectRendered(await imageStats(page, shot), `tree with camera ${name}`);

    await press(page, 'l');
    await press(page, 's');
    await press(page, 'o');
    await press(page, 'h');
    const s = await state(page);
    expect(s).toMatchObject({ lightsOn: true, snowing: true, garlandLoops: 6 });
    expect(s.heartCount).toBeGreaterThan(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}
