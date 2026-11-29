# image_check.py: run with Blender's own Python (numpy is bundled, no installs needed)
#   blender -b --python image_check.py -- analyze ref.jpg
#   blender -b --python image_check.py -- compare ref.jpg render.png side_by_side.png
import bpy, sys, json
import numpy as np

def load(path, size=None):
    img = bpy.data.images.load(path, check_existing=False)
    if size:
        img.scale(*size)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[:, :, :3], (w, h)   # sRGB values, rows bottom-up

def stats(a):
    lum = 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]
    h, w = lum.shape
    regions = {  # rows are bottom-up
        "top_left": lum[h // 2:, :w // 2], "top_right": lum[h // 2:, w // 2:],
        "bottom_left": lum[:h // 2, :w // 2], "bottom_right": lum[:h // 2, w // 2:],
        "center": lum[h // 4:3 * h // 4, w // 4:3 * w // 4],
    }
    rng = np.random.default_rng(0)
    flat = a.reshape(-1, 3)
    s = flat[rng.choice(len(flat), min(5000, len(flat)), replace=False)]
    c = s[rng.choice(len(s), 6, replace=False)]
    for _ in range(20):
        lab = ((s[:, None, :] - c[None]) ** 2).sum(-1).argmin(1)
        c = np.array([s[lab == k].mean(0) if (lab == k).any() else c[k] for k in range(len(c))])
    share = np.bincount(lab, minlength=len(c)) / len(s)
    palette = [{"hex": "#%02x%02x%02x" % tuple(int(round(min(1, max(0, v)) * 255)) for v in c[k]),
                "share": round(float(share[k]), 3)} for k in share.argsort()[::-1]]
    return {
        "mean_luminance": round(float(lum.mean()), 3),
        "p5_p50_p95": [round(float(np.percentile(lum, p)), 3) for p in (5, 50, 95)],
        "clipped_white_pct": round(float((lum > 0.98).mean() * 100), 2),
        "crushed_black_pct": round(float((lum < 0.02).mean() * 100), 2),
        "saturation_mean": round(float((a.max(-1) - a.min(-1)).mean()), 3),
        "regions_luminance": {k: round(float(v.mean()), 3) for k, v in regions.items()},
        "palette": palette,
    }

args = sys.argv[sys.argv.index("--") + 1:]
if args[0] == "analyze":
    a, (w, h) = load(args[1])
    print(json.dumps({"size": [w, h], "aspect": round(w / h, 4), **stats(a)}, indent=2))
elif args[0] == "compare":
    ren, (w, h) = load(args[2])
    ref, _ = load(args[1], size=(w, h))
    rs, ns = stats(ref), stats(ren)
    diff = {
        "mean_luminance_delta": round(ns["mean_luminance"] - rs["mean_luminance"], 3),
        "region_deltas": {k: round(ns["regions_luminance"][k] - rs["regions_luminance"][k], 3)
                          for k in rs["regions_luminance"]},
        "saturation_delta": round(ns["saturation_mean"] - rs["saturation_mean"], 3),
        "reference_palette": rs["palette"], "render_palette": ns["palette"],
    }
    side = np.concatenate([ref, ren], axis=1)
    rgba = np.concatenate([side, np.ones(side.shape[:2] + (1,), np.float32)], axis=-1)
    out = bpy.data.images.new("side_by_side", 2 * w, h)
    out.pixels.foreach_set(rgba.ravel())
    out.filepath_raw, out.file_format = args[3], 'PNG'
    out.save()
    print(json.dumps(diff, indent=2))
