// 存档导出、导入（src/saves-io.ts，docs/standalone.md §16）：真的临时文件夹。
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKUPS, KEEP_BACKUPS, PENDING, applyPendingImport, checkPack, collectSaves, packName, packSaves, safeRel, stageImport } from "../src/saves-io.js";

function dirWith(files: Record<string, string>) {
  const dir = tmpDir("qiping-saves-");
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, ...rel.split("/"));
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, text);
  }
  return dir;
}
const T = new Date(2026, 10, 26, 21, 5, 9).getTime();

describe("导出", () => {
  it("收数据文件夹里的存档：子文件夹照收；exports、backups、等着换的那份、临时文件、.bad- 不收", () => {
    const dir = dirWith({
      "prefs.json": '{"a":1}',
      "records/index.json": "[]",
      "records/r1.json": '{"m":1}',
      "exports/棋枰存档-2026-11-01.json": "{}",
      "backups/20261101-000000/prefs.json": "{}",
      [PENDING]: "{}",
      "bond.json.123.tmp": "x",
      "bond.json.bad-1700000000000": "x",
    });
    expect(collectSaves(dir)).toEqual({ "prefs.json": '{"a":1}', "records/index.json": "[]", "records/r1.json": '{"m":1}' });
    const p = packSaves(dir, { version: "0.69.0", now: T });
    expect(p).toMatchObject({ kind: "qiping-saves", v: 1, plugin: "board-games", version: "0.69.0", at: T });
    expect(packName(T)).toBe("棋枰存档-2026-11-26.json");
    // 导出的能原样导入
    expect(checkPack(JSON.stringify(p))).toMatchObject({ ok: true, pack: { files: p.files } });
  });
});

describe("查包", () => {
  it("不是棋枰的、新版本的、路径不对的、空的都不收，说得出为什么", () => {
    const good = { kind: "qiping-saves", v: 1, plugin: "board-games", version: "", at: 0, files: { "prefs.json": "{}" } };
    expect(checkPack("")).toEqual({ ok: false, why: "文件是空的" });
    expect(checkPack("nope")).toMatchObject({ ok: false, why: expect.stringContaining("不是棋枰导出的存档") });
    expect(checkPack(JSON.stringify({ ...good, kind: "x" }))).toMatchObject({ ok: false });
    expect(checkPack(JSON.stringify({ ...good, plugin: "telegram" }))).toEqual({ ok: false, why: "这是别的插件的存档" });
    expect(checkPack(JSON.stringify({ ...good, v: 2 }))).toMatchObject({ ok: false, why: expect.stringContaining("新版本") });
    expect(checkPack(JSON.stringify({ ...good, files: {} }))).toEqual({ ok: false, why: "存档里没有文件" });
    for (const bad of ["../x.json", "/etc/x", "a//b.json", "C:/x.json", "a\\b.json", "exports/x.json", "backups/x.json", PENDING, "x.json.1.tmp", "./x.json"])
      expect(safeRel(bad), bad).toBe(false);
    expect(safeRel("records/r1.json")).toBe(true);
    expect(checkPack(JSON.stringify({ ...good, files: { "../evil.json": "{}" } }))).toMatchObject({ ok: false });
    expect(checkPack(JSON.stringify({ ...good, files: { "a.json": 1 } }))).toMatchObject({ ok: false });
    expect(checkPack(JSON.stringify(good))).toMatchObject({ ok: true });
  });
});

describe("导入：放着，下次起来时换", () => {
  it("换：现在的整个备份进 backups/<时间>/，删掉，写包里的；等着的那份没了", () => {
    const dir = dirWith({ "prefs.json": '{"old":1}', "records/old.json": "{}", "exports/keep.md": "x" });
    const pack = checkPack(JSON.stringify({ kind: "qiping-saves", v: 1, plugin: "board-games", version: "", at: 0, files: { "prefs.json": '{"new":1}', "album/p1.json": "{}" } }));
    if (!pack.ok) throw new Error(pack.why);
    stageImport(dir, pack.pack);
    expect(existsSync(join(dir, PENDING))).toBe(true);
    // 还没换
    expect(readFileSync(join(dir, "prefs.json"), "utf8")).toBe('{"old":1}');
    const r = applyPendingImport(dir, T);
    expect(r).toEqual({ done: true, files: 2, backup: `${BACKUPS}/20261126-210509` });
    expect(collectSaves(dir)).toEqual({ "prefs.json": '{"new":1}', "album/p1.json": "{}" });
    expect(readFileSync(join(dir, BACKUPS, "20261126-210509", "prefs.json"), "utf8")).toBe('{"old":1}');
    expect(readFileSync(join(dir, BACKUPS, "20261126-210509", "records", "old.json"), "utf8")).toBe("{}");
    // 导出的不动
    expect(existsSync(join(dir, "exports", "keep.md"))).toBe(true);
    expect(existsSync(join(dir, PENDING))).toBe(false);
    // 没有等着的：什么都不做
    expect(applyPendingImport(dir, T + 1000)).toEqual({ done: false });
  });

  it("等着的那份不对：放到一边（.bad-），存档不动；备份只留最近几份", () => {
    const dir = dirWith({ "prefs.json": '{"old":1}', [PENDING]: "{broken" });
    expect(applyPendingImport(dir, T)).toMatchObject({ done: false, bad: expect.any(String) });
    expect(readFileSync(join(dir, "prefs.json"), "utf8")).toBe('{"old":1}');
    expect(existsSync(join(dir, `${PENDING}.bad-${T}`))).toBe(true);
    const pack = { kind: "qiping-saves" as const, v: 1 as const, plugin: "board-games" as const, version: "", at: 0, files: { "prefs.json": "{}" } };
    for (let k = 0; k < KEEP_BACKUPS + 2; k++) {
      stageImport(dir, pack);
      applyPendingImport(dir, T + k * 1000);
    }
    expect(readdirSync(join(dir, BACKUPS)).sort()).toEqual(["20261126-210511", "20261126-210512", "20261126-210513"]);
  });
});
