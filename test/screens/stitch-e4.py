# shoot-e4.mjs 用：把逐帧的 PNG 拼成一张（每行 3 帧，帧下面写时间或名字）或一个 GIF（25 帧/秒）。
#   python test/screens/stitch-e4.py <frames.json> <输出> grid|gif
import json
import sys

from PIL import Image, ImageDraw, ImageFont

frames = json.load(open(sys.argv[1], encoding="utf-8"))
out = sys.argv[2]
mode = sys.argv[3]
imgs = [Image.open(f).convert("RGB") for f, _ in frames]
if mode == "gif":
    pal = [im.quantize(colors=160, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE) for im in imgs]
    # 最后一帧停 1 秒再循环
    dur = [40] * (len(pal) - 1) + [1000]
    pal[0].save(out, save_all=True, append_images=pal[1:], duration=dur, loop=0, disposal=1)
    sys.exit(0)
cols = 3 if len(imgs) > 4 else 2
rows = (len(imgs) + cols - 1) // cols
w, h = imgs[0].size
gap = 12
lab = 52
try:
    font = ImageFont.truetype("arial.ttf", 30)
except OSError:
    font = ImageFont.load_default()
sheet = Image.new("RGB", (cols * w + (cols - 1) * gap, rows * (h + lab) + (rows - 1) * gap), (250, 247, 240))
d = ImageDraw.Draw(sheet)
for k, (im, (_, t)) in enumerate(zip(imgs, frames)):
    x = (k % cols) * (w + gap)
    y = (k // cols) * (h + lab + gap)
    sheet.paste(im.resize((w, h)), (x, y))
    txt = "before" if t == "前" else t
    tw = d.textlength(txt, font=font)
    d.text((x + (w - tw) / 2, y + h + 10), txt, fill=(60, 50, 40), font=font)
sheet.save(out)
