// 界面字里数字、字母和汉字之间空一个半角空格（docs/wording.md 通用规则第 8 条）：查 web/ 里写死在字符串里的数字。
// 象棋记谱（「马8进7」）照通行写法不空，跳过；拼字的 ${…} 不查（两边的空格照样要写，但查不准）。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const WEB = join(__dirname, "..", "web");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "fonts" ? [] : files(p);
    return /\.(js|html)$/.test(n) ? [p] : [];
  });
}

/** 一个文件里数字紧贴汉字的地方（只看字符串和 html 里的字，不看注释）。 */
function tight(text: string): string[] {
  const src = text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const out: string[] = [];
  for (const m of src.matchAll(/"[^"\n]*"|'[^'\n]*'|`[^`]*`|>[^<>\n]+</g)) {
    const s = m[0].replace(/[一-鿿][0-9][一-鿿][0-9]/g, "").replace(/\$\{[^}]*\}/g, "");
    for (const h of s.matchAll(/[一-鿿][0-9]+|[0-9]+[一-鿿]/g)) out.push(s.slice(Math.max(0, h.index - 6), h.index + h[0].length + 6));
  }
  return out;
}

describe("数字和汉字之间的空格", () => {
  it("查得出紧贴的", () => {
    expect(tight('const a = "第8手";')).toHaveLength(1);
    expect(tight('const a = "第 8 手 · 马8进7";')).toHaveLength(0);
  });
  it("web/ 的字符串里数字两边都空了格", () => {
    const bad = files(WEB).flatMap((f) => tight(readFileSync(f, "utf8")).map((s) => `${f.slice(WEB.length + 1)}: ${s}`));
    expect(bad).toEqual([]);
  });
});
