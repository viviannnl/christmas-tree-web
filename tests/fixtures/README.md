# 真实录制的手部数据（fixtures）

把真人在摄像头前做手势的录制文件放在这个文件夹里，`npm test` 会自动用它们测试手势识别。
**这里一个文件都没有时，这组测试会显示 SKIPPED（跳过），不会算作通过。**

## 怎么录制

1. 开本地服务器：`python3 -m http.server 8000`
2. 打开 <http://localhost:8000/?debug>，允许使用摄像头
3. 按 **Shift + R** 开始录制（左上角调试面板会显示红色 `● REC`）
4. 做一次手势（或者故意做一段「不应该触发」的动作）
5. 再按 **Shift + R** 停止，浏览器会自动下载一个 `hands-时间.json`
6. 按下面的规则改名，放进 `tests/fixtures/`

录制的数据只保存在你自己的电脑上，不会上传到任何地方。

## 文件名规则：`<手势>_<期望>_<编号>.json`

| 手势 | 对应事件 |
|---|---|
| `lights` | 握拳 → 张开（开关灯） |
| `snap` | 打响指（开关灯）。录制时麦克风也要开着，「啪」的时间会一起存进文件的 `audio` 里 |
| `snow` | 张开手掌快速向下挥（下雪） |
| `stir`（旧名 `circle` 也可以） | 手不动，朝下的食指搅拌画圈（灯串） |
| `heart` | 双手比心（爱心） |
| `noise` | 随便动、不做任何手势 —— **任何事件都不应该出现** |

| 期望 | 含义 |
|---|---|
| `valid` | 应该触发 1 次 |
| `3loops` / `2x` / `3` | 应该触发对应次数 |
| 其他词（`half`、`upward`、`slow`、`invalid`…） | 应该触发 0 次 |

例子：

```text
circle_3loops_01.json   画了 3 圈 → 期望 3 次 circle:loop
circle_half_01.json     只画了半圈 → 期望 0 次
noise_idle_01.json      手放着不动 / 乱动 → 期望没有任何事件
lights_valid_01.json    握拳再张开 → 期望 1 次 lights:toggle
snow_upward_01.json     向上挥 → 期望 0 次 snow:toggle
heart_valid_01.json     比心 → 期望 1 次 heart
```

## 也可以拿来回放

录制文件可以直接回放，看看画面上会发生什么：

```text
http://localhost:8000/?debug&replay=tests/fixtures/circle_3loops_01.json
http://localhost:8000/?debug&replay=tests/fixtures/circle_3loops_01.json&speed=0.5
```

回放时按 **P** 暂停/继续。

## 文件格式

```json
{
  "version": 1,
  "metadata": { "recordedAt": "2026-11-28T06:00:00.000Z", "frameRate": 30, "coordinateSpace": "raw-mediapipe" },
  "frames": [
    { "t": 0, "hands": [ { "landmarks": [ { "x": 0.5, "y": 0.6, "z": 0 } ], "handedness": "Right", "gesture": "Open_Palm", "score": 0.93 } ] }
  ]
}
```

- `t`：毫秒，从录制开始算（原始视频时间戳减去开始时刻，开始时刻记在 `metadata.startTime`）
- `landmarks`：21 个点，MediaPipe 原始坐标（**没有镜像**；回放和测试时会和摄像头一样镜像一次）
- `gesture` / `score`：MediaPipe 识别出的手势和可信度
