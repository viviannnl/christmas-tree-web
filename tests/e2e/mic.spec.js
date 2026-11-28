// 麦克风（打响指）：用 Chromium 的「假麦克风」播放一段合成的「啪啪」声（global-setup 生成 snaps.wav）。
// 检查：麦克风能启动、AudioWorklet 能听到「啪」；但假摄像头里没有手，所以灯不能被打开（必须声音 + 画面一起）。
import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { openApp } from './helpers/app.js';

test.use({
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${resolve('tests/e2e/replays/snaps.wav')}`,
      '--enable-webgl', '--use-gl=angle', '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required'
    ]
  }
});

test('mic: hears snaps through the AudioWorklet, but sound alone never toggles the lights', async ({ page }) => {
  const errors = await openApp(page, '?debug&still');
  await page.waitForFunction(() => window.__app.getCameraStatus().mic?.status === 'running', null, { timeout: 40_000 });
  await page.waitForFunction(() => window.__app.getCameraStatus().mic.onsets >= 2, null, { timeout: 20_000 });
  const s = await page.evaluate(() => window.__app.getState());
  expect(s.lightsOn).toBe(false);
  expect(await page.evaluate(() => window.__app.getEvents().filter((e) => e.type === 'lights:toggle').length)).toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
});
