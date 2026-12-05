// 像素风格（V 键 / ?style=pixel）：用 pixelcore 引擎（js/pixelcore/，从 pixelcore skill 原样复制，MIT）画的像素画圣诞树。
//
// 画面是一叠「平面」（从远到近）：
//   天空（深蓝紫渐变 + 星星；银河用户看过后不要了，SHOW_GALAXY = false）
//   → 远山（雪山）→ 远处一排小云杉 → 中间的云杉林（圣诞树正后方留空）→ 左右两棵框住画面的大树
//   → 雪地 + 圣诞树（金球、小灯、树顶星星）+ 暖色礼物（红 / 金 / 粉 / 橙）。越远越蓝、越淡（引擎的分层雾）。
// 光是算出来的（不是画上去的）：很弱的月光、星星的光、开灯后树里的暖光和小灯的光，都是引擎的真实光源。
// 每个像素都是整像素；动画按整像素、分段（held steps）走；随机数都用固定种子。
//
// 和别的风格一样：每帧 sync({ state, garland }) + update(dt)，比心事件调 heart()，R 调 reset()。
// 五个状态：平时（关灯，星星微微发光）/ 开灯（小灯从上往下亮，星星变亮，树被照暖）/ 下雪（雪变密，树上和地上积雪变多）/
// 灯带（金色发光光带按 garland 0→1 螺旋长上去；rainbow 时光带和小灯变彩色）/ 比心（粉色像素爱心飘上去慢慢消失，小灯变粉几秒）。
// 状态可以叠加；切换都有过渡（一颗一颗地变，不是一下子跳）。
//
// 引擎在第一次切到像素风格时才加载（动态 import），不影响其它风格的加载速度。
// ?pxdebug：把网址参数交给引擎（可以用 &view=albedo / light / normal 看引擎的调试画面，window.__px 可用）。

const TAU = Math.PI * 2;
const SHORT_SIDE = 270;            // 画面短边大约多少个「像素画像素」（一个像素画像素 = 屏幕上 N×N 个真像素，N 是整数）

export function createPixelTree({ camera, container = document.body } = {}) {
  const cv = document.createElement('canvas');
  cv.id = 'pixel-tree';
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;display:none;z-index:0;image-rendering:pixelated;background:#05040f';
  container.appendChild(cv);

  // ---------- 和手势模式连起来的状态（引擎每帧读它） ----------
  const st = {
    t: 0,
    lightsOn: false, lightsAt: -99, glow: 0,     // glow：树里暖光 0~1（平滑）
    snowTarget: 0, snow: 0,                       // 下雪程度 0~1（平滑）
    garland: 0, rainbow: false, rainbowAt: -99, rainbowMix: 0,
    loveUntil: -99, love: 0,
    hearts: [],
    heartSeq: 0,
    azimuth: 0,
  };

  if (new URLSearchParams(location.search).has('pxdebug')) window.__pixelState = st;   // 调试：控制台里看状态
  let app = null, loading = null, active = false, disposed = false, frameKey = '';

  /** 像素画面多大：短边约 SHORT_SIDE 个像素画像素，整数倍 s 放大。画面比窗口稍大一点（向上取整），
   *  canvas 居中、多出来的边被窗口裁掉 → 永远铺满全屏，没有黑边（以前向下取整，引擎会在四周留黑边） */
  function frameSize() {
    const dpr = window.devicePixelRatio || 1;
    const dw = Math.max(1, Math.round(innerWidth * dpr)), dh = Math.max(1, Math.round(innerHeight * dpr));
    const s = Math.max(1, Math.round(Math.min(dw, dh) / SHORT_SIDE));
    let w = Math.max(64, Math.ceil(dw / s)), h = Math.max(64, Math.ceil(dh / s));
    // canvas 的 CSS 尺寸要是整数，引擎按 clientWidth × dpr 定缓冲区大小 → 让 w×s、h×s 能被 dpr 整除
    if (Number.isInteger(dpr)) { while ((w * s) % dpr) w++; while ((h * s) % dpr) h++; }
    const cssW = (w * s) / dpr, cssH = (h * s) / dpr;
    return { w, h, s, dpr, cssW, cssH, left: Math.floor((innerWidth - cssW) / 2), top: Math.floor((innerHeight - cssH) / 2) };
  }
  function placeCanvas(el, f) {
    el.style.width = f.cssW + 'px'; el.style.height = f.cssH + 'px';
    el.style.left = f.left + 'px'; el.style.top = f.top + 'px';
    el.style.right = 'auto'; el.style.bottom = 'auto';
  }

  // ---------- 和 3D 版对齐（无缝剪辑）：3D 树的树根 (0,0,0) 和树尖 (0,TIP_Y,0) 用真正的 3D 镜头投影到屏幕上，
  // 换算成像素画坐标，像素树就画在同一个位置、同样大小。镜头自动绕树转时这两个点不动；缩放 / 上下转会变 → 重建
  const TIP_Y = 2.95;                 // 3D 树的树尖高度（ASCII、纸艺用的也是这个高度）
  let _v = null;
  function projectTree(f) {
    if (!camera) return null;
    camera.updateMatrixWorld();
    const V = camera.constructor && camera.position.constructor;    // three 的 Vector3（不额外 import three）
    _v = _v || new V();
    const toArt = (y) => {
      _v.set(0, y, 0).project(camera);
      const cssX = (_v.x + 1) / 2 * innerWidth, cssY = (1 - _v.y) / 2 * innerHeight;
      return { x: (cssX - f.left) * f.dpr / f.s, y: (cssY - f.top) * f.dpr / f.s };
    };
    const b = toArt(0), t = toArt(TIP_Y);
    // 页面刚打开时 3D 镜头还在原点（模型没加载好），投影出来是 NaN 或树倒过来 → 先当作没有，等镜头就位后再重建
    if (![b.x, b.y, t.y].every(Number.isFinite) || b.y - t.y < 10) return null;
    return { cx: Math.round(b.x), base: Math.round(b.y), top: Math.round(t.y) };
  }
  const layoutKey = (L) => L ? `${L.cx},${L.top},${L.base}` : '';

  let layout = null, layoutBuilt = '';
  async function build() {
    const f = frameSize(), { w, h } = f;
    frameKey = `${w}x${h}`;
    layout = projectTree(f); layoutBuilt = layoutKey(layout);
    const { createPixelApp } = await import('./pixelScene.js');
    if (disposed) return;
    if (app) { try { app.stop(); app.renderer?.dispose?.(); } catch { /* 旧的引擎已经没了 */ } }
    // 换尺寸时要换一个新 canvas（WebGL 上下文跟着 canvas）
    // 注意：要换掉「现在页面上的那个」canvas（canvasRef.el），不是最早的 cv —— 第二次重建时 cv 已经不在页面上了，
    // replaceWith 什么也不做，新画面根本没放进页面（看到的是停住的旧画面）
    const old = canvasRef.el, fresh = old.cloneNode(false);
    old.replaceWith(fresh);
    canvasRef.el = fresh;
    const pxdebug = new URLSearchParams(location.search).has('pxdebug');
    placeCanvas(fresh, f);
    app = await createPixelApp({ canvas: fresh, width: w, height: h, scale: f.s, layout, st, params: pxdebug ? location.search : '', pageContract: pxdebug });
    if (disposed) { app.stop(); return; }
    fresh.style.display = active ? 'block' : 'none';
    if (active) app.start();
  }
  const canvasRef = { el: cv };

  function ensure() {
    if (!loading) loading = build().catch((err) => { console.error('[pixel] failed to start', err); loading = null; });
    return loading;
  }

  let resizeTimer = 0;
  function onResize() {
    if (!app) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const { w, h } = frameSize();
      if (`${w}x${h}` !== frameKey) loading = build().catch((err) => console.error('[pixel] resize failed', err));
    }, 250);
  }
  // 镜头缩放 / 上下转动让 3D 树在屏幕上变大变小 → 停下来 0.3 秒后按新位置重建（差 2 个像素画像素以内不管）
  let relayoutTimer = 0;
  function checkLayout() {
    if (!app || !active) return;
    const L = projectTree(frameSize());
    if (!L) return;
    if (layout && (Math.abs(L.cx - layout.cx) <= 2 && Math.abs(L.top - layout.top) <= 2 && Math.abs(L.base - layout.base) <= 2)) { clearTimeout(relayoutTimer); relayoutTimer = 0; return; }
    if (relayoutTimer) return;
    relayoutTimer = setTimeout(() => { relayoutTimer = 0; loading = build().catch((err) => console.error('[pixel] relayout failed', err)); }, 300);
  }
  addEventListener('resize', onResize);

  function sync({ state, garland }) {
    if (state.lightsOn !== st.lightsOn) {
      st.lightsOn = state.lightsOn;
      st.lightsAt = st.t;
    }
    st.snowTarget = state.snowing ? 1 : 0;
    st.garland = Math.max(0, Math.min(1, garland || 0));
    const rb = state.garlandColor === 'rainbow';
    if (rb !== st.rainbow) { st.rainbow = rb; st.rainbowAt = st.t; }
  }

  function heart() {
    st.loveUntil = st.t + 4;
    for (let i = 0; i < 6; i++) st.hearts.push({ t0: st.t + i * 0.22, k: st.heartSeq++ });
  }

  function reset() {
    st.lightsOn = false; st.lightsAt = -99; st.glow = 0;
    st.snowTarget = 0; st.snow = 0;
    st.garland = 0; st.rainbow = false; st.rainbowAt = -99; st.rainbowMix = 0;
    st.loveUntil = -99; st.love = 0; st.hearts.length = 0;
  }

  return {
    get canvas() { return canvasRef.el; },
    get active() { return active; },
    get app() { return app; },
    get ready() { return !!app; },
    setActive(on) {
      active = on;
      canvasRef.el.style.display = on && app ? 'block' : 'none';
      if (on) { ensure(); app?.start(); } else app?.stop();
    },
    sync,
    heart,
    reset,
    /** 测试用：引擎是否已经起来、像素画面多大、引擎自己的帧率 */
    stats() { return { ready: !!app, active, frame: frameKey, layout, fps: app ? Math.round((app.fps || 0) * 10) / 10 : 0 }; },
    update(dt) {
      dt = Math.min(0.05, Math.max(0, dt));
      st.t += dt;
      st.snow += (st.snowTarget - st.snow) * Math.min(1, dt * 0.9);
      st.glow += ((st.lightsOn ? 1 : 0) - st.glow) * Math.min(1, dt * 1.6);
      st.rainbowMix += ((st.rainbow ? 1 : 0) - st.rainbowMix) * Math.min(1, dt * 1.2);
      st.love = st.t < st.loveUntil ? Math.min(1, st.love + dt * 2.5) : Math.max(0, st.love - dt * 0.7);
      for (let i = st.hearts.length - 1; i >= 0; i--) if (st.t - st.hearts[i].t0 > 4.5) st.hearts.splice(i, 1);
      // 3D 镜头转到哪里：背景各层跟着微微错开（视差）
      if (camera) {
        const p = camera.position;
        st.azimuth = Math.atan2(p.x, p.z);
      }
      checkLayout();
    },
    dispose() {
      disposed = true;
      removeEventListener('resize', onResize);
      try { app?.stop(); app?.renderer?.dispose?.(); } catch { /* 已经释放 */ }
      canvasRef.el.remove();
    },
  };
}
