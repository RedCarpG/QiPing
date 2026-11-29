# shoot-dust.mjs 的拼图（0.68.0 粒子）：python stitch-dust.py <frames.json> <out.png|out.gif>
# 静帧：挑「刚起」「最多那一刻」「之后 150 毫秒」「之后 300 毫秒」四张（平时那一层挑 0、1、2、3 秒），每张上面是整块棋盘、
# 下面是粒子那一块放大两倍（中心是前后两张差得最多的地方）。GIF：整块棋盘逐帧。
import json
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFont

src, out = sys.argv[1], sys.argv[2]
meta = json.load(open(src, encoding="utf-8"))
frames = meta["frames"]
scale = meta.get("scale", 1)


def font(size):
    for f in ["msyh.ttc", "simhei.ttf", "NotoSansCJK-Regular.ttc"]:
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


if meta.get("gif"):
    ims = [Image.open(f["file"]).convert("RGB") for f in frames[1:]]
    ims[0].save(out, save_all=True, append_images=ims[1:], duration=40, loop=0)
    print(out)
    sys.exit(0)

before = frames[0]
rest = frames[1:]
if meta.get("idle"):
    pick = [rest[min(len(rest) - 1, round(k * 1000 / max(1, rest[1]["t"] - rest[0]["t"])))] for k in range(4)]
    pick[0] = rest[0]
else:
    peak = max(range(len(rest)), key=lambda i: (rest[i]["dust"], -i))
    first = next((i for i, f in enumerate(rest) if f["dust"] > 0), peak)
    idx = [min(first + 1, peak), peak, peak + 5, peak + 10]
    pick = [rest[min(len(rest) - 1, i)] for i in idx]


def centre(a, b):
    d = ImageChops.difference(a, b).convert("L").point(lambda v: 255 if v > 10 else 0)
    box = d.getbbox()
    if not box:
        return a.width // 2, a.height // 2
    # 差的地方的重心（按像素数）
    px = d.load()
    sx = sy = n = 0
    for y in range(box[1], box[3], 2):
        for x in range(box[0], box[2], 2):
            if px[x, y]:
                sx += x
                sy += y
                n += 1
    return (sx // n, sy // n) if n else (a.width // 2, a.height // 2)


base = Image.open(before["file"]).convert("RGB")
ref = Image.open(pick[1]["file"]).convert("RGB")
# 粒子在哪（页面报的那一把的中心）；没报（平时那一层）就找前后两张差得最多的地方
at = next((f["at"] for f in [pick[1]] + rest if f.get("at")), None)
if at:
    cx, cy = int(at[0]), int(at[1])
else:
    cx, cy = centre(base, ref) if not meta.get("idle") else centre(Image.open(pick[0]["file"]).convert("RGB"), ref)
Z = int(110 * scale)
box = (max(0, cx - Z), max(0, cy - Z), min(base.width, cx + Z), min(base.height, cy + Z))
TW = 360
cols = []
for f in pick:
    im = Image.open(f["file"]).convert("RGB")
    thumb = im.resize((TW, round(im.height * TW / im.width)), Image.LANCZOS)
    dr = ImageDraw.Draw(thumb)
    k = TW / im.width
    dr.rectangle([box[0] * k, box[1] * k, box[2] * k, box[3] * k], outline=(200, 60, 40), width=1)
    zoom = im.crop(box).resize((TW, round((box[3] - box[1]) * TW / (box[2] - box[0]))), Image.LANCZOS)
    cols.append((thumb, zoom, f["label"]))
H = max(t.height + z.height for t, z, _ in cols) + 30
W = TW * len(cols) + 8 * (len(cols) - 1)
sheet = Image.new("RGB", (W, H), (250, 248, 244))
dr = ImageDraw.Draw(sheet)
F = font(16)
for i, (t, z, label) in enumerate(cols):
    x = i * (TW + 8)
    sheet.paste(t, (x, 0))
    sheet.paste(z, (x, t.height))
    dr.text((x + 6, t.height + z.height + 5), label, fill=(60, 50, 40), font=F)
sheet.save(out)
print(out)
