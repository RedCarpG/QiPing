// 象棋 X4（docs/xiangqi.md §2.5）：本机 Pikafish。云端没有 Pikafish，用假的 UCI 引擎（test/fake-uci.mjs）：
// UCI 换算、一问一答、起失败 / 超时 / 出错退回自带引擎、关小窗结束进程、「最强」只在装了时出现、不算水平分。
// 超时用假的钟（自己推），不靠真实时间；整套流程有一条真的起一个子进程（node fake-uci.mjs），只等它回话、不卡时间。
import { spawn as nodeSpawn } from "node:child_process";
import { tmpDir } from "./tmp-dir.js";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { CirraHost, PluginGameStart } from "cirra-plugins-kit/api";
import { activate } from "../src/index.js";
import { parse } from "../src/protocol.js";
import { emptyStats, summary, tally } from "../src/stats.js";
import { PIKA_MS, PikaManager, UciEngine, cleanPikaConfig, findPikafish, pathProblem, type ChildLike, type SpawnFn, type Timers } from "../src/pikafish.js";
import { fromUci, mateScore, parseId, parseInfo, positionCmd, rawOf, replay, toUci } from "../src/uci.js";
import { MATE } from "../web/xiangqi-engine.js";
import { Game, START_FEN, parseIccs } from "../web/xiangqi-rules.js";
import { Analysis, type Raw, type XqPly } from "../web/xiangqi-analysis.js";
import { startXq, xqMove, xqRulerPlies, xqUndo, xqYourMoves } from "../src/xiangqi.js";
import { createEngineClient, engineLabel } from "../web/xiangqi-pika.js";
// @ts-expect-error 测试用的 JS 脚本，没有类型
import { FAKE_NAME, FAKE_SCORES, fakeChild } from "./fake-uci.mjs";

const FAKE = fileURLToPath(new URL("./fake-uci.mjs", import.meta.url));
const flush = async (n = 5) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

/** 假的钟：set 记下来，advance 推时间、到点的跑掉。 */
function clock(): Timers & { advance(ms: number): void; pending(): number } {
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
    pending: () => q.size,
  };
}

/** 每次 spawn 一个假 child（记下来）。 */
function fakeSpawner(modes: string[] | string) {
  const children: (ChildLike & { log: string[]; killed: boolean; alive: boolean })[] = [];
  let n = 0;
  const spawn: SpawnFn = () => {
    const mode = Array.isArray(modes) ? (modes[Math.min(n, modes.length - 1)] ?? "ok") : modes;
    n++;
    const c = fakeChild(mode);
    children.push(c);
    return c;
  };
  return { spawn, children };
}

function manager(modes: string[] | string, timers = clock()) {
  const f = fakeSpawner(modes);
  const states: string[] = [];
  const logs: string[] = [];
  const m = new PikaManager({
    spawn: f.spawn,
    timers,
    platform: "linux",
    isFile: (p) => p === "/opt/pikafish/pikafish" || p === "/opt/pikafish/pikafish.nnue",
    dirname: () => "/opt/pikafish",
    cpus: 8,
    log: (t) => logs.push(t),
    onState: (s) => states.push(s.kind),
  });
  return { m, ...f, timers, states, logs };
}
const CFG = { on: true, path: "/opt/pikafish/pikafish", evalFile: "", ms: 1000 };

describe("UCI 换算", () => {
  it("着法 ↔ UCI（ICCS，h2e2）；认不出的回 -1", () => {
    const m = parseIccs("h2e2");
    expect(toUci(m)).toBe("h2e2");
    expect(fromUci("h2e2")).toBe(m);
    expect(fromUci("b9c7")).toBe(parseIccs("b9c7"));
    for (const bad of ["", "h2", "j2e2", "h2e2q", "H2E2", "(none)"]) expect(fromUci(bad)).toBe(-1);
    // 起始局面的 44 步都换得回来
    const g = new Game();
    for (const mv of g.legalMoves()) expect(fromUci(toUci(mv))).toBe(mv);
  });

  it("position 命令：起始 FEN + 着法；让子局的 FEN 原样", () => {
    expect(positionCmd(START_FEN, [])).toBe(`position fen ${START_FEN}`);
    expect(positionCmd(START_FEN, [parseIccs("h2e2"), parseIccs("h9g7")])).toBe(`position fen ${START_FEN} moves h2e2 h9g7`);
    expect(replay(START_FEN, [parseIccs("h2e2"), parseIccs("h7h0")])).toBeNull(); // 炮隔两个子，走不通
    expect(replay("not a fen", [])).toBeNull();
  });

  it("info 行：depth、multipv、cp / mate、wdl、pv；bound 和 info string 不算", () => {
    const i = parseInfo("info depth 18 seldepth 25 multipv 2 score cp 25 wdl 398 461 141 nodes 1234 nps 5 hashfull 3 time 800 pv i9h9 b0c2");
    expect(i).toEqual({ depth: 18, multipv: 2, cp: 25, wdl: [398, 461, 141], nodes: 1234, pv: ["i9h9", "b0c2"] });
    expect(parseInfo("info depth 5 score cp 10 lowerbound pv h2e2")?.bound).toBe(true);
    expect(parseInfo("info depth 9 score mate -3 pv h2e2")?.mate).toBe(-3);
    expect(parseInfo("info string NNUE evaluation enabled")).toBeNull();
    expect(parseInfo("bestmove h2e2")).toBeNull();
  });

  it("mate N（N 步杀）→ 自带引擎的分；几步杀和自带引擎的 raw.mate 一样数（步，不是层）", () => {
    expect(mateScore(1)).toBe(MATE - 1);
    expect(mateScore(3)).toBe(MATE - 5);
    expect(mateScore(-2)).toBe(-(MATE - 4));
    expect(Math.ceil((MATE - mateScore(3)) / 2)).toBe(3);
  });

  it("raw：每条取最深、不是 bound 的；按分排；规则禁的（§1.3）去掉、取下一个；全被禁了回 null", () => {
    const lines = [
      "info depth 10 multipv 1 score cp 80 pv h2e2 h9g7",
      "info depth 12 multipv 1 score cp 30 wdl 400 450 150 pv h2e2 h9g7 h0g2",
      "info depth 12 multipv 2 score cp 45 lowerbound pv b0c2",
      "info depth 11 multipv 2 score cp 20 pv b0c2",
      "info depth 12 multipv 3 score cp -10 pv c3c4",
    ].map((l) => parseInfo(l)!);
    const raw = rawOf(lines)!;
    expect(raw.best).toEqual([
      { move: parseIccs("h2e2"), score: 30 },
      { move: parseIccs("b0c2"), score: 20 },
      { move: parseIccs("c3c4"), score: -10 },
    ]);
    expect(raw).toMatchObject({ score: 30, mate: 0, depth: 11, wdl: [400, 450, 150] });
    expect(raw.pv).toEqual(["h2e2", "h9g7", "h0g2"].map(parseIccs));
    // h2e2 按我们的规则不许走（比如长将第三次）：推荐取下一个
    const legal = new Set([parseIccs("b0c2"), parseIccs("c3c4")]);
    expect(rawOf(lines, legal)!.best[0].move).toBe(parseIccs("b0c2"));
    expect(rawOf(lines, new Set())).toBeNull();
    // 有杀：分是 MATE − 层数，mate 照写
    const m = rawOf([parseInfo("info depth 20 multipv 1 score mate 2 pv h2e2")!])!;
    expect(m).toMatchObject({ score: MATE - 3, mate: 2 });
  });

  it("id name → 名字和版本", () => {
    expect(parseId("id name Pikafish 2026-09-06")).toEqual({ name: "Pikafish 2026-09-06", version: "2026-09-06" });
    expect(parseId("id name Pikafish dev-20261001-abc")?.version).toBe("dev-20261001-abc");
    expect(parseId("id author x")).toBeNull();
  });
});

describe("进程（假的 UCI 引擎）", () => {
  const opts = (spawn: SpawnFn, timers: Timers) => ({ exe: "/x/pikafish", threads: 2, hash: 16, multipv: 3, spawn, timers });

  it("握手、一问一答：setoption 照发、取最深的那层、三条推荐", async () => {
    const f = fakeSpawner("ok");
    const e = new UciEngine(opts(f.spawn, clock()));
    expect(await e.start()).toEqual({ name: FAKE_NAME, version: "2026-09-06" });
    const log = f.children[0].log;
    expect(log.slice(0, 1)).toEqual(["uci"]);
    expect(log).toContain("setoption name MultiPV value 3");
    expect(log).toContain("setoption name UCI_ShowWDL value true");
    expect(log.at(-1)).toBe("isready");
    const res = await e.go({ startFen: START_FEN, moves: [parseIccs("h2e2")], ms: 800 });
    expect(log).toContain(`position fen ${START_FEN} moves h2e2`);
    expect(log).toContain("go movetime 800");
    const raw = rawOf(res.infos)!;
    expect(raw.best.map((b) => b.score)).toEqual(FAKE_SCORES);
    expect(raw.depth).toBe(12);
  });

  it("不像 UCI（没回 uciok）、网络读不出（没回 readyok）：到点算失败，进程杀掉", async () => {
    for (const [mode, ms, why] of [
      ["garbage", PIKA_MS.uciok, "uciok"],
      ["noready", PIKA_MS.readyok, "readyok"],
    ] as const) {
      const t = clock();
      const f = fakeSpawner(mode);
      const e = new UciEngine(opts(f.spawn, t));
      const p = e.start();
      await flush();
      t.advance(ms);
      await expect(p).rejects.toThrow(why);
      expect(f.children[0].killed).toBe(true);
    }
  });

  it("卡死：movetime 加 5 秒还没回 bestmove 就杀掉；后面排着的也失败", async () => {
    const t = clock();
    const f = fakeSpawner("hang");
    const e = new UciEngine(opts(f.spawn, t));
    await e.start();
    const a = e.go({ startFen: START_FEN, moves: [], ms: 1000 });
    const b = e.go({ startFen: START_FEN, moves: [], ms: 1000 });
    t.advance(1000 + PIKA_MS.grace - 1);
    expect(f.children[0].killed).toBe(false);
    t.advance(1);
    await expect(a).rejects.toMatchObject({ code: "exit" });
    await expect(b).rejects.toBeTruthy();
    expect(f.children[0].killed).toBe(true);
    expect(e.dead).toBe(true);
  });

  it("CRITICAL ERROR、进程退出：这一步失败", async () => {
    for (const mode of ["critical", "crash"]) {
      const f = fakeSpawner(mode);
      const e = new UciEngine(opts(f.spawn, clock()));
      await e.start();
      await expect(e.go({ startFen: START_FEN, moves: [], ms: 500 })).rejects.toMatchObject({ code: mode === "critical" ? "critical" : "exit" });
    }
  });

  it("起不来（spawn 抛错）：失败", async () => {
    const e = new UciEngine(
      opts(() => {
        throw new Error("ENOENT");
      }, clock()),
    );
    await expect(e.start()).rejects.toMatchObject({ code: "spawn" });
  });

  it("quit：发 quit，2 秒不退就杀掉", async () => {
    const t = clock();
    const f = fakeSpawner("ok");
    const e = new UciEngine(opts(f.spawn, t));
    await e.start();
    e.quit();
    // 假引擎收到 quit 自己退了，不用杀
    expect(f.children[0].log.at(-1)).toBe("quit");
    expect(f.children[0].alive).toBe(false);
    expect(f.children[0].killed).toBe(false);
  });

  it("真起一个子进程（node fake-uci.mjs）：握手、算一个局面、quit 以后进程退出", async () => {
    const spawn: SpawnFn = (_exe, _args, o) => nodeSpawn(process.execPath, [FAKE, "ok"], o);
    const e = new UciEngine({ exe: FAKE, threads: 1, hash: 16, multipv: 3, spawn });
    expect((await e.start()).name).toBe(FAKE_NAME);
    const res = await e.go({ startFen: START_FEN, moves: [], ms: 100 });
    expect(rawOf(res.infos)!.best).toHaveLength(3);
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
    expect(h.children).toHaveLength(0); // 不检查就不起
    const s = await h.m.configure(CFG, true);
    expect(s).toEqual({ kind: "ok", name: FAKE_NAME, version: "2026-09-06" });
    expect(h.states).toContain("checking");
  });

  it("路径不对：说清楚为什么（不起进程）", async () => {
    const h = manager("ok");
    expect(await h.m.configure({ ...CFG, path: "pikafish" })).toMatchObject({ kind: "error", note: expect.stringContaining("完整的路径") });
    expect(await h.m.configure({ ...CFG, path: "/nope/pikafish" })).toMatchObject({ kind: "error", note: "这个位置没有文件" });
    expect(await h.m.configure({ ...CFG, evalFile: "/nope.nnue" })).toMatchObject({ kind: "error", note: "网络文件那个位置没有文件" });
    expect(h.children).toHaveLength(0);
    expect(pathProblem("C:\\Pikafish\\run.bat", { platform: "win32", isFile: () => true })).toBe("Windows 上要选 .exe 文件");
    expect(pathProblem("C:\\Pikafish\\pikafish.exe", { platform: "win32", isFile: () => true })).toBeNull();
  });

  it("分析：回 raw（和自带分析同一个格子）；网络文件照填的发 EvalFile；线程 min(核数 − 2, 4)", async () => {
    const h = manager("ok");
    await h.m.configure({ ...CFG, evalFile: "/opt/pikafish/pikafish.nnue" });
    const r = await h.m.analyze({ startFen: START_FEN, moves: [parseIccs("h2e2")] });
    expect(r?.engine).toBe(FAKE_NAME);
    expect(r?.raw.best).toHaveLength(3);
    expect(r?.raw.best[0].score).toBe(35);
    const log = h.children[0].log;
    expect(log).toContain("setoption name EvalFile value /opt/pikafish/pikafish.nnue");
    expect(log).toContain("setoption name Threads value 4");
    expect(log).toContain("go movetime 1000");
    // 着法走不通（页面报错了）：不问引擎
    expect(await h.m.analyze({ startFen: START_FEN, moves: [parseIccs("h7h0")] })).toBeNull();
  });

  it("起失败（检查时）：error，分析回 null（页面用自带的）", async () => {
    const h = manager("garbage");
    const p = h.m.configure(CFG);
    await flush();
    h.timers.advance(PIKA_MS.uciok);
    expect(await p).toMatchObject({ kind: "error", note: expect.stringContaining("uciok") });
    expect(await h.m.analyze({ startFen: START_FEN, moves: [] })).toBeNull();
  });

  it("出错：坏了重起一次；连着两次就退回自带（fallback），等你点「检查」再起", async () => {
    const h = manager(["ok", "crash", "crash", "ok"]);
    await h.m.configure(CFG);
    // 第一个进程检查时好的，算的时候……换成会崩的：直接让它崩
    h.children[0].kill();
    const r = await h.m.analyze({ startFen: START_FEN, moves: [] });
    expect(r).toBeNull();
    expect(h.m.state).toMatchObject({ kind: "error", fallback: true });
    expect(h.logs.join("\n")).toContain("Pikafish 出错了");
    expect(await h.m.analyze({ startFen: START_FEN, moves: [] })).toBeNull(); // 不再起
    const before = h.children.length;
    expect((await h.m.check()).kind).toBe("ok");
    expect(h.children.length).toBe(before + 1);
    expect((await h.m.analyze({ startFen: START_FEN, moves: [] }))?.raw.best).toHaveLength(3);
  });

  it("坏一次（崩了）就重起，这一步照样回分析", async () => {
    const h = manager(["ok", "ok"]);
    await h.m.configure(CFG);
    h.children[0].kill();
    const r = await h.m.analyze({ startFen: START_FEN, moves: [] });
    expect(r?.raw.best).toHaveLength(3);
    expect(h.children).toHaveLength(2);
    expect(h.m.state.kind).toBe("ok");
  });

  it("超时：卡死的进程杀掉，重起的也卡 → 退回自带", async () => {
    const h = manager(["hang"]);
    await h.m.configure(CFG);
    const p = h.m.analyze({ startFen: START_FEN, moves: [], ms: 500 });
    for (let i = 0; i < 4; i++) {
      await flush();
      h.timers.advance(500 + PIKA_MS.grace);
    }
    expect(await p).toBeNull();
    expect(h.children.every((c) => c.killed)).toBe(true);
    expect(h.m.state).toMatchObject({ kind: "error", fallback: true });
  });

  it("推荐的全被规则禁了：这一步回 null（用自带的），不算出错", async () => {
    const h = manager("banned");
    await h.m.configure(CFG);
    expect(await h.m.analyze({ startFen: START_FEN, moves: [] })).toBeNull();
    expect(h.m.state.kind).toBe("ok");
  });

  it("关掉（关小窗、全屏）：quit，进程退出；5 分钟没用也关；再用时再起", async () => {
    const h = manager("ok");
    await h.m.configure(CFG);
    expect(h.children[0].alive).toBe(true);
    h.m.shutdown();
    expect(h.children[0].log.at(-1)).toBe("quit");
    expect(h.children[0].alive).toBe(false);
    expect(h.m.state.kind).toBe("ok"); // 还能用，用到时再起
    await h.m.analyze({ startFen: START_FEN, moves: [] });
    expect(h.children).toHaveLength(2);
    h.timers.advance(PIKA_MS.idle);
    expect(h.children[1].alive).toBe(false);
  });

  it("设置文件：不对的项用默认", () => {
    expect(cleanPikaConfig({ on: "yes", path: 3, ms: 777 })).toEqual({ on: true, path: "", evalFile: "", ms: 1000 });
    expect(cleanPikaConfig({ on: false, path: " /a/b ", ms: 2000 })).toMatchObject({ on: false, path: "/a/b", ms: 2000 });
  });

  it("常见位置找一下：PATH 里的、下载文件夹里的", () => {
    const files = new Set(["/usr/bin/pikafish", "/home/u/Downloads/Pikafish/Linux/pikafish-avx2"]);
    const found = findPikafish({ platform: "linux", env: { PATH: "/usr/bin:/bin", HOME: "/home/u" }, isFile: (p) => files.has(p), join: (...p) => p.join("/") });
    expect(found).toEqual(["/usr/bin/pikafish", "/home/u/Downloads/Pikafish/Linux/pikafish-avx2"]);
    const win = findPikafish({ platform: "win32", env: { Path: "C:\\Windows", USERPROFILE: "C:\\Users\\u" }, isFile: (p) => p === "C:\\Pikafish\\pikafish.exe", join: (...p) => p.join("\\").replace(/\\\\+/g, "\\") });
    expect(win).toEqual(["C:\\Pikafish\\pikafish.exe"]);
  });
});

describe("页面这边（web/xiangqi-pika.js）", () => {
  function client() {
    const sent: any[] = [];
    const t = clock();
    const c = createEngineClient((m) => sent.push(m), { setTimer: (fn, ms) => t.set(fn, ms), clearTimer: (h) => t.clear(h) });
    return { c, sent, t };
  }
  const input = { startFen: START_FEN, moves: [parseIccs("h2e2")] };
  const RAW = { score: 35, mate: 0, depth: 12, best: [{ move: 1, score: 35 }], pv: [1] };

  it("没装：直接用自带的，不问插件", () => {
    const { c, sent } = client();
    let got: unknown = null;
    c.analyze(input, (raw, by) => (got = [raw, by]), (done) => (done(RAW), () => {}));
    expect(sent).toEqual([]);
    expect(got).toEqual([RAW, "builtin"]);
    expect(engineLabel(c.state)).toBe("自带引擎");
    expect(c.installed()).toBe(false);
  });

  it("装了：问插件，回来的 raw 交出去；回 null（出错）就自己算；插件迟迟不回也自己算", () => {
    const { c, sent, t } = client();
    c.onMessage({ type: "xq-engine", state: { kind: "ok", name: "Pikafish 2026-09-06", version: "2026-09-06" }, config: { ms: 500 } });
    expect(c.installed()).toBe(true);
    expect(engineLabel(c.state)).toBe("Pikafish 2026-09-06");
    const got: unknown[] = [];
    c.analyze(input, (raw, by) => got.push(by), (done) => (done(RAW), () => {}));
    expect(sent[0]).toMatchObject({ type: "xq-pika", fen: START_FEN, moves: input.moves, purpose: "analyze" });
    c.onMessage({ type: "xq-pika", id: sent[0].id, raw: RAW });
    c.analyze(input, (raw, by) => got.push(by), (done) => (done(RAW), () => {}));
    c.onMessage({ type: "xq-pika", id: sent[1].id, raw: null });
    c.analyze(input, (raw, by) => got.push(by), (done) => (done(RAW), () => {}));
    t.advance(500 + 15_000);
    expect(got).toEqual(["pikafish", "builtin", "builtin"]);
    expect(c.last).toBe("builtin");
  });

  it("取消：告诉插件停（xq-pika-stop），晚到的不要；全屏时叫插件关掉进程", () => {
    const { c, sent } = client();
    c.onMessage({ type: "xq-engine", state: { kind: "ok", name: "P", version: "" } });
    const got: unknown[] = [];
    const cancel = c.analyze(input, (raw) => got.push(raw), () => () => {});
    cancel();
    expect(sent.at(-1)).toEqual({ type: "xq-pika-stop" });
    c.onMessage({ type: "xq-pika", id: sent[0].id, raw: RAW });
    expect(got).toEqual([]);
    c.pause();
    expect(sent.at(-1)).toEqual({ type: "xq-pika-off" });
  });

  it("「最强」只在装了时出现：installed（ok、idle、checking）", () => {
    const { c } = client();
    for (const [kind, yes] of [
      ["none", false],
      ["off", false],
      ["error", false],
      ["idle", true],
      ["checking", true],
      ["ok", true],
    ] as const) {
      c.onMessage({ type: "xq-engine", state: { kind, note: "x" } });
      expect(c.installed()).toBe(yes);
    }
  });
});

describe("「最强」那一档（插件那一半）", () => {
  it("只认对弈、全力那档；指点、别的档不算", () => {
    const base = { type: "game-start", game: "xiangqi", mode: "play", herColor: "black", by: "page", strong: true };
    expect(parse({ ...base, level: "hard" })).toMatchObject({ strong: true });
    expect(parse({ ...base, level: "normal" })).not.toHaveProperty("strong");
    expect(parse({ ...base, level: "hard", mode: "guide" })).not.toHaveProperty("strong");
  });

  it("成绩另记一栏：不算全力以赴、不算连胜；小结写「最强」", () => {
    const end = parse({ type: "game-end", game: "xiangqi", level: "hard", mode: "play", result: "her", resigned: true, moves: 40, yourMoves: 20, undos: 0, herColor: "black", strong: true })!;
    const s = emptyStats();
    s.xiangqi = { levels: { easy: z(), normal: z(), hard: z(), adaptive: z() }, streak: 3, bestStreak: 3, fastestMate: null };
    tally(s, end as never);
    expect(s.xiangqi.strong).toEqual({ you: 0, her: 1, draw: 0 });
    expect(s.xiangqi.levels.hard).toEqual(z());
    expect(s.xiangqi.streak).toBe(3);
    expect(summary(end as never, s)).toContain("最强 · Pikafish");
  });
});
const z = () => ({ you: 0, her: 0, draw: 0 });

describe("插件里接上（假宿主 + 假引擎）", () => {
  function host(spawn: SpawnFn, engineJson?: object) {
    const dir = tmpDir("board-games-x4-");
    if (engineJson) writeFileSync(join(dir, "engine.json"), JSON.stringify(engineJson));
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
  // 路径要是真有的文件（插件检查文件在不在），而且 Windows 上要以 .exe 结尾（pathProblem）：
  // 放一个空的 pikafish.exe 占位（假 spawn 不看它），各平台都过得了路径检查
  const EXE = join(tmpDir("board-games-x4-exe-"), "pikafish.exe");
  writeFileSync(EXE, "");
  const cfg = { on: true, path: EXE, evalFile: "", ms: 500 };

  it("设置里填了路径：存进 engine.json、检查、报状态；页面问的局面回 raw；关小窗结束进程", async () => {
    const f = fakeSpawner("ok");
    const h = host(f.spawn);
    h.page({ type: "ready" });
    expect(h.posts.some((p) => p.type === "xq-engine")).toBe(false); // 没填过不报
    h.page({ type: "xq-engine-set", config: { path: EXE, ms: 500 } });
    await flush();
    expect(JSON.parse(readFileSync(join(h.dir, "engine.json"), "utf8"))).toMatchObject({ path: EXE, ms: 500, on: true });
    expect(h.posts.filter((p) => p.type === "xq-engine").at(-1).state).toMatchObject({ kind: "ok", name: FAKE_NAME });
    h.page({ type: "xq-pika", id: "p1", fen: START_FEN, moves: [parseIccs("h2e2")], purpose: "analyze" });
    await flush();
    const r = h.posts.find((p) => p.type === "xq-pika" && p.id === "p1");
    expect(r.raw.best).toHaveLength(3);
    expect(f.children[0].log).toContain("go movetime 500");
    h.close();
    expect(f.children[0].log.at(-1)).toBe("quit");
    expect(f.children[0].alive).toBe(false);
  });

  it("小游戏被叫停（onStop）、全屏（xq-pika-off）也结束进程；开象棋局时再起", async () => {
    const f = fakeSpawner("ok");
    const h = host(f.spawn, cfg);
    h.page({ type: "ready" });
    expect(h.posts.find((p) => p.type === "xq-engine").state.kind).toBe("idle");
    h.page({ type: "game-start", game: "xiangqi", level: "hard", mode: "play", herColor: "black", by: "page", strong: true });
    await flush();
    expect(f.children).toHaveLength(1);
    h.page({ type: "xq-pika-off" });
    expect(f.children[0].alive).toBe(false);
    h.page({ type: "xq-pika", id: "p2", fen: START_FEN, moves: [], purpose: "move" });
    await flush();
    expect(f.children).toHaveLength(2);
    h.stop();
    expect(f.children[1].alive).toBe(false);
  });

  it("「最强」开局：她问「要不要让你一个车？」（上沿「她让单车」）；没装时页面不出这一档", async () => {
    const f = fakeSpawner("ok");
    const h = host(f.spawn, cfg);
    h.page({ type: "ready" });
    h.page({ type: "game-start", game: "xiangqi", level: "hard", mode: "play", herColor: "black", by: "page", strong: true });
    await flush();
    expect(h.posts.find((p) => p.type === "xq-hc-offer")).toMatchObject({ handicap: "rook", giver: "her" });
    const said = h.posts.find((p) => p.type === "her" && p.via === "line");
    expect(said?.text).toMatch(/让你一个车/);
  });

  it("引擎起不来：状态 error，页面问的回 raw: null（用自带的）", async () => {
    const h = host(() => {
      throw new Error("ENOENT");
    }, cfg);
    h.page({ type: "ready" });
    h.page({ type: "xq-engine-check" });
    await flush();
    expect(h.posts.filter((p) => p.type === "xq-engine").at(-1).state).toMatchObject({ kind: "error" });
    h.page({ type: "xq-pika", id: "p3", fen: START_FEN, moves: [], purpose: "analyze" });
    await flush();
    expect(h.posts.find((p) => p.type === "xq-pika" && p.id === "p3")).toMatchObject({ raw: null });
  });
});

describe("水平分只用自带引擎那把尺子", () => {
  const ply = (turn: number, loss: number) => ({ turn, by: turn % 2 ? "you" : "her", before: 5, score: 5 - loss / 10, loss }) as unknown as XqPly;
  function live() {
    const x = startXq({ herColor: "black", level: "normal", handicap: "none", giver: "her" });
    ["h2e2", "h9g7", "h0g2", "i9h9", "i0h0"].forEach((t, k) => xqMove(x, k + 1, parseIccs(t), k % 2 ? "her" : "you"));
    x.plies = [1, 2, 3, 4, 5].map((t) => ply(t, 80));
    return x;
  }

  it("Pikafish 算的步：损失不进水平分（diff null），自带算的照算", () => {
    const x = live();
    x.pf = new Set([3]);
    expect(xqYourMoves(x).map((m) => m.diff)).toEqual([80, null, 80]);
  });

  it("关键一手：同一局尺子一致——全 Pikafish 用 Pikafish 的、全自带用自带的、混了留多的那种（一样多留自带）；悔棋退标记", () => {
    const x = live();
    const turns = () => xqRulerPlies(x).map((p) => p?.turn);
    expect(turns()).toEqual([1, 2, 3, 4, 5]); // 全自带
    x.pf = new Set([1, 2, 3, 4, 5]);
    expect(turns()).toEqual([1, 2, 3, 4, 5]); // 全 Pikafish
    x.pf = new Set([1, 4, 5]);
    expect(turns()).toEqual([1, undefined, undefined, 4, 5]); // Pikafish 多
    x.pf = new Set([1, 4]);
    expect(turns()).toEqual([undefined, 2, 3, undefined, 5]); // 自带多
    x.plies[4] = undefined;
    expect(turns()).toEqual([undefined, 2, 3, undefined, undefined]); // 一样多（2 比 2）留自带
    xqUndo(x, 3);
    expect([...x.pf]).toEqual([1]);
  });

  it("页面：Pikafish 回来的 raw 标 by，自带的不标", () => {
    const sent: any[] = [];
    const c = createEngineClient((m) => sent.push(m), { setTimer: () => 0, clearTimer: () => {} });
    const got: any[] = [];
    const local = (done: (r: any) => void) => (done({ score: 1, mate: 0, depth: 6, best: [] }), () => {});
    c.analyze({ startFen: START_FEN, moves: [] }, (raw) => got.push(raw), local);
    c.onMessage({ type: "xq-engine", state: { kind: "ok", name: "P", version: "" } });
    c.analyze({ startFen: START_FEN, moves: [] }, (raw) => got.push(raw), local);
    c.onMessage({ type: "xq-pika", id: sent[0].id, raw: { score: 2, mate: 0, depth: 12, best: [] } });
    expect(got.map((r) => r.by)).toEqual([undefined, "pikafish"]);
  });

  it("插件：xq-ply 带 engine: pikafish 时记进 x.pf 和对局记录（pf），不带的不记", async () => {
    expect(parse({ type: "xq-ply", turn: 1, before: {}, after: {}, engine: "pikafish" })).toMatchObject({ engine: "pikafish" });
    expect(parse({ type: "xq-ply", turn: 1, before: {}, after: {}, engine: "other" })).not.toHaveProperty("engine");
    const dir = tmpDir("board-games-x4r-");
    let onMsg: (d: unknown) => void = () => {};
    const host = {
      api: "1.32",
      data: { dir, path: (n: string) => join(dir, n) },
      log: { info() {}, warn() {}, error() {} },
      windows: { post: () => true, onMessage: (_id: string, fn: (d: unknown) => void) => ((onMsg = fn), () => {}), onClosed: () => () => {} },
      games: { onStart: () => () => {}, onStop: () => () => {}, record: () => false, round: () => {}, raise: () => {} },
      pet: { react: () => undefined },
      notifications: { addSource: () => {} },
      diary: { count: () => {} },
      problems: { report: () => {}, clear: () => {} },
      memory: { add() {} },
    } as unknown as CirraHost;
    activate(host, { rng: () => 0, spawn: fakeSpawner("ok").spawn, timers: clock() });
    onMsg({ type: "ready" });
    onMsg({ type: "game-start", game: "xiangqi", level: "normal", mode: "play", herColor: "black", by: "page" });
    const raws: Raw[] = [];
    const g = new Game();
    for (const t of ["h2e2", "h9g7", "h0g2"]) {
      raws.push(new Analysis({ startFen: START_FEN, moves: g.moves.slice() }, { maxDepth: 2 }).run());
      g.play(parseIccs(t));
    }
    raws.push(new Analysis({ startFen: START_FEN, moves: g.moves.slice() }, { maxDepth: 2 }).run());
    g.moves.forEach((mv, k) => onMsg({ type: "xq-move", turn: k + 1, move: mv, by: k % 2 ? "her" : "you" }));
    onMsg({ type: "xq-ply", turn: 1, before: raws[0], after: raws[1], engine: "pikafish" });
    onMsg({ type: "xq-ply", turn: 2, before: raws[1], after: raws[2] });
    onMsg({ type: "xq-ply", turn: 3, before: raws[2], after: raws[3], engine: "pikafish" });
    onMsg({ type: "game-end", game: "xiangqi", level: "normal", mode: "play", result: "you", resigned: false, herResigned: true, reason: "resign", moves: 3, yourMoves: 2, undos: 0, herColor: "black" });
    await flush();
    const idx = JSON.parse(readFileSync(join(dir, "records", "index.json"), "utf8")).rows;
    const month = idx[0].id.slice(0, 4) + "-" + idx[0].id.slice(4, 6);
    const rec = JSON.parse(readFileSync(join(dir, "records", month, `${idx[0].id}.json`), "utf8"));
    expect(rec.moves.map((m: { pf?: boolean }) => !!m.pf)).toEqual([true, false, true]);
    expect(rec.moves[0].diff).not.toBeNull(); // 复盘照用，记录里的差照存
  });
});
