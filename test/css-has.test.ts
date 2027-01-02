// 带 :has() 的选择器末尾不能是「什么元素都对得上」的（*、只有 :not(…)）：浏览器分不出改一处会牵动谁，窗口里每改一处都把所有样式重算一遍。
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** 按最外层的逗号、组合符切（括号、方括号里的不算）。 */
function split(s: string, at: RegExp) {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    if (!depth && at.test(ch)) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}
/** 拿掉 :not(…)、伪类以后，末尾那一节还有没有标签名、类、id、属性。 */
const bare = (compound: string) => {
  let depth = 0;
  let flat = "";
  for (const ch of compound) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (!depth) flat += ch;
  }
  // :is(…) 里列着具体的也算
  if (/:(is|where)\(/.test(compound)) return false;
  return !flat.replace(/::?[\w-]+/g, "").replace(/\*/g, "");
};
const bad = (css: string) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)]
    .flatMap((m) => split(m[1]!.trim(), /,/))
    .filter((sel) => {
      if (!sel.includes(":has(")) return false;
      const parts = split(sel, /[\s>+~]/);
      return parts.length > 1 && bare(parts.at(-1)!);
    });

describe("带 :has() 的选择器", () => {
  it("认得出末尾什么都对得上的写法", () => {
    expect(bad("a div:has(> .b) > :not(.c, .d) { x: y }")).toHaveLength(1);
    expect(bad(".a:has(.b) .c > * { x: y }")).toHaveLength(1);
    expect(bad(".a:has(.b) .c > :is(b, i) { x: y } .a:not(:has(> .b)) { x: y } .a .b > * { x: y } .a:has(.b) #c { x: y }")).toEqual([]);
  });
  it("样式表里没有", () => {
    const dir = new URL("../web/css/", import.meta.url);
    const hits = readdirSync(dir)
      .filter((f) => f.endsWith(".css"))
      .flatMap((f) => bad(readFileSync(new URL(f, dir), "utf8")).map((s) => `${f}: ${s}`));
    expect(hits).toEqual([]);
  });
});
