// 事件总线：手势、键盘、回放都通过这里发事件，特效和状态在这里监听。
// 纯 JS，不依赖浏览器，可以在 Node 里单独测试。

export const PHASE1_EVENTS = Object.freeze(['lights:toggle', 'snow:toggle', 'circle:loop', 'heart']);
export const PHASE2_EVENTS = Object.freeze(['star:drawn', 'star:failed']); // 第二阶段预留
export const SOURCES = Object.freeze(['gesture', 'keyboard', 'replay']);

const now = () => (globalThis.performance ? performance.now() : Date.now());

export function createEventBus({ historyLimit = 10 } = {}) {
  const listeners = new Map(); // eventName -> Set<callback>，用 Set 天然防止重复注册
  let history = [];

  function on(name, cb) {
    if (typeof cb !== 'function') throw new TypeError('callback must be a function');
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(cb);
    return () => off(name, cb);
  }

  function off(name, cb) {
    const set = listeners.get(name);
    if (!set) return;
    set.delete(cb);
    if (set.size === 0) listeners.delete(name);
  }

  function emit(name, payload = {}) {
    const event = Object.freeze({
      type: name,
      timestamp: Number.isFinite(payload.timestamp) ? payload.timestamp : now(),
      source: SOURCES.includes(payload.source) ? payload.source : 'keyboard',
      confidence: Number.isFinite(payload.confidence) ? payload.confidence : 1
    });
    history.push(event);
    if (history.length > historyLimit) history = history.slice(-historyLimit);
    const set = listeners.get(name);
    if (set) {
      // 复制一份再遍历：回调里 off 自己也不会打乱循环
      for (const cb of [...set]) {
        try { cb(event); } catch (err) { console.error(`[events] listener for "${name}" failed`, err); }
      }
    }
    return event;
  }

  /** 清除所有监听（dispose 时用） */
  function clear() { listeners.clear(); history = []; }
  /** 只清除事件记录（reset 时用，监听保留） */
  function clearHistory() { history = []; }
  function getHistory() { return history.map((e) => ({ ...e })); }
  function listenerCount(name) {
    if (name) return listeners.get(name)?.size ?? 0;
    let n = 0;
    for (const s of listeners.values()) n += s.size;
    return n;
  }

  return { on, off, emit, clear, clearHistory, getHistory, listenerCount };
}
