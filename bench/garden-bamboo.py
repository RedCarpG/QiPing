"""入场那面墙上的竹子（web/img/garden/*.svg）。css/base.css「入场」拿它当遮罩，墙上糊开就是竹影。
用法（仓库根目录）：python bench/garden-bamboo.py
种子固定，重跑出来的图一样；只用标准库。"""
import math
import os
import random

W, H = 400, 1000
OUT = os.path.join(os.path.dirname(__file__), "..", "web", "img", "garden")


def leaf(rnd, x, y, ang, length, width):
    """一片竹叶：从 (x, y) 朝 ang 方向长，柳叶形，带一点弯。"""
    ca, sa = math.cos(ang), math.sin(ang)

    def at(u, v):
        return (x + u * ca - v * sa, y + u * sa + v * ca)

    bend = rnd.uniform(-0.12, 0.12) * length
    a = at(0, 0)
    b = at(length * 0.3, width * 0.9 + bend * 0.2)
    c = at(length * 0.7, width * 0.55 + bend * 0.6)
    d = at(length, bend)
    e = at(length * 0.7, -width * 0.45 + bend * 0.6)
    f = at(length * 0.3, -width * 0.7 + bend * 0.2)
    pts = " ".join(f"{p[0]:.1f} {p[1]:.1f}" for p in (b, c))
    return (
        f'<path d="M{a[0]:.1f} {a[1]:.1f}Q{pts}T{d[0]:.1f} {d[1]:.1f}'
        f'Q{e[0]:.1f} {e[1]:.1f} {f[0]:.1f} {f[1]:.1f}T{a[0]:.1f} {a[1]:.1f}Z"/>'
    )


def grove(seed, culms):
    """几竿竹子：竿一节一节往上（节间留一道缝），上面六成有枝，枝头一簇往下垂的叶。"""
    rnd = random.Random(seed)
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}">']
    for cx, cw, lean in culms:
        x, y = cx, H
        while y > -40:
            seg = rnd.uniform(70, 105)
            nx, ny = x + lean * seg, y - seg
            out.append(
                f'<path d="M{x - cw / 2:.1f} {y - 2:.1f}L{nx - cw / 2 * 0.97:.1f} {ny + 2:.1f}'
                f'L{nx + cw / 2 * 0.97:.1f} {ny + 2:.1f}L{x + cw / 2:.1f} {y - 2:.1f}Z"/>'
            )
            x, y = nx, ny
            cw *= 0.97
            if y < H * 0.62 and rnd.random() < 0.9:
                side = rnd.choice([-1, 1])
                tx, ty = x + side * rnd.uniform(20, 55), y - rnd.uniform(5, 25)
                out.append(f'<path d="M{x:.1f} {y:.1f}L{tx:.1f} {ty:.1f}" stroke="#000" stroke-width="2" fill="none"/>')
                n = rnd.randint(3, 6)
                base = rnd.uniform(0.35, 1.0)
                for k in range(n):
                    ang = base + (k - (n - 1) / 2) * rnd.uniform(0.22, 0.38)
                    if side < 0:
                        ang = math.pi - ang
                    out.append(leaf(rnd, tx, ty, ang, rnd.uniform(55, 90), rnd.uniform(7, 11)))
    out.append("</svg>\n")
    return "".join(out)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    files = {
        "bamboo.svg": grove(7, [(250, 16, -0.05), (320, 12, 0.03), (150, 10, -0.11), (345, 9, 0.04)]),
    }
    for name, svg in files.items():
        with open(os.path.join(OUT, name), "w", encoding="utf-8") as fh:
            fh.write(svg)
        print(name, len(svg), "bytes")
