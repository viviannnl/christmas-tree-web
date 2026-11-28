// 应用状态：唯一可信的数据来源。事件进来 → reduce 算出新状态。
// 特效模块只读状态；数量类的统计（爱心数、积雪厚度、帧率）由特效用 update() 回写。

import { CONFIG } from './config.js';

export function initialState() {
  return {
    lightsOn: false,
    snowing: false,
    garlandLoops: 0,
    garlandColor: 'warm',
    starCount: 0,          // 第二阶段预留，第一阶段永远是 0
    heartCount: 0,         // 当前飘在空中的爱心数
    snowAccumulation: 0,   // 地上积雪程度 0~1（额外字段，方便测试「积雪保留」）
    fps: 0,
    events: []
  };
}

/** 纯函数：根据事件算出新状态（不修改旧对象） */
export function reduce(state, event, cfg = CONFIG) {
  const next = { ...state };
  switch (event.type) {
    case 'lights:toggle':
      next.lightsOn = !state.lightsOn;
      break;
    case 'snow:toggle':
      next.snowing = !state.snowing;
      break;
    case 'circle:loop':
      // 一次搅拌 → 灯串一圈一圈自动绕满整棵树（动画在 effects/garland.js）；已经绕满时再搅拌 → 切换颜色
      if (state.garlandLoops < cfg.effects.maxGarlandLoops) next.garlandLoops = cfg.effects.maxGarlandLoops;
      else next.garlandColor = state.garlandColor === 'warm' ? 'rainbow' : 'warm';
      break;
    case 'heart':
      break; // 爱心数量由特效模块根据实际飘着的爱心回写
    default:
      return state;
  }
  next.events = [...state.events, { ...event }].slice(-cfg.debug.eventHistory);
  return next;
}

function deepFreeze(o) {
  Object.freeze(o);
  for (const v of Object.values(o)) if (v && typeof v === 'object' && !Object.isFrozen(v)) deepFreeze(v);
  return o;
}

const TRACKED = ['lights:toggle', 'snow:toggle', 'circle:loop', 'heart'];

export function createStore(cfg = CONFIG) {
  let state = initialState();
  const unsubs = [];

  /** 把 store 接到事件总线上。要在特效之前调用，这样特效收到事件时状态已经是新的了 */
  function attach(bus) {
    if (unsubs.length) return; // 防止重复接线
    for (const type of TRACKED) unsubs.push(bus.on(type, (e) => { state = reduce(state, e, cfg); }));
  }
  function detach() { while (unsubs.length) unsubs.pop()(); }

  /** 返回只读快照（深拷贝 + 冻结），外部改不到内部状态 */
  function getState() {
    return deepFreeze({ ...state, events: state.events.map((e) => ({ ...e })) });
  }
  function get(key) { return state[key]; }
  /** 特效回写统计数据；只允许改已有字段，且不能改事件驱动的字段 */
  function update(patch) {
    for (const k of Object.keys(patch)) {
      if (!(k in state)) throw new Error(`unknown state key: ${k}`);
      if (['lightsOn', 'snowing', 'garlandLoops', 'garlandColor', 'events'].includes(k)) {
        throw new Error(`${k} can only change through events`);
      }
    }
    state = { ...state, ...patch };
  }
  function reset() { state = { ...initialState(), fps: state.fps }; }

  return { attach, detach, getState, get, update, reset };
}
