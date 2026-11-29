// 右下角的摄像头小窗：显示原始画面（水平镜像，像照镜子），不在画面上画任何东西，也不显示任何文字。
// 调试模式（?debug）下，会在视频上面叠一张独立的透明画布画手部骨架。
// 摄像头不可用（被拒绝、没有摄像头、断开、出错）时，整个小窗隐藏，树照常显示，键盘照常可用。

const UNAVAILABLE = new Set(['denied', 'no-device', 'disconnected', 'error']);

export function createCameraPanel(root, { debug = false } = {}) {
  const panel = document.createElement('div');
  panel.id = 'camera-panel';
  panel.className = 'camera-panel';
  const video = document.createElement('video');
  video.id = 'camera-video';
  video.playsInline = true;
  video.muted = true;
  video.autoplay = true;
  panel.append(video);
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
    panel.dataset.status = status;
    panel.classList.toggle('unavailable', UNAVAILABLE.has(status));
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
