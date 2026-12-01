"""木纹贴图（web/feel-wood.js 用；来源和许可写在 web/img/wood/SOURCES.md）：从 Poly Haven 下载 CC0 扫描，处理成 web/img/wood/ 里的三张灰度 webp。

用法（仓库根目录）：python -I bench/wood-prepare.py [下载目录]
  下载目录默认是系统临时目录下的 qiping-wood（下载的原图不进 git）。要能连 api.polyhaven.com、dl.polyhaven.org。
每一种木头出三张，纹都转成顺着 x（横着）走：
  <名字>-c.webp  明暗（底色的灰度，拉满 1%–99%），768 × 768，页面按主题的两个颜色上色
  <名字>-h.webp  高度：明暗的高通（减掉半径 6 像素的高斯模糊；深的晚材硬、做高一点），拉满，384 × 384
                 （Poly Haven 这几张单板的 Displacement 糊、有接缝，不用）
  <名字>-g.webp  光泽（1 − Rough，拉满），256 × 256
要 Pillow、numpy。
"""

import json
import os
import sys
import tempfile
import urllib.request

import numpy as np
from PIL import Image, ImageFilter

# 名字 → (Poly Haven 的 id, 扫描里纹是不是竖的)
WOODS = {
    "elm": ("oak_veneer_01", True),  # 浅色桌：老榆木（榆木没有现成扫描，用同是环孔材、山形纹的橡木）
    "rosewood": ("rosewood_veneer1", True),  # 深色桌：老红木
    "kaya": ("okoume_veneer", False),  # 棋墩：榧木（浅、细直纹、带一点花）
    "jujube": ("rosewood_veneer_02", False),  # 棋罐、棋盒：枣木（红褐、细密）
}
OUT = os.path.join("web", "img", "wood")
SIZES = {"c": 768, "h": 384, "g": 256}
QUALITY = {"c": 62, "h": 60, "g": 66}


def fetch(url, path):
    if os.path.exists(path):
        return path
    req = urllib.request.Request(url, headers={"User-Agent": "qiping-wood-prepare"})
    with urllib.request.urlopen(req, timeout=120) as r, open(path, "wb") as f:
        f.write(r.read())
    return path


def stretch(a, lo=1, hi=99):
    a = a.astype(np.float64)
    p0, p1 = np.percentile(a, lo), np.percentile(a, hi)
    return np.clip((a - p0) / max(1e-6, p1 - p0), 0, 1)


def gray(path):
    im = Image.open(path)
    if im.mode in ("I;16", "I"):
        return np.asarray(im, dtype=np.float64)
    return np.asarray(im.convert("L"), dtype=np.float64)


def save(a, name, kind, vertical):
    im = Image.fromarray((a * 255).round().astype(np.uint8), "L")
    if vertical:
        im = im.transpose(Image.Transpose.ROTATE_90)
    n = SIZES[kind]
    if im.size != (n, n):
        im = im.resize((n, n), Image.Resampling.LANCZOS)
    path = os.path.join(OUT, f"{name}-{kind}.webp")
    im.save(path, quality=QUALITY[kind], method=6)
    return os.path.getsize(path)


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "qiping-wood")
    os.makedirs(src, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for name, (pid, vertical) in WOODS.items():
        req = urllib.request.Request(f"https://api.polyhaven.com/files/{pid}", headers={"User-Agent": "qiping-wood-prepare"})
        with urllib.request.urlopen(req, timeout=60) as r:
            files = json.load(r)
        c = gray(fetch(files["Diffuse"]["1k"]["jpg"]["url"], os.path.join(src, f"{pid}-diff.jpg")))
        cs = stretch(c)
        blur = np.asarray(Image.fromarray((cs * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6)), dtype=np.float64) / 255
        h = 0.5 - (cs - blur) - 0.15 * (cs - 0.5)
        r_ = gray(fetch(files["Rough"]["1k"]["jpg"]["url"], os.path.join(src, f"{pid}-rough.jpg")))
        sizes = [save(stretch(c), name, "c", vertical), save(stretch(h, 0.5, 99.5), name, "h", vertical), save(stretch(255 - r_ if r_.max() <= 255 else r_.max() - r_), name, "g", vertical)]
        total += sum(sizes)
        print(f"{name} ← {pid}: " + " + ".join(f"{s // 1024} KB" for s in sizes))
    print(f"一共 {total // 1024} KB")


if __name__ == "__main__":
    main()
