// 手势提示卡片（屏幕顶部，一次一张，约 3 秒，淡入淡出）+ 事件触发时的短暂文字反馈。

export const HINTS = [
  { icon: '🫰', text: 'Snap your fingers for the lights' },
  { icon: '✊ → 🖐', text: 'Or make a fist, then open your hand' },
  { icon: '🖐 ↓', text: 'Make it snow' },
  { icon: '👇 🌀', text: 'Keep your hand still, stir with your finger' },
  { icon: '🫶', text: 'Send some love' }
];

export function createHints(root, { rounds = 2, holdMs = 3000, fadeMs = 500 } = {}) {
  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.setAttribute('role', 'status');
  hint.innerHTML = '<span class="hint-icon"></span><span class="hint-text"></span>';
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('aria-live', 'polite');
  root.append(hint, toast);

  let timer = null, toastTimer = null, index = 0, shown = 0, paused = false;

  function showNext() {
    clearTimeout(timer);
    if (shown >= HINTS.length * rounds) { hint.classList.remove('visible'); return; }
    if (paused) { timer = setTimeout(showNext, 600); return; }
    const h = HINTS[index % HINTS.length];
    hint.querySelector('.hint-icon').textContent = h.icon;
    hint.querySelector('.hint-text').textContent = h.text;
    hint.classList.add('visible');
    index++; shown++;
    timer = setTimeout(() => {
      hint.classList.remove('visible');
      timer = setTimeout(showNext, fadeMs + 150);
    }, holdMs);
  }

  /** 事件反馈：比如 "Lights On!"。显示时提示卡片先让开 */
  function flash(text) {
    clearTimeout(toastTimer);
    toast.textContent = text;
    toast.classList.remove('visible');
    void toast.offsetWidth; // 重新触发动画
    toast.classList.add('visible');
    paused = true;
    hint.classList.add('dimmed');
    toastTimer = setTimeout(() => {
      toast.classList.remove('visible');
      paused = false;
      hint.classList.remove('dimmed');
    }, 1500);
  }

  function start() { setTimeout(showNext, 900); }
  function reset() { clearTimeout(toastTimer); toast.classList.remove('visible'); paused = false; hint.classList.remove('dimmed'); }
  function dispose() { clearTimeout(timer); clearTimeout(toastTimer); hint.remove(); toast.remove(); }

  return { start, flash, reset, dispose, get toastText() { return toast.textContent; } };
}
