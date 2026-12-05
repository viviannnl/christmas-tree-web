import { Audio } from "@remotion/media";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import film from "./film.json";

// 一棵树，三种形态：画面是网页的拍片模式（?film）一帧一帧录下来的（video/scripts/record.mjs），
// 这里只负责把画面接起来、快转时做动态模糊、配上用户的歌（public/song.wav：12月5日.mov 的前 22 秒音轨）。

// 每帧录了几张（和 scripts/record.mjs 一样）：普通 1 张，快转 4 张，两圈的飞速快转 8 张
const subsAt = (t: number) =>
  Math.max(
    1,
    ...film.spins
      .filter(([s, e]) => t >= s - 0.05 && t <= e + 0.05)
      .map(([, , turns = 1]) => (turns > 1 ? 8 : 4)),
  );

const frameSrc = (q: number) =>
  staticFile(`frames/q${String(q).padStart(5, "0")}.jpg`);

export const TreeFilm: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / film.fps;
  // 快转时：这一帧录了好几张（240 fps 网格），叠在一起取平均 = 动态模糊（相当于 360° 快门）
  const subs = subsAt(t);
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {Array.from({ length: subs }, (_, k) => (
        <Img
          key={k}
          src={frameSrc(frame * 8 + k * (8 / subs))}
          style={{
            position: "absolute",
            width: "100%",
            height: "100%",
            opacity: 1 / (k + 1),
          }}
        />
      ))}
      <Audio src={staticFile("song.wav")} />
    </AbsoluteFill>
  );
};
