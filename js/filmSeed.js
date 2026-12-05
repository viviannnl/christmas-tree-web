// 拍片模式（?film）：Math.random 换成固定种子（mulberry32），每次录出来的画面一模一样。
// 必须在别的模块之前运行（main.js 的第一个 import）。
if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('film')) {
  let a = 20261225;
  Math.random = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
