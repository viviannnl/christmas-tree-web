// 原版 3D 的入场 / 出场动画（I 键 / 页面加载 / 变身 / 宣传片）。
//
// 入场（INTRO 秒）：全黑，只有小雪在飘 → 树下的暖光先亮（礼物、雪地上的光圈）→ 树里的暖光从下往上一盏盏亮起来
//   → 背景从远到近亮出来（远山、林子、雪地像雾散开一样，一圈圈往树这边亮）→ 天光、月光 → 星星「叮」地亮起，辉光闪一下
// 出场（OUTRO 秒）：倒过来，背景从远到近暗下去 → 树里的光从上往下熄灭 → 最后整个画面暗掉，星星最后一个消失
//
// 做法：不改任何物体，只调灯光强度、环境光、星星的发光，背景用 environment.js 的 setReveal（按离树的距离亮 / 暗），
// 最后一步是一个整体变暗的后期（fade）。灯光特效每帧会重新设置树里暖光的强度，所以这里在渲染前「乘」上去。

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ramp = (t, a, b) => { const k = clamp01((t - a) / (b - a)); return k * k * (3 - 2 * k); };

export const INTRO_3D = 3.4;
export const OUTRO_3D = 3.4;

export function createReveal3D({ scene, env, treeGlow, front, giftLight, bloom, fade }) {
  let mode = null, tRaw = 0, starMat = null, scale = 1;
  const BASE = { front: front.intensity, gift: giftLight.intensity, envI: scene.environmentIntensity, bloom: bloom.strength };
  // 树里的暖光按高度排：入场从下往上亮，出场从上往下灭
  const order = treeGlow.map((_, i) => i).sort((a, b) => treeGlow[a].light.position.y - treeGlow[b].light.position.y);

  function factors() {
    const t = tRaw / scale;   // scale > 1：整个动画按比例放慢（宣传片里让星星正好在鼓点上亮）
    const f = { rIn: -100, rOut: 1e4, sky: 1, lights: 1, glow: 1, flurry: 1, envI: 1, front: 1, gift: 1, tree: order.map(() => 1), star: 1, bloom: 0, fade: 1 };
    if (mode === 'in') {
      f.flurry = ramp(t, 0, 0.8);
      f.glow = ramp(t, 0.4, 1.4);
      f.gift = ramp(t, 0.5, 1.4);
      order.forEach((gi, k) => { f.tree[gi] = ramp(t, 0.7 + k * 0.32, 1.3 + k * 0.32); });
      f.front = ramp(t, 1.5, 2.3);
      f.rIn = 80 - 90 * ramp(t, 0.9, 2.7);
      f.sky = ramp(t, 1.0, 2.4);
      f.lights = ramp(t, 1.2, 2.6);
      f.envI = ramp(t, 1.4, 2.6);
      const s = t - 2.65;
      f.star = s < 0 ? 0 : Math.min(1, s / 0.06) * (1 + 3 * Math.exp(-s * 3.5));
      f.bloom = s < 0 ? 0 : 0.9 * Math.exp(-s * 3);
    } else if (mode === 'out') {
      f.rOut = 80 - 90 * ramp(t, 0, 1.4);
      f.sky = 1 - ramp(t, 0, 1.2);
      f.lights = 1 - ramp(t, 0.3, 1.6);
      f.envI = 1 - ramp(t, 0.6, 1.8);
      order.slice().reverse().forEach((gi, k) => { f.tree[gi] = 1 - ramp(t, 0.9 + k * 0.25, 1.4 + k * 0.25); });
      f.front = 1 - ramp(t, 1.0, 1.6);
      f.gift = 1 - ramp(t, 1.6, 2.2);
      f.glow = 1 - ramp(t, 1.6, 2.4);
      f.flurry = 1 - ramp(t, 1.8, 2.8);
      f.star = 1 + 1.5 * ramp(t, 1.6, 2.2);          // 星星最后才灭：先亮一点，再跟着整体暗掉
      f.fade = 1 - ramp(t, 2.3, 3.4);
    }
    return f;
  }

  return {
    /** 'in' 入场 / 'out' 出场 / null 正常 */
    play(m, { scale: s = 1 } = {}) { mode = m; tRaw = 0; scale = s; },
    setStar(mat) { starMat = mat; },
    get mode() { return mode; },
    get playing() { return mode === 'in' ? tRaw / scale < INTRO_3D : mode === 'out' ? tRaw / scale < OUTRO_3D : false; },
    update(dt) {
      if (!mode) return;
      tRaw += dt;
      if (mode === 'in' && tRaw / scale > INTRO_3D + 1.5) mode = null;   // 出场结束后保持全黑，直到下一次入场 / 切走
    },
    /** 渲染前调用（灯光特效已经设好了这一帧的强度） */
    apply() {
      const f = factors();
      env.setReveal({ rIn: f.rIn, rOut: f.rOut, sky: f.sky, lights: f.lights, glow: f.glow, flurry: f.flurry });
      order.forEach((gi) => { treeGlow[gi].light.intensity *= f.tree[gi]; });
      front.intensity = BASE.front * f.front;
      giftLight.intensity = BASE.gift * f.gift;
      scene.environmentIntensity = BASE.envI * f.envI;
      if (starMat) starMat.emissiveIntensity = 3 * f.star;
      bloom.strength = BASE.bloom + f.bloom;
      fade.uniforms.uFade.value = f.fade;
    }
  };
}
