// web/ 下每个 .css 的大括号成对。两边都在 style.css 末尾加了一节的合并，解冲突时前一节最后一条
// 规则的「}」丢了：浏览器把后面整节当成嵌在那条规则里（CSS 嵌套），「本局」的纸一条都不生效，页面上不报错，
// 只有 panel-paper 的页面测试（CI 不跑）挂了。这里不开浏览器，去掉注释和字符串后数一遍，每条规则收尾以后深度回到 0。
// B3 起 style.css 按区域拆成 web/css/ 下几个文件：每个都要在 index.html 里引（漏引了那一块整个不生效，页面上也不报错）。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { layoutCssFiles } from "./helpers.js";

const web = join(__dirname, "..", "web");

/** 去掉注释、字符串以后逐字走：回不成对的位置（第几行），成对回 null。 */
function unbalanced(css: string): string | null {
  let depth = 0;
  let line = 1;
  let openedAt: number[] = [];
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === "\n") line++;
    else if (c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end < 0) return `第 ${line} 行的注释没有收尾`;
      for (let k = i; k < end; k++) if (css[k] === "\n") line++;
      i = end + 1;
    } else if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < css.length && css[k] !== c) {
        if (css[k] === "\\") k++;
        if (css[k] === "\n") line++;
        k++;
      }
      i = k;
    } else if (c === "{") {
      depth++;
      openedAt.push(line);
    } else if (c === "}") {
      depth--;
      if (depth < 0) return `第 ${line} 行多了一个「}」`;
      openedAt.pop();
    }
  }
  return depth === 0 ? null : `第 ${openedAt.join("、")} 行打开的「{」没有收尾`;
}

describe("web/*.css、web/css/*.css 大括号成对", () => {
  const files = [...readdirSync(web).filter((f) => f.endsWith(".css")), ...readdirSync(join(web, "css")).filter((f) => f.endsWith(".css")).map((f) => `css/${f}`)];
  it("有 css 文件", () => expect(files).toContain("css/base.css"));
  for (const f of files)
    it(f, () => {
      expect(unbalanced(readFileSync(join(web, f), "utf8")), f).toBeNull();
    });
  it("自己查得出来：少一个「}」报打开的那一行", () => {
    expect(unbalanced(".a {\n  color: red;\n}\n.b {\n  content: \"}\";\n/* } */\n")).toBe("第 4 行打开的「{」没有收尾");
    expect(unbalanced(".a { x: 1; } }")).toBe("第 1 行多了一个「}」");
    expect(unbalanced(".a { b { c: 1; } }")).toBeNull();
  });
});

describe("web/css/ 的版式文件都在 index.html 里引", () => {
  it("一个不漏、不多引；在主题文件（theme.css）前面", () => {
    const own = readdirSync(join(web, "css")).filter((f) => f.endsWith(".css")).map((f) => `css/${f}`);
    const linked = layoutCssFiles();
    expect([...linked].sort()).toEqual([...own].sort());
    expect(new Set(linked).size).toBe(linked.length);
    const html = readFileSync(join(web, "index.html"), "utf8");
    for (const f of linked) expect(html.indexOf(`href="${f}"`)).toBeLessThan(html.indexOf('href="theme.css"'));
  });
});

// B3 时发现：style.css 文件头的注释里写了「/* ── 名字 ── */」，里面那个「*/」把注释提前收了，剩下的字粘到下一条规则上，
// 第一个 @font-face（小薇）整条作废（界面大字退成宋体），大括号照样成对，上面那条查不出来。
describe("css 注释里没有「/*」（注释里写了就会在里面那个「*/」提前收尾）", () => {
  const files = [...readdirSync(web).filter((f) => f.endsWith(".css")), ...readdirSync(join(web, "css")).filter((f) => f.endsWith(".css")).map((f) => `css/${f}`)];
  for (const f of files)
    it(f, () => {
      const css = readFileSync(join(web, f), "utf8");
      const bad = [...css.matchAll(/\/\*([\s\S]*?)\*\//g)].filter((m) => m[1].includes("/*")).map((m) => css.slice(0, m.index).split("\n").length);
      expect(bad, `${f} 第 ${bad.join("、")} 行的注释里有「/*」`).toEqual([]);
    });
});
