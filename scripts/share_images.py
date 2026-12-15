# -*- coding: utf-8 -*-
"""
生成「十年九卷」卷封小图和链接分享图（只写 shanhai/static/，不动游记和原图）

用法（在 blog 文件夹里运行）：
    pip install pillow
    python scripts/share_images.py

读取 shanhai/data/volumes.json，生成：
    shanhai/static/vol-<卷>.jpg      首页卷架用的卷封小图（720×405）
    shanhai/static/share-<卷>.jpg    年度页的分享图（1200×630，带卷名和主题语）
    shanhai/static/share-home.jpg    首页和其他页面的分享图（1200×630）
换照片或主题语（候选 A/B/C 见 volumes.json 的 candidates，或 D:\\Files\\老杨游记\\卷封与主题语候选.jpg）：
    python scripts/share_images.py 2018=BA 2026=AC home=B
    “卷=照片字母+主题字母”，- 表示不变（如 2019=-B 只换主题）；home=字母 换首页分享图。
    脚本会改好 volumes.json 再重新生成图片，然后重新 build 即可。
也可以直接手改 volumes.json 里的 photo / theme / source，再不带参数运行本脚本。
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = os.path.join(ROOT, "content")
DATA = os.path.join(ROOT, "shanhai", "data", "volumes.json")
OUT = os.path.join(ROOT, "shanhai", "static")

SHARE = (1200, 630)
THUMB = (720, 405)

# 思源宋体（与网页正文一致）；Windows 上找不到时退回系统自带的宋体 / 雅黑
FONT_BOLD = [
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc",
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-SemiBold.ttc",
    "C:/Windows/Fonts/NotoSerifSC-Bold.otf",
    "C:/Windows/Fonts/simsun.ttc",
    "C:/Windows/Fonts/msyhbd.ttc",
    "/System/Library/Fonts/Supplemental/Songti.ttc",
]
FONT_REG = [
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
    "C:/Windows/Fonts/NotoSerifSC-Regular.otf",
    "C:/Windows/Fonts/simsun.ttc",
    "C:/Windows/Fonts/msyh.ttc",
    "/System/Library/Fonts/Supplemental/Songti.ttc",
]
TERRACOTTA = (217, 107, 67)
CN = "零一二三四五六七八九"


def font(cands, size):
    for p in cands:
        if os.path.exists(p):
            try:
                # .ttc 里简体中文通常是第 0 或第 2 个字形集，Noto CJK 的 SC 在 index 2
                return ImageFont.truetype(p, size, index=2 if "NotoSerifCJK" in p else 0)
            except Exception:
                try:
                    return ImageFont.truetype(p, size)
                except Exception:
                    pass
    print("警告：没找到中文字体，分享图上的字可能显示不出来")
    return ImageFont.load_default()


def photo_path(name):
    p = os.path.join(CONTENT, name[:4], "assets", name)
    if not os.path.exists(p):
        sys.exit(f"找不到照片 {name}（应在 content/{name[:4]}/assets/ 里）")
    return p


def cover_crop(im, size, focus=(0.5, 0.5)):
    """按目标比例裁切，focus 是保留区域中心（0~1），再缩放到 size。"""
    W, H = size
    w, h = im.size
    r = W / H
    if w / h > r:
        nw = round(h * r)
        x = min(max(round(focus[0] * w - nw / 2), 0), w - nw)
        im = im.crop((x, 0, x + nw, h))
    else:
        nh = round(w / r)
        y = min(max(round(focus[1] * h - nh / 2), 0), h - nh)
        im = im.crop((0, y, w, y + nh))
    return im.resize(size, Image.LANCZOS)


def shade(img):
    """左下角压暗，保证白字清楚"""
    W, H = img.size
    g = Image.new("L", (W, H), 0)
    px = g.load()
    for y in range(H):
        for x in range(0, W, 4):
            v = max(0.0, (y / H - 0.25) / 0.75) * 0.85 + max(0.0, 1 - x / (W * 0.85)) * 0.35
            v = int(min(1.0, v) * 200)
            for k in range(4):
                if x + k < W:
                    px[x + k, y] = v
    dark = Image.new("RGB", (W, H), (12, 20, 19))
    return Image.composite(dark, img, g.filter(ImageFilter.GaussianBlur(8)))


def text_block(img, kicker, title, sub):
    d = ImageDraw.Draw(img)
    W, H = img.size
    x = 72
    f_k = font(FONT_REG, 26)
    f_t = font(FONT_BOLD, 76 if len(title) <= 8 else 60)
    f_s = font(FONT_REG, 32)
    y = H - 72
    # 从下往上排
    if sub:
        sb = d.textbbox((0, 0), sub, font=f_s)
        y -= sb[3] - sb[1]
        d.text((x, y - sb[1]), sub, font=f_s, fill=(240, 236, 228))
        y -= 26
    tb = d.textbbox((0, 0), title, font=f_t)
    y -= tb[3] - tb[1]
    d.text((x, y - tb[1]), title, font=f_t, fill=(255, 255, 255))
    y -= 30
    kb = d.textbbox((0, 0), kicker, font=f_k)
    y -= kb[3] - kb[1]
    d.rectangle((x, y + (kb[3] - kb[1]) // 2 - 1, x + 36, y + (kb[3] - kb[1]) // 2 + 2), fill=TERRACOTTA)
    d.text((x + 50, y - kb[1]), kicker, font=f_k, fill=(244, 214, 196))
    return img


def apply_picks(data, args):
    """命令行里的 2018=BA / home=B：从 candidates 里选，写回 volumes.json"""
    for arg in args:
        key, _, pick = arg.partition("=")
        pick = pick.strip().upper()
        if key == "home":
            h = data["home"]
            if pick[:1] not in h["candidates"]:
                sys.exit(f"看不懂参数 {arg!r}：首页分享图写成 home=A / home=B / home=C")
            h["photo"] = h["candidates"][pick[:1]]
            print(f"首页分享图 → {pick[:1]} {h['photo']}")
            continue
        v = data["volumes"].get(key)
        if v is None or len(pick) != 2 or any(ch not in "ABC-" for ch in pick):
            sys.exit(f"看不懂参数 {arg!r}：应写成 2018=BA（照片B、主题A），卷名用 {', '.join(data['volumes'])}")
        c = v["candidates"]
        if pick[0] != "-":
            v["photo"] = c["photo"][pick[0]]
            v["focus"] = [0.5, 0.5]
        if pick[1] != "-":
            v["theme"] = c["theme"][pick[1]]
            v["source"] = c.get("source", {}).get(pick[1], "")
        print(f"{key} → 照片 {v['photo']}，主题「{v['theme']}」")
    with open(DATA, "w", encoding="utf-8") as f:
        f.write(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def main():
    data = json.load(open(DATA, encoding="utf-8"))
    if len(sys.argv) > 1:
        apply_picks(data, sys.argv[1:])
    os.makedirs(OUT, exist_ok=True)
    vols = data["volumes"]
    keys = list(vols.keys())  # 2016 … 2026，顺序即卷号
    for no, key in enumerate(keys, 1):
        v = vols[key]
        src = Image.open(photo_path(v["photo"])).convert("RGB")
        focus = tuple(v.get("focus", (0.5, 0.5)))
        cover_crop(src, THUMB, focus).save(os.path.join(OUT, f"vol-{key}.jpg"), quality=80, optimize=True, progressive=True)
        label = key.replace("-", "–")
        img = shade(cover_crop(src, SHARE, focus))
        text_block(img, f"老杨游记 · 第{CN[no]}卷 · {label}", v["theme"], "十年九卷 · 山海地理志")
        img.save(os.path.join(OUT, f"share-{key}.jpg"), quality=85, optimize=True, progressive=True)
        print(f"第{CN[no]}卷 {label}：{v['photo']} 「{v['theme']}」")
    h = data["home"]
    img = shade(cover_crop(Image.open(photo_path(h["photo"])).convert("RGB"), SHARE, tuple(h.get("focus", (0.5, 0.5)))))
    text_block(img, "TRAVELOGUE · 2016—2026", h["title"], h["subtitle"])
    img.save(os.path.join(OUT, "share-home.jpg"), quality=85, optimize=True, progressive=True)
    print(f"首页分享图：{h['photo']}")


if __name__ == "__main__":
    main()
