# shoot-e6.mjs 用：把几张截图拼成一张 jpg（≤ 300 KB 给人看）。
#   python test/screens/stitch-e6.py <输出.jpg> one|row|pair '<文件 JSON 数组>' '<标签 JSON 数组>'
#   one：一张转成 jpg；row：一行，每张下面写标签（放大 2 倍，看子的材质）；
#   pair：两行（文件数组的前一半是「现在」、后一半是「E6」），每行左边写行名，每张下面写标签。
import json
import sys

from PIL import Image, ImageDraw, ImageFont

out = sys.argv[1]
mode = sys.argv[2]
files = json.loads(sys.argv[3])
labels = json.loads(sys.argv[4]) if len(sys.argv) > 4 else []
BG = (250, 247, 240)
INK = (60, 48, 36)


def font(px):
    for f in ["/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc", "C:/Windows/Fonts/msyh.ttc", "/System/Library/Fonts/PingFang.ttc"]:
        try:
            return ImageFont.truetype(f, px)
        except OSError:
            pass
    return ImageFont.load_default()


def save(im):
    q = 90
    while True:
        im.save(out, "JPEG", quality=q, optimize=True, progressive=True)
        import os

        if os.path.getsize(out) <= 300 * 1024 or q <= 40:
            break
        if q > 60:
            q -= 8
        else:
            im = im.resize((int(im.width * 0.85), int(im.height * 0.85)), Image.LANCZOS)


ims = [Image.open(f).convert("RGB") for f in files]
if mode == "overlay":
    # 一张图正中那颗子上叠裂口：labels 是 { polys: [[[x, y]…]…]（单位圆）, r: 半径 / 图宽, grain }
    o = labels
    im = ims[0]
    d = ImageDraw.Draw(im)
    W = im.width
    R = o["r"] * W
    c = W / 2
    lw = max(2, round(W / 160))
    for poly in o["polys"]:
        pts = [(c + x * R, c + y * R) for x, y in poly]
        d.line(pts + [pts[0]], fill=(30, 110, 150), width=lw, joint="curve")
    im.save(out)
    sys.exit(0)
if mode == "one":
    im = ims[0]
    if im.width > 1400:
        im = im.resize((1400, int(im.height * 1400 / im.width)), Image.LANCZOS)
    save(im)
    sys.exit(0)

zoom = 2 if mode in ("row", "pair") and ims[0].width < 300 else 1
ims = [im.resize((im.width * zoom, im.height * zoom), Image.LANCZOS) for im in ims]
gap = 16
lab = 44
f = font(26)
if mode == "row":
    w = sum(im.width for im in ims) + gap * (len(ims) + 1)
    h = max(im.height for im in ims) + lab + gap * 2
    sheet = Image.new("RGB", (w, h), BG)
    d = ImageDraw.Draw(sheet)
    x = gap
    for i, im in enumerate(ims):
        sheet.paste(im, (x, gap))
        if i < len(labels):
            t = labels[i]
            tw = d.textlength(t, font=f)
            d.text((x + (im.width - tw) / 2, gap + im.height + 8), t, fill=INK, font=f)
        x += im.width + gap
    save(sheet)
else:
    half = len(ims) // 2
    rows = [ims[:half], ims[half:]]
    names = labels[:2]
    cols = labels[2:]
    left = 130
    w = left + sum(im.width for im in rows[0]) + gap * (half + 1)
    rh = max(im.height for im in ims)
    h = gap + (rh + gap) * 2 + lab
    sheet = Image.new("RGB", (w, h), BG)
    d = ImageDraw.Draw(sheet)
    for r, row in enumerate(rows):
        y = gap + r * (rh + gap)
        d.text((16, y + rh / 2 - 16), names[r] if r < len(names) else "", fill=INK, font=font(30))
        x = left
        for im in row:
            sheet.paste(im, (x, y))
            x += im.width + gap
    x = left
    for i, im in enumerate(rows[0]):
        if i < len(cols):
            t = cols[i]
            tw = d.textlength(t, font=f)
            d.text((x + (im.width - tw) / 2, gap + (rh + gap) * 2), t, fill=INK, font=f)
        x += im.width + gap
    save(sheet)
