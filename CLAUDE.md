# 项目：Blender 圣诞树 → 网页

用中文和我交流。我是 Blender 和网页 3D 的新手，请用简单的语言解释，每一步都告诉我在做什么。

## 背景（从 claude.ai 的对话迁移过来）
- 我想用 Blender 做好看的 3D 网页。工作流程：Blender 建模 → 导出 .glb → 用 Three.js 网页展示。
- 我们参考了 Soft8Soft 的教程《Making 3D web apps with Blender and Three.js》，并据此写了一个 skill：`.claude/skills/blender-to-web/SKILL.md`。做 Blender 转网页相关的事情时，先读这个 skill。
- 我照着一张照片（暖黄小灯、彩球、树顶星星、树下礼物、暗色房间、低角度仰拍），用 `christmas_tree.py` 在 Blender 里生成了圣诞树场景，已经渲染过，效果很满意。

## 文件
| 文件 | 作用 |
|---|---|
| `christmas_tree.py` | Blender 脚本，生成整个圣诞树场景。顶部有参数：SEED、TUFTS、LIGHTS、ORNAMENTS、LIGHT_GLOW |
| `export_glb.py` | 导出 `christmas_tree.glb`。只导出树、礼物和树裙，不导出 Floor / WallBack / WallLeft |
| `index.html` | 页面结构、样式、import map；入口是 `js/main.js` |
| `js/` | 网页代码（见下面「架构」） |
| `tests/` | 单元测试（`tests/unit`）、真实录制数据（`tests/fixtures`）、Playwright E2E（`tests/e2e`） |
| `PLAN.md` | 手势互动圣诞树的完整开发计划（第一阶段已完成） |
| `README.md` | 使用说明：运行、快捷键、调试、录制/回放、测试 |

## 常用命令
```bash
# 一步生成场景并导出 glb（如果找不到 blender 命令，换成完整路径）
blender -b --python christmas_tree.py --python export_glb.py -- christmas_tree.glb

# 从已经保存的 .blend 导出
blender -b 我的文件.blend --python export_glb.py -- christmas_tree.glb

# 本机 Blender 不在 PATH 里，完整路径是：
/Applications/Blender.app/Contents/MacOS/Blender -b --python christmas_tree.py --python export_glb.py -- christmas_tree.glb

# 开本地服务器预览，然后打开 http://localhost:8000（?debug 调试面板，?replay=文件.json 回放）
python3 -m http.server 8000

# 测试（先 npm install && npx playwright install chromium）
npm test                 # 全部：单元 + 准确率 + 录制数据 + 事件/状态 + E2E + 截图 + 60 秒压力，打印汇总报告
npm run test:unit        # 只跑单元测试（node --test tests/unit）
npm run test:e2e         # 只跑 Playwright
npm run test:stability   # 5 分钟稳定性测试（单独跑）
```

## 架构（手势互动圣诞树，第一阶段）
运行时只依赖两个 CDN 包，版本固定：**Three.js 0.170.0**、**MediaPipe @mediapipe/tasks-vision 1.2.3**
（模型 `gesture_recognizer/float16/1`）。没有打包工具，原生 ES Modules。

```
摄像头 camera.js / 回放 replay.js   → 原始帧（MediaPipe 坐标，不镜像）
麦克风 mic.js + audio/snapWorklet.js → 「啪」的时间（换算成帧的时钟；回放文件里是 audio[]）
  → gestures/index.js toGestureFrame（镜像 x = 1 - x，全应用只做这一次）
  → gestures/*.js 5 个纯逻辑检测器（lightSwitch / snap / snow / stir / heart，不碰 DOM/Three/摄像头）
     engine.processFrame(帧) / engine.processAudio(啪)；lights:toggle 1 秒内只认一次（握拳和响指不会重复开关）
  → events.js 事件总线（键盘 L/S/O/H 也从这里进）
  → state.js（第一个监听者，先更新状态）→ effects/*.js 特效、sound.js、hints.js
```
- 所有手势阈值在 `js/config.js`（中文注释）。调了阈值要跑 `npm run test:unit` 看准确率
- `window.__app` 只读测试接口：getState / getEvents / getPerformance / getCameraStatus / isReady
- R = `lifecycle.reset()`（恢复初始画面，不重建监听和物体）；dispose 只在页面关闭时调用
- 灯光特效接管了模型里的 450 颗 FairyLights 灯泡（改成 InstancedMesh），**初始是关灯的**；开灯后的样子 = 原来的网页
- 礼物在网页里被往外挪到树枝外面（Blender 场景没改）；镜头低角度仰拍，自动对准模型

## 当前状态 / 下一步
- [x] 场景生成，Blender 渲染满意
- [x] 导出 christmas_tree.glb（Blender 5.3，23 个物体，2.0 MB；导出时有 use_nodes 将在 6.0 移除的提示，合成器光晕在 5.x 会被跳过，不影响网页）
- [x] 网页预览，调好了亮度、辉光、礼物位置和镜头
- [x] 第一阶段手势互动：F1 开关灯、F2 下雪、F3 灯串、F5 比心爱心；调试面板、录制、回放；完整自动化测试（`npm test` 全部通过）
- [x] 按用户要求改版（2026-11-28）：F3 改成「食指朝下搅拌」（stir.js，用手掌大小 + 上下起伏推断前后）；灯带改成光点螺旋 + 闪粉 + 漂浮光斑 + 地面光圈；下雪改成夜景（深蓝背景、景深雪花、前景散景、树枝积雪团、雪堆）
- [x] 打响指开关灯（2026-11-28）：麦克风「啪」（高通 + 瞬态 + 短促）+ 摄像头「拇指中指捏住 → 分开」，时间对上才触发；握拳→张手也保留
- [x] F3 改成「手不动、只动手指」搅拌（2026-11-28）：只看指尖相对食指根，深度用 MediaPipe z + 上下起伏，按和左右速度的相关性加权
- [x] 转镜头：鼠标拖动 + 方向键；自己转时暂停自动旋转 4 秒
- [x] 搅拌改成「一次搅拌 = 一次触发」（stir.rearmMs，停 0.8 秒才算新的一次）：第一次 → 灯串一圈一圈自动绕满 6 圈（每圈 garlandGrowMs）；之后 → 切换颜色。打响指和转镜头用户已实测可用
- [ ] 用真摄像头按 README / PLAN.md 第 18 节的清单手动验收（尤其是搅拌和打响指）
- [x] 第一段真人录制 `tests/fixtures/stir_valid_01.json`：发现原来的「累计 360°」搅拌算法认不出真人（前后信号乱、搅得快、每帧位移大），
      改成「指尖相对指根左右摆过中线 2 次 + 最近一整个来回的相位像转圈」；真人数据约 0.9 秒触发
- [ ] 再录几段真人手势放进 `tests/fixtures/`（尤其是不该触发的 noise_*）
- [ ] 第二阶段：F4 空中画星星装饰（见 PLAN.md 第 12 节；预留了 T 键、star:drawn 事件、starCount）

## 已知问题
- 准确率只在合成数据上验证过，真人数据还没测（打响指的声音也是合成的）
- 麦克风在摄像头 running 之后才请求；有的浏览器要先点一下页面音频才会启动（mic: waiting-click）
- 第一次打开需要联网（CDN + 约 8 MB 模型）
- 无头 Chromium 的帧率和真机不同，E2E 不检查 ≥ 50 FPS 硬指标
- 浏览器会缓存 js 模块：改代码后 Cmd+Shift+R；截图验证用 `node scripts/shot.mjs 输出.png "l 900 s 16000"`（全新浏览器、假摄像头）
- MediaPipe 会用 console.error 打印 `INFO: Created TensorFlow Lite XNNPACK delegate`，这是普通信息不是错误
