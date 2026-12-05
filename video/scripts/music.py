"""宣传片的配乐（用代码合成的占位音乐，大概的氛围，可以以后换成真的音乐）。

    python3 video/scripts/music.py            → video/public/music.wav（48 kHz 立体声，40 秒）

D 大调，120 BPM（一拍 0.5 秒，一小节 2 秒），和弦 D – Bm – G – A 循环。
每一段的乐器跟着画面的形态换：
  3D     = 八音盒（钟琴）+ 柔和的铺底
  ASCII  = 加一层 8-bit 方波琶音
  纸艺   = 拨弦（Karplus-Strong）+ 纸片翻起来的「啪」
  快转   = 呼呼的风声（扫频噪音）；变身的瞬间 = 低音「砰」；最后一次快转每换一次形态一个鼓点
时间点和 js/film.js 的 FILM.cues 对应（改了网页的时间，这里也要改）。
"""
import os
import numpy as np
from scipy.signal import butter, sosfilt
from scipy.io import wavfile

SR = 48000
DUR = 40.0
N = int(SR * DUR)
rng = np.random.default_rng(1225)
L = np.zeros(N)
R = np.zeros(N)

# ---------- 画面的时间点（和 js/film.js 一样） ----------
SPINS = [(7.0, 9.0), (15.0, 17.0), (24.6, 26.6), (31.2, 33.2)]
LIGHTS = [3.6, 30.4]
ASCII_IGNITE = 9.0          # ASCII 星星点燃（扫描线扫到树尖）
PAPER_IN = 15.1             # 纸片开始弹起来
PAPER_OUT = 24.6
BLACK = (27.0, 27.6)        # 纸艺 → 3D 中间黑一下
CUTS = [31.7, 32.2, 32.7]   # 最后一次快转：三次换形态
HEART = 33.9
OUTRO = 36.0

BEAT = 0.5
def midi(n): return 440.0 * 2 ** ((n - 69) / 12)
# D – Bm – G – A（根音在 D3 附近），每小节 2 秒
CHORDS = [[50, 54, 57], [47, 50, 54], [43, 47, 50], [45, 49, 52]]


def add(sig, t0, pan=0.0, gain=1.0):
    i = int(t0 * SR)
    if i >= N or i + len(sig) <= 0:
        return
    s = sig
    if i < 0:
        s, i = s[-i:], 0
    s = s[: N - i] * gain
    L[i:i + len(s)] += s * np.sqrt(0.5 * (1 - pan))
    R[i:i + len(s)] += s * np.sqrt(0.5 * (1 + pan))


def env_ad(n, a, d):
    t = np.arange(n) / SR
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)


def bell(f, dur=2.2, bright=1.0):
    n = int(SR * dur); t = np.arange(n) / SR
    s = np.zeros(n)
    for k, (m, a, d) in enumerate([(1, 1, 1.0), (2.0, 0.35 * bright, 0.5), (3.01, 0.18 * bright, 0.3), (4.17, 0.1 * bright, 0.18)]):
        s += a * np.sin(2 * np.pi * f * m * t) * np.exp(-t / (d * dur / 2.2))
    return s * np.minimum(1, t / 0.003)


def pad(freqs, dur, att=1.2, rel=1.5):
    n = int(SR * dur); t = np.arange(n) / SR
    s = np.zeros(n)
    for f in freqs:
        for det in (-0.08, 0.0, 0.08):
            ff = f * 2 ** (det / 12)
            s += np.sin(2 * np.pi * ff * t + rng.uniform(0, 6.28)) + 0.25 * np.sin(4 * np.pi * ff * t) + 0.1 * np.sin(6 * np.pi * ff * t)
    e = np.minimum(1, t / att) * np.minimum(1, (dur - t) / rel).clip(0, 1)
    return s * e / (len(freqs) * 3)


def square(f, dur=0.18):
    n = int(SR * dur); t = np.arange(n) / SR
    s = np.sign(np.sin(2 * np.pi * f * t)) * 0.5 + 0.5 * np.sign(np.sin(2 * np.pi * f * 2 * t)) * 0.3
    s = np.round(s * 8) / 8                                 # 8-bit 的颗粒感
    return s * np.exp(-t / (dur * 0.35)) * np.minimum(1, t / 0.002)


def pluck(f, dur=1.4):
    n = int(SR * dur); p = max(2, int(SR / f))
    buf = rng.uniform(-1, 1, p)
    out = np.zeros(n)
    for i in range(n):
        out[i] = buf[i % p]
        buf[i % p] = 0.5 * (buf[i % p] + buf[(i + 1) % p]) * 0.996
    return out * 0.8


def noise(n): return rng.uniform(-1, 1, n)


def bandsweep(dur, f0, f1, q=1.2):
    """频率从 f0 扫到 f1 的带通噪音（一小块一小块地滤）"""
    n = int(SR * dur); out = np.zeros(n); src = noise(n); blk = 1024
    for i in range(0, n, blk):
        k = i / n; fc = f0 * (f1 / f0) ** k
        lo, hi = max(30, fc / (1 + 1 / q)), min(SR / 2 - 100, fc * (1 + 1 / q))
        sos = butter(2, [lo, hi], btype='band', fs=SR, output='sos')
        out[i:i + blk] = sosfilt(sos, src[i:i + blk + 2048])[:len(out[i:i + blk])]
    return out


def whoosh(t0, dur):
    s = bandsweep(dur, 300, 2400) * np.sin(np.linspace(0, np.pi, int(SR * dur))) ** 1.5
    s2 = bandsweep(dur, 160, 700)
    s = s + 0.6 * s2 * np.sin(np.linspace(0, np.pi, len(s2))) ** 2
    add(s * 0.5, t0, pan=-0.3)
    add(np.roll(s, 2400) * 0.5, t0, pan=0.3)


def boom(t0, gain=0.9):
    n = int(SR * 1.6); t = np.arange(n) / SR
    f = 38 + 70 * np.exp(-t * 9)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.5)
    sos = butter(2, 1800, fs=SR, output='sos')
    s += 0.5 * sosfilt(sos, noise(n)) * np.exp(-t / 0.08)
    add(s * gain, t0)


def flap(t0, gain=0.25, pan=0.0):
    n = int(SR * 0.09); t = np.arange(n) / SR
    sos = butter(2, [500, 3500], btype='band', fs=SR, output='sos')
    add(sosfilt(sos, noise(n)) * np.exp(-t / 0.02) * gain, t0, pan)


def tom(t0, gain=0.8):
    n = int(SR * 0.7); t = np.arange(n) / SR
    f = 90 + 80 * np.exp(-t * 18)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.22)
    sos = butter(2, [1500, 7000], btype='band', fs=SR, output='sos')
    s += 0.35 * sosfilt(sos, noise(n)) * np.exp(-t / 0.05)
    add(s * gain, t0)


def sparkle(t0, base=74, n=10, step=0.045, gain=0.22):
    scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26]
    for k in range(n):
        add(bell(midi(base + scale[k % len(scale)]), 1.4, 1.2), t0 + k * step, pan=-0.6 + 1.2 * k / n, gain=gain * (1 - 0.4 * k / n))


def chord_at(t): return CHORDS[int(t // 2) % 4]


def level(t):
    """整首歌的音量曲线：开头轻、ASCII / 纸艺满、黑屏时几乎没有、比心最满、最后淡出"""
    pts = [(0, 0.35), (3.6, 0.6), (7, 0.8), (9, 1.0), (24.6, 1.0), (26.8, 0.25), (27.6, 0.15), (30.4, 0.7), (31.2, 1.0), (36, 1.0), (39.5, 0.0), (40, 0)]
    xs, ys = zip(*pts)
    return float(np.interp(t, xs, ys))


# ---------- 铺底（一直在，换和弦） ----------
for bar in range(20):
    t0 = bar * 2.0
    if BLACK[0] - 0.4 < t0 < BLACK[1]:
        continue
    add(pad([midi(n) for n in chord_at(t0)] + [midi(chord_at(t0)[0] - 12)], 2.6, att=0.6, rel=1.0), t0, gain=0.22 * level(t0))

# ---------- 八音盒琶音（3D 段、最后一段） ----------
ARP = [0, 1, 2, 1, 0, 1, 2, 1]
def arp(t_from, t_to, voice, gain, octave=24, every=0.25):
    t = t_from
    while t < t_to:
        ch = chord_at(t); k = int(round(t / every))
        note = ch[ARP[k % 8]] + octave + (12 if k % 8 == 4 else 0)
        voice(note, t, gain * level(t))
        t += every

arp(3.6, 7.0, lambda n, t, g: add(bell(midi(n), 1.6), t, pan=0.25 * np.sin(t * 3), gain=g * 0.18), 0.9, every=0.5)
arp(9.0, 15.0, lambda n, t, g: add(bell(midi(n), 1.6), t, pan=0.3 * np.sin(t * 3), gain=g * 0.14), 1.0)
arp(31.2, 38.0, lambda n, t, g: add(bell(midi(n), 1.8), t, pan=0.3 * np.sin(t * 3), gain=g * 0.16), 1.0)

# ---------- ASCII：8-bit 方波 ----------
arp(9.0, 15.4, lambda n, t, g: add(square(midi(n + 12), 0.16), t, pan=-0.2, gain=g * 0.05), 1.0, octave=12, every=0.125)

# ---------- 纸艺：拨弦 ----------
arp(16.0, 25.0, lambda n, t, g: add(pluck(midi(n)), t, pan=0.35 * np.sin(t * 2.1), gain=g * 0.3), 1.0, octave=12, every=0.25)

# ---------- 主旋律（钟琴，简单的上行 / 下行，跟着和弦） ----------
MEL = [(0, 78), (1, 76), (1.5, 74), (2, 74), (3, 71), (4, 79), (5, 78), (5.5, 76), (6, 76), (7, 73)]   # 两小节一句（拍）
def melody(t0, reps, gain):
    for r in range(reps):
        for b, n in MEL:
            t = t0 + r * 4.0 + b * BEAT
            add(bell(midi(n), 2.4, 0.8), t, pan=0.1, gain=gain * level(t))
melody(11.0, 1, 0.16)
melody(19.0, 1, 0.16)
melody(33.9, 1, 0.2)

# ---------- 音效 ----------
add(bandsweep(8.0, 200, 500) * np.minimum(1, np.arange(int(SR * 8)) / SR / 2.0) * np.exp(-np.arange(int(SR * 8)) / SR / 4) * 0.08, 0.0)   # 开头的风声
add(bell(midi(86), 3.0, 0.6), 2.65, gain=0.35)                     # 星星「叮」
add(bell(midi(98), 2.0, 0.6), 2.67, gain=0.12)
for t in LIGHTS:
    sparkle(t)                                                      # 开灯：一串往上的铃声
for s, e in SPINS:
    whoosh(s, e - s)                                                # 快转：呼——
boom(ASCII_IGNITE)                                                  # ASCII 星星点燃
for k in range(40):                                                 # 字掉下来：一串细碎的 8-bit 小音
    t = 15.05 + k * 0.035 + rng.uniform(0, 0.02)
    add(square(midi(int(rng.integers(84, 100))), 0.05), t, pan=rng.uniform(-0.7, 0.7), gain=0.05 * (1 - k / 45))
for k in range(26):                                                 # 纸片弹起来：啪啪啪
    flap(PAPER_IN + 0.45 + k * 0.13 + rng.uniform(0, 0.05), 0.22, rng.uniform(-0.6, 0.6))
for k in range(22):                                                 # 纸片倒下去：从远到近
    flap(PAPER_OUT + k * 0.09 + rng.uniform(0, 0.04), 0.18 + 0.1 * k / 22, rng.uniform(-0.7, 0.7))
add(pad([midi(62), midi(69), midi(74)], 3.5, att=2.5, rel=0.8), 27.6, gain=0.18)   # 3D 再次亮起来
add(bell(midi(86), 3.0, 0.6), 30.25, gain=0.3)
for i, t in enumerate(CUTS):
    tom(t, 0.7 + 0.1 * i)                                           # 三次换形态：三个鼓点
boom(33.2, 0.5)
for k, n in enumerate([74, 78, 81, 86]):
    add(bell(midi(n), 3.0, 0.9), HEART + k * 0.09, pan=-0.3 + 0.2 * k, gain=0.2)   # 比心：甜甜的和弦
add(bell(midi(62), 4.5, 0.5), 39.0, gain=0.3)                       # 最后一个音
add(bell(midi(74), 4.0, 0.5), 39.02, gain=0.15)

# ---------- 简单的混响（几条延迟线）+ 母带 ----------
def reverb(x):
    y = x.copy()
    for d, g in [(0.031, 0.35), (0.047, 0.3), (0.071, 0.25), (0.113, 0.2), (0.173, 0.15), (0.241, 0.1)]:
        k = int(d * SR); y[k:] += x[:-k] * g
    return y
L2, R2 = reverb(L), reverb(np.roll(R, 360))
mix = np.stack([L2, R2], axis=1)
mix = np.tanh(mix / (np.max(np.abs(mix)) * 0.7)) * 0.9
mix[-int(SR * 0.3):] *= np.linspace(1, 0, int(SR * 0.3))[:, None]
out = os.path.join(os.path.dirname(__file__), '..', 'public', 'music.wav')
wavfile.write(out, SR, (mix * 32767).astype(np.int16))
print('wrote', os.path.abspath(out))
