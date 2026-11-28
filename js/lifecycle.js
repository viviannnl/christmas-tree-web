// 生命周期：统一管理各个模块的 start / reset / dispose。
// - start():   初始化一次
// - reset():   恢复到初始画面，应用继续运行（按 R）
// - dispose(): 彻底关闭：停渲染、关摄像头、释放显存、移除监听
// 模块按注册顺序 start/reset，按相反顺序 dispose。

export function createLifecycle() {
  const parts = [];
  let phase = 'idle'; // idle → started → disposed

  function register(name, part) {
    if (phase === 'disposed') throw new Error('lifecycle already disposed');
    if (parts.some((p) => p.name === name)) throw new Error(`duplicate lifecycle part: ${name}`);
    parts.push({ name, part });
    // 已经启动后才注册的模块，立刻启动它
    if (phase === 'started' && part.start) return part.start();
  }

  async function start() {
    if (phase !== 'idle') return;
    phase = 'started';
    for (const { name, part } of parts) {
      try { await part.start?.(); } catch (err) { console.error(`[lifecycle] start ${name} failed`, err); }
    }
  }

  function reset() {
    if (phase !== 'started') return;
    for (const { name, part } of parts) {
      try { part.reset?.(); } catch (err) { console.error(`[lifecycle] reset ${name} failed`, err); }
    }
  }

  function dispose() {
    if (phase === 'disposed') return;
    phase = 'disposed';
    for (const { name, part } of [...parts].reverse()) {
      try { part.dispose?.(); } catch (err) { console.error(`[lifecycle] dispose ${name} failed`, err); }
    }
    parts.length = 0;
  }

  return { register, start, reset, dispose, get phase() { return phase; }, get names() { return parts.map((p) => p.name); } };
}
