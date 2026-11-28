# 🎄 手势互动圣诞树 · Gesture-Controlled Christmas Tree

站在电脑前，对着摄像头做手势，圣诞树就会回应你：开灯、下雪、绕上灯串、飘出爱心。
所有的摄像头画面、麦克风声音和手势识别都**只在你的浏览器里运行**，不会上传任何画面、声音或手部数据（麦克风只用来听响指，只算音量，不录音）。

圣诞树模型是用 Blender 脚本生成的（`christmas_tree.py` → `export_glb.py` → `christmas_tree.glb`），网页用 Three.js 展示。

## 功能（第一阶段）

| | 手势 | 效果 | 键盘 |
|---|---|---|---|
| F1 | 🫰 **打响指**，或者 ✊ 握拳 → 1 秒内 🖐 张开手掌 | 圣诞灯从下往上依次亮起 / 熄灭（带「啵」的一声） | **L** |
| F2 | 🖐 张开手掌，快速向下挥 | 开始 / 停止下雪：夜空变成深蓝、远近不同的雪花带景深虚化，树枝上一团团积雪、地上的雪堆越下越厚 | **S** |
| F3 | 👇 **手不动**，只用朝下的食指像搅拌一样画小圈 | 搅一次（指尖来回约 1~1.5 圈就算），由密密的小光点组成的灯带就从树顶开始一圈一圈自动绕下来（6 圈约 6 秒，每圈一声铃），周围飘着闪粉；绕满后地上亮起一圈光。继续搅不会重复触发，停下约 0.8 秒后再搅 = 切换暖白 / 彩虹 | **O** |
| F5 | 🫶 双手比心 | 树周围飘出一群发光的粉色 / 红色爱心（带一声柔和的音效） | **H** |

F4（在空中用手指画星星、挂到树上）留到第二阶段，见文末。

## 技术栈

- **Three.js 0.170.0**（import map + jsDelivr CDN，固定版本）
- **MediaPipe Tasks Vision 1.2.3** `GestureRecognizer`（JS、WASM 都固定 1.2.3，不用 `@latest`）
  - 模型：`gesture_recognizer/float16/1`（官方模型，版本 1）
    <https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task>
  - `runningMode: "VIDEO"`、`numHands: 2`，先用 `GPU`，失败自动改用 `CPU`
- 原生 JavaScript ES Modules，**没有打包工具、没有框架**
- Web Audio API 合成音效（没有音频文件）
- 测试：Node.js 自带的测试运行器 + Playwright（Chromium）

网页运行时只依赖 Three.js 和 MediaPipe，两者都从 CDN 加载，所以**第一次打开需要联网**。

## 运行

不需要安装任何东西（只要有 Python 3）：

```bash
python3 -m http.server 8000
```

然后打开 <http://localhost:8000>。

> 必须用本地服务器打开，直接双击 `index.html` 会加载不了模型；摄像头也只能在 `localhost` 或 `https` 下使用。
> 改了代码后如果网页没变化，按 **Cmd + Shift + R** 强制刷新（`http.server` 不会阻止浏览器缓存）。

### 允许摄像头

第一次打开时浏览器会问「是否允许使用摄像头」，点**允许**。右下角的小窗会显示你的镜像画面（像照镜子）。

- 不小心点了拒绝：点地址栏左边的 🔒 / 摄像头图标 → 摄像头 → 允许，然后刷新页面
- 没有摄像头或拒绝了：圣诞树照样显示，右下角会提示「Camera unavailable — you can still enjoy the Christmas tree using keyboard controls.」，键盘快捷键照常可用
- 光线太暗会影响识别，尽量让手被照亮

### 允许麦克风（打响指用）

摄像头准备好之后，浏览器会再问一次「是否允许使用麦克风」，点**允许**就可以用打响指开关灯。

- 打响指要**声音和画面同时对上**：麦克风听到短促的「啪」，同时摄像头看到拇指和中指从捏住到突然分开。只拍手、敲桌子，或者只做动作没打响，都不会触发
- 麦克风只在浏览器里实时算音量，不录音、不保存、不上传
- 拒绝麦克风也没关系：握拳→张手、L 键照样能开关灯
- 有的浏览器要求先点一下页面（或按任意键）才能启动音频；调试面板里的 `mic: waiting-click` 就是这个意思

### 转镜头

- **鼠标拖动**：上下左右转；**滚轮**：拉近 / 拉远
- **方向键** ← → ↑ ↓：按住就转
- 自己转的时候自动旋转会先停下，松手 4 秒后继续；按 **R** 回到默认视角

### 键盘快捷键

| 键 | 作用 |
|---|---|
| L | 开 / 关灯 |
| S | 开始 / 停止下雪 |
| O | 灯串（第一次：自动绕满 6 圈；之后：切换颜色） |
| H | 飘出爱心 |
| ← → ↑ ↓ | 转镜头（按住） |
| R | 重置所有效果和视角（回到刚打开时的样子） |
| C | 显示 / 隐藏摄像头小窗 |
| Shift + R | 开始 / 停止录制手部数据（只在调试模式） |
| P | 暂停 / 继续回放（只在回放模式） |

T 键预留给第二阶段，现在按了没有反应。快捷键不需要摄像头权限，键盘触发的事件和手势走同一条事件总线。

## 调试模式

打开 <http://localhost:8000/?debug>：

- 左上角面板：麦克风状态和听到几声「啪」、每只手当前识别的手势和可信度、最近 10 个事件（以及来源：gesture / keyboard / replay）、识别帧率、渲染帧率、摄像头状态、积雪/灯串/爱心状态、绘制次数等
- 右下角小窗上会叠一层**单独的**透明画布，画出手部骨架和 21 个关键点（普通模式下视频上不画任何东西）

其他网址参数：`&still` 关掉自动旋转（截图用）。

### 录制手部数据

在调试模式下按 **Shift + R** 开始录制，再按一次停止，浏览器会下载一个 JSON 文件。麦克风听到的「啪」也会一起记下来（只有时间，没有声音），回放时和画面一起按时间送进去。
怎么命名、放到哪里当测试用例，见 [`tests/fixtures/README.md`](tests/fixtures/README.md)。

### 回放

```text
http://localhost:8000/?debug&replay=tests/fixtures/你的文件.json
http://localhost:8000/?debug&replay=tests/fixtures/你的文件.json&speed=0.5    # 0.5 / 1 / 2 倍速
```

回放优先于摄像头（回放时不会打开摄像头）。录制的帧会按原始的时间节奏、一帧一帧送进和摄像头**完全相同**的处理流程（镜像 → 手势检测 → 事件 → 特效 → 状态），不会直接发事件。

## 测试

先安装开发依赖（只有测试需要，网页本身不需要）：

```bash
npm install
npx playwright install chromium
```

| 命令 | 内容 |
|---|---|
| `npm run test:unit` | 单元测试（`node --test tests/unit`）：5 种手势（含打响指）的正例/反例、「啪」声检测、健壮性、准确率、事件总线、状态、真实录制数据 |
| `npm run test:e2e` | Playwright E2E：加载、摄像头小窗、拒绝摄像头、键盘、回放集成（含打响指）、假麦克风、截图验证、60 秒压力测试 |
| `npm test` | **全部跑一遍**，最后打印汇总报告；任何一项失败退出码就是 1 |
| `npm run test:stability` | 5 分钟稳定性测试（单独运行，太慢所以不在 `npm test` 里） |

- 单元测试用 `tests/unit/synth.js` 生成合成手部数据（可调速度、半径、噪声、帧率、起点、方向、时长、手的可见度），故意加入关键点抖动、15~60 FPS 不稳定帧率、分类偶尔掉成 None、手偶尔丢失等真实摄像头的毛病
- 准确率测试：每种手势 60 次随机正例 + 90 次反例（含其他手势的正例，检查串扰），固定随机种子；要求识别率 ≥ 90%、误触发率 ≤ 5%
- 「啪」声检测用合成的声音测试（响指、持续的嘶声、敲桌子、说话、安静）；E2E 里假麦克风播放一段合成的「啪啪」声（`snaps.wav`），检查能听到、但只有声音不会开灯
- E2E 用 Chromium 的假摄像头和假麦克风（`--use-fake-device-for-media-stream`），不会用到你的真摄像头和麦克风
- E2E 会自动在 8123 端口开 / 关服务器，不影响你在 8000 端口开的预览

### 截图

E2E 截图保存在 `tests/e2e/screenshots/`：

1. `1-initial.png` 初始（灯关着）
2. `2-lights-on.png` 开灯
3. `3-snowfall.png` 下雪
4. `4-garland-growth.png` 灯串自动绕到一半（约 3 圈）
5. `5-rainbow-garland.png` 彩虹灯串
6. `6-floating-hearts.png` 爱心

每张都会自动检查：不是全黑、不是全白、有内容，并且和初始画面有明显差别。

## 项目结构

```text
index.html            页面、样式、import map
js/main.js            入口：把所有模块接起来
js/config.js          所有手势阈值和特效参数（带中文注释）
js/events.js          事件总线（on / off / emit / clear，最近 10 条记录）
js/state.js           应用状态（唯一可信来源，只读快照）
js/lifecycle.js       start / reset / dispose
js/scene.js           Three.js 场景、灯光、相机、Bloom、加载模型
js/camera.js          摄像头 + MediaPipe（GPU → CPU 回退）
js/mic.js             麦克风（只用来听响指）
js/audio/             「啪」声检测（onset.js 纯逻辑）+ AudioWorklet
js/replay.js          回放录制数据
js/cameraPanel.js     右下角摄像头小窗
js/sound.js           Web Audio 合成音效
js/hints.js           手势提示卡片 + 事件文字反馈
js/debug.js           调试面板、骨架画布、录制
js/gestures/          5 个纯逻辑手势检测器（lightSwitch / snap / snow / stir / heart，不碰 DOM / Three.js / 摄像头）
js/effects/           4 个视觉特效（InstancedMesh / Points，每种特效 1~2 次绘制）
tests/unit/           单元测试 + 合成数据生成器
tests/fixtures/       真实录制的手部数据（放这里自动参与测试）
tests/e2e/            Playwright 测试和截图
scripts/run-tests.mjs npm test 的汇总报告
scripts/shot.mjs      开发用截图工具（全新浏览器 + 假摄像头，不受缓存影响）
```

## 已知限制

- 第一次打开需要联网（Three.js、MediaPipe 和约 8 MB 的识别模型都从 CDN 下载）
- 手势识别受光线、背景、手离镜头的距离影响；太暗或手太小时识别率会下降
- 准确率数字主要来自**合成数据**；真人录制目前只有一段（`tests/fixtures/stir_valid_01.json`，搅拌 + 两次响指 + 下雪），欢迎多录几段
- 快速向下挥手时画面会模糊，MediaPipe 可能认不出「张开手掌」，所以下雪手势只要求挥手前不久看到过张开的手掌
- 搅拌手势只看「指尖相对食指根」的运动，所以整只手一起画圈不算，要手不动、只动手指。要看出指尖在前后移动，靠的是 MediaPipe 的深度 z 和指尖的上下起伏；摄像头正对着手、而且深度不准时，可能认不出（纯左右摆手指不会被当成搅拌，这是故意的）
- 打响指需要摄像头看清「拇指和中指捏住」：手太远、手背对着镜头、或者手指被挡住时认不出来。很吵的环境里，「啪」可能听不出来
- 打响指的准确率同样来自合成数据（合成的手 + 合成的声音），真实的响指声和手部动作还需要实测
- 比心手势用几何关系判断（两手食指尖相碰、拇指尖相碰、中间留空），手势做得太松或两手离镜头距离差很多时可能认不出
- 自动化测试在无头 Chromium 里跑，帧率和真实显卡下不一样；E2E 不检查「≥ 50 FPS」这个硬指标，只检查帧率有没有随时间持续下降

## 第二阶段路线图：空中画星星装饰（F4）

用拇指和食指捏在一起当「隐形的笔」，在空中画出任意形状（荧光黄、带辉光的线条实时跟着指尖），松开后这个**你亲手画的形状**会缩小、沿弧线飞到树上挂好并持续发光。最多 30 个，满了替换最早的；R 清空。

- 预留：键盘 **T**、事件 `star:drawn` / `star:failed`、状态 `starCount`、配置 `effects.maxStars = 30`
- 不会把你的画替换成标准五角星；形状识别（比如 $1 Unistroke）只是之后可选的加分项
