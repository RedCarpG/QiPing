// 终局流水线（src/game-host.ts）：三种棋一局下完时碰到宿主的每一样（推给页面、她说的、存的文件、成绩、小结），按先后记下来。
// 步骤的先后就是行为（棋缘先算、出师那句要说；水平分先更新、突变那句在 ending 里说；先叫 ending 再 round），这里一步都不许挪。
// 后面是终局的行为：成绩、记录、小结、她的表情和终局那句（原来在 index.test.ts）。
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { end, endLineOf, fake, flush, PLIES } from "./index-fake.js";
import { loadStats } from "../src/stats.js";
import { GAME } from "./helpers.js";
import { Game as GoGame } from "../web/go-rules.js";
import { mv } from "../web/primer-xq.js";
import { dealFen } from "../web/jieqi.js";

/** 存文件都是「写临时文件再改名」：改名那一下记进 trace（记录的文件名带 id，记成 record）。 */
const sink = vi.hoisted(() => ({ trace: null as string[] | null }));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const renameSync: typeof fs.renameSync = (from, to) => {
    if (sink.trace) {
      const name = basename(String(to));
      const dir = basename(dirname(String(to)));
      sink.trace.push(`write:${dir === "records" && name !== "index.json" ? "record" : dir === "records" ? "records/index.json" : name}`);
    }
    return fs.renameSync(from, to);
  };
  return { ...fs, renameSync, default: { ...fs, renameSync } };
});

/** 数据文件夹里存下的每一份（文件名 → 内容）。 */
function files(dir: string, at = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of readdirSync(join(dir, at)).sort()) {
    const rel = at ? `${at}/${name}` : name;
    if (statSync(join(dir, rel)).isDirectory()) Object.assign(out, files(dir, rel));
    else if (name.endsWith(".json")) out[rel] = JSON.parse(readFileSync(join(dir, rel), "utf8"));
  }
  return out;
}

/** 开一个假宿主；end() 之前清空 trace，只看终局那一段。 */
function traced(o: Parameters<typeof fake>[0] = {}) {
  const trace: string[] = [];
  sink.trace = trace;
  const f = fake({ ...o, trace });
  return {
    f,
    async endTrace(m: unknown): Promise<Scene> {
      trace.length = 0;
      const talks = f.calls.length;
      const posts = f.posts.length;
      const before = files(f.dir);
      f.page(m);
      await flush();
      const after = files(f.dir);
      return {
        trace: [...trace],
        detail: {
          talk: f.calls.slice(talks).map((c) => c.req),
          posts: f.posts.slice(posts),
          round: f.rounds.at(-1) ?? null,
          // 只留终局改过的那几份
          files: Object.fromEntries(Object.entries(after).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k]))),
        },
      };
    },
  };
}
interface Scene {
  trace: string[];
  detail: unknown;
}

const goStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "go", level: "normal", mode: "play", herColor: "white", by: "page", size: 9, handicap: 0, ...o });
const goEnd = (o: Record<string, unknown> = {}) => end({ game: "go", size: 9, handicap: 0, moves: 6, yourMoves: 3, result: "her", margin: -5.5, dead: [3, 4], herResigned: false, ...o });
const xqStart = (o: Record<string, unknown> = {}) => ({ type: "game-start", game: "xiangqi", level: "normal", mode: "play", herColor: "black", by: "page", handicap: "none", giver: "her", ...o });
const xqEnd = (o: Record<string, unknown> = {}) => end({ game: "xiangqi", herColor: "black", moves: 2, yourMoves: 1, result: "you", reason: "mate", handicap: "none", giver: "her", herResigned: false, ...o });

/** 一盘合法的 9 路棋：从左上往右下挑能下的点，n 手。 */
function goMoves(n: number, handicap = 0, size = 9) {
  const g = new GoGame({ size, handicap });
  const out: number[] = [];
  for (let c = 0; out.length < n && c < 400; c++) {
    const cell = (c * 7) % (size * size);
    if (g.play(cell)) out.push(cell);
  }
  return out;
}
function playGo(f: ReturnType<typeof fake>, n: number, o: { handicap?: number; size?: number; herFirst?: boolean } = {}) {
  goMoves(n, o.handicap ?? 0, o.size ?? 9).forEach((cell, k) => f.page({ type: "go-move", turn: k + 1, cell, by: (k % 2 === 0) !== !!o.herFirst ? "you" : "her", captured: 0, ko: false }));
}
function playXq(f: ReturnType<typeof fake>) {
  f.page({ type: "xq-move", turn: 1, move: mv("h2e2"), by: "you" });
  f.page({ type: "xq-move", turn: 2, move: mv("h7e7"), by: "her" });
}
function playGomoku(f: ReturnType<typeof fake>, n: number) {
  for (let k = 0; k < n; k++) {
    f.page({ type: "move", turn: k + 1, cell: GAME[k], by: k % 2 ? "her" : "you" });
    f.page({ type: "ply", ply: PLIES[k] });
  }
}

const SCENES: Record<string, () => Promise<Scene>> = {
  async "gomoku-play-win"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.begin();
    playGomoku(f, 10);
    return endTrace(end({ moves: 10, yourMoves: 5 }));
  },
  async "gomoku-resign"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.begin({ level: "hard" });
    playGomoku(f, 6);
    return endTrace(end({ level: "hard", result: "her", resigned: true, moves: 6, yourMoves: 3 }));
  },
  async "gomoku-no-live"() {
    const { endTrace } = traced();
    return endTrace(end());
  },
  async "gomoku-branch"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.begin({ from: [GAME[0], GAME[1]] });
    return endTrace(end({ mode: "guide", moves: 2, yourMoves: 1 }));
  },
  async "gomoku-guide"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.begin({ mode: "guide" });
    playGomoku(f, 8);
    return endTrace(end({ mode: "guide", result: "her", moves: 8, yourMoves: 4 }));
  },
  async "gomoku-adaptive-deep"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.begin({ level: "adaptive", rung: "G4" });
    const LONG = Array.from({ length: 40 }, (_, k) => 16 + k * 4);
    for (let k = 0; k < 31; k++) {
      const by = k % 2 ? "her" : "you";
      f.page({ type: "move", turn: k + 1, cell: LONG[k], by });
      f.page({ type: "ply", ply: { turn: k + 1, cell: LONG[k], by, before: 0, score: 0, diff: by === "you" ? 0 : null, label: "build" } });
    }
    return endTrace(end({ level: "adaptive", moves: 31, yourMoves: 16 }));
  },
  async "gomoku-timeout"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.begin();
    playGomoku(f, 4);
    return endTrace(end({ result: "her", timeout: true, moves: 4, yourMoves: 2 }));
  },
  async "go-9-play"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.page(goStart());
    playGo(f, 6);
    return endTrace(goEnd());
  },
  async "go-13-play"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.page(goStart({ size: 13 }));
    playGo(f, 6, { size: 13 });
    return endTrace(goEnd({ size: 13, result: "you", margin: 3.5 }));
  },
  async "go-9-guide-her-resigns"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.page(goStart({ mode: "guide" }));
    playGo(f, 6);
    return endTrace(goEnd({ mode: "guide", result: "you", herResigned: true, margin: undefined }));
  },
  async "go-primer"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.page({ type: "prefs", prefs: { mode: "primer", game: "go" } });
    f.page({ type: "game-start", game: "go", level: "easy", mode: "guide", herColor: "white", by: "page", size: 9, handicap: 4, primer: true });
    playGo(f, 4, { handicap: 4, herFirst: true });
    return endTrace({ type: "game-end", game: "go", level: "easy", mode: "guide", result: "her", resigned: true, moves: 4, yourMoves: 2, undos: 0, herColor: "white", size: 9, handicap: 4 });
  },
  async "go-branch"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.page(goStart({ from: [40, 41] }));
    return endTrace(goEnd({ mode: "guide", moves: 2, yourMoves: 1 }));
  },
  async "xiangqi-play-win"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.page(xqStart());
    playXq(f);
    return endTrace(xqEnd());
  },
  async "xiangqi-her-resigns"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.page(xqStart({ level: "hard" }));
    playXq(f);
    return endTrace(xqEnd({ level: "hard", reason: "resign", herResigned: true }));
  },
  async "xiangqi-primer"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.page({ type: "prefs", prefs: { mode: "primer", game: "xiangqi" } });
    f.page({ type: "game-start", game: "xiangqi", level: "easy", mode: "guide", herColor: "black", by: "page", handicap: "knights", giver: "her", primer: true });
    playXq(f);
    return endTrace({ type: "game-end", game: "xiangqi", level: "easy", mode: "guide", result: "her", resigned: true, moves: 2, yourMoves: 1, undos: 0, herColor: "black", reason: "resign", handicap: "knights", giver: "her" });
  },
  async "xiangqi-jieqi"() {
    const { f, endTrace } = traced({ files: { "prefs.json": JSON.stringify({ debug: { on: true, as: null } }) } });
    f.page({ type: "ready" });
    f.page(xqStart({ jieqi: { fen: dealFen(1), free: false, dark: false } }));
    return endTrace(xqEnd({ moves: 0, yourMoves: 0, result: "her", reason: "resign", resigned: true }));
  },
  async "xiangqi-pin"() {
    const { f, endTrace } = traced({
      files: { "level.json": JSON.stringify({ v: 1, kinds: { xiangqi: { mu: 704, sigma: 90, n: 20, at: 0, bias: 0, rung: "X5", recent: [], probe: null, shift: {} } }, seeded: ["xiangqi"] }) },
    });
    f.page({ type: "ready" });
    f.page(xqStart({ level: "adaptive", rung: "X5" }));
    return endTrace(xqEnd({ level: "adaptive", moves: 41, yourMoves: 21 }));
  },
  async "xiangqi-branch"() {
    const { f, endTrace } = traced();
    f.page({ type: "ready" });
    f.page(xqStart({ from: [mv("h2e2")] }));
    return endTrace(xqEnd({ mode: "guide", moves: 1, yourMoves: 1 }));
  },
};

/** 照没改之前的代码跑出来的先后（write: 存文件，post: 推给页面，react: 她的表情动作，talk: 叫模型说（kind:退路台词），cancel: 撤掉没说完的）。 */
const ORDER: Record<string, string[]> = {
  "gomoku-play-win": [
    "write:stats.json", "post:stats", "cancel:moment", "context:null", "write:ledger.json", "write:bond.json",
    "post:bond", "post:access", "write:bond.json", "write:bond.json", "post:wager", "post:series",
    "post:mimic", "write:level.json", "react::surprised", "post:her", "talk:ending:key-blunder", "write:aftermath.json",
    "write:20260601-100000-0000.json", "write:records/index.json", "record:最长连胜=1", "record:最快赢她=5", "write:album.json", "post:album",
    "round", "diary", "post:adapt", "write:style.json", "post:left", "post:her",
    "post:left", "post:her", "post:left", "post:her", "post:left", "post:her",
    "post:left", "post:her", "post:left",
  ],
  "gomoku-resign": [
    "write:stats.json", "post:stats", "cancel:moment", "context:null", "write:bond.json", "post:bond",
    "post:access", "write:bond.json", "post:wager", "post:series", "post:mimic", "react::neutral",
    "post:her", "talk:ending:key-blunder", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json", "record:最长连胜=0",
    "post:album", "round", "diary", "post:adapt", "write:style.json", "post:left",
    "post:her", "post:left", "post:her", "post:left",
  ],
  "gomoku-no-live": [
    "write:stats.json", "post:stats", "context:null", "react:you-won:sad", "post:her", "record:最长连胜=1",
    "record:最快赢她=21", "round", "diary", "post:left",
  ],
  "gomoku-branch": [
    "context:null", "react:you-won:sad", "post:her", "post:left",
  ],
  "gomoku-guide": [
    "write:stats.json", "post:stats", "cancel:moment", "context:null", "write:bond.json", "post:bond",
    "post:access", "write:bond.json", "post:wager", "post:series", "post:mimic", "react::happy",
    "post:her", "talk:ending:key-blunder", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json", "post:album",
    "round", "diary", "post:adapt", "write:style.json", "post:left", "post:her",
    "post:left", "post:her", "post:left", "post:her", "post:left",
  ],
  "gomoku-adaptive-deep": [
    "write:stats.json", "post:stats", "context:null", "write:ledger.json", "write:bond.json", "post:bond",
    "post:access", "write:bond.json", "write:bond.json", "post:wager", "post:series", "post:mimic",
    "write:level.json", "post:deep-review", "react::sad", "post:her", "talk:ending:you-won", "write:aftermath.json",
    "write:20260601-100000-0000.json", "write:records/index.json", "write:album.json", "post:album", "round", "diary",
    "post:adapt", "write:style.json", "post:left", "post:her", "post:left",
  ],
  "gomoku-timeout": [
    "write:stats.json", "post:stats", "context:null", "write:bond.json", "post:bond", "post:access",
    "write:bond.json", "post:wager", "post:series", "post:mimic", "react::happy", "post:her",
    "talk:ending:blitz-timeout", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json", "record:最长连胜=0", "post:album",
    "round", "diary", "post:adapt", "write:style.json", "post:left", "post:her",
    "post:left",
  ],
  "go-9-play": [
    "write:stats.json", "post:stats", "context:null", "write:bond.json", "post:bond", "post:access",
    "write:bond.json", "post:wager", "post:series", "post:mimic", "react::happy", "post:her",
    "talk:ending:go-she-won", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json", "record:围棋 9 路最长连胜=0", "post:album",
    "round", "diary", "post:adapt", "post:left", "post:her", "post:left",
  ],
  "go-13-play": [
    "write:stats.json", "post:stats", "context:null", "write:bond.json", "post:bond", "post:access",
    "write:bond.json", "post:wager", "post:series", "post:mimic", "react::sad", "post:her",
    "talk:ending:go-you-won", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json", "record:围棋 13 路最长连胜=1", "post:album",
    "round", "diary", "post:left", "post:her", "post:left",
  ],
  "go-9-guide-her-resigns": [
    "write:stats.json", "post:stats", "context:null", "write:bond.json", "post:bond", "post:access",
    "write:bond.json", "post:wager", "post:series", "post:mimic", "react::sad", "post:her",
    "talk:ending:go-her-resign", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json", "post:album", "round",
    "diary", "post:adapt", "post:left", "post:her", "post:left",
  ],
  "go-primer": [
    "write:stats.json", "post:stats", "context:null", "write:bond.json", "post:bond", "post:access",
    "write:bond.json", "post:wager", "post:series", "post:mimic", "write:primer.json", "write:ledger.json",
    "write:bond.json", "post:bond", "post:access", "post:primer", "write:prefs.json", "post:prefs",
    "react::happy", "post:her", "talk:ending:resign", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json",
    "write:album.json", "post:album", "round", "diary", "post:adapt", "post:left",
    "post:her", "post:left",
  ],
  "go-branch": [
    "context:null", "react:go-she-won:happy", "post:her", "post:left",
  ],
  "xiangqi-play-win": [
    "cancel:opening", "write:stats.json", "post:stats", "context:null", "write:bond.json", "post:bond",
    "post:access", "write:bond.json", "post:wager", "post:series", "post:mimic", "react::sad",
    "post:her", "talk:ending:xq-you-won", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json", "record:象棋最长连胜=1",
    "record:最快将死她=1", "post:album", "round", "diary", "post:adapt", "write:style.json",
    "post:left", "post:her", "post:left",
  ],
  "xiangqi-her-resigns": [
    "cancel:opening", "write:stats.json", "post:stats", "context:null", "write:bond.json", "post:bond",
    "post:access", "write:bond.json", "post:wager", "post:series", "post:mimic", "react::sad",
    "post:her", "talk:ending:xq-her-resign", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json", "record:象棋最长连胜=1",
    "post:album", "round", "diary", "post:adapt", "write:style.json", "post:left",
    "post:her", "post:left",
  ],
  "xiangqi-primer": [
    "cancel:opening", "write:stats.json", "post:stats", "context:null", "write:bond.json", "post:bond",
    "post:access", "write:bond.json", "post:wager", "post:series", "post:mimic", "write:primer.json",
    "write:ledger.json", "write:bond.json", "post:bond", "post:access", "post:primer", "write:prefs.json",
    "post:prefs", "react::happy", "post:her", "talk:ending:resign", "write:20260601-100000-0000.json", "write:records/index.json",
    "write:album.json", "post:album", "round", "diary", "post:adapt", "write:style.json",
    "post:left", "post:her", "post:left",
  ],
  "xiangqi-jieqi": [
    "cancel:opening", "write:stats.json", "post:stats", "context:null", "write:bond.json", "post:bond",
    "post:access", "write:bond.json", "post:wager", "post:series", "post:mimic", "react::neutral",
    "post:her", "talk:ending:resign", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json", "record:象棋最长连胜=0",
    "post:album", "round", "diary", "post:adapt", "post:left", "post:her",
    "post:left",
  ],
  "xiangqi-pin": [
    "cancel:opening", "write:stats.json", "post:stats", "context:null", "write:ledger.json", "write:bond.json",
    "post:bond", "post:access", "write:bond.json", "write:bond.json", "post:wager", "post:series",
    "post:mimic", "write:ledger.json", "post:bond", "post:access", "post:pin-up", "write:level.json",
    "react::sad", "post:her", "talk:ending:pin-first", "write:aftermath.json", "write:20260601-100000-0000.json", "write:records/index.json",
    "record:象棋最长连胜=1", "record:最快将死她=21", "write:album.json", "post:album", "round", "diary",
    "post:adapt", "write:style.json", "post:left", "post:her", "post:left",
  ],
  "xiangqi-branch": [
    "context:null", "react:xq-you-won:sad", "post:her", "post:left",
  ],
};

describe("终局流水线：三种棋一局下完碰到宿主的先后（特征测试）", () => {
  it.each(Object.keys(SCENES))("%s", async (name) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T10:00:00"));
    try {
      const t = await SCENES[name]();
      expect(t.trace).toEqual(ORDER[name]);
      expect(t.detail).toMatchSnapshot();
    } finally {
      vi.useRealTimers();
      sink.trace = null;
    }
  });
});

describe("一局下完：成绩、记录、小结", () => {
  it("结束：胜负存下来、报成绩、小结交代给她、每日小结 +1、棋风笔记记一局", () => {
    const f = fake();
    f.page({ type: "ready" });
    f.begin();
    f.page(end());
    f.begin();
    f.page(end({ result: "you", yourMoves: 15 }));
    expect(f.records).toEqual([
      { name: "最长连胜", value: 1, better: "higher", unit: "局" },
      { name: "最快赢她", value: 21, better: "lower", unit: "手" },
      { name: "最长连胜", value: 2, better: "higher", unit: "局" },
      { name: "最快赢她", value: 15, better: "lower", unit: "手" },
    ]);
    expect(f.rounds[1].summary).toContain("2 连胜");
    expect(f.diary).toEqual(["棋枰", "棋枰"]);
    const saved = loadStats(join(f.dir, "stats.json"));
    expect(saved.levels.normal.you).toBe(2);
    expect(saved.bestStreak).toBe(2);
    expect(JSON.parse(readFileSync(join(f.dir, "style.json"), "utf8")).games).toHaveLength(2);
  });

  it("指导局不算成绩，胜负另记一栏", () => {
    const f = fake();
    f.begin({ mode: "guide" });
    f.page(end({ mode: "guide" }));
    expect(f.records).toEqual([]);
    expect(loadStats(join(f.dir, "stats.json")).guide.you).toBe(1);
    expect(f.rounds[0].summary).toContain("五子棋（指点）");
  });

  it("没有「棋缘的大事写进她的长期记忆」：老 prefs.json 里开着也不沿用，下几局不碰长期记忆", () => {
    const f = fake({ files: { "prefs.json": JSON.stringify({ memory: true }) } });
    f.page({ type: "ready" });
    expect([...f.posts].reverse().find((p) => p.type === "prefs").prefs).not.toHaveProperty("memory");
    f.page({ type: "prefs", prefs: { memory: true } });
    f.page({ type: "memory-remove" });
    for (let k = 0; k < 3; k++) {
      f.begin();
      f.page(end());
    }
    expect(existsSync(join(f.dir, "style.json"))).toBe(true);
    expect(f.memTouched).toEqual([]);
    expect(f.posts.some((p) => p.type === "memory")).toBe(false);
  });

  it("悔过棋的不算「最快赢她」；让着你那档不报成绩、不算连胜", () => {
    const f = fake();
    f.page(end({ undos: 1 }));
    expect(f.records.map((r) => r.name)).toEqual(["最长连胜"]);
    f.page(end({ level: "easy" }));
    expect(f.records).toHaveLength(1);
  });
});

describe("一局下完的时刻（finale.ts，接口 1.32）", () => {
  it("五子棋她赢了：她 cheer（只做动作不说话），ending 带 happy、退路是终局那句；记下来的那一局写着是哪一行", () => {
    const f = fake();
    f.begin();
    f.page(end({ result: "her", moves: 9 }));
    expect(f.reacts.at(-1)).toMatchObject({ emotion: "happy", moment: "cheer" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("she-won");
    expect(f.calls.find((c) => c.req.kind === "ending")!.req.emotion).toBe("happy");
    expect(JSON.parse(readFileSync(join(f.dir, "aftermath.json"), "utf8")).last.finale).toBe("she-won");
  });

  it("你赢了全力以赴的她：you-won-hard + stunned；认真档赢了 pout；你认输照旧 annoyed", () => {
    const f = fake();
    f.begin({ level: "hard" });
    f.page(end({ level: "hard" }));
    expect(f.reacts.at(-1)).toMatchObject({ emotion: "surprised", moment: "stunned" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("you-won-hard");
    f.begin();
    f.page(end());
    expect(f.reacts.at(-1)).toMatchObject({ emotion: "sad", moment: "pout" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("you-won");
    f.begin();
    f.page(end({ result: "her", resigned: true, moves: 6 }));
    expect(f.reacts.at(-1)).toMatchObject({ moment: "annoyed" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("resign");
  });

  it("终局只说一句：没有 games.talk 又没有别的要说，直接说那句台词、带动作", () => {
    const f = fake({ talk: false });
    f.begin();
    const n = f.reacts.length;
    f.page(end({ result: "her", moves: 9 }));
    expect(f.reacts.slice(n).map((r) => r.line?.kind)).toEqual(["she-won"]);
    expect(f.reacts.at(-1)).toMatchObject({ emotion: "happy", moment: "cheer" });
  });

  it("旧主线（1.31）：cheer 退回 greet、pout 退回 annoyed", () => {
    const f = fake({ api: "1.31" });
    f.begin();
    f.page(end({ result: "her", moves: 9 }));
    expect(f.reacts.at(-1)).toMatchObject({ moment: "greet" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("she-won");
    f.begin();
    f.page(end());
    expect(f.reacts.at(-1)).toMatchObject({ moment: "annoyed" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("you-won");
  });

  it("围棋数子只赢 1 目：险胜那句 + relieved；象棋她赢了 cheer", () => {
    const f = fake();
    f.page({ type: "game-start", game: "go", level: "normal", mode: "play", herColor: "white", by: "page", size: 13, handicap: 0 });
    f.page({ type: "game-end", game: "go", level: "normal", mode: "play", result: "her", resigned: false, moves: 120, yourMoves: 60, undos: 0, herColor: "white", size: 13, handicap: 0, margin: 1 });
    expect(f.reacts.at(-1)).toMatchObject({ emotion: "happy", moment: "relieved" });
    expect(f.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(f)?.kind).toBe("she-won-close");
    const g = fake();
    g.page({ type: "game-start", game: "xiangqi", level: "normal", mode: "play", herColor: "black", by: "page" });
    g.page({ type: "game-end", game: "xiangqi", level: "normal", mode: "play", result: "her", resigned: false, moves: 40, yourMoves: 20, undos: 0, herColor: "black", reason: "mate" });
    expect(g.reacts.at(-1)).toMatchObject({ moment: "cheer" });
    expect(g.reacts.at(-1)!.line).toBeUndefined();
    expect(endLineOf(g)?.kind).toBe("xq-she-won");
  });
});
