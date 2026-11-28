// 发光材质（给 InstancedMesh 用）：每个实例的发光颜色 = instanceColor × emissiveIntensity。
// 这样几百个灯泡只需要 1 个材质、1 次绘制，每颗灯泡又能单独调亮度/颜色。
// 可选 alpha：每个实例单独的透明度（爱心淡出用），通过 aAlpha 实例属性传入。

import * as THREE from 'three';

export function createGlowMaterial({ baseColor = 0x000000, intensity = 1, roughness = 0.4, metalness = 0, alpha = false } = {}) {
  const m = new THREE.MeshStandardMaterial({
    color: baseColor, emissive: 0xffffff, emissiveIntensity: intensity, roughness, metalness,
    transparent: alpha, depthWrite: !alpha
  });
  m.onBeforeCompile = (shader) => {
    if (alpha) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vAlpha;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = aAlpha;');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${alpha ? '\nvarying float vAlpha;' : ''}`)
      // 实例颜色只用来控制发光，不去染漫反射颜色
      .replace('#include <color_fragment>', alpha ? 'diffuseColor.a *= vAlpha;' : '')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n  totalEmissiveRadiance *= vColor;\n#endif');
  };
  m.customProgramCacheKey = () => `glow-${alpha ? 'a' : 'o'}`;
  return m;
}
