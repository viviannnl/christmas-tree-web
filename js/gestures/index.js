// 手势引擎：把一帧手部数据（和麦克风听到的「啪」）交给 5 个检测器，汇总它们发出的事件。
// 也负责把 MediaPipe 的原始坐标转换成「镜像坐标」（全应用只在这里镜像一次）。

import { CONFIG } from '../config.js';
import { createDetector as lightSwitch } from './lightSwitch.js';
import { createDetector as snow } from './snow.js';
import { createDetector as stir } from './stir.js';
import { createDetector as heart } from './heart.js';
import { createDetector as snap } from './snap.js';

/**
 * 原始帧（MediaPipe 坐标，没有镜像）→ 手势帧（镜像坐标：x 向右 = 用户自己的右边）。
 * 无效的手、缺失的关键点会被过滤掉；整帧无效则返回 null。
 */
export function toGestureFrame(raw) {
  if (!raw || !Number.isFinite(raw.t)) return null;
  const hands = [];
  for (const h of Array.isArray(raw.hands) ? raw.hands : []) {
    if (!h || !Array.isArray(h.landmarks) || h.landmarks.length !== 21) continue;
    if (!h.landmarks.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))) continue;
    hands.push({
      landmarks: h.landmarks.map((p) => ({ x: 1 - p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : 0 })),
      handedness: typeof h.handedness === 'string' ? h.handedness : 'Unknown',
      gesture: typeof h.gesture === 'string' ? h.gesture : 'None',
      score: Number.isFinite(h.score) ? h.score : 0
    });
  }
  return { t: raw.t, hands };
}

export function createGestureEngine(config = CONFIG.gestures) {
  const detectors = [lightSwitch(config), snow(config), stir(config), heart(config), snap(config)];
  let lastT = -Infinity;
  // 「开关灯」有两种手势（握拳→张手、打响指），1 秒内只认第一个，避免一个动作同时被两种手势认出来、开了又关
  const EXCLUSIVE = new Set(['lights:toggle']);
  const lastByType = new Map();

  function dedupe(events) {
    return events.filter((e) => {
      if (!EXCLUSIVE.has(e.type)) return true;
      const prev = lastByType.get(e.type);
      if (prev !== undefined && Math.abs(e.timestamp - prev) < config.eventCooldownMs) return false;
      lastByType.set(e.type, e.timestamp);
      return true;
    });
  }

  /** 输入手势帧（已镜像），返回事件数组 */
  function processFrame(frame) {
    if (!frame || !Number.isFinite(frame.t)) return [];
    if (frame.t < lastT) reset(); // 时间倒退（换了数据源 / 回放重新开始）：清空状态
    lastT = frame.t;
    const out = [];
    for (const d of detectors) {
      try { out.push(...d.processFrame(frame)); } catch (err) { console.error('[gestures] detector failed', err); }
    }
    return dedupe(out);
  }

  /** 麦克风听到的「啪」（时间已经换算成摄像头帧的时钟） */
  function processAudio(onset) {
    const out = [];
    for (const d of detectors) {
      if (!d.processAudio) continue;
      try { out.push(...d.processAudio(onset)); } catch (err) { console.error('[gestures] detector failed', err); }
    }
    return dedupe(out);
  }

  function reset() { lastT = -Infinity; lastByType.clear(); for (const d of detectors) d.reset(); }

  return { processFrame, processAudio, reset };
}
