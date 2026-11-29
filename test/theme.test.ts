// 风格都在 web/theme.css（换方向就是把 docs/minigames/board-games/options/ 里的一份复制过来）：
// 版式文件（web/css/）、画布要的变量，每一份主题文件的浅色（:root）都要给，深色可以只改一部分。
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { layoutCss } from "./helpers.js";

const ROOT = join(__dirname, "..");
const OPTIONS = join(ROOT, "docs", "minigames", "board-games", "options");
const read = (f: string) => readFileSync(f, "utf8");

/** 版式文件（web/css/）里不带后备值的 var(--x)，和 board-view.js 读的。 */
function needed(): string[] {
  const css = layoutCss();
  const own = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const fromCss = [...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]).filter((v) => !own.has(v));
  const fromCanvas = [...read(join(ROOT, "web", "board-view.js")).matchAll(/v\("(--[\w-]+)"/g)].map((m) => m[1]);
  return [...new Set([...fromCss, ...fromCanvas])].sort();
}
function lightVars(file: string): Set<string> {
  const css = read(file);
  const root = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  return new Set([...root.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
}

const files = [join(ROOT, "web", "theme.css"), ...readdirSync(OPTIONS).filter((f) => f.endsWith(".css")).map((f) => join(OPTIONS, f))];

describe("主题文件", () => {
  it("要的变量都有人用（不是空表）", () => {
    expect(needed()).toContain("--grid");
    expect(needed()).toContain("--text");
  });
  it.each(files.map((f) => [f.split(/[\\/]/).slice(-2).join("/"), f]))("%s 给齐了浅色的变量", (_name, file) => {
    const have = lightVars(file);
    expect(needed().filter((v) => !have.has(v))).toEqual([]);
  });
  it("web/theme.css 是 options 里的某一份", () => {
    const now = read(join(ROOT, "web", "theme.css"));
    expect(readdirSync(OPTIONS).some((f) => f.endsWith(".css") && read(join(OPTIONS, f)) === now)).toBe(true);
  });
});

describe("围棋的主题（web/go-theme.css）", () => {
  const goCss = read(join(ROOT, "web", "go-theme.css"));
  const block = (sel: string) => {
    const k = goCss.indexOf(`${sel} {`);
    return k < 0 ? "" : goCss.slice(k, goCss.indexOf("\n}", k));
  };
  const vars = (text: string) => new Set([...text.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  it("棋盘画法读的变量：浅色的围棋块或者五子棋的 theme.css 给齐了", () => {
    const read_ = [...read(join(ROOT, "web", "go-board-view.js")).matchAll(/v\("(--[\w-]+)"/g)].map((m) => m[1]);
    expect(read_).toContain("--stone-kind");
    const have = new Set([...vars(block(':root[data-game="go"]')), ...lightVars(join(ROOT, "web", "theme.css"))]);
    expect(read_.filter((v) => !have.has(v))).toEqual([]);
    // 围棋自己的几样一定写在围棋的主题里
    for (const v of ["--stone-kind", "--coord", "--own-black", "--own-white", "--own-alpha", "--plate"]) expect(vars(block(':root[data-game="go"]')).has(v)).toBe(true);
  });
  it("深色另有一块（不是反色）", () => {
    const dark = vars(block(':root[data-game="go"][data-theme="dark"]'));
    for (const v of ["--plate", "--grid", "--stone-black", "--stone-white", "--coord"]) expect(dark.has(v)).toBe(true);
  });
  it("页面载入了围棋的主题，排在五子棋的后面", () => {
    const html = read(join(ROOT, "web", "index.html"));
    expect(html.indexOf('href="go-theme.css"')).toBeGreaterThan(html.indexOf('href="theme.css"'));
  });
});

describe("象棋的主题（web/xiangqi-theme.css）", () => {
  const css = read(join(ROOT, "web", "xiangqi-theme.css"));
  const block = (sel: string) => {
    const k = css.indexOf(`${sel} {`);
    return k < 0 ? "" : css.slice(k, css.indexOf("\n}", k));
  };
  const vars = (text: string) => new Set([...text.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  it("棋盘画法读的变量：象棋块或者 theme.css 给齐了；用的 theme.css 变量都有", () => {
    const read_ = [...read(join(ROOT, "web", "xiangqi-board-view.js")).matchAll(/v\("(--[\w-]+)"/g)].map((m) => m[1]);
    expect(read_).toContain("--xq-face");
    const light = block(':root[data-game="xiangqi"]');
    const have = new Set([...vars(light), ...lightVars(join(ROOT, "web", "theme.css"))]);
    expect(read_.filter((v) => !have.has(v))).toEqual([]);
    const used = [...light.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]);
    expect(used.filter((v) => !lightVars(join(ROOT, "web", "theme.css")).has(v))).toEqual([]);
  });
  it("深色另有一块：子还是浅的圆面、深色的字", () => {
    const dark = vars(block(':root[data-game="xiangqi"][data-theme="dark"]'));
    for (const v of ["--xq-face", "--xq-red", "--xq-black"]) expect(dark.has(v)).toBe(true);
  });
  it("页面载入了象棋的主题", () => {
    const html = read(join(ROOT, "web", "index.html"));
    expect(html.indexOf('href="xiangqi-theme.css"')).toBeGreaterThan(html.indexOf('href="theme.css"'));
  });
});
