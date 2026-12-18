"""把小窗用到的字从四套开源字体里切出来，放进 web/fonts/（小窗 CSP 只放插件自己的文件，字体得打进插件）。

改了页面上的字、她的台词以后重跑：
    pip install fonttools brotli
    python fonts/subset.py <放字体的目录> [--only brush-big.woff2]
<放字体的目录> 里要有（npm pack @expo-google-fonts/<名字> 解开就是，都是 SIL OFL 1.1）：
    ZCOOLXiaoWei_400Regular.ttf  NotoSerifSC_400Regular.ttf  CormorantGaramond_500Medium.ttf  MaShanZheng_400Regular.ttf
    ZhiMangXing_400Regular.ttf（智莽行，@expo-google-fonts/zhi-mang-xing；0.39.0 起，终局大字 brush-big.woff2）
--only <文件名>：只切这一款（别的几款不动；charset.js 照样重写）。
test/fonts.test.ts 查页面上的字都切进去了。
缺字就重切，不要改界面文字绕开。
"""

import pathlib
import re
import sys

from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
OUT = WEB / "fonts"

ASCII = "".join(chr(c) for c in range(0x20, 0x7F))
PUNCT = "，。、：；！？「」『』（）《》〈〉……—～·〇"
HAN = re.compile(r"[　-〿㐀-鿿＀-￯…—～·]")


def han_in(paths):
    chars = set()
    for p in paths:
        text = p.read_text(encoding="utf-8")
        # 只要字符串和 html 里的字，注释里的不要
        text = re.sub(r"^\s*//.*$", "", text, flags=re.M)
        text = re.sub(r"/\*[\s\S]*?\*/", "", text)
        text = re.sub(r"<!--[\s\S]*?-->", "", text)
        chars.update(HAN.findall(text))
    return chars


# 页面、判题（web/solvers/：你下错时她说的那几句是那里拼的）、游历（web/journey/：卡、关主、地图的名字）、
# 复盘（web/review/）、菜单和新局笺（web/menu/）
page = han_in([*WEB.glob("*.js"), *WEB.glob("solvers/*.js"), *WEB.glob("journey/*.js"), *WEB.glob("review/*.js"), *WEB.glob("menu/*.js"), *WEB.glob("*.html")])
# 定品（0.72.0，web/pins.js）：品名和她那句白话会填进台词（pin-first / pin-up 的 {name}、{words}），也算台词
# 她引的诗（0.75.0，web/poems.js，gufeng-refs.md §9.3）：叫不了模型时填进台词 poem 的 {poem}，也算台词
lines = han_in([ROOT / "src" / "lines.ts", WEB / "pins.js", WEB / "poems.js"])
# 她的话（0.3.0 起有模型说的，什么字都可能有）：思源宋体、马善政再切进 GB2312 一级的 3755 个常用字，
# 侧边栏里的旧话、讲解（宋体）和她最新那句（书法）不会一句话里换几种字体；更生僻的字落到系统字体。
COMMON = set()
for hi in range(0xB0, 0xD8):
    for lo in range(0xA1, 0xFF):
        try:
            COMMON.add(bytes([hi, lo]).decode("gb2312"))
        except UnicodeDecodeError:
            pass
# 印章、小笺、她的话、题跋笺和落款用马善政
seal = set("你她胜负和棋弈")
# 一盘下完的题跋笺、落款（0.49.0，web/end-card.js）：书法字
seal |= han_in([WEB / "end-card.js"])
# 入场（web/entrance.js、index.html 的 #boot）：大字「棋枰」和她竖写的那一句是书法字
seal |= han_in([WEB / "entrance.js"]) | set("棋枰")
speech = lines | seal | set(PUNCT) | COMMON
# 终局大字（0.39.0，web/feel-end.js 的 BIG_TEXT）、将军的大「将」（0.49.0）、游历关主登场的竖写「关主」（0.54.0）、游历一关过了的「过」（0.83.0）：智莽行只切这几个字
BIG = set("胜负和认输将关主过")
ui = page | lines | set(PUNCT)

FONTS = [
    ("ZCOOLXiaoWei_400Regular.ttf", "xiaowei.woff2", ui | set(ASCII)),
    ("NotoSerifSC_400Regular.ttf", "serif.woff2", ui | COMMON | set(ASCII)),
    ("CormorantGaramond_500Medium.ttf", "cormorant.woff2", set(ASCII)),
    ("MaShanZheng_400Regular.ttf", "mashan.woff2", speech | set(ASCII)),
    ("ZhiMangXing_400Regular.ttf", "brush-big.woff2", BIG),
]

args = sys.argv[1:]
only = None
if "--only" in args:
    k = args.index("--only")
    only = args[k + 1]
    del args[k : k + 2]
src = pathlib.Path(args[0] if args else ".")
OUT.mkdir(exist_ok=True)
for name, out, chars in FONTS:
    if only and out != only:
        continue
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    font = subset.load_font(str(next(src.rglob(name))), opts)
    sub = subset.Subsetter(opts)
    sub.populate(text="".join(sorted(chars)))
    sub.subset(font)
    subset.save_font(font, str(OUT / out), opts)
    print(f"{out}: {len(chars)} 字, {(OUT / out).stat().st_size // 1024} KB")

# 页面在运行时查她的话是不是都能用马善政写（不能就整句换楷体，别半句书法半句回退）
speech_js = "".join(sorted(c for c in speech if c not in ASCII))
ui_js = "".join(sorted(c for c in ui if c not in ASCII))
(OUT / "charset.js").write_text(
    "// fonts/subset.py 生成的，别手改。SPEECH_CHARS：马善政切进去的字（她的台词、印章）；UI_CHARS：站酷小薇、思源宋体切进去的字；BIG_CHARS：智莽行（终局大字）切进去的字。\n"
    f'export const SPEECH_CHARS = "{speech_js}";\n'
    f'export const UI_CHARS = "{ui_js}";\n'
    f'export const BIG_CHARS = "{"".join(sorted(BIG))}";\n',
    encoding="utf-8",
)
