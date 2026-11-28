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

  // 麦克风：只用来听「响指」那一声「啪」（只在浏览器里分析音量，不录音、不上传）
  audio: {
    highpassHz: 1800,         // 只看 1800Hz 以上的声音：响指的「啪」主要在高频，说话、敲桌子的「咚」主要在低频
    onsetRatio: 12,           // 高频音量突然变成背景噪声的 12 倍以上（约 +11dB）才算「一声」
    minRiseRatio: 4,          // 而且要比上一小段（约 3 毫秒）猛增 4 倍以上：响指是瞬间爆发的
    minLevel: 0.0004,         // 高频能量的绝对下限（均方值），太小的声音不管
    minHighRatio: 0.25,       // 高频能量至少占全部能量的 25%（排除「咚」一类的低频声音）
    maxDecayMs: 90,           // 响指很短：90 毫秒内要降到峰值的 1/10 以下，持续的声音（说话、音乐）不算
    decayRatio: 0.1,
    refractoryMs: 200,        // 一声之后 200 毫秒内不再检测（回声）
    floorTauMs: 800,          // 背景噪声估计的时间常数
    ignoreOwnSoundMs: 350     // 网页自己播放音效后的这么多毫秒内，听到的声音不算（免得把自己的「啵」当成响指）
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

    // F3：手不动，朝下的食指「搅拌」（指尖画小圈）。只看指尖相对食指根的位置（单位 = 手掌尺寸），
    // 所以整只手一起动不算。从正面看水平转圈会被压扁，所以除了左右位置，还用指尖的深度 z 和上下起伏当第二个方向。
    stir: {
      minDownCos: 0.5,          // 食指方向（指根→指尖）和「正下方」的夹角余弦至少 0.5（夹角 ≤ 60°）
      minAmplitudeX: 0.12,      // 指尖左右摆动的半幅至少是手掌尺寸的 12%（约 8° 的倾斜），太小当手抖
      maxAmplitudeX: 1.5,       // 左右摆动太大不像搅拌
      minSwings: 2,             // 指尖左右摆过中线 2 次（第一次确定在哪一边之后；合起来约 1~1.5 圈），而且最近一个来回像在转圈，算一次搅拌
      swingHysteresis: 0.35,    // 要越过「中线 ± 半幅 × 0.35」才算摆到另一边（防止在中线附近抖动被数成很多次）
      minHalfCycleMs: 120,      // 半圈最快 120ms（更快的是抖动）
      maxHalfCycleMs: 1500,     // 半圈最慢 1.5 秒（更慢不像搅拌；真人录制约 350ms）
      minDepthY: 0.05,          // 「前后」信号之一：指尖上下起伏的半幅 ≥ 手掌尺寸的 5%（相机在手上方时，近处的指尖在画面里偏下）
      minDepthZ: 0.12,          // 「前后」信号之二：MediaPipe 深度 z（指尖 - 指根）的半幅 ≥ 手掌尺寸的 12%
      minDepthRatio: 0.2,       // 至少一个「前后」信号的幅度 ≥ 左右幅度 × 0.2（转圈时前后和左右差不多大）
      minChannelCorr: 0.3,      // 单个「前后」信号（y 或 z）和左右速度的相关系数低于 0.3 就当作噪声，不用它
      minPhaseCorr: 0.5,        // 「前后」和「左右速度」的相关系数至少 0.5 才像在转圈（只是左右摆、或深度只是噪声时不相关）（按最近一整个来回计算）
      smoothMs: 60,             // 指尖位置做轻微平滑的时间常数（毫秒），减少关键点抖动
      maxGapMs: 150,            // 两帧之间断开超过 150ms（手丢失），重来
      maxStepDistance: 2.5,     // 相邻两帧指尖（相对指根）最多移动手掌尺寸的 2.5 倍，否则认为是识别出错（真人快速搅拌每帧可达 1.6）
      windowMs: 1500,           // 用最近这么多毫秒的轨迹来估计中线、幅度和相位
      minPoints: 8,             // 至少要这么多个点才开始判断
      minIdleSpeed: 0.6,        // 每秒移动少于手掌尺寸的 60%（按 200ms 内的位移算）算「停住」；搅拌时约 2~4
      rearmMs: 800              // 一次搅拌只触发一次；手指停下（或手离开）这么久之后，再搅才算新的一次
    },

    // 打响指 = 麦克风听到「啪」 + 摄像头看到「拇指和中指捏住 → 突然分开」，两者时间对得上才算（开关灯）
    snap: {
      pinchMax: 0.4,            // 拇指尖和中指尖的距离 < 手掌尺寸 × 0.4 算「捏住」（准备打响指）
      minMiddleReach: 1.2,      // 捏住时中指尖离手腕至少「手掌尺寸 × 1.2」（排除握拳：握拳时拇指也压在中指上，但中指缩在掌心）
      releaseMin: 0.6,          // 响指之后拇指尖和中指尖分开 > 手掌尺寸 × 0.6
      pinchBeforeMs: 1200,      // 「啪」之前这么久以内要看到过捏住
      releaseBeforeMs: 200,     // 「分开」最早可以比「啪」早这么多（摄像头和麦克风的时间有误差）
      releaseAfterMs: 450       // 「分开」最晚可以比「啪」晚这么多（摄像头画面比声音晚到）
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
    garlandGrowMs: 1000,      // 灯串自动绕树时，每绕一圈的动画时长（6 圈共约 6 秒）
    snowAccumulateSeconds: 40 // 持续下雪多少秒，地上的积雪达到最厚
  },

  debug: {
    eventHistory: 10,         // 事件记录保留最近几条
    overlayRefreshMs: 200     // 调试面板每隔多久刷新一次文字（太频繁会卡）
  }
};
