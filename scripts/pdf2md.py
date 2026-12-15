#!/usr/bin/env python3
"""老杨游记 PDF -> Quartz Markdown 批量转换。

用法: python pdf2md.py <pdf目录> <输出content目录>

输出结构:
  content/<年份>/index.md                 年度页(序·岁末盘点 + 本年各程目录)
  content/<年份>/NN-<程标题>.md            每一“程”一篇, 每条朋友圈是一个二级标题
  content/<年份>/assets/<年份>-NN-XXX.jpg  原图(直接取 PDF 内嵌 JPEG, 无二次压缩)
"""
import hashlib
import json
import os
import re
import sys
from collections import defaultdict

import pymupdf as fitz

CJK = r"⺀-⿿　-〿぀-ヿ㐀-䶿一-鿿豈-﫿＀-￯"
TITLE_COLORS = {0x23404D, 0x1F3A4A}
ACCENT_COLORS = {0xB5651D, 0xC0782E}
CN_NUM = {"一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10}


def cn2int(s):
    s = s.strip()
    if s.isdigit():
        return int(s)
    if s == "十":
        return 10
    if s.startswith("十"):
        return 10 + CN_NUM[s[1]]
    if s.endswith("十"):
        return CN_NUM[s[0]] * 10
    if "十" in s:
        a, b = s.split("十")
        return CN_NUM[a] * 10 + CN_NUM[b]
    return CN_NUM[s]


def tidy(text):
    """去掉排版引擎在中西文之间插入的空格, 统一空白。"""
    text = text.replace(" ", " ")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(rf"(?<=[0-9A-Za-z%°℃\)\]]) (?=[{CJK}])", "", text)
    text = re.sub(rf"(?<=[{CJK}]) (?=[0-9A-Za-z\(\[])", "", text)
    return text.strip()


def cjk_join(parts):
    """把被排版折行拆开的标题行接回去：中文与中文之间不加空格（避免“隆 林”“长 春”）。"""
    out = ""
    for t in (x.strip() for x in parts):
        if not t:
            continue
        if out and not (re.search(rf"[{CJK}]$", out) and re.match(rf"^[{CJK}]", t)):
            out += " "
        out += t
    return out


def md_escape(text):
    text = re.sub(r"([\\`*_\[\]<>#~$|])", r"\\\1", text)
    text = text.replace("==", "=\\=").replace("%%", "%\\%")
    text = re.sub(r"^(\s*)([-+])(\s)", r"\1\\\2\3", text)
    text = re.sub(r"^(\s*\d+)([.)])(\s)", r"\1\\\2\3", text)
    return text


def safe_name(s):
    s = re.sub(r'[\\/:*?"<>|#%&{}\[\]^`]', "", s)
    s = re.sub(r"\s+", "", s)
    return s


# ---------------------------------------------------------------- page parse
class Line:
    __slots__ = ("x0", "y0", "x1", "y1", "base", "text", "font", "size", "color", "bold", "kind", "page", "incallout", "box")

    def __repr__(self):
        return f"<{self.kind} p{self.page} {self.size} {self.text[:20]!r}>"


def is_emoji_font(f):
    return "Emoji" in f


def page_items(page):
    d = page.get_text("dict")
    spans, images = [], []
    for b in d["blocks"]:
        if b["type"] == 1:
            x0, y0, x1, y1 = b["bbox"]
            if (x1 - x0) < 20 or (y1 - y0) < 20:
                continue
            images.append({"bbox": b["bbox"], "data": b["image"], "ext": b["ext"]})
            continue
        for l in b["lines"]:
            for sp in l["spans"]:
                if not sp["text"].strip() or sp["size"] < 2:
                    continue
                spans.append(sp)
    # group spans into visual lines by baseline
    spans.sort(key=lambda s: (round(s["origin"][1]), s["bbox"][0]))
    groups = []
    for sp in spans:
        by = sp["origin"][1]
        for g in groups:
            if abs(g["base"] - by) <= 3.5 and not (sp["bbox"][0] > g["x1"] + 40 or sp["bbox"][2] < g["x0"] - 40):
                g["spans"].append(sp)
                g["x0"] = min(g["x0"], sp["bbox"][0]); g["x1"] = max(g["x1"], sp["bbox"][2])
                break
        else:
            groups.append({"base": by, "spans": [sp], "x0": sp["bbox"][0], "x1": sp["bbox"][2]})
    lines = []
    for g in groups:
        ss = sorted(g["spans"], key=lambda s: s["bbox"][0])
        main = next((s for s in ss if not is_emoji_font(s["font"])), ss[0])
        text = ""
        prev = None
        for s in ss:
            if prev is not None and s["bbox"][0] - prev["bbox"][2] > s["size"] * 0.6:
                text += " "
            text += s["text"]
            prev = s
        L = Line()
        L.x0 = min(s["bbox"][0] for s in ss); L.x1 = max(s["bbox"][2] for s in ss)
        L.y0 = min(s["bbox"][1] for s in ss); L.y1 = max(s["bbox"][3] for s in ss)
        L.base = g["base"]; L.text = text
        L.font = main["font"]; L.size = round(main["size"], 1); L.color = main["color"]
        L.bold = "Bold" in main["font"]
        L.page = page.number
        lines.append(L)
    # callout boxes = light beige filled rects
    boxes = []
    for dr in page.get_drawings():
        f = dr.get("fill")
        r = dr["rect"]
        if f and len(f) == 3 and f[0] > 0.93 and 0.9 < f[1] < 0.96 and 0.86 < f[2] < 0.92 and r.height > 8:
            boxes.append(tuple(r))
    boxes = sorted(set(boxes))
    return lines, images, boxes


def in_box(bb, boxes, tol=2):
    cx = (bb[0] + bb[2]) / 2; cy = (bb[1] + bb[3]) / 2
    for i, r in enumerate(boxes):
        if r[0] - tol <= cx <= r[2] + tol and r[1] - tol <= cy <= r[3] + tol:
            return i
    return None


def classify(L, page_h):
    t = L.text.strip()
    if L.y1 < 42 and L.size <= 8:
        return "header"
    if L.y0 > page_h - 45 and re.fullmatch(r"\d{1,3}", t):
        return "pageno"
    if L.bold and L.size >= 50:
        return "yeardiv"
    if L.bold and 25 <= L.size <= 32:
        return "chap_title"
    if L.bold and L.size == 18:
        return "front_title"  # 序 / 目录
    if L.bold and 12.5 <= L.size <= 16.5 and L.color in TITLE_COLORS:
        return "post_title"
    if L.bold and L.size <= 11.5 and L.color in ACCENT_COLORS:
        return "zhaji" if t == "札记" else "chap_label"
    if not L.bold and L.size <= 7.6 and re.match(r"^\d{4}\.\d{2}\.\d{2}", t):
        return "meta"
    if L.bold and 10 <= L.size <= 11 and L.color in TITLE_COLORS:
        return "subhead"
    if not L.bold and "Sans" in L.font and L.size <= 9.1:
        return "smallsans"  # 章节页的地点/日期、序的副标题
    if not L.bold and "Serif" in L.font and L.size == 11:
        return "chap_places"
    if L.color == 0xFFFFFF:
        return "hidden"
    return "body"


# ---------------------------------------------------------------- doc model
class Container:
    """post / chapter-intro / preface / callout: holds blocks."""

    def __init__(self, kind):
        self.kind = kind
        self.blocks = []  # ('p', text) | ('img', name) | ('h3', text) | ('callout', Container)
        self.para = None  # current paragraph line list
        self.last_line = None

    def flush(self):
        if self.para:
            self.blocks.append(("p", join_lines(self.para)))
        self.para = None


def join_lines(lines):
    out = ""
    for L in lines:
        t = L.text.strip()
        if out and re.search(r"[A-Za-z0-9,.;:!?)]$", out) and re.match(r"^[A-Za-z(]", t):
            out += " "
        out += t
    return tidy(out)


def convert_pdf(path, outroot, report):
    doc = fitz.open(path)
    fname = os.path.basename(path)
    m = re.search(r"_(\d{4})(?:-(\d{4}))?_", fname)
    cur_year = int(m.group(1))

    # right-edge statistics per (parity, incallout)
    pages = []
    xs = defaultdict(list)
    for p in doc:
        lines, images, boxes = page_items(p)
        for L in lines:
            L.kind = classify(L, p.rect.height)
            L.box = in_box((L.x0, L.y0, L.x1, L.y1), boxes)
            L.incallout = L.box is not None
            if L.kind == "body":
                xs[(p.number % 2, L.incallout)].append(L.x1)
        for im in images:
            im["box"] = in_box(im["bbox"], boxes)
        pages.append((p, lines, images, boxes))
    edge = {}
    for k, v in xs.items():
        v = sorted(v)
        edge[k] = v[int(len(v) * 0.9)] if v else 9999

    def gap_of(L):
        return edge.get((L.page % 2, L.incallout), 9999) - L.x1

    # 段内行距: 取“满行”后继行的行距众数; 段间距明显更大 (实测 10pt: 19.7 vs ≥22.1)
    pitch_c = defaultdict(lambda: defaultdict(int))
    for (_, lines, _, _) in pages:
        b = sorted((L for L in lines if L.kind == "body"), key=lambda L: L.base)
        for a, c in zip(b, b[1:]):
            if a.incallout == c.incallout and a.size == c.size and gap_of(a) < 2:
                pitch_c[a.size][round(c.base - a.base, 1)] += 1
    pitch = {s: max(d.items(), key=lambda kv: kv[1])[0] for s, d in pitch_c.items()}
    cont_gap_lines = sum(v for d in pitch_c.values() for v in d.values())
    report["pitch"] = {str(k): v for k, v in pitch.items()}

    def same_para(prev, L):
        if abs(prev.size - L.size) > 0.6:
            return False
        if prev.page == L.page:
            dy = L.base - prev.base
            p_ = pitch.get(L.size, L.size * 1.97)
            return 0 < dy <= p_ * 1.06
        # 跨页: 上一页末行基本排满才视为同段
        return gap_of(prev) < L.size * 2.5

    years = {}  # year -> {'preface': Container, 'pref_title':..., 'chapters': [...]}

    def year_obj(y):
        return years.setdefault(y, {"preface": None, "pref_meta": [], "chapters": []})

    state = {"mode": "front", "chapter": None, "post": None, "callout": None, "front_kind": None}
    img_seen = {}

    def current_container():
        if state["callout"] is not None:
            return state["callout"]
        if state["post"] is not None:
            return state["post"]
        if state["chapter"] is not None:
            return state["chapter"]["intro"]
        if state["mode"] == "preface":
            return year_obj(cur_year)["preface"]
        return None

    def close_callout():
        if state["callout"] is not None:
            state["callout"].flush()
            state["callout"] = None

    def close_post():
        close_callout()
        if state["post"] is not None:
            state["post"].flush()
            state["post"] = None

    def save_image(im):
        h = hashlib.md5(im["data"]).hexdigest()
        if h in img_seen:
            return img_seen[h]
        ch = state["chapter"]
        cnum = ch["num"] if ch else 0
        key = (cur_year, cnum)
        n = counters[key] = counters.get(key, 0) + 1
        name = f"{cur_year}-{cnum:02d}-{n:03d}.{'jpg' if im['ext'] in ('jpeg', 'jpg') else im['ext']}"
        d = os.path.join(outroot, str(cur_year), "assets")
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, name), "wb") as f:
            f.write(im["data"])
        img_seen[h] = name
        report["images_written"] += 1
        return name

    counters = {}
    pending_chapter_page = None

    for (p, lines, images, boxes) in pages:
        kinds = {L.kind for L in lines}
        texts = " ".join(L.text for L in lines)
        # ---------- special pages
        if "yeardiv" in kinds:
            y = int(re.search(r"\d{4}", next(L.text for L in lines if L.kind == "yeardiv")).group())
            close_post(); state["chapter"] = None; state["mode"] = "front"
            cur_year = y
            continue
        if "front_title" in kinds:
            ft = next(L for L in lines if L.kind == "front_title")
            if ft.text.replace(" ", "").replace("　", "").startswith("目录"):
                state["mode"] = "toc"
                continue
            if ft.text.strip().startswith("序"):
                close_post(); state["chapter"] = None
                state["mode"] = "preface"
                yo = year_obj(cur_year)
                yo["preface"] = Container("preface")
                yo["pref_title"] = tidy(re.sub(r"^序[\s　·]*", "", ft.text))
                for L in lines:
                    if L.kind == "smallsans":
                        yo["pref_meta"].append(tidy(L.text.replace("　", " ")))
                lines = [L for L in lines if L.kind not in ("front_title", "smallsans")]
        if "chap_title" in kinds:
            close_post()
            label = "".join(L.text for L in lines if L.kind == "chap_label")
            label = re.sub(r"[\s　]|\d", "", label)
            title = tidy(cjk_join(L.text for L in lines if L.kind == "chap_title"))
            places = [tidy(L.text) for L in lines if L.kind in ("chap_places",) or (L.kind == "smallsans" and L.size >= 8.9)]
            dates = [tidy(L.text.replace("　", " ")) for L in lines if L.kind == "smallsans" and L.size < 8.9]
            if label in ("序", "开篇"):
                state["chapter"] = None
                state["mode"] = "preface"
                yo = year_obj(cur_year)
                yo["preface"] = Container("preface")
                yo["pref_title"] = title
                yo["pref_meta"] = places + dates
            else:
                mm = re.search(r"第(.+?)程", label)
                num = cn2int(mm.group(1)) if mm else len(year_obj(cur_year)["chapters"]) + 1
                ch = {"num": num, "label": f"第{mm.group(1)}程" if mm else label, "title": title,
                      "places": cjk_join(places), "dates": " ".join(dates), "intro": Container("intro"), "posts": []}
                year_obj(cur_year)["chapters"].append(ch)
                state["chapter"] = ch; state["mode"] = "chapter"
            # 章节页下方可能直接接正文(第一篇), 去掉章节页眉信息后按普通页继续处理
            first_post_y = min([L.y0 for L in lines if L.kind == "post_title"] or [1e9])
            lines = [L for L in lines if L.kind not in ("chap_label", "chap_title", "chap_places")
                     and not (L.kind == "smallsans" and L.y0 < first_post_y)]
        if state["mode"] in ("front", "toc"):
            yo = year_obj(cur_year)
            if images and state["mode"] == "front" and not yo.get("cover"):
                yo["cover"] = save_image(images[0])  # 封面图
            continue

        # ---------- normal content page: merge lines + images by y
        items = []
        for L in lines:
            if L.kind in ("header", "pageno", "hidden"):
                continue
            items.append((L.y0, L.x0, "line", L))
        for im in images:
            items.append((im["bbox"][1], im["bbox"][0], "img", im))
        items.sort(key=lambda t: (round(t[0] / 4), t[1]))
        first_on_page = True
        prev_title_line = None
        for y, x, typ, obj in items:
            if typ == "img":
                c = None
                if obj["box"] is not None and state["callout"] is not None:
                    c = state["callout"]
                else:
                    close_callout()
                    c = current_container()
                if c is None:
                    report["warnings"].append(f"{fname} p{p.number+1}: image outside any section")
                    continue
                c.flush()
                c.blocks.append(("img", save_image(obj)))
                c.last_line = None
                first_on_page = False
                continue
            L = obj
            k = L.kind
            if k == "post_title":
                if prev_title_line is not None and state["post"] is not None and not state["post"].blocks and state["post"].para is None and state["post"].meta is None:
                    state["post"].title += L.text  # wrapped title
                    prev_title_line = L
                    continue
                close_post()
                if state["chapter"] is None:
                    # posts inside preface (B family 序)
                    if state["mode"] == "preface":
                        post = Container("post")
                        post.title = L.text; post.meta = None
                        year_obj(cur_year).setdefault("pref_posts", []).append(post)
                        state["post"] = post
                        prev_title_line = L
                        continue
                    report["warnings"].append(f"{fname} p{p.number+1}: post title outside chapter: {L.text}")
                    continue
                post = Container("post"); post.title = L.text; post.meta = None
                state["chapter"]["posts"].append(post)
                state["post"] = post
                prev_title_line = L
                first_on_page = False
                continue
            prev_title_line = None
            if k == "meta" and state["post"] is not None and state["post"].meta is None:
                state["post"].meta = tidy(re.sub(r"\s{2,}", " ", L.text))
                first_on_page = False
                continue
            if k == "zhaji":
                c0 = state["post"] if state["post"] is not None else current_container()
                close_callout()
                if c0 is None:
                    continue
                c0.flush()
                co = Container("callout")
                c0.blocks.append(("callout", co))
                state["callout"] = co
                first_on_page = False
                continue
            # text line
            if L.incallout:
                if state["callout"] is None:
                    c0 = current_container()
                    if c0 is None:
                        continue
                    c0.flush()
                    co = Container("callout"); c0.blocks.append(("callout", co)); state["callout"] = co
                c = state["callout"]
            else:
                close_callout()
                c = current_container()
            if c is None:
                report["warnings"].append(f"{fname} p{p.number+1}: orphan text {L.text[:30]}")
                continue
            if k == "subhead":
                c.flush(); c.blocks.append(("h3", tidy(L.text))); c.last_line = None
                first_on_page = False
                continue
            if k not in ("body",):
                report["odd_styles"][f"{k}|{L.font}|{L.size}|{L.color:06x}"] += 1
            prev = c.last_line
            cont = False
            if c.para and prev is not None:
                if prev.page == L.page:
                    cont = same_para(prev, L)
                else:
                    cont = first_on_page and same_para(prev, L)
            if not cont:
                c.flush(); c.para = []
            c.para.append(L)
            c.last_line = L
            first_on_page = False
    close_post()
    return years


# ---------------------------------------------------------------- writing
def group_images(blocks):
    """连续的图片合并成一组 (同一段落内, 网页上用 CSS 排成九宫格式的相册)。"""
    res = []
    for b in blocks:
        if b[0] == "img" and res and res[-1][0] == "imgs":
            res[-1][1].append(b[1])
        elif b[0] == "img":
            res.append(("imgs", [b[1]]))
        else:
            res.append(b)
    return res


def render_blocks(blocks, out, quote=False):
    pre = "> " if quote else ""
    for b in group_images(blocks):
        if b[0] == "imgs":
            out.append(pre + " ".join(f"![[{n}]]" for n in b[1]))
            out.append(pre.rstrip())
            continue
        if b[0] == "p":
            out.append(pre + md_escape(b[1]))
            out.append(pre.rstrip())
        elif b[0] == "h3":
            out.append(pre + "### " + md_escape(b[1]))
            out.append(pre.rstrip())
        elif b[0] == "img":
            out.append(pre + f"![[{b[1]}]]")
            out.append(pre.rstrip())
        elif b[0] == "callout":
            b[1].flush()
            if not b[1].blocks:
                continue
            out.append("> [!note] 札记")
            out.append(">")
            render_blocks(b[1].blocks, out, quote=True)
            while out and out[-1] in (">", ""):
                out.pop()
            out.append("")
    return out


def norm_title(t):
    t = tidy(t.replace("　", " "))
    t = re.sub(r"(\d+)\s*月\s*(\d+)\s*日", r"\1月\2日", t)
    t = re.sub(r"\s*｜\s*", "｜", t)
    return t


def meta_date(meta):
    m = re.match(r"(\d{4})\.(\d{2})\.(\d{2})", meta or "")
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None


def write_post(post, out):
    post.flush()
    out.append(f"## {md_escape(norm_title(post.title))}")
    out.append("")
    if post.meta:
        out.append(f'<p class="post-meta">{post.meta.replace("<", "&lt;")}</p>')
        out.append("")
    render_blocks(post.blocks, out)


def yaml_str(s):
    return json.dumps(s, ensure_ascii=False)


def write_year(year, yo, outroot, report):
    ydir = os.path.join(outroot, str(year))
    os.makedirs(ydir, exist_ok=True)
    chapter_files = []
    for ch in yo["chapters"]:
        ch["intro"].flush()
        fn = f"{ch['num']:02d}-{safe_name(ch['title'])}.md"
        first = next((meta_date(p.meta) for p in ch["posts"] if meta_date(p.meta)), f"{year}-01-01")
        desc = " ｜ ".join(x for x in (ch["places"], ch["dates"]) if x)
        out = ["---",
               f"title: {yaml_str(ch['label'] + ' · ' + ch['title'])}",
               f"date: {first}",
               f"description: {yaml_str(desc)}",
               f"tags:",
               f"  - {year}",
               "---", ""]
        if ch["places"]:
            out.append(f"**{md_escape(ch['places'])}**")
            out.append("")
        if ch["dates"]:
            out.append(f'<p class="post-meta">{ch["dates"]}</p>')
            out.append("")
        render_blocks(ch["intro"].blocks, out)
        for post in ch["posts"]:
            write_post(post, out)
        with open(os.path.join(ydir, fn), "w", encoding="utf-8") as f:
            f.write("\n".join(out).rstrip() + "\n")
        chapter_files.append((fn, ch))
        report["posts"] += len(ch["posts"])
        report["chapters"] += 1
    # year index
    out = ["---", f"title: {yaml_str(str(year))}", f"date: {year}-01-01", "---", ""]
    if yo.get("cover"):
        out += [f"![[{yo['cover']}]]", ""]
    if yo["chapters"]:
        out.append("## 本年行程")
        out.append("")
        for fn, ch in chapter_files:
            link = fn[:-3]
            extra = f" — {ch['dates']}" if ch["dates"] else ""
            out.append(f"- [[{link}|{ch['label']} · {ch['title']}]]{md_escape(extra)}")
        out.append("")
    pre = yo.get("preface")
    if pre is not None:
        pre.flush()
        t = yo.get("pref_title") or "岁末盘点"
        out.append(f"## 序 · {md_escape(t)}")
        out.append("")
        for mline in yo.get("pref_meta", []):
            out.append(f'<p class="post-meta">{mline}</p>')
            out.append("")
        render_blocks(pre.blocks, out)
        for post in yo.get("pref_posts", []):
            post.flush()
            out.append(f"### {md_escape(norm_title(post.title))}")
            out.append("")
            if post.meta:
                out.append(f'<p class="post-meta">{post.meta}</p>')
                out.append("")
            render_blocks(post.blocks, out)
    with open(os.path.join(ydir, "index.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(out).rstrip() + "\n")


def main():
    src, outroot = sys.argv[1], sys.argv[2]
    os.makedirs(outroot, exist_ok=True)
    summary = {}
    for fn in sorted(os.listdir(src)):
        if not fn.lower().endswith(".pdf"):
            continue
        report = {"images_written": 0, "posts": 0, "chapters": 0, "warnings": [], "odd_styles": defaultdict(int)}
        years = convert_pdf(os.path.join(src, fn), outroot, report)
        for y, yo in sorted(years.items()):
            write_year(y, yo, outroot, report)
        report["years"] = sorted(years)
        report["odd_styles"] = dict(report["odd_styles"])
        summary[fn] = report
        print(fn, json.dumps({k: v for k, v in report.items() if k != "warnings"}, ensure_ascii=False),
              "warnings:", len(report["warnings"]))
        for w in report["warnings"][:10]:
            print("   ", w)
    with open(os.path.join(outroot, "..", "convert-report.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=1)
    write_home(outroot)


def write_home(outroot):
    """首页: 已存在就不覆盖(方便手动修改)。"""
    path = os.path.join(outroot, "index.md")
    if os.path.exists(path):
        print("首页 index.md 已存在, 跳过")
        return
    rows = []
    for y in sorted(os.listdir(outroot)):
        yd = os.path.join(outroot, y)
        if not (y.isdigit() and os.path.isdir(yd)):
            continue
        chs, posts = 0, 0
        for fn in os.listdir(yd):
            if re.match(r"\d\d-.*\.md$", fn):
                chs += 1
                posts += len(re.findall(r"^## ", open(os.path.join(yd, fn), encoding="utf-8").read(), flags=re.M))
        rows.append(f"| [[{y}/index\\|{y}]] | {chs} 程 | {posts} 篇 |")
    out = ["---", 'title: "老杨游记"', "---", "",
           "小时候在日记本上记日记，如今在朋友圈里记录生活。",
           "",
           "这里收录了老杨这些年在朋友圈里写下的旅途见闻，按年份、按“程”编排。点左侧目录里的年份，或者下面的表格，就可以一路读下去。",
           "",
           "| 年份 | 行程 | 篇数 |", "| --- | --- | --- |", *rows, "",
           "<p class=\"post-meta\">内容整理自作者的微信朋友圈，按时间顺序编排；部分配图为作者所发视频的截帧。</p>", ""]
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(out))


if __name__ == "__main__":
    main()
