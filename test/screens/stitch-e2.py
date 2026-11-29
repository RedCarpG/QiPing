# shoot-e2.mjs 用：把逐帧的 PNG 拼成一条静帧（帧下面写时间）或一个 GIF（25 帧/秒）。
#   python test/screens/stitch-e2.py <frames.json> <输出> strip|gif
import json
import sys

from PIL import Image, ImageDraw, ImageFont

frames = json.load(open(sys.argv[1], encoding="utf-8"))
out = sys.argv[2]
mode = sys.argv[3]
imgs = [Image.open(f).convert("RGB") for f, _ in frames]
if mode == "gif":
    pal = [im.quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE) for im in imgs]
    pal[0].save(out, save_all=True, append_images=pal[1:], duration=40, loop=0, disposal=1)
    sys.exit(0)
w, h = imgs[0].size
gap = 8
lab = 44
try:
    font = ImageFont.truetype("arial.ttf", 26)
except OSError:
    font = ImageFont.load_default()
sheet = Image.new("RGB", (len(imgs) * w + (len(imgs) - 1) * gap, h + lab), (250, 247, 240))
d = ImageDraw.Draw(sheet)
for k, (im, (_, t)) in enumerate(zip(imgs, frames)):
    x = k * (w + gap)
    sheet.paste(im, (x, 0))
    txt = "before" if t == "前" else t
    tw = d.textlength(txt, font=font)
    d.text((x + (w - tw) / 2, h + 8), txt, fill=(60, 50, 40), font=font)
sheet.save(out)
