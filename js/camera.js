// 摄像头 + MediaPipe 手势识别。
// - 只有拿到可用的视频流之后才加载 MediaPipe
// - MediaPipe 用动态 import：CDN 加载失败也不会影响圣诞树
// - 先用 GPU，失败再用 CPU
// - requestAnimationFrame 循环里，只有视频出了新的一帧（currentTime 变了）才识别，不重复处理同一帧
// - 输出「原始帧」（MediaPipe 坐标，不镜像）；镜像在 gestures/index.js 的 toGestureFrame 里统一做一次
// 所有数据都在浏览器本地处理，不上传任何画面或关键点。

import { CONFIG } from './config.js';

export function toRawFrame(result, t) {
  const hands = [];
  const lms = result?.landmarks ?? [];
  for (let i = 0; i < lms.length; i++) {
    const g = result.gestures?.[i]?.[0];
    const h = (result.handedness ?? result.handednesses)?.[i]?.[0];
    hands.push({
      landmarks: lms[i].map((p) => ({ x: p.x, y: p.y, z: p.z })),
      handedness: h?.categoryName ?? 'Unknown',
      gesture: g?.categoryName || 'None',
      score: Number.isFinite(g?.score) ? g.score : 0
    });
  }
  return { t, hands };
}

export function createCameraInput({ video, onRawFrame, onStatus, cfg = CONFIG }) {
  let stream = null, recognizer = null, raf = 0, stopped = false;
  let status = 'idle', delegate = null, failure = null;
  let lastVideoTime = -1, lastTs = 0, lastRecognizeAt = -Infinity;
  let recFrames = 0, recWindow = 0, recognitionFps = 0, lastHands = 0;

  function set(s) { status = s; try { onStatus?.(s); } catch (err) { console.error(err); } }

  function classify(err) {
    const n = err?.name ?? '';
    if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return 'denied';
    if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError' || n === 'NotReadableError') return 'no-device';
    return 'error';
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) { failure = 'getUserMedia unsupported'; set('no-device'); return; }
    set('requesting');
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: cfg.camera.width }, height: { ideal: cfg.camera.height }, facingMode: 'user' },
        audio: false
      });
    } catch (err) {
      failure = `${err?.name}: ${err?.message}`;
      console.warn('[camera] getUserMedia failed', err);
      set(classify(err));
      return;
    }
    if (stopped) { stopTracks(); return; }
    for (const track of stream.getVideoTracks()) track.addEventListener('ended', onEnded);
    video.srcObject = stream;
    try { await video.play(); } catch { /* autoplay 被拦也没关系，muted 视频通常允许 */ }

    set('loading-model');
    try {
      recognizer = await createRecognizer();
    } catch (err) {
      failure = `MediaPipe: ${err?.message ?? err}`;
      console.warn('[camera] MediaPipe initialisation failed', err);
      set('error');
      return;
    }
    if (stopped) { recognizer.close(); recognizer = null; return; }
    set('running');
    raf = requestAnimationFrame(loop);
  }

  async function createRecognizer() {
    const mp = cfg.mediapipe;
    const { FilesetResolver, GestureRecognizer } = await import(/* @vite-ignore */ mp.bundleUrl);
    const fileset = await FilesetResolver.forVisionTasks(mp.wasmUrl);
    const options = (d) => ({
      baseOptions: { modelAssetPath: mp.modelUrl, delegate: d },
      runningMode: 'VIDEO',
      numHands: mp.numHands,
      minHandDetectionConfidence: mp.minHandDetectionConfidence,
      minHandPresenceConfidence: mp.minHandPresenceConfidence,
      minTrackingConfidence: mp.minTrackingConfidence
    });
    try {
      const r = await GestureRecognizer.createFromOptions(fileset, options('GPU'));
      delegate = 'GPU';
      return r;
    } catch (err) {
      console.warn('[camera] GPU delegate failed, retrying on CPU', err);
      const r = await GestureRecognizer.createFromOptions(fileset, options('CPU'));
      delegate = 'CPU';
      return r;
    }
  }

  function loop(now) {
    if (stopped) return;
    raf = requestAnimationFrame(loop);
    if (video.readyState < 2 || video.currentTime === lastVideoTime) return; // 没有新帧
    // 识别频率上限 = targetRecognitionFPS（默认 30）。摄像头是 60fps 时也不用每帧都识别，把 GPU 留给 3D 画面
    if (now - lastRecognizeAt < 1000 / cfg.camera.targetRecognitionFPS - 4) return;
    lastRecognizeAt = now;
    lastVideoTime = video.currentTime;
    let ts = performance.now();
    if (ts <= lastTs) ts = lastTs + 1; // MediaPipe 要求时间戳严格递增
    lastTs = ts;
    let result;
    try { result = recognizer.recognizeForVideo(video, ts); } catch (err) { console.warn('[camera] recognize failed', err); return; }
    recFrames++;
    if (now - recWindow >= 1000) { recognitionFps = (recFrames * 1000) / Math.max(1, now - recWindow); recFrames = 0; recWindow = now; }
    const frame = toRawFrame(result, video.currentTime * 1000);
    lastHands = frame.hands.length;
    onRawFrame(frame);
  }

  function onEnded() {
    cancelAnimationFrame(raf);
    failure = 'camera track ended';
    set('disconnected');
  }

  function stopTracks() {
    if (!stream) return;
    for (const t of stream.getTracks()) { t.removeEventListener('ended', onEnded); t.stop(); }
    stream = null;
  }

  function dispose() {
    stopped = true;
    cancelAnimationFrame(raf);
    stopTracks();
    video.srcObject = null;
    try { recognizer?.close(); } catch { /* ignore */ }
    recognizer = null;
  }

  function getStatus() {
    return { mode: 'camera', status, delegate, recognitionFps: Math.round(recognitionFps * 10) / 10, hands: lastHands,
      videoWidth: video.videoWidth || 0, videoHeight: video.videoHeight || 0, failure };
  }

  return { start, dispose, getStatus };
}
