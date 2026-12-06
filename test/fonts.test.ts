// 小窗的字体是切出来的子集（fonts/subset.py）：页面上的字、她的台词都要切进去，不然那几个字会掉回系统字体。
// 改了页面文字或台词这里红了，就照 fonts/subset.py 开头说的重跑一次。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BIG_CHARS, SPEECH_CHARS, UI_CHARS } from "../web/fonts/charset.js";
import { BIG_TEXT } from "../web/feel-end.js";

const ROOT = join(__dirname, "..");
const HAN = /[　-〿㐀-鿿＀-￯…—～·]/g;

function han(file: string): Set<string> {
  const text = readFileSync(file, "utf8")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  return new Set(text.match(HAN) ?? []);
}
const missing = (chars: Set<string>, have: string) => [...chars].filter((c) => !have.includes(c)).join("");

// 红了别改文字绕开：缺字就重切（python fonts/subset.py）。
const HOW_TO_FIX = [
  "缺的字要重切进子集，不要为了绕开它改界面文字或台词。本机和云端都能做：",
  "  1. 在临时目录里 npm pack @expo-google-fonts/zcool-xiaowei @expo-google-fonts/noto-serif-sc @expo-google-fonts/cormorant-garamond @expo-google-fonts/ma-shan-zheng，解开拿到四个 .ttf",
  "  2. pip install fonttools brotli",
  "  3. python fonts/subset.py <放那四个 .ttf 的目录>",
  "  4. 提交 web/fonts/ 里变了的文件（字体和 charset），再跑一次这个测试",
].join("\n");

describe("字体子集", () => {
  it("页面上的字都在站酷小薇、思源宋体的子集里", () => {
    const web = join(ROOT, "web");
    const all = new Set<string>();
    for (const f of readdirSync(web).filter((f) => /\.(js|html)$/.test(f))) for (const c of han(join(web, f))) all.add(c);
    // 判题的话（你下错时她说的）在 web/solvers/ 里拼
    for (const f of readdirSync(join(web, "solvers")).filter((f) => f.endsWith(".js"))) for (const c of han(join(web, "solvers", f))) all.add(c);
    // 游历的卡、关主、地图的名字在 web/journey/ 里
    for (const f of readdirSync(join(web, "journey")).filter((f) => f.endsWith(".js"))) for (const c of han(join(web, "journey", f))) all.add(c);
    // 复盘（web/review/）、菜单和新局笺（web/menu/）是从 main.js 拆出去的
    for (const dir of ["review", "menu"]) for (const f of readdirSync(join(web, dir)).filter((f) => f.endsWith(".js"))) for (const c of han(join(web, dir, f))) all.add(c);
    expect(missing(all, UI_CHARS), HOW_TO_FIX).toBe("");
  });
  it("她的台词都在马善政的子集里", () => {
    expect(missing(han(join(ROOT, "src", "lines.ts")), SPEECH_CHARS), HOW_TO_FIX).toBe("");
    // 定品（web/pins.js）：品名、她那句白话填进台词 pin-first / pin-up
    expect(missing(han(join(ROOT, "web", "pins.js")), SPEECH_CHARS), HOW_TO_FIX).toBe("");
    // 她引的诗（web/poems.js）：叫不了模型时填进台词 poem
    expect(missing(han(join(ROOT, "web", "poems.js")), SPEECH_CHARS), HOW_TO_FIX).toBe("");
    // 题跋笺、落款（web/end-card.js）也是书法字
    expect(missing(han(join(ROOT, "web", "end-card.js")), SPEECH_CHARS), HOW_TO_FIX).toBe("");
  });
  it("终局大字（web/feel-end.js 的 BIG_TEXT）都在智莽行的子集 brush-big.woff2 里，字体文件在、不大", () => {
    const want = new Set(Object.values(BIG_TEXT).join(""));
    expect(missing(want, BIG_CHARS), HOW_TO_FIX + "\n  （智莽行：npm pack @expo-google-fonts/zhi-mang-xing，python fonts/subset.py <目录> --only brush-big.woff2）").toBe("");
    const size = statSync(join(ROOT, "web", "fonts", "brush-big.woff2")).size;
    expect(size).toBeGreaterThan(500);
    expect(size).toBeLessThan(40_000);
    expect(readFileSync(join(ROOT, "web", "fonts", "OFL.txt"), "utf8")).toContain("brush-big.woff2");
    expect(readFileSync(join(ROOT, "web", "css", "base.css"), "utf8")).toContain("../fonts/brush-big.woff2");
  });
});
