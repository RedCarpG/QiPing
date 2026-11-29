// playcheck 修的三类（docs/board-games-ui.md「playcheck 修」）里写得成规则的：
// 坐标字 ≥ 12 像素且放得下（web/coord-label.js）、「回车」小标签的对比度、「往下还有」让出的那一条。
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { layoutCss } from "./helpers.js";
import { COORD_MIN_PX, coordBand, coordIndices, coordMargin, coordPx, coordStride } from "../web/coord-label.js";

const ROOT = join(__dirname, "..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

describe("棋盘坐标字（coord-label.js）", () => {
  it("字号不小于 12，跟着格距变大，有上限", () => {
    expect(COORD_MIN_PX).toBe(12);
    for (const step of [4, 10, 20, 35]) expect(coordPx(step)).toBeGreaterThanOrEqual(12);
    expect(coordPx(50)).toBe(16);
    expect(coordPx(300, 0.34, 16)).toBe(16);
  });

  it("隔 k 个标一个：头尾都标，不挨着", () => {
    expect(coordIndices(15)).toHaveLength(15);
    expect(coordIndices(15, 2)).toEqual([0, 2, 4, 6, 8, 10, 12, 14]);
    expect(coordIndices(19, 3)).toEqual([0, 3, 6, 9, 12, 15, 18]);
    // 15 路隔 3：0 3 6 9 12 14——12 和 14 只差 2，去掉 12
    expect(coordIndices(15, 3)).toEqual([0, 3, 6, 9, 14]);
    expect(coordStride(20, 14)).toBe(1);
    expect(coordStride(13.9, 14)).toBe(2);
  });

  // 和 go-board-view.js、board-view.js 的 geometry() 一样算：每种路数、每种画布大小，坐标带都放得下字、不碰边上的子
  const cases: [string, number, number, (px: number) => number][] = [
    ["围棋 9 路", 9, 0.465, (px) => px / 10],
    ["围棋 13 路", 13, 0.465, (px) => px / 14],
    ["围棋 19 路", 19, 0.465, (px) => px / 20],
    ["五子棋 15 路", 15, 0.45, (px) => Math.max(13, px * 0.058)],
  ];
  it.each(cases)("%s：字 ≥ 12，带子在边和子之间，相邻的字不挨着", (_name, n, stone, first) => {
    for (let px = 240; px <= 900; px += 7) {
      const m0 = first(px);
      const fs = coordPx(n === 15 ? (px - 2 * m0) / (n - 1) : m0, 0.34, 16);
      const band = coordBand(fs, 2);
      const margin = Math.max(m0, coordMargin(px, n - 1, band, stone));
      const step = (px - 2 * margin) / (n - 1);
      expect(fs).toBeGreaterThanOrEqual(12);
      // 坐标带：画布边到边上那颗子之间，减 1 像素空
      expect(margin - stone * step - 1).toBeGreaterThanOrEqual(band - 1e-9);
      // 竖排的数字：相邻两个标出来的中心距 ≥ 字高 + 2
      const rows = coordIndices(n, coordStride(step, fs + 2));
      for (let i = 1; i < rows.length; i++) expect((rows[i] - rows[i - 1]) * step).toBeGreaterThanOrEqual(fs + 2 - 1e-9);
    }
  });
});

describe("「回车」小标签（.input .k）", () => {
  const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = ([r, g, b]: number[]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const over = (fg: number[], a: number, bg: number[]) => fg.map((v, i) => v * a + bg[i] * (1 - a));
  const ratio = (a: number[], b: number[]) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const rgba = (v: string) => {
    const m = /rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/.exec(v);
    if (!m) throw new Error(`不认得的颜色 ${v}`);
    return { c: [+m[1], +m[2], +m[3]], a: +m[4] };
  };
  const hex = (v: string) => [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
  const block = (css: string, sel: string) => {
    const k = css.indexOf(`${sel} {`);
    return css.slice(k, css.indexOf("\n}", k));
  };
  const val = (text: string, name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(text)?.[1].trim() ?? "";

  it("不再叠 opacity（叠上去只有 2.6:1）", () => {
    const css = layoutCss();
    expect(block(css, ".input .k")).not.toMatch(/^\s*opacity\s*:/m);
  });

  const OPT = "docs/minigames/board-games/options";
  const files = ["web/theme.css", ...readdirSync(join(ROOT, OPT)).filter((f) => f.endsWith(".css")).map((f) => `${OPT}/${f}`)];
  it.each(files)("%s：--muted 在侧边栏（--panel 叠在底色渐变两头）上浅深色都 ≥ 4:1", (file) => {
    const css = read(file);
    for (const sel of [":root", ':root[data-theme="dark"]']) {
      const b = block(css, sel);
      const muted = rgba(val(b, "--muted"));
      const panel = rgba(val(b, "--panel"));
      const ends = [...val(b, "--bg-grad").matchAll(/#[0-9a-f]{6}/gi)].map((m) => hex(m[0]));
      expect(ends.length).toBeGreaterThanOrEqual(2);
      for (const end of ends) {
        const bg = over(panel.c, panel.a, end);
        expect(ratio(over(muted.c, muted.a, bg), bg)).toBeGreaterThanOrEqual(4);
      }
    }
  });
});

// 底下不让出一条（margin-bottom）放小标签：让出的话，可滚到底这一条收回去，版面会跳 30–40 像素。现在不让出：
// 小标签浮在底边渐隐的那一段里（那里的字本来就淡了），滚到底只淡掉（data-off），不收、不挪
describe("「往下还有」不让版面跳", () => {
  it("滚动区底下不让出一条（滚到底不会突然变高），小标签在渐隐那一段里，滚到底只淡掉", () => {
    const css = layoutCss();
    const k = css.indexOf(".side [data-more-below] {");
    expect(css.slice(k, css.indexOf("}", k))).not.toMatch(/margin-bottom:/);
    expect(css).toMatch(/\.side-more\[data-off\] \{\s*opacity: 0;/);
    const js = read("web/main.js");
    expect(js).toMatch(/const moreTop = \(bottom, h\) => bottom - h - 2;/);
    expect(js).toMatch(/btn\.toggleAttribute\("data-off"/);
  });
});
