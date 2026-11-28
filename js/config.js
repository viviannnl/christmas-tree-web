// =====================================================================
//  所有可调参数集中在这里。坐标都是「归一化」的：0~1 表示画面的宽/高。
//  改完刷新网页即可；改手势阈值后请跑一遍 `npm run test:unit` 看准确率。
// =====================================================================

export const CONFIG = {
  camera: {
    width: 640,               // 摄像头请求的宽度（像素）。越大越清楚，但识别越慢
    height: 480,              // 摄像头请求的高度（像素）
    targetRecognitionFPS: 30, // 理想的手势识别帧率（每秒识别次数）
    minRecognitionFPS: 20     // 最低可接受的识别帧率，低于它调试面板会标黄
  },

  mediapipe: {
    // 固定版本号，绝不用 @latest。JS 包和 WASM 必须是同一个版本。
    bundleUrl: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/vision_bundle.mjs',
    wasmUrl: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm',
    // 官方手势识别模型（float16，模型版本 1）
    modelUrl: 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task',
    numHands: 2,              // 最多同时识别 2 只手（比心需要两只手）
    minHandDetectionConfidence: 0.5, // 找到手的最低把握
    minHandPresenceConfidence: 0.5,  // 认为手还在画面里的最低把握
    minTrackingConfidence: 0.5       // 跟踪手的最低把握
  },

  gestures: {
    minGestureScore: 0.55,    // MediaPipe 手势分类（握拳/张手/指向）的最低可信度，低于它当作没看到
    fistToOpenWindowMs: 1000, // F1：从「最后一次看到握拳」到「看到张开手掌」必须在这么多毫秒内
    eventCooldownMs: 1000,    // 同一种手势两次触发之间至少间隔多少毫秒，防止一次动作触发两次
    missingHandResetMs: 200,  // 手从画面消失超过这么久，正在进行中的手势序列就作废

    snow: {
      maxSwipeDurationMs: 400,  // F2：向下挥手必须在这么多毫秒内完成，慢慢往下移不算
      minDownwardDistance: 0.25,// F2：手腕至少向下移动画面高度的 25%
      maxHorizontalRatio: 0.5,  // F2：横向位移 ÷ 纵向位移不能超过这个比例（太斜就是横着挥，不算）。调过：0.6 → 0.5，减少乱动误触发
      minStraightness: 0.8,     // F2：直线距离 ÷ 实际走过的路程，太弯（来回晃）不算。调过：0.7 → 0.8，减少乱动误触发
      palmMemoryMs: 300,        // F2：挥手开始前这么多毫秒内看到过张开手掌就行（快速挥动时画面会糊，分类会掉成 None）
      maxJump: 0.3              // F2：相邻两帧手腕跳动超过这个距离，认为换了一只手或识别出错，重新开始
    },

    circle: {
      minRadius: 0.06,          // F3：画圈半径至少是画面尺寸的 6%，太小当作手抖
      maxRadius: 0.45,          // F3：半径太大（超过 45%）基本不可能是画圈
      minLoopAngle: Math.PI * 2 * 0.95, // F3：累计转过约 342°（360° 的 95%）算一圈。调过：真人画圈常常差一点点才闭合
      maxGapMs: 150,            // F3：两帧之间断开超过 150ms（手指丢失），轨迹作废重来
      minCoverage: 0.75,        // F3：一圈里至少覆盖 75% 的方向（12 个扇区里至少 9 个）
      maxStepAngle: 1.3,        // F3：相邻两帧绕圆心最多转 1.3 弧度（约 75°），再大说明是「跳」而不是「画」
      maxStepDistance: 0.18,    // F3：相邻两帧指尖最多移动这么远，否则认为是突然跳动
      maxFitError: 0.3,         // F3：轨迹偏离拟合圆的平均误差 ÷ 半径，超过说明不像圆
      fitWindowMs: 1200,        // F3：用最近这么多毫秒的轨迹来估计圆心和半径
      minFitPoints: 6,          // F3：至少要这么多个点才开始估计圆
      idleResetMs: 700,         // F3：指尖停住不动超过这么久，累计的角度清零
      minIdleSpeed: 0.05,       // F3：每秒移动少于这么多（归一化单位）算「停住」
      minLoopIntervalMs: 350,   // F3：连续两圈至少间隔这么久（画圈本身就要时间，不需要 1 秒冷却）
      reverseToleranceRad: 0.8  // F3：反方向转超过这么多弧度，认为改了方向，重新累计
    },

    heart: {
      holdDurationMs: 300,      // F5：比心姿势要稳定保持这么多毫秒才触发
      releaseMs: 200,           // F5：姿势松开超过这么久，才允许下一次比心
      maxTipGap: 0.75,          // F5：两手食指尖距离、拇指尖距离都要小于「手掌尺寸 × 0.75」
      minHeartHeight: 0.6,      // F5：食指汇合点要比拇指汇合点高至少「手掌尺寸 × 0.6」（心形的高度）
      minOpening: 0.5,          // F5：同一只手的食指尖和拇指尖至少分开「手掌尺寸 × 0.5」（心中间要有空洞）
      minWristSeparation: 0.8,  // F5：两只手腕在横向上至少分开「手掌尺寸 × 0.8」，且分在心形两侧
      maxGapMs: 150             // F5：保持期间偶尔丢一帧可以容忍，超过这个时间就重新计时
    }
  },

  effects: {
    maxSnowParticles: 3000,   // 雪花粒子上限
    maxHearts: 40,            // 同时存在的爱心上限
    maxStars: 30,             // 第二阶段：空中画星星装饰的上限（第一阶段不用）
    maxGarlandLoops: 6,       // 灯串最多 6 段（画 6 圈绕满整棵树）
    heartsPerBurst: 12,       // 每次比心飞出几颗爱心
    heartLifeMs: [2200, 2700],// 每颗爱心存活时间范围（毫秒），之后淡出消失
    lightsOnDurationMs: 800,  // 开灯动画总时长：从下往上依次亮起
    lightsOffDurationMs: 350, // 关灯动画时长
    garlandGrowMs: 1000,      // 灯串每长一段的动画时长
    snowAccumulateSeconds: 40 // 持续下雪多少秒，地上的积雪达到最厚
  },

  debug: {
    eventHistory: 10,         // 事件记录保留最近几条
    overlayRefreshMs: 200     // 调试面板每隔多久刷新一次文字（太频繁会卡）
  }
};
