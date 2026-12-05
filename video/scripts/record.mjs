// 录制宣传片的画面：打开网页的拍片模式（?film），一帧一帧推进时间并截图。
//
//   node video/scripts/record.mjs                       全片：video/public/frames/ 下的 jpg（快转时每帧录 4 / 8 张，用来做动态模糊）
//   node video/scripts/record.mjs --at 1,3.5,8.2 --out renders/film   只截这几个时间点（检查用），再拼一张总览图
//   选项：--width 1920 --height 1080 --url http://localhost:8000/ --from 0 --to 40
//
// 需要 8000 端口开着本地服务器（python3 -m http.server 8000）。每次都是全新的浏览器，不会用到缓存的旧 js。
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const W = +opt('width', 1920), H = +opt('height', 1080);
const base = opt('url', 'http://localhost:8000/');
const at = opt('at', null);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.resolve(opt('out', at ? 'renders/film' : path.join(ROOT, 'public/frames')));
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/XNNPACK/.test(m.text())) errors.push(m.text()); });
await page.goto(base + '?film', { waitUntil: 'load' });
await page.waitForFunction(() => window.__film, null, { timeout: 60000 });
await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 10000 }).catch(() => {});
await page.evaluate(() => document.fonts?.ready);
await page.addStyleTag({ content: '#ui{visibility:hidden !important} #loading{display:none !important}' });
const FILM = await page.evaluate(() => window.__film.FILM);

async function shot(t, file) {
  await page.evaluate((x) => window.__film.seek(x), t);
  await page.screenshot({ path: file, type: 'jpeg', quality: 93 });
}

if (at) {
  const times = at.split(',').map(Number).sort((a, b) => a - b);
  const files = [];
  for (const t of times) {
    const f = path.join(out, `t${t.toFixed(2).padStart(6, '0')}.jpg`);
    await shot(t, f); files.push(f);
    console.log(t, await page.evaluate(() => window.__film.style));
  }
} else {
  // 全片：30 fps；快转的时候每帧录 4 张（120 fps 的时间点），在 Remotion 里平均 = 动态模糊
  const from = +opt('from', 0), to = +opt('to', FILM.duration);
  // 每帧录几张：普通 1 张；快转 4 张；两圈的飞速快转 8 张（240 fps 的时间点，平均起来 = 动态模糊）
  const subsAt = (t) => Math.max(1, ...FILM.spins.filter(([s, e]) => t >= s - 0.05 && t <= e + 0.05).map(([, , turns = 1]) => (turns > 1 ? 8 : 4)));
  const t0 = Date.now();
  let n = 0;
  for (let f = Math.round(from * FILM.fps); f < Math.round(to * FILM.fps); f++) {
    const subs = subsAt(f / FILM.fps);
    for (let k = 0; k < subs; k++) {
      const q = f * 8 + k * (8 / subs);                      // 240 fps 网格上的编号
      await shot(q / 240, path.join(out, `q${String(q).padStart(5, '0')}.jpg`));
      n++;
    }
    if (f % 30 === 0) console.log(`${(f / FILM.fps).toFixed(1)} s  (${n} 张, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  fs.writeFileSync(path.join(ROOT, 'src/film.json'), JSON.stringify(FILM, null, 2));
}
if (errors.length) console.log('page errors:', [...new Set(errors)].slice(0, 5));
await browser.close();
