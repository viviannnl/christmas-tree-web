# 项目：Blender 圣诞树 → 网页

用中文和我交流。我是 Blender 和网页 3D 的新手，请用简单的语言解释，每一步都告诉我在做什么。

## 背景（从 claude.ai 的对话迁移过来）
- 我想用 Blender 做好看的 3D 网页。工作流程：Blender 建模 → 导出 .glb → 用 Three.js 网页展示。
- 我们参考了 Soft8Soft 的教程《Making 3D web apps with Blender and Three.js》，并据此写了一个 skill：`.claude/skills/blender-to-web/SKILL.md`。做 Blender 转网页相关的事情时，先读这个 skill。
- 我照着一张照片（暖黄小灯、彩球、树顶星星、树下礼物、暗色房间、低角度仰拍），用 `christmas_tree.py` 在 Blender 里生成了圣诞树场景，已经渲染过，效果很满意。

## 文件
| 文件 | 作用 |
|---|---|
| `christmas_tree.py` | Blender 脚本，生成整个场景：香槟金 + 象牙白的树（蝴蝶结、金球、900 颗小灯）、奶油色礼物和灯笼。房间和窗外街道的代码还在，但 `SHOW_ROOM = False`（用户只要圣诞树）。顶部是参数和颜色 |
| `export_glb.py` | 导出 `christmas_tree.glb`（树、礼物、灯笼和蜡烛；不导出 Floor） |
| `lib/blender_helpers.py`、`tools/image_check.py` | image-to-blender skill 的帮助函数和「参考图分析 / 对比」工具（原样复制） |
| `NOTES.md` | 场景改版的参考图分析、清单、迭代记录 |
| `ref/`、`renders/` | 参考图和渲染图（不进 git：参考图是别人的图片） |
| `index.html` | 页面结构、样式、import map；入口是 `js/main.js` |
| `js/` | 网页代码（见下面「架构」） |
| `tests/` | 单元测试（`tests/unit`）、真实录制数据（`tests/fixtures`）、Playwright E2E（`tests/e2e`） |
| `PLAN.md` | 手势互动圣诞树的完整开发计划（第一阶段已完成） |
| `README.md` | 使用说明：运行、快捷键、调试、录制/回放、测试 |

## 常用命令
```bash
# 一步生成场景并导出 glb（在项目文件夹里运行；如果找不到 blender 命令，换成完整路径）
blender -b --python christmas_tree.py --python export_glb.py -- christmas_tree.glb
# Blender 渲染预览（--cpu：无界面模式下 Metal GPU 会卡住，用 CPU）+ 和参考图对比
blender -b --python christmas_tree.py -- --render=renders/iter_02.png --preview --cpu
blender -b --python tools/image_check.py -- compare ref/tree_living_room.jpg renders/iter_02.png renders/compare_02.png

# 从已经保存的 .blend 导出
blender -b 我的文件.blend --python export_glb.py -- christmas_tree.glb

# 本机 Blender 不在 PATH 里，完整路径是：
/Applications/Blender.app/Contents/MacOS/Blender -b --python christmas_tree.py --python export_glb.py -- christmas_tree.glb

# 开本地服务器预览，然后打开 http://localhost:8000（?debug 调试面板，?replay=文件.json 回放）
python3 scripts/serve.py 8000      # 不缓存的服务器（python3 -m http.server 也行，但浏览器会缓存旧的 js，新旧代码混在一起会黑屏）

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
  → state.js（第一个监听者，先更新状态）→ effects/*.js 特效、sound.js（画面上不显示任何文字：没有手势提示、没有触发文字、加载页也没有字）
```
- 所有手势阈值在 `js/config.js`（中文注释）。调了阈值要跑 `npm run test:unit` 看准确率
- `window.__app` 只读测试接口：getState / getEvents / getPerformance / getCameraStatus / isReady
- R = `lifecycle.reset()`（恢复初始画面，不重建监听和物体）；dispose 只在页面关闭时调用
- 灯光特效接管了模型里的 900 颗 FairyLights 灯泡（改成 InstancedMesh），**初始是关灯的**
- `js/environment.js`：雪夜森林（按用户给的四张效果图）：深蓝夜空 + 星星、起伏的雪地、背景森林（`js/forest.js`：6 种 canvas 画的自然云杉「广告牌」，枝条随机不对称、雪只落在部分枝条上面；近 / 中 / 远三层 + 左右两棵框住画面的大树，圣诞树正后方留空；越远越模糊、越淡、越蓝）、林子里暖色光斑、一直在飘的小雪、树下一圈光点 + 地面光晕（`setAccent` 比心时变粉）、蓝色夜空光 + 月光 + 树下暖光 + 灯笼蜡烛。`setNight` 下雪时天空变亮、小雪变密
- 四个模式：开灯 = 金色小灯 + 金色闪粉 + 针叶被灯照亮（`needles.setGlow`）；下雪 = 树上积雪更厚（平时也有一层 BASE_SNOW）；灯带 = 金色发光光带（TubeGeometry）+ 小灯变彩色；比心 = 粉色爱心 + 两条粉色光轨 + 光圈和小灯变粉
- `js/styles/asciiTree.js`：ASCII 风格（V 键 / `?style=ascii`）。**完全照用户的 `ASCII Christmas Tree.html` 画**（银河背景、点云树、彩色礼物、金色螺旋、彩灯、星星、飘雪），不用 3D 模型的画面；只和 3D 版共用镜头（HTML 的树按 3D 树的尺寸放进世界，同一个镜头投影 → 切换风格时树的大小位置一样，方便无缝剪辑）。光照按「从上往下看」算（低角度镜头直接算会很暗）。四个模式从 store 状态同步：开灯 = 小灯亮 + 星星火花，下雪 = 雪更密，灯带 = 螺旋按 grownFraction 长出来 + 小灯变彩色，比心 = 字符爱心 + 小灯变粉。ASCII 风格时不渲染 3D（`scene.render` 直接返回）。**字符怎么挑（2026-12-04 改版，用户说明显变好）**：树叶、树干、礼物、雪地先画进「每个字格 2×3 个小格」的细网格（只留最前面一层、补洞、只和差不多远的邻居抹平；树叶用平滑的圆锥法线算光），然后像 p5.asciify 那样分两层：里面按亮度用 `. , : - = + * x #`，边上（轮廓、亮暗突然变化）按 Alex Harri 的「形状匹配 + 方向/整体对比增强」挑线条字 `/ \ | _ ( )`；每层树冠的下沿压暗一条，层次分得开。`@` 只留给彩球。礼物是单独一层（不和雪、树叶平均颜色），用暖色（红、玫红、金、橙；不用蓝和绿，照 papercraft skill 的配色规则：淡的东西放在淡的地面上会看不见），丝带用 `=`；雪地调暗调淡。加了 3D 模型的装饰（`setDecor`，`?decor=0` 关掉）：金球 = 每个球一个字 `o O @`，按高度挪到字符树表面；礼物用 HTML 的四个彩色小盒（3D 礼物、灯笼、蝴蝶结字符图案用户试过都不要；蝴蝶结的代码还在，只是没有取 Bows）。开灯时树叶带暖金色。星星位置、雪地小格的随机数、爱心位置都用固定种子（mulberry32），改窗口大小星星不乱跳，同样的操作得到同样的画面。调试视图 `?view=value|depth|type|edge`（`renderDebug()`）。星星背后有一圈暖色光晕（平时轻轻呼吸，开灯时闪一下；画在拖尾层之后、清晰的字之前，不然会被不透明的拖尾层盖住），开灯后两道暗暗的光束像灯塔一样绕着树尖慢慢扫（约 10 秒一圈）。入场动画（I 键 / 用 `?style=ascii` 打开页面 / R 重置；按 V 切换不播）：黑屏只有树根处一个闪烁的光标 `_` → 一条青色扫描线从下往上扫，扫过的行里字先乱跳（解码）再变成正确的字 → 扫到树尖时星星点燃（爆火花 + 光晕闪）+ 两圈字符冲击波往外扩散（`introMask()`，在 frame() 之后、render() 之前改字格）
- `js/styles/paperTree.js`：纸艺风格（V 键 / `?style=paper`），用 papercraft skill 的工具包（复制在 `js/papercraft/lib/`；为 three 0.170 加了一段柔和阴影的兼容代码，搜「christmas-tree-web」）。纸世界 = 3D 世界 × 10，纸镜头 = 3D 镜头位置 × 10 → 树的大小位置和 3D 版一样。树 = 8 片半卡插成一圈，礼物 = 折纸方盒（按 3D 礼物的位置大小），背景 = 纸月亮 + 三圈纸远山 + 一圈纸松树 + 转向镜头的雪堆。所有纸片都在 `hinge` 上：入场动画（I 键 / 页面加载）= 镜头从正上方转着俯冲到低角度，树卡像花一样一片片展开、礼物折起来、星星转着掉下来撒彩纸屑、雪堆松树远山一圈圈弹起来。四个模式：开灯 = 小灯泡（贴在树卡上的 InstancedMesh）从上往下亮 + 星星发光 + 彩纸屑 + 暖光；下雪 = 纸雪花 + 多弹起来 10 个雪堆；灯带 = 纸绳绕 6 圈 + 三角小旗一面面翻下来，换颜色时小旗一面面翻转变色；比心 = 纸爱心从地上翻起来飘走 + 小灯变粉
- `js/styles/pixelTree.js` + `js/styles/pixelScene.js`：像素画风格（**2026-12-05 用户觉得不够好，先收起来**：V 键不轮换到它，代码留着，只能用 `?style=pixel` 打开；scene.js 里的 `HIDDEN`），用 pixelcore skill（github.com/xikhar/pixelcore，MIT）的 WebGL2 引擎，原样复制在 `js/pixelcore/`（147 个文件，第一次切到像素画时才加载）。固定的 2D 画面（不跟 3D 镜头转），短边约 270 个像素点、整数倍放大；画面比窗口稍大、居中裁掉多余的边 → 永远铺满全屏没有黑边。**无缝剪辑**：3D 树根 (0,0,0) 和树尖 (0,2.95,0) 用真正的 3D 镜头投影到屏幕，换算成像素画坐标，像素树（和礼物）按它放、按它缩放 → 四个风格的树一样大、一样位置；镜头缩放 / 上下转让树变大变小时停 0.3 秒后重建（自动绕树转不会变）。页面刚打开时镜头还在原点，投影无效 → 先按默认位置画，镜头就位后重建一次。重建时要换掉「页面上现在的」canvas（canvasRef.el），不是最早那个。背景 = 3D 版的远山（银河用户看过后不要了，SHOW_GALAXY = false）、三层云杉林（树后留空）、两棵框住画面的大树、雪地、四层深度的雪花；光是引擎算的（月光、星星的光、树下暖光）。五个状态：开灯 = 约 110 颗小灯从上往下亮 + 星星闪一下 + 暖光；下雪 = 雪更密 + 树层和礼物上积雪 + 地面变白；灯带 = 金色光带按 grownFraction 绕 6 圈长上去，彩虹模式时光带和小灯一颗颗变色；比心 = 6 颗像素爱心飘起来 + 小灯变粉约 4 秒。嵌进我们的页面时要关掉引擎自己的输入、URL 参数和 window.__px（`params: ''`、`pageContract: false`、`pointer: false`）；`?pxdebug&view=albedo|light|normal` 打开引擎的调试视图。没有入场动画（I 键在像素画里不做事）
- `js/styles/reveal3d.js`：原版 3D 的入场 / 出场（I / X 键、页面加载、R）。只调灯光强度、环境光、星星发光、背景的 `env.setReveal`（按离树的距离亮暗：forest.js、雪地、银河都加了 `uReveal`）和整体变暗的 fadePass，不改物体。灯光特效每帧重设树里暖光的强度，所以在 render 前「乘」上去
- 变身（N 键 / 宣传片，`scene.transitionTo`）：3D → ASCII = `asciiTree.intro({ over: true })`，扫描线上面透明（`clipTop`），下面画 3D（`needsUnder`）；ASCII → 纸艺 = `asciiTree.outro()`（乱码带从上往下，字往下掉，扫过的地方透明）+ `paperTree.intro({ swoop: false })`（镜头不俯冲）；纸艺 → 3D = `paperTree.outro()`（从远到近倒下）→ 黑幕 0.35 秒 → 3D 入场
- 宣传片：`js/film.js`（`?film` 拍片模式：时间由录制程序 `window.__film.seek(秒)` 推进，固定步长 1/240 秒，`js/filmSeed.js` 把 Math.random 换成固定种子；镜头路线 = 慢转 + 四次快转），`video/`（Remotion 项目、`SCRIPT.md` 脚本、`scripts/record.mjs` 录制、`scripts/music.py` 合成音乐）。录的画面和音乐不进 git
- `?nocam`：不开摄像头/麦克风（截图检查用）。**Playwright MCP 的截图在 Mac 上会拿到旧画面**（窗户不在前台），检查画面要用 `canvas.toDataURL()` 读真实的一帧；8000 端口的服务器会被浏览器缓存 js，检查时用不缓存的服务器
- `js/giftMaterials.js`：礼物换成网页里的材质：盒子是哑光的亚麻布纹 / 带金点的手工纸 / 细颗粒卡纸，奶油色丝带是缎面（sheen），香槟金丝带是丝绒（不是金属）。纹理用 canvas 现画；模型没有 UV，按面投影（圆帽盒侧面绕一圈展开）
- `js/needles.js`：真实松针。每根树枝（模型里的 5 面小圆锥 Branches）换成 3 片「针叶片」（canvas 画的冷杉小枝，透明裁切 + alphaToCoverage）；圆锥本身隐藏，但位置数据还给积雪和灯串用。下雪时雪用噪声一小块一小块落在朝上的针叶上（`setSnow`）。小灯泡和彩球在网页里往外挪 6–7 厘米，挂在针叶表面
- 礼物的缎带在 Blender 里是真正的带子（`ribbon()`，带 UV：v = 两条边，网页在那里画金边）；`soft_bow()` = 空心下垂的缎带圈 + 结 + 沿盒顶走再从侧面垂下的飘带；盒子有倒角
- 镜头低角度仰拍，只对准树和礼物（`TREE_PARTS`）
- Blender 里很亮的蜡烛在网页里发光压到 3（否则 Bloom 会变成一团白光）
- `?debug` 时 `window.__scene` 可以在控制台里检查场景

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
- [x] 场景改版（image-to-blender 流程，见 NOTES.md）：奶油色客厅 + 窗外粉色雪夜巴黎，香槟金 + 象牙白配色
- [x] 用户决定只留圣诞树（去掉房间、窗外）；礼物盒改成哑光纸 / 亚麻，丝带改成缎面 / 丝绒（2026-11-28）
- [x] 礼物蝴蝶结改成松软下垂的缎带圈 + 垂下来的飘带，缎带加金边；树叶改成真实的针叶片，积雪改成落在针叶上的小块（2026-11-28）
- [ ] 树上的 20 个大蝴蝶结还是原来的「鼓起来的圈」，可以换成和礼物一样的 soft_bow
- [x] 按用户的四张效果图做了雪夜森林背景和四个模式的灯光/效果（2026-11-28），用 Playwright MCP 读真实画面逐个对比；礼物保持奶油色（用户之前确认喜欢）
- [ ] 第二阶段：F4 空中画星星装饰（见 PLAN.md 第 12 节；预留了 T 键、star:drawn 事件、starCount）

## 已知问题
- 准确率只在合成数据上验证过，真人数据还没测（打响指的声音也是合成的）
- 麦克风在摄像头 running 之后才请求；有的浏览器要先点一下页面音频才会启动（mic: waiting-click）
- 第一次打开需要联网（CDN + 约 8 MB 模型）
- 无头 Chromium 的帧率和真机不同，E2E 不检查 ≥ 50 FPS 硬指标
- 浏览器会缓存 js 模块：改代码后 Cmd+Shift+R；截图验证用 `node scripts/shot.mjs 输出.png "l 900 s 16000"`（全新浏览器、假摄像头）
- MediaPipe 会用 console.error 打印 `INFO: Created TensorFlow Lite XNNPACK delegate`，这是普通信息不是错误
