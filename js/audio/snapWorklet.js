// AudioWorklet：在音频线程里分析麦克风声音，听到「啪」就通知主线程。只分析音量，不保存、不上传任何声音。
import { createOnsetDetector } from './onset.js';

class SnapOnsetProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.detector = createOnsetDetector({ sampleRate });
    this.meterAt = 0;
  }

  process(inputs) {
    const ch = inputs[0]?.[0];
    if (ch && ch.length) {
      for (const o of this.detector.process(ch, currentTime)) this.port.postMessage({ type: 'onset', t: o.t, strength: o.strength });
      if (currentTime - this.meterAt > 0.25) { // 调试面板用的音量表
        this.meterAt = currentTime;
        this.port.postMessage({ type: 'level', level: this.detector.level, floor: this.detector.floor });
      }
    }
    return true;
  }
}

registerProcessor('snap-onset', SnapOnsetProcessor);
