# shoot-e3.mjs 用：每一帧是一张或两张裁图（棋盘那一块 + 侧边栏那一行，上下叠），拼成静帧（每行 4 帧，帧下面写时间）或一个 GIF（25 帧/秒）。
#   python test/screens/stitch-e3.py <frames.json> <输出> strip|gif
import json
import sys

from PIL import Image, ImageDraw, ImageFont

frames = json.load(open(sys.argv[1], encoding="utf-8"))
out = sys.argv[2]
mode = sys.argv[3]
BG = (250, 247, 240)


def frame(files):
    ims = [Image.open(f).convert("RGB") for f in files]
    if len(ims) == 1:
        return ims[0]
    gap = 10
    w = max(im.width for im in ims)
    h = sum(im.height for im in ims) + gap * (len(ims) - 1)
    sheet = Image.new("RGB", (w, h), BG)
    y = 0
    for im in ims:
        sheet.paste(im, (0, y))
        y += im.height + gap
    return sheet


imgs = [frame(f) for f, _ in frames]
if mode == "gif":
    pal = [im.quantize(colors=160, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE) for im in imgs]
    dur = [40] * (len(pal) - 1) + [1000]
    pal[0].save(out, save_all=True, append_images=pal[1:], duration=dur, loop=0, disposal=1)
    sys.exit(0)
cols = 4 if len(imgs) > 4 else len(imgs)
rows = (len(imgs) + cols - 1) // cols
w, h = imgs[0].size
gap = 10
lab = 46
try:
    font = ImageFont.truetype("arial.ttf", 28)
except OSError:
    font = ImageFont.load_default()
sheet = Image.new("RGB", (cols * w + (cols - 1) * gap, rows * (h + lab) + (rows - 1) * gap), BG)
d = ImageDraw.Draw(sheet)
for k, (im, (_, t)) in enumerate(zip(imgs, frames)):
    x = (k % cols) * (w + gap)
    y = (k // cols) * (h + lab + gap)
    sheet.paste(im, (x, y))
    txt = "before" if t == "前" else t
    tw = d.textlength(txt, font=font)
    d.text((x + (w - tw) / 2, y + h + 8), txt, fill=(60, 50, 40), font=font)
sheet.save(out)
