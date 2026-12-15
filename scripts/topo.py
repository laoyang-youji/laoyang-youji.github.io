"""
生成全站等高线水印（参考《明日方舟：终末地》的地形线风格：线密、细、带细虚线质感、
有成组的同心闭合环和鞍部）。只在需要“换一张地形”时运行，平时不用：

    pip install numpy scipy scikit-image
    python scripts/topo.py            # 默认种子
    python scripts/topo.py 20261215   # 换一个随机种子，得到另一片地形

输出（构建时由 shanhai/emitter.ts 复制到网站的 static/shanhai/ 下）：
    shanhai/static/topo-light.svg     亮色模式用
    shanhai/static/topo-dark.svg      暗色模式用
    shanhai/data/topo-crops.json      首页“十年九卷”卡片各自裁切的位置

三层线和地形图的习惯一致：
    计曲线 —— 每 5 条一条，略粗、实线
    首曲线 —— 细线，带很短的虚线质感（终末地那种“针脚”效果）
    间曲线 —— 只在平缓处补半距线，长虚线
"""
import json
import math
import os
import sys

import numpy as np
from scipy import ndimage
from skimage import measure

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "shanhai", "static")
CROPS_OUT = os.path.join(ROOT, "shanhai", "data", "topo-crops.json")

SEED = int(sys.argv[1]) if len(sys.argv) > 1 else 5694
W, H = 1800, 900  # 画布（CSS 像素，桌面端按 1:1 铺）
STEP = 3  # 高度场网格间距
SPACING = 13.5  # 目标等高距（像素）：大约每 13–14px 一条
SCALE = 2  # 坐标存成整数“半像素”，省体积又不失精度

rng = np.random.default_rng(SEED)
gw, gh = W // STEP + 1, H // STEP + 1
ys, xs = np.mgrid[0:gh, 0:gw].astype(float) * STEP


def noise(sigma_px, pad=0.35):
    """平滑随机场：在更大的画布上做高斯模糊后再采样，避免边缘发硬"""
    ph, pw = int(gh * (1 + 2 * pad)), int(gw * (1 + 2 * pad))
    f = ndimage.gaussian_filter(rng.standard_normal((ph, pw)), sigma_px / STEP, mode="wrap")
    f /= f.std()
    return f, int(gh * pad), int(gw * pad)


def sample(field, oy, ox, x, y):
    return ndimage.map_coordinates(field, [y / STEP + oy, x / STEP + ox], order=3, mode="mirror")


# 1. 斜向拉长的多尺度噪声（地貌走向大致从左上到右下）
theta = math.radians(-28)
u = (xs * math.cos(theta) + ys * math.sin(theta)) / 1.55
v = -xs * math.sin(theta) + ys * math.cos(theta)
u -= u.min()
v -= v.min()

# 2. 扭曲坐标（domain warp），让线条有终末地那种流动、拧转的感觉
wx, oy1, ox1 = noise(220)
wy, oy2, ox2 = noise(220)
warp = 70.0
uu = u + warp * sample(wx, oy1, ox1, xs, ys)
vv = v + warp * sample(wy, oy2, ox2, xs, ys)

h = np.zeros_like(xs)
for sigma, amp in [(115, 1.0), (58, 0.55), (29, 0.2), (14, 0.05)]:
    f, oy, ox = noise(sigma)
    h += amp * sample(f, oy, ox, uu, vv)

# 3. 几座拉长的山头 / 洼地，做出成组的同心环（多放在中上到右上，水印最清晰的区域）
peaks = [
    (0.70, 0.22, 150, 75, -20, 1.4),
    (0.88, 0.48, 120, 70, 35, -1.1),
    (0.53, 0.55, 170, 80, -35, 1.0),
    (0.36, 0.25, 140, 60, 15, -0.9),
    (0.95, 0.12, 90, 60, 0, 0.8),
    (0.20, 0.70, 160, 90, -25, 0.9),
    (0.66, 0.85, 150, 70, 20, -0.9),
]
for cx, cy, rx, ry, rot, amp in peaks:
    a = math.radians(rot)
    dx, dy = xs - cx * W, ys - cy * H
    px = (dx * math.cos(a) + dy * math.sin(a)) / rx
    py = (-dx * math.sin(a) + dy * math.cos(a)) / ry
    h += amp * np.exp(-0.5 * (px * px + py * py))

h = ndimage.gaussian_filter(h, 0.8)

# 终末地的线距很匀：按“局部起伏”归一化——起伏小的地方放大、起伏大的地方压低，
# 避免大片空白和线挤成一团；再加回一点大尺度走势，保持整体地貌连贯
R = 170 / STEP
loc_mean = ndimage.gaussian_filter(h, R)
loc_std = np.sqrt(ndimage.gaussian_filter((h - loc_mean) ** 2, R)) + 1e-6
trend = (loc_mean - loc_mean.mean()) / loc_mean.std()
h = (h - loc_mean) / loc_std + 0.45 * trend

gy, gx = np.gradient(h, STEP)
grad = np.hypot(gx, gy)
dh = float(np.percentile(grad, 45)) * SPACING
levels = np.arange(math.floor(h.min() / dh) + 1, math.ceil(h.max() / dh)) * dh
level_ids = np.arange(math.floor(h.min() / dh) + 1, math.ceil(h.max() / dh))


def chaikin(p, closed, n=1):
    for _ in range(n):
        q = np.roll(p, -1, axis=0) if closed else p[1:]
        a = p if closed else p[:-1]
        new = np.empty((len(a) * 2, 2))
        new[0::2] = 0.75 * a + 0.25 * q
        new[1::2] = 0.25 * a + 0.75 * q
        p = new if closed else np.vstack([p[:1], new, p[-1:]])
    return p


def encode(p, closed):
    q = np.round(p * SCALE).astype(int)
    keep = [0]
    for i in range(1, len(q)):
        if (q[i] != q[keep[-1]]).any():
            keep.append(i)
    q = q[keep]
    if len(q) < 3:
        return None
    d = np.diff(q, axis=0)
    out = f"M{q[0][0]} {q[0][1]}l" + " ".join(f"{a} {b}" for a, b in d)
    out = out.replace(" -", "-")
    return out + ("z" if closed else "")


def to_xy(c):
    return np.column_stack([c[:, 1] * STEP, c[:, 0] * STEP])


def path_len(p):
    return float(np.hypot(*np.diff(p, axis=0).T).sum())


major, minor, extra = [], [], []
loops = []  # 用于给卡片挑选有同心环的裁切区域
for lid, lev in zip(level_ids, levels):
    for c in measure.find_contours(h, lev):
        p = to_xy(c)
        closed = bool(np.allclose(c[0], c[-1]))
        if path_len(p) < 24:
            continue
        p = chaikin(p, closed)
        p = measure.approximate_polygon(p, tolerance=0.45)
        d = encode(p, closed)
        if not d:
            continue
        (major if lid % 5 == 0 else minor).append(d)
        if closed:
            loops.append((p[:, 0].mean(), p[:, 1].mean(), path_len(p)))

# 间曲线：半距线，只保留坡度很缓（相邻两条首曲线间距 > 2.3 倍）的片段
flat = grad < dh / (SPACING * 2.3)
for lev in levels - dh / 2:
    for c in measure.find_contours(h, lev):
        rr = np.clip(np.round(c[:, 0]).astype(int), 0, gh - 1)
        cc = np.clip(np.round(c[:, 1]).astype(int), 0, gw - 1)
        ok = flat[rr, cc]
        start = None
        for i, good in enumerate(list(ok) + [False]):
            if good and start is None:
                start = i
            elif not good and start is not None:
                seg = to_xy(c[start:i])
                start = None
                if len(seg) > 3 and path_len(seg) > 60:
                    seg = measure.approximate_polygon(chaikin(seg, False), tolerance=0.45)
                    d = encode(seg, False)
                    if d:
                        extra.append(d)


def svg(ink_major, ink_minor, ink_extra, op_major, op_minor, op_extra):
    s = SCALE
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" '
        f'viewBox="0 0 {W * s} {H * s}" fill="none" stroke-linecap="round" stroke-linejoin="round">'
        # 间曲线（长虚线）
        f'<path stroke="{ink_extra}" stroke-opacity="{op_extra}" stroke-width="{0.8 * s}" '
        f'stroke-dasharray="{7 * s} {5 * s}" d="{"".join(extra)}"/>'
        # 首曲线（细，针脚虚线）
        f'<path stroke="{ink_minor}" stroke-opacity="{op_minor}" stroke-width="{0.8 * s}" '
        f'stroke-dasharray="{4.2 * s:.1f} {1.6 * s:.1f}" d="{"".join(minor)}"/>'
        # 计曲线（略粗，实线）
        f'<path stroke="{ink_major}" stroke-opacity="{op_major}" stroke-width="{1.1 * s:.1f}" d="{"".join(major)}"/>'
        "</svg>"
    )


os.makedirs(OUT_DIR, exist_ok=True)
light = svg("#6B7470", "#737C78", "#858D89", 0.6, 0.56, 0.45)
dark = svg("#A9BDB8", "#9AAEA9", "#8EA29D", 0.4, 0.34, 0.26)
for name, text in [("topo-light.svg", light), ("topo-dark.svg", dark)]:
    with open(os.path.join(OUT_DIR, name), "w", encoding="utf-8") as f:
        f.write(text)

# 给九张卷册卡片挑裁切位置：卡片顶部约 460×80，优先选有小型同心环、线条丰富的区域
CW, CH = 480, 96
cands = []
for cy in range(0, H - CH + 1, 24):
    for cx in range(0, W - CW + 1, 24):
        inside = [L for (x, y, L) in loops if cx < x < cx + CW and cy < y < cy + CH and L < 900]
        density = float(grad[cy // STEP : (cy + CH) // STEP, cx // STEP : (cx + CW) // STEP].mean())
        cands.append((len(inside) * 1.0 + density / (dh / SPACING) * 0.8, cx, cy))
cands.sort(reverse=True)
crops = []
for score, cx, cy in cands:
    if all(abs(cx - x) > CW * 0.6 or abs(cy - y) > CH * 1.2 for x, y in crops):
        crops.append((cx, cy))
    if len(crops) == 9:
        break
with open(CROPS_OUT, "w", encoding="utf-8") as f:
    json.dump({"width": W, "height": H, "crops": [[x, y] for x, y in crops]}, f)

kb = [round(os.path.getsize(os.path.join(OUT_DIR, n)) / 1024) for n in ("topo-light.svg", "topo-dark.svg")]
print(f"等高线：计曲线 {len(major)}、首曲线 {len(minor)}、间曲线 {len(extra)} 段；SVG {kb[0]} KB / {kb[1]} KB；卡片裁切 {crops}")
