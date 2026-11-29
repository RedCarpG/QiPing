// 五子棋接本机 Rapfi（docs/board-games/rapfi.md，gufeng-refs.md §9.2 第一步）：云端没有 Rapfi，用假的（test/fake-rapfi.mjs）。
// Gomocup 文字换算（纯函数）、一问一答、起失败 / 超时 / 出错退回自带引擎、关小窗结束进程、页面客户端、争一手的拼法。
// 超时用假的钟（自己推），不靠真实时间；有一条真的起一个子进程（node fake-rapfi.mjs），只等它回话。
import { spawn as nodeSpawn } from "node:child_process";
import { tmpDir } from "./tmp-dir.js";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { CirraHost, PluginGameStart } from "cirra-plugins-kit/api";
import { activate } from "../src/index.js";
import type { ChildLike, SpawnFn, Timers } from "../src/pikafish.js";
import { GM_SCALE, GM_SIZE, GM_WON, boardLines, collectPvs, fromXY, isMoveLine, movesOk, parseAbout, parseEval, rawOfPvs, ruleOf, scoreOf, toXY } from "../src/gomocup.js";
import { GomocupEngine, RAPFI_MS, RapfiManager, cleanRapfiConfig, findRapfi } from "../src/rapfi.js";
import { SIZE } from "../web/gomoku-rules.js";
import { SCALE, toPct } from "../web/gomoku-analysis.js";
import { WON } from "../web/gomoku-ai.js";
import { createRapfiClient, rapfiContest, rapfiLabel, rapfiRawOk } from "../web/gomoku-rapfi.js";
// @ts-expect-error 测试用的 JS 脚本，没有类型
import { FAKE_EVALS, FAKE_RAPFI, FAKE_WR, fakeRapfiChild } from "./fake-rapfi.mjs";

const FAKE = fileURLToPath(new URL("./fake-rapfi.mjs", import.meta.url));
const flush = async (n = 5) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

/** 假的钟：set 记下来，advance 推时间、到点的跑掉。 */
function clock(): Timers & { advance(ms: number): void } {
  let now = 0;
  let id = 0;
  const q = new Map<number, { at: number; fn: () => void }>();
  return {
    set(fn, ms) {
      q.set(++id, { at: now + ms, fn });
      return id;
    },
    clear(h) {
      q.delete(h as number);
    },
    advance(ms) {
      now += ms;
      for (const [k, t] of [...q].sort((a, b) => a[1].at - b[1].at))
        if (t.at <= now && q.has(k)) {
          q.delete(k);
          t.fn();
        }
    },
  };
}

function fakeSpawner(modes: string[] | string) {
  const children: (ChildLike & { log: string[]; killed: boolean; alive: boolean })[] = [];
  let n = 0;
  const spawn: SpawnFn = () => {
    const mode = Array.isArray(modes) ? (modes[Math.min(n, modes.length - 1)] ?? "ok") : modes;
    n++;
    const c = fakeRapfiChild(mode);
    children.push(c);
    return c;
  };
  return { spawn, children };
}

const PATH = "/opt/rapfi/pbrain-rapfi-linux-avx2";
function manager(modes: string[] | string, timers = clock()) {
  const f = fakeSpawner(modes);
  const states: string[] = [];
  const logs: string[] = [];
  const m = new RapfiManager({
    spawn: f.spawn,
    timers,
    platform: "linux",
    isFile: (p) => p === PATH,
    dirname: () => "/opt/rapfi",
    cpus: 8,
    log: (t) => logs.push(t),
    onState: (s) => states.push(s.kind),
  });
  return { m, ...f, timers, states, logs };
}
const CFG = { on: true, path: PATH };
const C = (x: number, y: number) => y * 15 + x;

describe("Gomocup 换算（纯函数）", () => {
  it("和页面同一套尺子：15 路、WON、SCALE", () => {
    expect(GM_SIZE).toBe(SIZE);
    expect(GM_WON).toBe(WON);
    expect(GM_SCALE).toBe(SCALE);
  });

  it("坐标：格子号 ↔「x,y」（x 是列、y 是行，从 0 起）；出界、认不出的回 -1", () => {
    expect(toXY(C(7, 7))).toBe("7,7");
    expect(toXY(C(3, 10))).toBe("3,10");
    expect(fromXY("3,10")).toBe(C(3, 10));
    expect(fromXY(" 14 , 0 ")).toBe(14);
    expect(fromXY("15,0")).toBe(-1);
    expect(fromXY("-1,-1")).toBe(-1);
    expect(fromXY("H8")).toBe(-1);
    expect(isMoveLine("7,8")).toBe(true);
    expect(isMoveLine("INFO PV 0")).toBe(false);
  });

  it("局面：按下的顺序摆，该下的一方是 1、对方 2；空盘只有 YXBOARD、DONE", () => {
    expect(boardLines([])).toEqual(["YXBOARD", "DONE"]);
    // 黑下了一手：该白下，黑子是对方
    expect(boardLines([C(7, 7)])).toEqual(["YXBOARD", "7,7,2", "DONE"]);
    // 黑白各一手：该黑下
    expect(boardLines([C(7, 7), C(8, 8)])).toEqual(["YXBOARD", "7,7,1", "8,8,2", "DONE"]);
    expect(ruleOf(false)).toBe(0);
    expect(ruleOf(true)).toBe(4);
    expect(movesOk([1, 2, 3])).toBe(true);
    expect(movesOk([1, 1])).toBe(false);
    expect(movesOk([225])).toBe(false);
    expect(movesOk([1.5])).toBe(false);
  });

  it("ABOUT、EVAL", () => {
    expect(parseAbout('name="Rapfi", version="2025.06", author="Rapfi developers", country="China"')).toEqual({ name: "Rapfi", version: "2025.06" });
    expect(parseAbout("OK")).toBeNull();
    expect(parseEval("123")).toEqual({ value: 123 });
    expect(parseEval("-45")).toEqual({ value: -45 });
    expect(parseEval("+M5")).toEqual({ mate: 5 });
    expect(parseEval("-M3")).toEqual({ mate: -3 });
    expect(parseEval("+M*")).toEqual({ mate: 99 });
    expect(parseEval("VAL_NONE")).toBeNull();
  });

  it("INFO 行：每条主变取最深的一块；MESSAGE 和不完整的块不算；BESTLINE 遇到 pass 截断", () => {
    const lines = [
      "MESSAGE Depth 3",
      "INFO PV 0",
      "INFO DEPTH 4",
      "INFO EVAL 999",
      "INFO WINRATE 0.99",
      "INFO BESTLINE 1,1",
      "INFO PV DONE",
      "INFO PV 0",
      "INFO DEPTH 12",
      "INFO EVAL 120",
      "INFO WINRATE 0.62",
      "INFO BESTLINE 7,7 8,8 -1,-1 9,9",
      "INFO PV DONE",
      "INFO PV 1",
      "INFO DEPTH 12",
      "INFO EVAL -M4",
      "INFO WINRATE 0",
      "INFO BESTLINE 6,6",
      "INFO PV DONE",
      // 没写完的一块（进程被停了）：不要
      "INFO PV 2",
      "INFO DEPTH 13",
      "INFO BESTLINE 5,5",
    ];
    const pvs = collectPvs(lines);
    expect(pvs).toHaveLength(2);
    expect(pvs[0]).toMatchObject({ idx: 0, depth: 12, eval: { value: 120 }, winrate: 0.62, line: [C(7, 7), C(8, 8)] });
    expect(pvs[1]).toMatchObject({ idx: 1, eval: { mate: -4 }, line: [C(6, 6)] });
  });

  it("分：有杀 ±WON；胜率 w → 局势分 100 × (2w − 1)（封在 ±98）；没有胜率时按估值大约换", () => {
    expect(scoreOf({ eval: { mate: 3 }, winrate: 1 })).toBe(WON);
    expect(scoreOf({ eval: { mate: -2 }, winrate: 0 })).toBe(-WON);
    expect(toPct(scoreOf({ eval: { value: 0 }, winrate: 0.62 })!)).toBe(24);
    expect(toPct(scoreOf({ eval: { value: 0 }, winrate: 0.5 })!)).toBe(0);
    expect(toPct(scoreOf({ eval: { value: 0 }, winrate: 1 })!)).toBe(98);
    expect(scoreOf({ eval: { value: 0 }, winrate: null })).toBe(0);
    expect(scoreOf({ eval: null, winrate: null })).toBeNull();
  });

  it("raw：和自带分析同一个格子；按分排；占着的格子扔掉；一条能用的都没有回 null", () => {
    const pvs = collectPvs([
      ...["INFO PV 0", "INFO DEPTH 10", "INFO EVAL 10", "INFO WINRATE 0.55", "INFO BESTLINE 7,7 8,8", "INFO PV DONE"],
      ...["INFO PV 1", "INFO DEPTH 10", "INFO EVAL 50", "INFO WINRATE 0.7", "INFO BESTLINE 6,6", "INFO PV DONE"],
      ...["INFO PV 2", "INFO DEPTH 11", "INFO EVAL 90", "INFO WINRATE 0.9", "INFO BESTLINE 0,0", "INFO PV DONE"],
    ]);
    const raw = rawOfPvs(pvs, (i) => i !== 0)!;
    expect(raw.ranked.map((r) => r.i)).toEqual([C(6, 6), C(7, 7)]);
    expect(raw.score).toBe(raw.ranked[0]!.score);
    expect(raw).toMatchObject({ depth: 10, note: "search", pv: [C(6, 6)] });
    expect(rawOfPvs(pvs, () => false)).toBeNull();
    const mate = rawOfPvs(collectPvs(["INFO PV 0", "INFO DEPTH 3", "INFO EVAL +M3", "INFO BESTLINE 7,7", "INFO PV DONE"]), () => true)!;
    expect(mate).toMatchObject({ score: WON, note: "win" });
  });
});

describe("进程（假的 Rapfi）", () => {
  const opts = (spawn: SpawnFn, timers: Timers) => ({ exe: PATH, threads: 2, hashMb: 16, spawn, timers });

  it("握手：START 15、ABOUT、几条 INFO；一问一答：规则、每步时间、YXBOARD、YXNBEST", async () => {
    const f = fakeSpawner("ok");
    const e = new GomocupEngine(opts(f.spawn, clock()));
    expect(await e.start()).toEqual(FAKE_RAPFI);
    const log = f.children[0]!.log;
    expect(log.slice(0, 2)).toEqual(["START 15", "ABOUT"]);
    expect(log).toContain("INFO SHOW_DETAIL 2");
    expect(log).toContain("INFO THREAD_NUM 2");
    expect(log).toContain(`INFO MAX_MEMORY ${16 * 1024 * 1024}`);
    const lines = await e.go({ moves: [C(7, 7)], renju: true, ms: 800, nbest: 3 });
    expect(log).toContain("INFO RULE 4");
    expect(log).toContain("INFO TIMEOUT_TURN 800");
    expect(log.slice(-4)).toEqual(["YXBOARD", "7,7,2", "DONE", "YXNBEST 3"]);
    const raw = rawOfPvs(collectPvs(lines), (i) => i !== C(7, 7))!;
    expect(raw.ranked).toHaveLength(3);
    expect(raw.depth).toBe(12);
    expect(raw.ranked.map((r) => toPct(r.score))).toEqual(FAKE_WR.slice(0, 3).map((w: number) => Math.round(100 * (2 * w - 1))));
  });

  it("config.toml 读不出（START 写 ERROR、不回 OK）、不像 Gomocup：到点失败，说为什么，进程杀掉", async () => {
    for (const [mode, why] of [
      ["noconfig", "config.toml"],
      ["garbage", "没回 OK"],
    ] as const) {
      const f = fakeSpawner(mode);
      const t = clock();
      const e = new GomocupEngine(opts(f.spawn, t));
      const p = e.start();
      await flush();
      t.advance(RAPFI_MS.start);
      await expect(p).rejects.toThrow(why);
      expect(f.children[0]!.alive).toBe(false);
    }
  });

  it("卡死：每步时间加 5 秒还没回就杀掉；取消（YXSTOP）回 stopped", async () => {
    const f = fakeSpawner("hang");
    const t = clock();
    const e = new GomocupEngine(opts(f.spawn, t));
    await e.start();
    const p = e.go({ moves: [], renju: false, ms: 500, nbest: 1 });
    const q = e.go({ moves: [], renju: false, ms: 500, nbest: 1 });
    e.stopAll();
    expect(f.children[0]!.log.at(-1)).toBe("YXSTOP");
    await expect(p).rejects.toMatchObject({ code: "stopped" });
    await expect(q).rejects.toMatchObject({ code: "stopped" });
    const r = e.go({ moves: [], renju: false, ms: 500, nbest: 1 });
    t.advance(500 + RAPFI_MS.grace);
    await expect(r).rejects.toMatchObject({ code: "exit" });
    expect(f.children[0]!.killed).toBe(true);
  });

  it("算的时候写 ERROR、进程退出：这一步失败", async () => {
    for (const mode of ["error", "crash"]) {
      const f = fakeSpawner(mode);
      const e = new GomocupEngine(opts(f.spawn, clock()));
      await e.start();
      await expect(e.go({ moves: [], renju: false, ms: 100, nbest: 1 })).rejects.toBeTruthy();
      expect(e.dead).toBe(true);
    }
  });

  it("END：发 END，2 秒不退就杀掉", async () => {
    const f = fakeSpawner("ok");
    const e = new GomocupEngine(opts(f.spawn, clock()));
    await e.start();
    e.quit();
    expect(f.children[0]!.log.at(-1)).toBe("END");
    expect(f.children[0]!.alive).toBe(false);
  });

  it("真起一个子进程（node fake-rapfi.mjs）：握手、算一个局面、END 以后进程退出", async () => {
    const spawn: SpawnFn = (_exe, _args, o) => nodeSpawn(process.execPath, [FAKE, "ok"], o);
    const e = new GomocupEngine({ exe: FAKE, threads: 1, hashMb: 16, spawn });
    expect((await e.start()).name).toBe("Rapfi");
    const lines = await e.go({ moves: [], renju: false, ms: 100, nbest: 3 });
    expect(rawOfPvs(collectPvs(lines), () => true)!.ranked).toHaveLength(3);
    const exited = new Promise<number | null>((r) => (e as unknown as { child: ChildLike }).child.on("exit", r));
    e.quit();
    expect(await exited).toBe(0);
  });
});

describe("管理（设置、退回自带、关掉）", () => {
  it("没填路径：none；关着：off；填了不检查：idle；检查：ok（名字、版本）", async () => {
    const h = manager("ok");
    expect((await h.m.configure({ ...CFG, path: "" })).kind).toBe("none");
    expect((await h.m.configure({ ...CFG, on: false })).kind).toBe("off");
    expect((await h.m.configure(CFG, false)).kind).toBe("idle");
    expect(h.children).toHaveLength(0);
    expect(await h.m.configure(CFG, true)).toEqual({ kind: "ok", ...FAKE_RAPFI });
  });

  it("分析：回 raw；连珠照发 INFO RULE 4；线程 min(核数 − 2, 4)；着法不对不问", async () => {
    const h = manager("ok");
    await h.m.configure(CFG);
    const r = await h.m.analyze({ moves: [C(7, 7), C(8, 8)], renju: true, ms: 700 });
    expect(r?.engine).toBe("Rapfi");
    expect(r?.raw.ranked).toHaveLength(FAKE_EVALS.length);
    expect(rapfiRawOk(r?.raw)).toBe(true);
    const log = h.children[0]!.log;
    expect(log).toContain("INFO RULE 4");
    expect(log).toContain("INFO THREAD_NUM 4");
    expect(log).toContain("INFO TIMEOUT_TURN 700");
    expect(await h.m.analyze({ moves: [3, 3], renju: false })).toBeNull();
  });

  it("引擎推荐的是占着的格子：这一步回 null（用自带的），不算出错", async () => {
    const h = manager("taken");
    await h.m.configure(CFG);
    expect(await h.m.analyze({ moves: [C(7, 7)], renju: false })).toBeNull();
    expect(h.m.state.kind).toBe("ok");
  });

  it("坏一次就重起；连着两次退回自带（fallback），等你点「检查」再起", async () => {
    const h = manager(["ok", "crash", "crash", "ok"]);
    await h.m.configure(CFG);
    h.children[0]!.kill();
    expect(await h.m.analyze({ moves: [], renju: false })).toBeNull();
    expect(h.m.state).toMatchObject({ kind: "error", fallback: true });
    expect(h.logs.join("\n")).toContain("Rapfi 出错了");
    expect((await h.m.check()).kind).toBe("ok");
    expect((await h.m.analyze({ moves: [], renju: false }))?.raw.ranked.length).toBeGreaterThan(0);
  });

  it("超时：卡死的杀掉，重起的也卡 → 退回自带", async () => {
    const h = manager("hang");
    await h.m.configure(CFG);
    const p = h.m.analyze({ moves: [], renju: false, ms: 500 });
    for (let i = 0; i < 4; i++) {
      await flush();
      h.timers.advance(500 + RAPFI_MS.grace);
    }
    expect(await p).toBeNull();
    expect(h.children.every((c) => c.killed)).toBe(true);
    expect(h.m.state).toMatchObject({ kind: "error", fallback: true });
  });

  it("关掉：END，进程退出；5 分钟没用也关；再用时再起", async () => {
    const h = manager("ok");
    await h.m.configure(CFG);
    h.m.shutdown();
    expect(h.children[0]!.log.at(-1)).toBe("END");
    expect(h.children[0]!.alive).toBe(false);
    await h.m.analyze({ moves: [], renju: false });
    expect(h.children).toHaveLength(2);
    h.timers.advance(RAPFI_MS.idle);
    expect(h.children[1]!.alive).toBe(false);
  });

  it("设置文件：不对的项用默认；找一下：列目录认 pbrain-rapfi / rapfi，avx2 的排前面", () => {
    expect(cleanRapfiConfig({ on: "yes", path: 3 })).toEqual({ on: true, path: "" });
    expect(cleanRapfiConfig({ on: false, path: " /a/b " })).toEqual({ on: false, path: "/a/b" });
    const dirs: Record<string, string[]> = {
      "C:\\Users\\u\\Downloads\\Rapfi-engine": ["config.toml", "pbrain-rapfi-windows-avx512.exe", "pbrain-rapfi-windows-avx2.exe", "readme.txt", "rapfi.bat"],
    };
    const found = findRapfi({
      platform: "win32",
      env: { Path: "C:\\Windows", USERPROFILE: "C:\\Users\\u" },
      list: (d) => {
        const l = dirs[d];
        if (!l) throw new Error("ENOENT");
        return l;
      },
      isFile: () => true,
      join: (...p) => p.join("\\").replace(/\\\\+/g, "\\"),
    });
    expect(found).toEqual(["C:\\Users\\u\\Downloads\\Rapfi-engine\\pbrain-rapfi-windows-avx2.exe", "C:\\Users\\u\\Downloads\\Rapfi-engine\\pbrain-rapfi-windows-avx512.exe"]);
  });
});

describe("页面这边（web/gomoku-rapfi.js）", () => {
  function client() {
    const sent: any[] = [];
    const t = clock();
    const c = createRapfiClient((m: unknown) => sent.push(m), { setTimer: (fn: () => void, ms: number) => t.set(fn, ms), clearTimer: (h: unknown) => t.clear(h) });
    return { c, sent, t };
  }
  const RAW = { score: 100, ranked: [{ i: 112, score: 100 }], depth: 12, note: "search", pv: [112] };

  it("没装：直接用自带的，不问插件", () => {
    const { c, sent } = client();
    let got: unknown = null;
    c.analyze({ moves: [], renju: false }, (raw: unknown, by: string) => (got = [raw, by]), (done: (r: unknown) => void) => (done(RAW), () => {}));
    expect(sent).toEqual([]);
    expect(got).toEqual([RAW, "builtin"]);
    expect(rapfiLabel(c.state)).toBe("自带引擎");
  });

  it("装了：问插件（gm-rapfi，带着法和连珠），回来的 raw 标 by: rapfi；回 null、不像样的、迟迟不回就自己算", () => {
    const { c, sent, t } = client();
    c.onMessage({ type: "gm-engine", state: { kind: "ok", name: "Rapfi", version: "2025.06" } });
    expect(rapfiLabel(c.state)).toBe("Rapfi 2025.06");
    // 象棋那一路的消息不认
    expect(c.onMessage({ type: "xq-engine", state: { kind: "none" } })).toBe(false);
    const got: unknown[] = [];
    const ask = () => c.analyze({ moves: [112], renju: true }, (raw: any, by: string) => got.push([by, raw.by]), (done: (r: unknown) => void) => (done({ ...RAW }), () => {}), { ms: 3000 });
    ask();
    expect(sent[0]).toMatchObject({ type: "gm-rapfi", moves: [112], renju: true, ms: 3000 });
    c.onMessage({ type: "gm-rapfi", id: sent[0].id, raw: { ...RAW } });
    ask();
    c.onMessage({ type: "gm-rapfi", id: sent[1].id, raw: null });
    ask();
    c.onMessage({ type: "gm-rapfi", id: sent[2].id, raw: { ranked: [{ i: 999, score: 1 }], score: 1 } });
    ask();
    t.advance(3000 + 15_000);
    expect(got).toEqual([["rapfi", "rapfi"], ["builtin", undefined], ["builtin", undefined], ["builtin", undefined]]);
  });

  it("取消告诉插件停（gm-rapfi-stop）；全屏叫插件关进程（gm-rapfi-off）；设置走 gm-engine-set", () => {
    const { c, sent } = client();
    c.onMessage({ type: "gm-engine", state: { kind: "ok", name: "Rapfi", version: "" } });
    const cancel = c.analyze({ moves: [], renju: false }, () => {}, () => () => {});
    cancel();
    expect(sent.at(-1)).toEqual({ type: "gm-rapfi-stop" });
    c.pause();
    expect(sent.at(-1)).toEqual({ type: "gm-rapfi-off" });
    c.set({ path: "C:\\Rapfi\\pbrain-rapfi.exe" });
    expect(sent.at(-1)).toEqual({ type: "gm-engine-set", config: { path: "C:\\Rapfi\\pbrain-rapfi.exe" } });
  });

  it("争一手的拼法：你那一手在候选里用同一次搜索的差；不在就下之前 − 下了以后；罚你的线取下了以后的主变、连五就停", () => {
    const moves = [C(7, 7), C(8, 8), C(7, 8)];
    const pct = (p: number) => Math.round(GM_SCALE * Math.atanh(p / 100));
    const before = { score: pct(40), ranked: [{ i: C(6, 6), score: pct(40) }, { i: C(7, 8), score: pct(10) }], depth: 12, note: "search", pv: [C(6, 6)] };
    const after = { score: pct(-5), ranked: [{ i: C(9, 9), score: pct(-5) }], depth: 12, note: "search", pv: [C(9, 9), C(7, 9), C(10, 10)] };
    const r = rapfiContest({ moves, turn: 3, before, after });
    expect(r).toEqual({ loss: 30, before: 40, line: [C(9, 9), C(7, 9), C(10, 10)] });
    // 不在候选里：下之前 40 − 下了以后（她看 −(−5) = 5 → 你看 5）= 35
    const r2 = rapfiContest({ moves, turn: 3, before: { ...before, ranked: [before.ranked[0]!] }, after });
    expect(r2.loss).toBe(35);
    // 你那一手连五了：after 给 null，损失 0
    expect(rapfiContest({ moves, turn: 3, before, after: null }).loss).toBe(0);
    // 下之前就没分析：算不出
    expect(rapfiContest({ moves, turn: 3, before: null, after }).loss).toBeNull();
  });
});

describe("插件里接上（假宿主 + 假 Rapfi）", () => {
  function host(spawn: SpawnFn | null, engineJson?: object) {
    const dir = tmpDir("board-games-rapfi-");
    if (engineJson) writeFileSync(join(dir, "gomoku-engine.json"), JSON.stringify(engineJson));
    const posts: any[] = [];
    let onMsg: (d: unknown) => void = () => {};
    let onClosed: () => void = () => {};
    let onStop: () => void = () => {};
    const host = {
      api: "1.32",
      data: { dir, path: (n: string) => join(dir, n) },
      log: { info() {}, warn() {}, error() {} },
      windows: {
        post: (_id: string, d: unknown) => (posts.push(d), true),
        onMessage: (_id: string, fn: (d: unknown) => void) => ((onMsg = fn), () => {}),
        onClosed: (_id: string, fn: () => void) => ((onClosed = fn), () => {}),
      },
      games: {
        onStart: (_fn: (how: PluginGameStart) => void) => () => {},
        onStop: (fn: () => void) => ((onStop = fn), () => {}),
        record: () => false,
        round: () => {},
        raise: () => {},
      },
      pet: { react: () => undefined },
      notifications: { addSource: () => {} },
      diary: { count: () => {} },
      problems: { report: () => {}, clear: () => {} },
      memory: { add() {} },
    } as unknown as CirraHost;
    activate(host, { rng: () => 0, spawn, timers: clock() });
    return { dir, posts, page: (m: unknown) => onMsg(m), close: () => onClosed(), stop: () => onStop() };
  }
  // 路径要是真有的文件，Windows 上还要 .exe：放一个空的占位（假 spawn 不看它）
  const EXE = join(tmpDir("board-games-rapfi-exe-"), "pbrain-rapfi.exe");
  writeFileSync(EXE, "");

  it("填了路径：存进 gomoku-engine.json、检查、报状态；页面问的局面回 raw；关小窗结束进程", async () => {
    const f = fakeSpawner("ok");
    const h = host(f.spawn);
    h.page({ type: "ready" });
    expect(h.posts.some((p) => p.type === "gm-engine")).toBe(false); // 没填过不报
    h.page({ type: "gm-engine-set", config: { path: EXE } });
    await flush();
    expect(JSON.parse(readFileSync(join(h.dir, "gomoku-engine.json"), "utf8"))).toMatchObject({ path: EXE, on: true });
    expect(h.posts.filter((p) => p.type === "gm-engine").at(-1).state).toMatchObject({ kind: "ok", name: "Rapfi" });
    h.page({ type: "gm-rapfi", id: "r1", moves: [C(7, 7)], renju: false, ms: 3000 });
    await flush();
    const r = h.posts.find((p) => p.type === "gm-rapfi" && p.id === "r1");
    expect(r.raw.ranked.length).toBeGreaterThan(0);
    expect(f.children[0]!.log).toContain("INFO TIMEOUT_TURN 3000");
    // 不像样的请求不收
    h.page({ type: "gm-rapfi", id: "r2", moves: [999], renju: false });
    await flush();
    expect(h.posts.some((p) => p.type === "gm-rapfi" && p.id === "r2")).toBe(false);
    h.close();
    expect(f.children[0]!.log.at(-1)).toBe("END");
    expect(f.children[0]!.alive).toBe(false);
  });

  it("开五子棋局时检查一遍；全屏（gm-rapfi-off）、小游戏被叫停也结束进程", async () => {
    const f = fakeSpawner("ok");
    const h = host(f.spawn, { on: true, path: EXE });
    h.page({ type: "ready" });
    expect(h.posts.find((p) => p.type === "gm-engine").state.kind).toBe("idle");
    h.page({ type: "game-start", game: "gomoku", level: "normal", mode: "play", herColor: "white", by: "page" });
    await flush();
    expect(f.children).toHaveLength(1);
    h.page({ type: "gm-rapfi-off" });
    expect(f.children[0]!.alive).toBe(false);
    h.page({ type: "gm-rapfi", id: "r3", moves: [], renju: false });
    await flush();
    expect(f.children).toHaveLength(2);
    h.stop();
    expect(f.children[1]!.alive).toBe(false);
  });

  it("起不来：状态 error，页面问的回 raw: null；网页版（spawn: null）报 programs: false", async () => {
    const h = host(() => {
      throw new Error("ENOENT");
    }, { on: true, path: EXE });
    h.page({ type: "ready" });
    h.page({ type: "gm-engine-check" });
    await flush();
    expect(h.posts.filter((p) => p.type === "gm-engine").at(-1).state).toMatchObject({ kind: "error" });
    h.page({ type: "gm-rapfi", id: "r4", moves: [], renju: false });
    await flush();
    expect(h.posts.find((p) => p.type === "gm-rapfi" && p.id === "r4")).toMatchObject({ raw: null });
    const web = host(null);
    web.page({ type: "ready" });
    expect(web.posts.find((p) => p.type === "gm-engine")).toMatchObject({ programs: false, state: { kind: "none" } });
  });
});
