// 单独运行（docs/standalone.md §5.1、§12）：同步的内存文件系统（standalone/memfs.ts）、node:path 的替身、存回去（standalone/persist.ts）。
// 和 Node 的 fs 对得上的那几样（出错带 code、mkdir recursive、rename 覆盖、readdir withFileTypes），json-file.ts 那套「读不出来放到一边」在它上面照样走。
import { describe, expect, it, vi } from "vitest";
import { MemFs, normalize } from "../standalone/memfs.js";
import { keepStorage, localJournal, memoryStore, replayJournal, Saver } from "../standalone/persist.js";
import * as path from "../standalone/shims/path.js";
import { cpus } from "../standalone/shims/os.js";
import { spawn } from "../standalone/shims/child_process.js";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return "no error";
};

describe("内存文件系统（standalone/memfs.ts）", () => {
  it("路径：反斜杠当 /，去掉 . 和多余的 /，.. 往上", () => {
    expect(normalize("\\board-games\\records\\x.json")).toBe("/board-games/records/x.json");
    expect(normalize("/a//b/./c/../d")).toBe("/a/b/d");
    expect(normalize("/../..")).toBe("/");
  });

  it("写、读、存在、改时间；没有父目录写不进去（ENOENT），和 Node 一样", () => {
    const fs = new MemFs();
    fs.now = () => 1000;
    expect(code(() => fs.writeFileSync("/board-games/stats.json", "{}"))).toBe("ENOENT");
    fs.mkdirSync("/board-games", { recursive: true });
    fs.writeFileSync("/board-games/stats.json", '{"games":1}');
    expect(fs.existsSync("/board-games/stats.json")).toBe(true);
    expect(fs.existsSync("/board-games")).toBe(true);
    expect(fs.readFileSync("/board-games/stats.json", "utf8")).toBe('{"games":1}');
    expect(fs.readFileSync("/board-games/stats.json", { encoding: "utf8" })).toBe('{"games":1}');
    // 不带编码给字节
    expect(fs.readFileSync("/board-games/stats.json")).toBeInstanceOf(Uint8Array);
    expect(fs.statSync("/board-games/stats.json")).toMatchObject({ size: 11, mtimeMs: 1000 });
    expect(fs.statSync("/board-games/stats.json").isFile()).toBe(true);
    expect(fs.statSync("/board-games").isDirectory()).toBe(true);
    expect(code(() => fs.readFileSync("/board-games/nope.json", "utf8"))).toBe("ENOENT");
    expect(code(() => fs.readFileSync("/board-games", "utf8"))).toBe("EISDIR");
    expect(code(() => fs.statSync("/nope"))).toBe("ENOENT");
  });

  it("mkdir：recursive 已有不报错，不 recursive 已有 EEXIST、父目录没有 ENOENT；文件挡路 ENOTDIR", () => {
    const fs = new MemFs();
    expect(fs.mkdirSync("/a/b/c", { recursive: true })).toBe("/a");
    expect(fs.mkdirSync("/a/b/c", { recursive: true })).toBeUndefined();
    expect(code(() => fs.mkdirSync("/a/b"))).toBe("EEXIST");
    expect(code(() => fs.mkdirSync("/x/y"))).toBe("ENOENT");
    fs.writeFileSync("/a/f", "1");
    expect(code(() => fs.mkdirSync("/a/f/g", { recursive: true }))).toBe("ENOTDIR");
  });

  it("rename 覆盖目标（写临时文件再换过去那一套）；rm force 没有不报错，目录要 recursive", () => {
    const fs = new MemFs();
    fs.mkdirSync("/d", { recursive: true });
    fs.writeFileSync("/d/x.json", "old");
    fs.writeFileSync("/d/x.json.1.tmp", "new");
    fs.renameSync("/d/x.json.1.tmp", "/d/x.json");
    expect(fs.readFileSync("/d/x.json", "utf8")).toBe("new");
    expect(fs.existsSync("/d/x.json.1.tmp")).toBe(false);
    expect(code(() => fs.renameSync("/d/none", "/d/y"))).toBe("ENOENT");
    fs.rmSync("/d/none", { force: true });
    expect(code(() => fs.rmSync("/d/none"))).toBe("ENOENT");
    expect(code(() => fs.rmSync("/d"))).toBe("ERR_FS_EISDIR");
    fs.rmSync("/d", { recursive: true, force: true });
    expect(fs.existsSync("/d")).toBe(false);
    expect(fs.existsSync("/d/x.json")).toBe(false);
  });

  it("readdir：只列这一层，排好序；withFileTypes 分得出目录（records.ts 删空的月份目录用）", () => {
    const fs = new MemFs();
    fs.mkdirSync("/r/2026-10", { recursive: true });
    fs.mkdirSync("/r/2026-11", { recursive: true });
    fs.writeFileSync("/r/index.json", "[]");
    fs.writeFileSync("/r/2026-11/a.json", "{}");
    expect(fs.readdirSync("/r")).toEqual(["2026-10", "2026-11", "index.json"]);
    const ents = fs.readdirSync("/r", { withFileTypes: true }) as { name: string; isDirectory(): boolean }[];
    expect(ents.map((d) => [d.name, d.isDirectory()])).toEqual([
      ["2026-10", true],
      ["2026-11", true],
      ["index.json", false],
    ]);
    expect(fs.readdirSync("/r/2026-10")).toEqual([]);
    expect(code(() => fs.readdirSync("/r/index.json"))).toBe("ENOTDIR");
    expect(code(() => fs.readdirSync("/nope"))).toBe("ENOENT");
  });

  it("load 整个换掉（目录按文件的路径补出来），snapshot 拿回所有文件；改动叫 onChange（rename 是删一个、写一个）", () => {
    const fs = new MemFs();
    fs.load([
      ["/board-games/records/2026-11/a.json", "{}"],
      ["/board-games/prefs.json", "{}"],
    ]);
    expect(fs.existsSync("/board-games/records/2026-11")).toBe(true);
    expect(fs.readdirSync("/board-games")).toEqual(["prefs.json", "records"]);
    const seen: [string, string | null][] = [];
    fs.onChange((c) => seen.push([c.path, c.data === null ? null : String(c.data)]));
    fs.writeFileSync("/board-games/x.tmp", "1");
    fs.renameSync("/board-games/x.tmp", "/board-games/x.json");
    fs.rmSync("/board-games/records", { recursive: true });
    expect(seen).toEqual([
      ["/board-games/x.tmp", "1"],
      ["/board-games/x.tmp", null],
      ["/board-games/x.json", "1"],
      ["/board-games/records/2026-11/a.json", null],
    ]);
    expect(fs.snapshot()).toEqual([
      ["/board-games/prefs.json", "{}"],
      ["/board-games/x.json", "1"],
    ]);
  });
});

describe("node:path、node:os、node:child_process 的替身（standalone/shims/）", () => {
  it("path：join、dirname、basename、extname 照 posix", () => {
    expect(path.join("/board-games", "records", "2026-11", "a.json")).toBe("/board-games/records/2026-11/a.json");
    expect(path.join("/board-games/", "../x")).toBe("/x");
    expect(path.join("a", "b")).toBe("a/b");
    expect(path.dirname("/board-games/records/index.json")).toBe("/board-games/records");
    expect(path.dirname("/x")).toBe("/");
    expect(path.dirname("x")).toBe(".");
    expect(path.basename("/board-games/stats.json")).toBe("stats.json");
    expect(path.basename("/board-games/stats.json", ".json")).toBe("stats");
    expect(path.extname("/a/b.c.json")).toBe(".json");
    expect(path.extname("/a/.hidden")).toBe("");
    expect(path.resolve("/a", "b", "../c")).toBe("/a/c");
  });

  it("os.cpus() 的个数是 navigator.hardwareConcurrency（没有当 4）；spawn 起不了程序（抛错，Pikafish 退回自带引擎）", () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 6 });
    expect(cpus()).toHaveLength(6);
    vi.stubGlobal("navigator", undefined);
    expect(cpus()).toHaveLength(4);
    vi.unstubAllGlobals();
    expect(() => spawn()).toThrow(/起不了程序/);
  });
});

describe("存回去（standalone/persist.ts）", () => {
  it("改动攒一下一次存（同一个文件只存最后那样），flush 马上存", async () => {
    vi.useFakeTimers();
    try {
      const fs = new MemFs();
      const store = memoryStore();
      const saver = new Saver(fs, store, { delay: 300 });
      fs.mkdirSync("/b", { recursive: true });
      fs.writeFileSync("/b/x.json.tmp", "1");
      fs.renameSync("/b/x.json.tmp", "/b/x.json");
      fs.writeFileSync("/b/y.json", "2");
      expect(store.saves).toBe(0);
      expect(saver.dirty).toBe(true);
      await vi.advanceTimersByTimeAsync(300);
      expect(store.saves).toBe(1);
      expect([...store.map]).toEqual([
        ["/b/x.json", "1"],
        ["/b/y.json", "2"],
      ]);
      fs.rmSync("/b/y.json");
      await saver.flush();
      expect(store.saves).toBe(2);
      expect([...store.map.keys()]).toEqual(["/b/x.json"]);
      expect(saver.dirty).toBe(false);
      saver.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("存不了：报一声、改动留着（unsaved 拿得到），过一会儿再试，存上了说好了", async () => {
    vi.useFakeTimers();
    try {
      const fs = new MemFs();
      fs.mkdirSync("/b", { recursive: true });
      const store = memoryStore();
      store.fail = "QuotaExceededError";
      const errors: string[] = [];
      let oks = 0;
      const saver = new Saver(fs, store, { onError: (e) => errors.push((e as Error).message), onOk: () => oks++ });
      fs.writeFileSync("/b/x.json", "1");
      await saver.flush();
      expect(errors).toEqual(["QuotaExceededError"]);
      expect(saver.ok).toBe(false);
      expect(saver.unsaved()).toEqual([{ path: "/b/x.json", data: "1" }]);
      // 这期间又改了：以新的为准
      fs.writeFileSync("/b/x.json", "2");
      store.fail = null;
      await vi.advanceTimersByTimeAsync(5000);
      expect(store.map.get("/b/x.json")).toBe("2");
      expect(oks).toBe(1);
      expect(saver.ok).toBe(true);
      expect(saver.unsaved()).toEqual([]);
      saver.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("下完过一局（stats.json 存上了）才请浏览器别清存档，只请一次；答应过的不再请，没有接口、出错都不抛", async () => {
    const stats = [{ path: "/board-games/stats.json", data: "{}" }];
    const manager = (already: boolean) => ({ persisted: vi.fn(async () => already), persist: vi.fn(async () => true) });
    const a = manager(false);
    const fs = new MemFs();
    fs.mkdirSync("/board-games", { recursive: true });
    const s = new Saver(fs, memoryStore(), { delay: 0, onSaved: keepStorage(a) });
    fs.writeFileSync("/board-games/prefs.json", "{}");
    await s.flush();
    expect(a.persisted).not.toHaveBeenCalled();
    fs.writeFileSync("/board-games/stats.json", "{}");
    await s.flush();
    fs.writeFileSync("/board-games/stats.json", '{"v":1}');
    await s.flush();
    await vi.waitFor(() => expect(a.persist).toHaveBeenCalledTimes(1));
    s.dispose();
    const b = manager(true);
    await keepStorage(b)(stats);
    expect(b.persist).not.toHaveBeenCalled();
    await expect(keepStorage({})(stats)).resolves.toBeUndefined();
    await expect(keepStorage({ persist: () => Promise.reject(new Error("不行")) })(stats)).resolves.toBeUndefined();
  });

  it("关页面那一刻的日记（localStorage）：记下没存上的，下次开页面补进内存文件系统、交给 Saver 存", async () => {
    const ls = new Map<string, string>();
    const storage = { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) };
    const journal = localJournal("j", storage);
    journal.write([
      { path: "/board-games/seals.json", data: '{"v":1}' },
      { path: "/board-games/old.json", data: null },
      { path: "/board-games/pic.bin", data: new Uint8Array([1]) },
    ]);
    // 字节的不记（棋枰的存档都是文字）
    expect(JSON.parse(ls.get("j")!)).toHaveLength(2);

    const fs = new MemFs();
    fs.load([["/board-games/old.json", "x"]]);
    const store = memoryStore([["/board-games/old.json", "x"]]);
    const saver = new Saver(fs, store);
    expect(replayJournal(fs, journal)).toBe(2);
    expect(fs.readFileSync("/board-games/seals.json", "utf8")).toBe('{"v":1}');
    expect(fs.existsSync("/board-games/old.json")).toBe(false);
    await saver.flush();
    expect([...store.map]).toEqual([["/board-games/seals.json", '{"v":1}']]);
    journal.clear();
    expect(ls.has("j")).toBe(false);
    // 没有要记的：把旧的一条也拿掉（不然下次拿旧的盖新的）
    journal.write([{ path: "/x", data: "1" }]);
    journal.write([]);
    expect(ls.has("j")).toBe(false);
    // 坏的、没有 localStorage 的都当没有
    ls.set("j", "{oops");
    expect(journal.read()).toEqual([]);
    expect(localJournal("j", undefined).read()).toEqual([]);
    saver.dispose();
  });
});
