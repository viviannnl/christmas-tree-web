// 16.3 键盘交互、16.4 回放集成（完整手势管线）、16.6 截图
import { test, expect } from '@playwright/test';
import { openApp, press, state, perf, sceneShot, imageStats, imageDiff, expectRendered } from './helpers/app.js';

const SHOTS = 'tests/e2e/screenshots';

test.describe('keyboard interactions (?debug)', () => {
  test('L toggles lights OFF → ON → OFF', async ({ page }) => {
    const errors = await openApp(page);
    expect((await state(page)).lightsOn).toBe(false);
    await press(page, 'l', 1100);
    expect((await state(page)).lightsOn).toBe(true);
    expect((await perf(page)).lights.litFraction).toBeGreaterThan(0.95);   // 0.8 秒动画结束，全部亮起
    await press(page, 'l', 700);
    expect((await state(page)).lightsOn).toBe(false);
    expect((await perf(page)).lights.litFraction).toBeLessThan(0.05);
    const ev = await page.evaluate(() => window.__app.getEvents());
    expect(ev.map((e) => e.type)).toEqual(['lights:toggle', 'lights:toggle']);
    expect(ev.every((e) => e.source === 'keyboard')).toBe(true);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('S starts snow, stops snow, accumulated snow remains', async ({ page }) => {
    const errors = await openApp(page);
    await press(page, 's', 3000);
    let s = await state(page);
    expect(s.snowing).toBe(true);
    const p = await perf(page);
    expect(p.snowParticles).toBeGreaterThan(100);
    expect(p.snowParticles).toBeLessThanOrEqual(3000);
    expect(s.snowAccumulation).toBeGreaterThan(0);
    await press(page, 's', 500);
    s = await state(page);
    expect(s.snowing).toBe(false);
    const acc = s.snowAccumulation;
    await page.waitForTimeout(1500);
    expect((await state(page)).snowAccumulation).toBeCloseTo(acc, 5);  // 停雪后积雪保留，不再增加
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('O (= one stir) wraps the whole garland loop by loop over ~6 s; then O toggles colour without new geometry', async ({ page }) => {
    const errors = await openApp(page);
    await press(page, 'o', 200);
    let s = await state(page);
    expect(s.garlandLoops).toBe(6);                       // 一次就绕满（状态立刻是 6）
    await page.waitForTimeout(2300);
    const mid = await perf(page);
    expect(mid.garland.growing).toBe(true);               // 动画还在一圈一圈地长
    expect(mid.garland.sections).toBeGreaterThanOrEqual(1);
    expect(mid.garland.sections).toBeLessThan(6);
    await press(page, 'o', 200);                          // 长的过程中再搅：只换颜色，不打断动画
    expect((await state(page)).garlandColor).toBe('rainbow');
    await page.waitForTimeout(4500);
    const g6 = await perf(page);
    expect(g6.garland.sections).toBe(6);
    expect(g6.garland.growing).toBe(false);
    await press(page, 'o', 300);
    s = await state(page);
    expect(s.garlandLoops).toBe(6);
    expect(s.garlandColor).toBe('warm');
    const g8 = await perf(page);
    expect(g8.renderer.geometries).toBe(g6.renderer.geometries);   // 没有新建几何体
    expect(g8.sceneObjects).toBe(g6.sceneObjects);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('H releases hearts that disappear after ~3 seconds', async ({ page }) => {
    const errors = await openApp(page);
    await press(page, 'h', 300);
    const n = (await state(page)).heartCount;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(40);
    await expect.poll(async () => (await state(page)).heartCount, { timeout: 4500, intervals: [250] }).toBe(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('R resets everything to the initial state', async ({ page }) => {
    const errors = await openApp(page);
    const before = await perf(page);
    for (const k of ['l', 's', 'o', 'o', 'o', 'h']) await press(page, k, 120);
    await page.waitForTimeout(2500);
    await press(page, 'r', 300);
    const s = await state(page);
    expect(s).toMatchObject({ lightsOn: false, snowing: false, snowAccumulation: 0, garlandLoops: 0, garlandColor: 'warm', starCount: 0, heartCount: 0, events: [] });
    const p = await perf(page);
    expect(p.snowParticles).toBe(0);
    expect(p.hearts).toBe(0);
    expect(p.garland.grownFraction).toBe(0);
    expect(p.lights.litFraction).toBe(0);
    expect(p.listeners).toBe(before.listeners);          // reset 不会重复注册监听
    expect(p.sceneObjects).toBe(before.sceneObjects);    // 也不会多出物体
    // reset 之后一切照常工作
    await press(page, 'l', 1000);
    expect((await state(page)).lightsOn).toBe(true);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('T is reserved for Phase 2 and does nothing', async ({ page }) => {
    const errors = await openApp(page);
    await press(page, 't', 200);
    const s = await state(page);
    expect(s.events).toEqual([]);
    expect(s.starCount).toBe(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

test.describe('replay integration: recorded hands → gestures → bus → effects → state', () => {
  const cases = [
    ['lights_valid.json', (s) => expect(s.lightsOn).toBe(true), ['lights:toggle']],
    ['snow_valid.json', (s) => expect(s.snowing).toBe(true), ['snow:toggle']],
    ['stir_3loops.json', (s) => expect(s.garlandLoops).toBe(6), ['circle:loop']],   // 搅 3 圈 = 一次搅拌 = 灯串绕满
    ['heart_valid.json', (s) => expect(s.events.length).toBe(1), ['heart']],
    ['snap_valid.json', (s) => expect(s.lightsOn).toBe(true), ['lights:toggle']],
    ['claps_only.json', (s) => expect(s.lightsOn).toBe(false), []],
    ['noise_idle.json', (s) => expect(s.events).toEqual([]), []]
  ];
  for (const [file, check, types] of cases) {
    test(`replay ${file}`, async ({ page }) => {
      const errors = await openApp(page, `?debug&still&replay=tests/e2e/replays/${file}`);
      // 回放是按真实时间播放的，不会瞬间灌完
      const early = await page.evaluate(() => window.__app.getCameraStatus());
      expect(early.mode).toBe('replay');
      expect(early.frame).toBeLessThan(early.totalFrames);
      await page.waitForFunction(() => window.__app.getCameraStatus().status === 'replay-finished', null, { timeout: 30_000 });
      const s = await state(page);
      check(s);
      const ev = await page.evaluate(() => window.__app.getEvents());
      expect(ev.map((e) => e.type)).toEqual(types);
      expect(ev.every((e) => e.source === 'replay')).toBe(true);   // 事件来自回放 → 手势检测，而不是直接发出
      expect(errors, errors.join('\n')).toEqual([]);
    });
  }

  test('replay at 2x finishes about twice as fast; invalid file is handled safely', async ({ page }) => {
    const errors = await openApp(page, '?debug&still&replay=tests/e2e/replays/stir_3loops.json&speed=2');
    const t0 = Date.now();
    await page.waitForFunction(() => window.__app.getCameraStatus().status === 'replay-finished', null, { timeout: 30_000 });
    const elapsed = Date.now() - t0;
    expect((await state(page)).garlandLoops).toBe(6);
    expect(elapsed).toBeLessThan(3500); // 1x 时大约 3.6 秒
    expect(errors, errors.join('\n')).toEqual([]);

    const errors2 = await openApp(page, '?debug&still&replay=tests/e2e/replays/does-not-exist.json');
    await page.waitForFunction(() => window.__app.getCameraStatus().status === 'error', null, { timeout: 10_000 });
    await press(page, 'l', 200);
    expect((await state(page)).lightsOn).toBe(true);
    expect(errors2.filter((e) => !/404|Failed to load resource/.test(e))).toEqual([]);
  });
});

test('screenshots: each effect renders and differs from the initial tree', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openApp(page, '?debug&still');
  await page.waitForTimeout(800);
  const shots = {};
  shots.initial = await sceneShot(page, `${SHOTS}/1-initial.png`);

  await press(page, 'l', 1200);
  shots.lights = await sceneShot(page, `${SHOTS}/2-lights-on.png`);

  await press(page, 's', 4500);
  shots.snow = await sceneShot(page, `${SHOTS}/3-snowfall.png`);
  await press(page, 's', 50);

  await press(page, 'r', 300);
  await press(page, 'l', 1000);
  await press(page, 'o', 3300);   // 一次搅拌，大约绕到第 3 圈时截图
  shots.garland = await sceneShot(page, `${SHOTS}/4-garland-growth.png`);

  await page.waitForTimeout(3500); // 等绕满
  await press(page, 'o', 1200);
  expect((await state(page)).garlandColor).toBe('rainbow');
  shots.rainbow = await sceneShot(page, `${SHOTS}/5-rainbow-garland.png`);

  await press(page, 'r', 300);
  await press(page, 'h', 900);
  shots.hearts = await sceneShot(page, `${SHOTS}/6-floating-hearts.png`);

  const report = {};
  for (const [name, buf] of Object.entries(shots)) {
    const st = await imageStats(page, buf);
    expectRendered(st, name);
    report[name] = { mean: Math.round(st.mean), std: Math.round(st.std) };
    if (name !== 'initial') {
      const d = await imageDiff(page, shots.initial, buf);
      report[name].changed = Math.round(d.changedFrac * 1000) / 10;
      expect(d.changedFrac, `${name} should differ from the initial tree`).toBeGreaterThan(0.005);
    }
  }
  console.log('screenshot stats', JSON.stringify(report));
  expect(errors, errors.join('\n')).toEqual([]);
});
