# shoot-readme.mjs 的后一半：python stitch-readme.py <jobs.json>
# 每一项 { kind: "jpg", src, out, width?, crop? }：PNG 转 JPG（质量 86，渐进），可先裁、再缩到 width 宽。
#        { kind: "gif", src: 帧目录, out, width, crop?, step }：逐帧拼 GIF。调色板从均匀取的 8 帧一起算（只看一帧会丢别的帧的颜色），
#        第一帧停 0.6 秒、最后一帧停 2 秒，其余每帧 step 毫秒。超过 5MB 打提示（README 里的动图尽量 3–5MB，太大就把 width 改小）。
import glob
import json
import os
import sys

from PIL import Image

jobs = json.load(open(sys.argv[1], encoding="utf-8"))


def fit(im, crop, width):
    if crop:
        im = im.crop(tuple(crop))
    if width and im.width != width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    return im


for j in jobs:
    if j["kind"] == "jpg":
        im = fit(Image.open(j["src"]).convert("RGB"), j.get("crop"), j.get("width"))
        im.save(j["out"], quality=86, optimize=True, progressive=True)
        print(f"{j['out']}  {im.width}×{im.height}  {os.path.getsize(j['out']) / 1e3:.0f} KB")
        continue
    files = sorted(glob.glob(os.path.join(j["src"], "f*.png")))
    ims = [fit(Image.open(f).convert("RGB"), j.get("crop"), j["width"]) for f in files]
    pick = [ims[i * (len(ims) - 1) // 7] for i in range(8)]
    strip = Image.new("RGB", (ims[0].width, ims[0].height * 8))
    for k, im in enumerate(pick):
        strip.paste(im, (0, k * im.height))
    pal = strip.quantize(colors=255, method=Image.MEDIANCUT)
    q = [im.quantize(palette=pal, dither=Image.FLOYDSTEINBERG) for im in ims]
    dur = [j.get("step", 40)] * len(q)
    dur[0], dur[-1] = 600, 2000
    q[0].save(j["out"], save_all=True, append_images=q[1:], duration=dur, loop=0, optimize=True)
    mb = os.path.getsize(j["out"]) / 1e6
    print(f"{j['out']}  {len(q)} 帧  {ims[0].width}×{ims[0].height}  {mb:.1f} MB" + ("  （超过 5MB，把 width 改小）" if mb > 5 else ""))
