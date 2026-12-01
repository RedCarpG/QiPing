"""宣纸贴图（窗底那一层 .paper 用，web/css/base.css；来源和许可写在 web/img/paper/SOURCES.md）：
从 ambientCG 下载两张 CC0 纸的扫描，揉成 web/img/paper/xuan.webp 一张灰度图。

用法（仓库根目录）：python -I bench/paper-prepare.py [下载目录]
  下载目录默认是系统临时目录下的 qiping-paper（下载的原图不进 git）。
  要能连 ambientcg.com 和它跳去的 acg-download.struffelproductions.com。
做法：两张扫描都是无缝的，取灰度、缩到 1024，各取一段频率（模糊时整张绕回去，接缝处不出缝），各自归一以后加起来：
  齿    Paper001（水彩纸）的高通（减掉半径 6 的高斯模糊）：细细的纸面颗粒
  纤维  Paper002（再生纸板）的高通（半径 10）：一根根短纤维、杂点
  云絮  Paper002 的带通（半径 6 到 70）：纸浆厚薄不匀的一团团
  中灰 128 是「不变」，页面用 soft-light 叠在底色上，浓淡由主题的 --paper-opacity 管。
另出一张给深色的 xuan-night.webp：暗色底上发黑的杂点、云絮像污渍，所以纤维、云絮都减轻，往暗里去的压扁（只留往亮里去的），
  看着是一张干净的纸，只有细细的颗粒和一点点纤维。
要 Pillow、numpy。
"""

import io
import json
import os
import sys
import tempfile
import urllib.request
import zipfile

import numpy as np
from PIL import Image, ImageFilter

N = 1024
OUT = os.path.join("web", "img", "paper", "xuan.webp")
OUT_NIGHT = os.path.join("web", "img", "paper", "xuan-night.webp")
QUALITY = 70
# 各段的分量、最后拉开多少（灰度的标准差）
W_TOOTH, W_FIBER, W_CLOUD, SPREAD = 0.6, 1.0, 0.8, 30
# 深色那一张：分量、往暗里去的留几成、拉开多少
N_TOOTH, N_FIBER, N_CLOUD, N_DARK, N_SPREAD = 1.0, 0.5, 0.25, 0.35, 22


def fetch(asset, folder):
    path = os.path.join(folder, f"{asset}_Color.jpg")
    if os.path.exists(path):
        return path
    api = f"https://ambientcg.com/api/v2/full_json?id={asset}&include=downloadData"
    req = urllib.request.Request(api, headers={"User-Agent": "qiping-paper-prepare"})
    with urllib.request.urlopen(req, timeout=60) as r:
        info = json.load(r)["foundAssets"][0]
    zips = info["downloadFolders"]["default"]["downloadFiletypeCategories"]["zip"]["downloads"]
    link = next(z["downloadLink"] for z in zips if z["attribute"] == "2K-JPG")
    req = urllib.request.Request(link, headers={"User-Agent": "qiping-paper-prepare"})
    with urllib.request.urlopen(req, timeout=300) as r:
        data = r.read()
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        name = next(n for n in z.namelist() if n.endswith("_Color.jpg"))
        with open(path, "wb") as f:
            f.write(z.read(name))
    return path


def load(path):
    return np.asarray(Image.open(path).convert("L").resize((N, N), Image.LANCZOS), np.float32)


def blur(a, r):
    """绕回去的高斯模糊：铺成 3 × 3 再糊，取中间那一块。"""
    t = np.tile(a, (3, 3))
    lo, hi = float(t.min()), float(t.max())
    img = Image.fromarray(((t - lo) / (hi - lo) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
    return (np.asarray(img, np.float32) / 255 * (hi - lo) + lo)[N : 2 * N, N : 2 * N]


def norm(d):
    return d / (d.std() + 1e-6)


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "qiping-paper")
    os.makedirs(folder, exist_ok=True)
    p1 = load(fetch("Paper001", folder))
    p2 = load(fetch("Paper002", folder))
    tooth = norm(p1 - blur(p1, 6))
    fiber = norm(p2 - blur(p2, 10))
    cloud = norm(blur(p2, 6) - blur(p2, 70))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    g = norm(W_TOOTH * tooth + W_FIBER * fiber + W_CLOUD * cloud)
    save(np.clip(128 + g * SPREAD, 0, 255), OUT)
    g = norm(N_TOOTH * tooth + N_FIBER * fiber + N_CLOUD * cloud)
    g = np.where(g < 0, g * N_DARK, g)
    save(np.clip(128 + g * N_SPREAD, 0, 255), OUT_NIGHT)


def save(a, path):
    Image.fromarray(a.astype(np.uint8)).save(path, quality=QUALITY, method=6)
    print(path, os.path.getsize(path), "bytes")


if __name__ == "__main__":
    main()
