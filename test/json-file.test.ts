// 存档文件（src/json-file.ts）：新版本写的、读不了的都不能被盖掉（一律当坏文件的话，降级、从新版本导入后第一次存盘就把进度清零）
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { JsonFile, objectOf } from "../src/json-file.js";
import { tmpDir } from "./tmp-dir.js";

type Box = { v: 1; total: number };
const parse = (raw: unknown): Box => {
  const o = objectOf(raw);
  if (o.v !== 1 || typeof o.total !== "number") throw new Error("bad");
  return { v: 1, total: o.total };
};
function make(dir: string) {
  const said: string[] = [];
  const file = new JsonFile<Box>({ path: join(dir, "bond.json"), fallback: () => ({ v: 1, total: 0 }), parse, what: "棋缘", report: (t) => said.push(t), now: () => 42 });
  return { file, said };
}

describe("存档文件", () => {
  it("新版本的棋枰写的：不改名、不存，说一声；下回读得懂了照常", () => {
    const dir = tmpDir("bg-jsonfile-");
    const path = join(dir, "bond.json");
    const newer = JSON.stringify({ v: 2, total: 500, more: [1, 2] });
    writeFileSync(path, newer);
    const { file, said } = make(dir);
    expect(file.load()).toEqual({ v: 1, total: 0 });
    expect(file.held).toBe("newer");
    expect(said[0]).toContain("新版本");
    expect(file.save({ v: 1, total: 3 })).toBe(false);
    expect(readFileSync(path, "utf8")).toBe(newer);
    expect(readdirSync(dir)).toEqual(["bond.json"]);
    writeFileSync(path, JSON.stringify({ v: 1, total: 7 }));
    expect(file.load()).toEqual({ v: 1, total: 7 });
    expect(file.save({ v: 1, total: 8 })).toBe(true);
  });

  it("内容坏了照旧：放到一边、用默认的、能存", () => {
    const dir = tmpDir("bg-jsonfile-");
    writeFileSync(join(dir, "bond.json"), "{ not json");
    const { file } = make(dir);
    expect(file.load()).toEqual({ v: 1, total: 0 });
    expect(file.held).toBe(null);
    expect(readdirSync(dir).sort()).toEqual(["bond.json.bad-42"]);
    expect(file.save({ v: 1, total: 1 })).toBe(true);
  });
});

describe("存档文件：读不了（被占着）", () => {
  it("不当成坏文件：不改名、不存，原来的字节还在", async () => {
    vi.resetModules();
    const dir = tmpDir("bg-jsonfile-");
    const path = join(dir, "bond.json");
    const orig = JSON.stringify({ v: 1, total: 99 });
    writeFileSync(path, orig);
    vi.doMock("node:fs", async (real) => {
      const fs = await real<typeof import("node:fs")>();
      return {
        ...fs,
        readFileSync: (p: string, ...rest: unknown[]) => {
          if (p === path) throw Object.assign(new Error("EBUSY: resource busy"), { code: "EBUSY" });
          return (fs.readFileSync as (...a: unknown[]) => unknown)(p, ...rest);
        },
      };
    });
    const { JsonFile: JF } = await import("../src/json-file.js");
    const said: string[] = [];
    const file = new JF<Box>({ path, fallback: () => ({ v: 1, total: 0 }), parse, what: "棋缘", report: (t) => said.push(t) });
    expect(file.load()).toEqual({ v: 1, total: 0 });
    expect(file.held).toBe("unread");
    expect(file.save({ v: 1, total: 1 })).toBe(false);
    vi.doUnmock("node:fs");
    expect(readFileSync(path, "utf8")).toBe(orig);
    expect(readdirSync(dir)).toEqual(["bond.json"]);
  });
});
