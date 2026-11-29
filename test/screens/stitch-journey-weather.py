# shoot-journey-weather.mjs --gif 的拼图：每种棋三段换层的淡变连成一个 GIF（按实拍的时间间隔放），上面一行字写从哪层换到哪层。
#   python test/screens/stitch-journey-weather.py [--theme dark] [--width 720]
# 读 test/screens/journey-weather/fade-<主题>.json，出 fade-<棋>-<主题>.gif（同一目录，不进 git）。
import json
import pathlib
import sys

from PIL import Image, ImageDraw, ImageFont

args = sys.argv[1:]


def opt(k, d):
    return args[args.index(f"--{k}") + 1] if f"--{k}" in args else d


THEME = opt("theme", "light")
WIDTH = int(opt("width", "720"))
OUT = pathlib.Path(__file__).resolve().parent / "journey-weather"
legs = json.load(open(OUT / f"fade-{THEME}.json", encoding="utf-8"))


def font(size):
    for f in ["msyh.ttc", "simhei.ttf", "NotoSansCJK-Regular.ttc"]:
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


F = font(20)
BG, FG = ((246, 240, 227), (43, 38, 34)) if THEME == "light" else ((30, 26, 22), (232, 223, 207))

by_game = {}
for leg in legs:
    by_game.setdefault(leg["game"], []).append(leg)

for game, gl in by_game.items():
    ims, durs = [], []
    for leg in gl:
        fr = leg["frames"]
        for i, f in enumerate(fr):
            im = Image.open(OUT / f["file"]).convert("RGB")
            h = round(im.height * WIDTH / im.width)
            im = im.resize((WIDTH, h), Image.LANCZOS)
            canvas = Image.new("RGB", (WIDTH, h + 40), BG)
            canvas.paste(im, (0, 40))
            d = ImageDraw.Draw(canvas)
            txt = f"{leg['from']}  →  {leg['to']}"
            if f["tag"] == "fade":
                txt += f"    {f['ms'] - 1000:>4} ms"
            d.text((12, 8), txt, fill=FG, font=F)
            ims.append(canvas)
            # 按实拍的间隔放；换之前、换完各停一会儿
            nxt = fr[i + 1]["ms"] if i + 1 < len(fr) else f["ms"] + 1400
            durs.append(max(40, nxt - f["ms"]))
    out = OUT / f"fade-{game}-{THEME}.gif"
    ims[0].save(out, save_all=True, append_images=ims[1:], duration=durs, loop=0, optimize=True)
    print(out, f"{len(ims)} 帧")
