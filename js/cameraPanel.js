// 右下角的摄像头小窗：显示原始画面（水平镜像，像照镜子），不在画面上画任何东西。
// 调试模式（?debug）下，会在视频上面叠一张独立的透明画布画手部骨架。
// 摄像头不可用时，显示友好的提示文字（不显示浏览器的原始报错）。

export const FRIENDLY_UNAVAILABLE = 'Camera unavailable — you can still enjoy the Christmas tree using keyboard controls.';

const MESSAGES = {
  idle: '',
  requesting: 'Waiting for camera permission…',
  'loading-model': 'Getting ready to see your hands…',
  running: '',
  replay: 'Replaying recorded hands',
  'replay-finished': 'Replay finished',
  denied: FRIENDLY_UNAVAILABLE,
  'no-device': FRIENDLY_UNAVAILABLE,
  disconnected: FRIENDLY_UNAVAILABLE,
  error: FRIENDLY_UNAVAILABLE
};

export function createCameraPanel(root, { debug = false } = {}) {
  const panel = document.createElement('div');
  panel.id = 'camera-panel';
  panel.className = 'camera-panel';
  const video = document.createElement('video');
  video.id = 'camera-video';
  video.playsInline = true;
  video.muted = true;
  video.autoplay = true;
  const msg = document.createElement('div');
  msg.className = 'camera-message';
  panel.append(video, msg);
  let overlay = null;
  if (debug) {
    overlay = document.createElement('canvas');
    overlay.id = 'camera-debug-overlay';
    overlay.width = 640; overlay.height = 480;
    panel.append(overlay);
  }
  root.append(panel);

  let hidden = false;

  function setStatus(status) {
    const text = MESSAGES[status] ?? '';
    msg.textContent = text;
    panel.dataset.status = status;
    panel.classList.toggle('has-message', !!text);
    panel.classList.toggle('has-video', status === 'running' || status === 'loading-model');
  }

  function onMetadata() {
    if (video.videoWidth && video.videoHeight) {
      panel.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
      if (overlay) { overlay.width = video.videoWidth; overlay.height = video.videoHeight; }
    }
  }
  video.addEventListener('loadedmetadata', onMetadata);

  function toggle(force) {
    hidden = typeof force === 'boolean' ? !force : !hidden;
    panel.classList.toggle('hidden', hidden);
  }

  function dispose() { video.removeEventListener('loadedmetadata', onMetadata); video.srcObject = null; panel.remove(); }

  setStatus('idle');
  return { video, overlay, panel, setStatus, toggle, dispose, get visible() { return !hidden; } };
}
