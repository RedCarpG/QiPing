// web/ 的 JS 逐个开类型检查（tsconfig.web.json，npm run typecheck 的第二步）：files 里列的和第一行写了 // @ts-check 的要对上。
// 只写了 // @ts-check 没进 files 的，旁边有 .d.ts 时 tsc 根本不读它（查不到也不报）；进了 files 没写的，checkJs 关着也不查。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const config = JSON.parse(readFileSync(join(ROOT, "tsconfig.web.json"), "utf8")) as { files: string[]; compilerOptions: { checkJs?: boolean } };

function jsUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...jsUnder(p));
    else if (name.endsWith(".js")) out.push(relative(ROOT, p).replace(/\\/g, "/"));
  }
  return out;
}

const firstLine = (f: string) => readFileSync(join(ROOT, f), "utf8").split(/\r?\n/, 1)[0];

describe("web/ 的类型检查", () => {
  it("checkJs 关着（只查写了 // @ts-check 的）", () => {
    expect(config.compilerOptions.checkJs).toBe(false);
  });

  it("files 里的每个 .js 第一行是 // @ts-check", () => {
    const bad = config.files.filter((f) => f.endsWith(".js") && firstLine(f) !== "// @ts-check");
    expect(bad).toEqual([]);
  });

  it("写了 // @ts-check 的都进了 files", () => {
    const listed = new Set(config.files);
    const bad = jsUnder(join(ROOT, "web")).filter((f) => firstLine(f) === "// @ts-check" && !listed.has(f));
    expect(bad).toEqual([]);
  });

  it("files 里只有 web/ 的 .js 和登记全局的 web/globals.d.ts", () => {
    const bad = config.files.filter((f) => !(f.startsWith("web/") && f.endsWith(".js")) && f !== "web/globals.d.ts");
    expect(bad).toEqual([]);
  });

  it("files 按字母排、没有重复", () => {
    expect(config.files).toEqual([...new Set(config.files)].sort());
  });
});
