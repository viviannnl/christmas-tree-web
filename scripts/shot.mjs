// 开发用截图工具：开一个全新的 Chromium（不用缓存、假摄像头），按顺序执行按键，截图。
// 用法：node scripts/shot.mjs <输出.png> "<步骤>"   步骤例子："l 900 s 14000 o 1100"（字母=按键，数字=等待毫秒）
// 需要 8000 端口上开着本地服务器。
import { chromium } from '@playwright/test';
const [out = 'shot.png', steps = '', url = 'http://localhost:8000/?still'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-gl=angle', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(url);
await page.waitForFunction(() => window.__app?.isReady?.(), null, { timeout: 30000 });
await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 5000 });
await page.addStyleTag({ content: '#ui{visibility:hidden !important}' });
for (const s of steps.split(/\s+/).filter(Boolean)) {
  if (/^\d+$/.test(s)) await page.waitForTimeout(Number(s));
  else await page.keyboard.press(s);
}
await page.screenshot({ path: out });
console.log(JSON.stringify(await page.evaluate(() => { const p = window.__app.getPerformance(); return { fps: p.fps, snow: p.snow, garland: p.garland, tris: p.renderer.triangles, calls: p.renderer.calls }; })));
await browser.close();
