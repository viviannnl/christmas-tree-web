// E2E 公用工具：打开页面并收集报错、等待就绪、读状态、分析截图像素。
import { expect } from '@playwright/test';

// MediaPipe 会用 console.error 打印普通信息（比如 "INFO: Created TensorFlow Lite XNNPACK delegate for CPU."），不算错误
const BENIGN = [/INFO: Created TensorFlow Lite/i, /favicon\.ico/i];

/** 打开应用，返回收集到的错误数组（未捕获异常 + 真正的 console.error） */
export async function openApp(page, query = '?debug&still', { waitReady = true } = {}) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (BENIGN.some((re) => re.test(text))) return;
    errors.push(`console.error: ${text}`);
  });
  // 3D 入场动画（从黑暗里亮起来）会让刚打开时的截图很暗：测试默认不播（query 里自己写了 intro= 的除外）
  if (!/[?&]intro=/.test(query)) query += (query.includes('?') ? '&' : '?') + 'intro=0';
  await page.goto(`/${query}`);
  if (waitReady) await waitReady_(page);
  return errors;
}

async function waitReady_(page) {
  await page.waitForFunction(() => window.__app?.isReady?.() === true, null, { timeout: 45_000 });
  // 加载画面淡出需要 0.9 秒，等它完全移除再截图
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 5_000 });
}
export { waitReady_ as waitReady };

export const state = (page) => page.evaluate(() => window.__app.getState());
export const perf = (page) => page.evaluate(() => window.__app.getPerformance());
export const camera = (page) => page.evaluate(() => window.__app.getCameraStatus());

/** 按键（等一帧，让事件处理完） */
export async function press(page, key, wait = 60) {
  await page.keyboard.press(key);
  await page.waitForTimeout(wait);
}

/** 只截 3D 画面：临时隐藏界面层（提示、调试面板、摄像头小窗） */
export async function sceneShot(page, path) {
  await page.addStyleTag({ content: '#ui{visibility:hidden !important}' }).then((h) => h.evaluate((el) => { el.dataset.shot = '1'; }));
  const buf = await page.screenshot({ path });
  await page.evaluate(() => document.querySelectorAll('style[data-shot]').forEach((s) => s.remove()));
  return buf;
}

/** 在浏览器里解码 PNG，统计亮度分布 */
export async function imageStats(page, buf) {
  return page.evaluate(async (b64) => {
    const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
    const bmp = await createImageBitmap(blob);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
    let sum = 0, sum2 = 0, black = 0, white = 0;
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      sum += l; sum2 += l * l;
      if (l < 12) black++;
      if (l > 243) white++;
    }
    const mean = sum / n;
    return { width: bmp.width, height: bmp.height, mean, std: Math.sqrt(Math.max(0, sum2 / n - mean * mean)), blackFrac: black / n, whiteFrac: white / n };
  }, buf.toString('base64'));
}

/** 两张图的差异：平均每像素差多少（0~255），以及明显变化的像素占比 */
export async function imageDiff(page, a, b) {
  return page.evaluate(async ([x, y]) => {
    const load = async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d');
      g.drawImage(bmp, 0, 0);
      return g.getImageData(0, 0, bmp.width, bmp.height).data;
    };
    const [p, q] = await Promise.all([load(x), load(y)]);
    if (p.length !== q.length) return { meanDiff: 255, changedFrac: 1 };
    let sum = 0, changed = 0;
    for (let i = 0; i < p.length; i += 4) {
      const d = (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2])) / 3;
      sum += d;
      if (d > 30) changed++;
    }
    return { meanDiff: sum / (p.length / 4), changedFrac: changed / (p.length / 4) };
  }, [a.toString('base64'), b.toString('base64')]);
}

/** 截图不能全黑、不能全白、要有内容 */
export function expectRendered(stats, label) {
  expect(stats.blackFrac, `${label}: completely black`).toBeLessThan(0.98);
  expect(stats.whiteFrac, `${label}: completely white`).toBeLessThan(0.9);
  expect(stats.std, `${label}: no visible content`).toBeGreaterThan(8);
}
