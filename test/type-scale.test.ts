// 字号、字距、行高只用 base.css 里那几档变量（docs/DESIGN.md「字号阶梯」）：查样式里没再写别的值。
// 间距（margin、padding、gap）也有档位 --sp-*，还剩一些老值没并进去：只许少、不许多（SPACING_LEFT）。
// 展示用的大字（3.4rem 以上）、calc / clamp 里算出来的、em 写的（跟着父元素走的）、行高 1 和写成 rem 的不查。
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const WEB = join(__dirname, "..", "web");
const FILES = [...readdirSync(join(WEB, "css")).map((n) => join(WEB, "css", n)), ...readdirSync(WEB).filter((n) => n.endsWith(".css")).map((n) => join(WEB, n))].filter((f) => f.endsWith(".css"));

function loose(text: string): string[] {
  const out: string[] = [];
  text.split("\n").forEach((line, k) => {
    const l = line.replace(/\/\*.*?\*\//g, "");
    if (/calc\(|clamp\(|min\(|max\(/.test(l) || /^\s*--/.test(l)) return;
    const fs = /^\s*font-size:\s*([0-9.]+)rem/.exec(l) ?? /^\s*font:\s*(?:[^;]*?\s)?([0-9.]+)rem(?:\/|\s)/.exec(l);
    if (fs && Number(fs[1]) < 3.4) out.push(`${k + 1}: ${l.trim()}`);
    const ls = /^\s*letter-spacing:\s*([0-9.]+)em/.exec(l);
    if (ls && Number(ls[1]) > 0) out.push(`${k + 1}: ${l.trim()}`);
    const lh = /^\s*line-height:\s*([0-9.]+)\s*;/.exec(l) ?? /^\s*font:[^;]*\/([0-9.]+)(?![0-9.]*(rem|px|em))/.exec(l);
    if (lh && Number(lh[1]) > 1.1) out.push(`${k + 1}: ${l.trim()}`);
  });
  return out;
}

describe("字号、字距、行高只用那几档", () => {
  it("查得出写死的", () => {
    expect(loose("a {\n  font-size: 1.2rem;\n  letter-spacing: 0.06em;\n  line-height: 1.6;\n}")).toHaveLength(3);
    expect(loose("a {\n  font: 400 var(--fs-115)/var(--lh-ui) serif;\n  font-size: 4.2rem;\n  line-height: 1;\n  letter-spacing: 0;\n}")).toHaveLength(0);
  });
  it("web/ 的样式里没有阶梯外的值", () => {
    const bad = FILES.flatMap((f) => loose(readFileSync(f, "utf8")).map((s) => `${f.slice(WEB.length + 1)}:${s}`));
    expect(bad).toEqual([]);
  });
  it("标题字体的数字是齐线的（font 简写会复位，每处都要再写一遍）", () => {
    const bad = FILES.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("}")
        .filter((b) => /^\s*font:[^;]*var\(--font-scene\)/m.test(b) && !/font-variant-numeric:\s*lining-nums/.test(b))
        .map((b) => `${f.slice(WEB.length + 1)}: ${b.trim().split("\n")[0]}`),
    );
    expect(bad).toEqual([]);
  });
});

/** 还没并进间距档位的老值（0.5、0.7、0.9、1.4rem 这些）有几处。改样式时并掉了就把这个数改小；新写的样式用 --sp-*。 */
const SPACING_LEFT = 161;

function spacingLiterals(text: string): number {
  let n = 0;
  for (const line of text.split("\n")) {
    const m = /^\s*(?:margin|padding|gap|row-gap|column-gap)(?:-[a-z-]+)?\s*:\s*([^;]+);/.exec(line);
    if (!m || /calc|clamp|min\(|max\(/.test(m[1])) continue;
    n += [...m[1].matchAll(/(?<![-0-9.])[0-9.]+rem/g)].length;
  }
  return n;
}

describe("间距档位", () => {
  it("没并进档的老值只许少、不许多", () => {
    const n = FILES.reduce((s, f) => s + spacingLiterals(readFileSync(f, "utf8")), 0);
    expect(n).toBeLessThanOrEqual(SPACING_LEFT);
  });
});
