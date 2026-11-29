// 一盘下完以后（src/aftermath.ts）：关键一手怎么挑、给模型的事实不带分、情绪延续的由头、回到桌面那句的时机和上限。

import { tmpdir } from "node:os";
import { tmpDir } from "./tmp-dir.js";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CirraHost, PluginReaction, PluginStatus } from "cirra-plugins-kit/api";
import {
  AftermathStore,
  DESK,
  KEY,
  MOOD,
  deskCheck,
  deskDue,
  deskLine,
  deskSaid,
  deskTimer,
  emptyAftermath,
  gomokuKeyPlies,
  gomokuWords,
  keyFacts,
  keyLine,
  moodOf,
  noteGame,
  parseAftermath,
  pickKey,
  type AftermathData,
  type KeyPly,
  type LastGame,
} from "../src/aftermath.js";
import { activate } from "../src/index.js";
import { pickLine } from "../src/lines.js";
import type { PluginTalkRequest, PluginTalkResult } from "../src/talk-host.js";
import { buildPly } from "../web/gomoku-analysis.js";
import { GAME, analyses } from "./helpers.js";

/** 一局的分（主人看）：一串 [谁, 下之前, 下了以后]，从第 1 手起。 */
const game = (rows: [("you" | "her"), number, number][]): KeyPly[] => rows.map(([by, before, score], k) => ({ turn: k + 1, by, before, score }));
/** 前几手平稳的开局（不挑），后面接上要测的那几手。 */
const calm: [("you" | "her"), number, number][] = [
  ["you", 0, 2],
  ["her", 2, 0],
  ["you", 0, 3],
  ["her", 3, 1],
];

describe("关键一手怎么挑", () => {
  it("你的大错：局势掉得最多的那一手（过线的加分）", () => {
    const k = pickKey(game([...calm, ["you", 1, -10], ["her", -10, -12], ["you", -12, -20], ["her", -20, -18], ["you", 30, -45], ["her", -45, -50]]));
    expect(k).toMatchObject({ turn: 9, kind: "blunder", from: 30, to: -45, source: "live" });
    expect(k!.weight).toBe(75 + KEY.cross);
  });

  it("她的失误被你抓住：指向你抓住的那一手（slip 是她那一手）", () => {
    const k = pickKey(game([...calm, ["you", 1, -5], ["her", -5, 40], ["you", 40, 42], ["her", 42, 45]]));
    expect(k).toMatchObject({ turn: 7, slip: 6, kind: "caught", from: -5, to: 42 });
  });

  it("她失误了你没抓住（下一手又还回去）：不算", () => {
    expect(pickKey(game([...calm, ["you", 1, -5], ["her", -5, 40], ["you", 40, -3], ["her", -3, -2]]))).toMatchObject({ kind: "blunder", turn: 7 });
    expect(pickKey(game([...calm, ["you", 1, -5], ["her", -5, 40], ["you", 40, 10]]))).toBeNull();
  });

  it("你的好棋扭转：局势涨了一截的你那一手", () => {
    expect(pickKey(game([...calm, ["you", 1, -25], ["her", -25, -30], ["you", -30, 30], ["her", 30, 28]]))).toMatchObject({ turn: 7, kind: "turn", from: -30, to: 30 });
  });

  it("没有明显的（都差不到 35）：不点评", () => {
    expect(pickKey(game([...calm, ["you", 1, -20], ["her", -20, -30], ["you", -30, -5], ["her", -5, 20], ["you", 20, 0]]))).toBeNull();
    expect(pickKey([])).toBeNull();
  });

  it("前 4 手不挑；两边都已经必胜的不挑；没分的手跳过", () => {
    expect(pickKey(game([["you", 0, -60], ["her", -60, 0], ["you", 0, 50], ["her", 50, 0]]))).toBeNull();
    expect(pickKey(game([...calm, ["you", 1, -100], ["her", -100, -100], ["you", -100, -100]]))).toMatchObject({ turn: 5 });
    expect(pickKey([...game(calm), { turn: 5, by: "you", before: null, score: -80 }])).toBeNull();
  });

  it("同样大的挑后面的", () => {
    expect(pickKey(game([...calm, ["you", 10, -30], ["her", -30, -30], ["you", -30, -30], ["her", -30, -30], ["you", 10, -30]]))!.turn).toBe(9);
  });

  it("§3.1 那一局（真的分析）：第 9 手 F8 没挡活三", () => {
    const res = analyses(GAME);
    const plies = GAME.map((cell, j) => buildPly({ moves: GAME, k: j + 1, cell, before: res[j], after: res[j + 1], you: 1, note: j === 9 ? "win" : "search" }));
    const k = pickKey(gomokuKeyPlies(plies as never));
    expect(k).toMatchObject({ turn: 9, kind: "blunder" });
  });
});

describe("给模型的事实", () => {
  const words = { unit: "手", lean: (s: number) => (s >= 20 ? "局势对主人有利" : s <= -20 ? "局势对她有利" : "局势差不多"), move: (k: number) => `M${k}`, better: () => "K10" };
  it("用档说局势，不带内部分数", () => {
    const k = pickKey(game([...calm, ["you", 1, -10], ["her", -10, -12], ["you", -12, -20], ["her", -20, -18], ["you", 30, -45]]))!;
    const t = keyFacts(k, words);
    expect(t).toBe("这局的关键一手（插件按局势变化挑的）：第 9 手主人下了 M9，是大错，局势从「局势对主人有利」变成「局势对她有利」；当时 K10 更好。");
    expect(t).not.toMatch(/30|45|[+−-]\d|分/);
  });
  it("她的失误被抓住、你的好棋", () => {
    const c = pickKey(game([...calm, ["you", 1, -5], ["her", -5, 40], ["you", 40, 42]]))!;
    expect(keyFacts(c, words)).toContain("第 6 手她下了 M6，是她的失误；第 7 手主人下了 M7，抓住了，局势从「局势差不多」变成「局势对主人有利」");
    const t = pickKey(game([...calm, ["you", 1, -25], ["her", -25, -30], ["you", -30, 30]]))!;
    expect(keyFacts(t, { ...words, unit: "步" })).toContain("第 7 步主人下了 M7，是好棋");
  });
  it("叫不了模型时的台词带 {turn}", () => {
    const k = pickKey(game([...calm, ["you", 1, -10], ["her", -10, -12], ["you", -12, -20], ["her", -20, -18], ["you", 30, -45]]))!;
    const l = keyLine(k, "手");
    expect(l).toEqual({ kind: "key-blunder", values: { turn: 9, unit: "手" } });
    expect(pickLine(l.kind, l.values, () => 0)!.say).toContain("第 9 手");
  });
  it("五子棋：坐标和当时更好的那一手", () => {
    const res = analyses(GAME);
    const plies = GAME.map((cell, j) => buildPly({ moves: GAME, k: j + 1, cell, before: res[j], after: res[j + 1], you: 1, note: "search" }));
    const w = gomokuWords({ moves: GAME, plies: plies as never });
    expect(w.move(9)).toBe("F8");
    expect(w.better!(9)).toBe("J9");
  });
});

// ── 情绪延续 ─────────────────────────────

const H = 3600_000;
const T0 = new Date(2026, 10, 16, 20, 0).getTime();
function after(results: ("you" | "her" | "draw")[], o: Partial<LastGame> & { lowest?: number | null } = {}): AftermathData {
  const d = emptyAftermath();
  results.forEach((r, k) => noteGame(d, { game: "gomoku", mode: "play", result: r, at: T0 + k * 60_000, resigned: false, moves: 30, recordId: `r${k}`, key: null, lowest: null, ...o }));
  return d;
}

describe("情绪延续：开局的由头", () => {
  const at = T0 + 20 * 60_000;
  it("上一盘输给你：嘴硬；口气按棋缘阶段（0 初识、1 熟识棋友、2 老对手知己）", () => {
    const d = after(["her", "you"]);
    expect(moodOf(d, at, 0, "gomoku")).toMatchObject({ reason: "lost", line: "mood-lost-0" });
    expect(moodOf(d, at, 2, "gomoku")!.line).toBe("mood-lost-1");
    expect(moodOf(d, at, 4, "gomoku")!.line).toBe("mood-lost-2");
    expect(moodOf(d, at, 4, "gomoku")!.style).toContain("嘴硬");
  });
  it("被翻盘（她一度到过 ≤ −60）：comeback", () => {
    const m = moodOf(after(["you"], { lowest: -70 }), at, 1, "gomoku")!;
    expect(m.reason).toBe("comeback");
    expect(m.event).toContain("翻盘");
    expect(moodOf(after(["you"], { lowest: -50 }), at, 1, "gomoku")!.reason).toBe("lost");
  });
  it("她连赢 3、4 盘：得意；5 盘起、或者你认输了：收着点", () => {
    expect(moodOf(after(["her", "her"]), at, 1, "gomoku")).toBeNull();
    expect(moodOf(after(["her", "her", "her"]), at, 1, "gomoku")).toMatchObject({ reason: "smug", line: "mood-smug-1" });
    expect(moodOf(after(["her", "her", "her", "her", "her"]), at, 1, "gomoku")!.reason).toBe("soft");
    expect(moodOf(after(["her", "her", "her"], { resigned: true }), at, 3, "gomoku")).toMatchObject({ reason: "soft", line: "mood-soft-2" });
    expect(moodOf(after(["her", "her", "her", "her", "her"]), at, 1, "gomoku")!.style).toContain("不嘲笑");
  });
  it("和棋断掉连胜；平时照旧（上一盘她赢、没连够）", () => {
    expect(moodOf(after(["her", "her", "draw", "her"]), at, 1, "gomoku")).toBeNull();
    expect(moodOf(after(["draw"]), at, 1, "gomoku")).toBeNull();
  });
  it("隔太久（> 6 小时）不提；6 小时以内提", () => {
    const d = after(["you"]);
    expect(moodOf(d, d.last!.at + MOOD.staleMs + 1, 1, "gomoku")).toBeNull();
    expect(moodOf(d, d.last!.at + MOOD.staleMs - 60_000, 1, "gomoku")!.event).toContain("小时前");
  });
  it("指点局不算情绪；一局只提一次；换了一种棋事实里写上一局是什么棋", () => {
    expect(moodOf(after(["you"], { mode: "guide" }), at, 1, "gomoku")).toBeNull();
    const d = after(["you"]);
    expect(moodOf(d, at, 1, "xiangqi")!.event).toContain("上一盘五子棋");
    d.moodTold = d.last!.at;
    expect(moodOf(d, at, 1, "gomoku")).toBeNull();
  });
  it("事实不带比分、不说连胜连败的词", () => {
    const m = moodOf(after(["her", "her", "her"]), at, 1, "gomoku")!;
    expect(m.style).toContain("别报比分");
  });
  it("文件读回来一样；坏的扔掉", () => {
    const d = after(["you"], { key: { turn: 9, kind: "blunder", unit: "手" } });
    expect(parseAftermath(JSON.parse(JSON.stringify(d)))).toEqual(d);
    expect(() => parseAftermath({ v: 2 })).toThrow();
  });
});

// ── 回到桌面那句 ─────────────────────────────

const STILL: PluginStatus = { fullscreen: false, gameMode: false, dnd: false, focus: false, away: false };

describe("回到桌面那句：时机、上限", () => {
  const d0 = () => after(["you"], { key: { turn: 12, kind: "caught", unit: "手" } });
  it("关小窗时：这次下完的一局才排；开关关了、一局完了 30 分钟以上、说过的不排", () => {
    const d = d0();
    const done = d.last!.at;
    expect(deskDue(d, done + 60_000, true)).toBe("r0");
    expect(deskDue(d, done + 60_000, false)).toBeNull();
    expect(deskDue(d, done + DESK.freshMs + 1, true)).toBeNull();
    deskSaid(d, "r0", done + 2 * 60_000);
    expect(deskDue(d, done + 3 * 60_000, true)).toBeNull();
  });
  it("到点：全屏、打游戏、免打扰、专注、不在电脑前都不说；小窗又开了、开关关了不说", () => {
    const d = d0();
    const t = d.last!.at + 8 * 60_000;
    expect(deskCheck(d, "r0", t, { on: true, open: false, status: STILL })).toBe("ok");
    for (const k of ["fullscreen", "gameMode", "dnd", "focus"] as const) expect(deskCheck(d, "r0", t, { on: true, open: false, status: { ...STILL, [k]: true } })).toBe("quiet");
    expect(deskCheck(d, "r0", t, { on: true, open: false, status: { ...STILL, away: true } })).toBe("quiet");
    expect(deskCheck(d, "r0", t, { on: true, open: true, status: STILL })).toBe("open");
    expect(deskCheck(d, "r0", t, { on: false, open: false, status: STILL })).toBe("off");
    expect(deskCheck(d, "r9", t, { on: true, open: false, status: STILL })).toBe("stale");
  });
  it("每天最多 3 次，过了零点重新算", () => {
    const d = d0();
    const t = d.last!.at;
    for (let k = 0; k < DESK.perDay; k++) deskSaid(d, `x${k}`, t);
    expect(deskCheck(d, "r0", t, { on: true, open: false, status: STILL })).toBe("day");
    expect(deskCheck(d, "r0", t + 24 * H, { on: true, open: false, status: STILL })).toBe("ok");
  });
  it("台词：结果和关键一手（和棋不提那一手）", () => {
    expect(deskLine(d0().last!)).toEqual({ kind: "after-you-won-key", values: { game: "五子棋", turn: 12, unit: "手" } });
    expect(deskLine(after(["her"]).last!)).toEqual({ kind: "after-she-won", values: { game: "五子棋" } });
    expect(deskLine(after(["draw"], { key: { turn: 3, kind: "turn", unit: "手" } }).last!).kind).toBe("after-draw");
    expect(pickLine("after-you-won-key", { game: "五子棋", turn: 12, unit: "手" }, () => 0.9)!.say).toContain("第 12 手");
  });

  afterEach(() => vi.useRealTimers());
  it("计时：关小窗后 3–10 分钟说一次；又开了小窗就撤；全屏时到点不说、也不攒", () => {
    vi.useFakeTimers();
    const store = new AftermathStore(join(tmpDir("aft-"), "aftermath.json"), { report() {} });
    store.data = d0();
    let clock = store.data.last!.at + 60_000;
    let status = STILL;
    let open = false;
    const said: string[] = [];
    const t = deskTimer({ store, now: () => clock, rng: () => 0.5, on: () => true, open: () => open, status: () => status, say: (l) => (said.push(l.kind), true) });
    t.closed();
    expect(t.pending).toBe(true);
    const delay = DESK.minMs + 0.5 * (DESK.maxMs - DESK.minMs);
    vi.advanceTimersByTime(delay - 1);
    expect(said).toEqual([]);
    clock += delay;
    vi.advanceTimersByTime(1);
    expect(said).toEqual(["after-you-won-key"]);
    expect(store.data.desk).toMatchObject({ n: 1, said: "r0" });
    // 同一局不说第二次
    t.closed();
    expect(t.pending).toBe(false);
    // 又开了小窗：撤掉
    store.data = d0();
    clock = store.data.last!.at + 60_000;
    t.closed();
    open = true;
    t.opened();
    vi.advanceTimersByTime(DESK.maxMs);
    expect(said.length).toBe(1);
    // 全屏：到点不说，之后也不补
    open = false;
    status = { ...STILL, fullscreen: true };
    t.closed();
    vi.advanceTimersByTime(DESK.maxMs);
    status = STILL;
    vi.advanceTimersByTime(DESK.maxMs);
    expect(said.length).toBe(1);
  });
});

// ── 接进插件（五子棋）：ending 带关键一手、侧边栏「看那一手」、下一局开局的情绪、关小窗以后那句 ──────

function host(o: { now: () => number; status?: () => PluginStatus }) {
  const dir = tmpDir("board-games-aft-");
  const posts: any[] = [];
  const reacts: PluginReaction[] = [];
  const calls: { req: PluginTalkRequest; resolve(r: PluginTalkResult): void }[] = [];
  let onMsg: (d: unknown) => void = () => {};
  let onClosed: () => void = () => {};
  const h = {
    data: { dir, path: (n: string) => join(dir, n) },
    log: { info() {}, warn() {}, error() {} },
    windows: { post: (_: string, d: unknown) => (posts.push(d), true), onMessage: (_: string, fn: (d: unknown) => void) => ((onMsg = fn), () => {}), onClosed: (_: string, fn: () => void) => ((onClosed = fn), () => {}) },
    games: {
      onStart: () => () => {},
      onStop: () => () => {},
      record: () => false,
      round: () => {},
      raise: () => {},
      talk(req: PluginTalkRequest) {
        let resolve!: (r: PluginTalkResult) => void;
        const done = new Promise<PluginTalkResult>((r) => (resolve = r));
        calls.push({ req, resolve });
        return { id: `h${calls.length}`, done, cancel: () => resolve({ status: "cancelled" }) };
      },
      talkLeft: () => ({ round: 3, day: 78, dayMax: 100, low: false, ready: true, level: "normal" }),
      talkLevel: () => "normal",
      setTalkLevel() {},
      setContext() {},
      onChat: () => () => {},
      onOpenRecord: () => () => {},
      showCenter: () => true,
    },
    pet: { react: (r: PluginReaction) => (reacts.push(r), { said: r.say, via: "line", shown: true, spoken: true }) },
    status: { get: o.status ?? (() => STILL), onChange: () => () => {} },
    notifications: { addSource() {} },
    diary: { count() {} },
    problems: { report() {}, clear() {} },
    memory: { add() {} },
  } as unknown as CirraHost;
  const api = activate(h, { rng: () => 0, now: o.now });
  return { posts, reacts, calls, page: (m: unknown) => onMsg(m), close: () => onClosed(), api };
}

describe("接进插件（五子棋）", () => {
  const res = analyses(GAME);
  const PLIES = GAME.map((cell, j) => buildPly({ moves: GAME, k: j + 1, cell, before: res[j], after: res[j + 1], you: 1, note: j === 9 ? "win" : "search" }));
  const playOut = (f: ReturnType<typeof host>, result: "you" | "her") => {
    f.page({ type: "ready" });
    f.page({ type: "game-start", game: "gomoku", level: "normal", mode: "play", herColor: "white", by: "page" });
    GAME.forEach((cell, k) => {
      f.page({ type: "move", turn: k + 1, cell, by: k % 2 ? "her" : "you" });
      f.page({ type: "ply", ply: PLIES[k] });
    });
    f.page({ type: "game-end", game: "gomoku", level: "normal", mode: "play", result, resigned: false, moves: 10, yourMoves: 5, undos: 0, herColor: "white" });
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("ending 带关键一手的事实（不带分），叫不了模型时说 key-blunder；她说完侧边栏那句带「看那一手」", async () => {
    let clock = T0;
    const f = host({ now: () => clock });
    playOut(f, "her");
    const ending = f.calls.filter((c) => c.req.kind === "ending").at(-1)!;
    expect(ending.req.event).toContain("第 9 手主人下了 F8，是大错，局势从「局势差不多」变成「局势对她有利（她必胜）」；当时 J9 更好。");
    expect(ending.req.event).not.toMatch(/[+−]\d|局势分/);
    expect(ending.req.style).toContain("关键一手");
    // 对弈里只点出是第几手、不讲怎么了（讲道理只在问「为什么」、复盘、指点局里），字数收到 40
    expect(ending.req.style).toContain("别讲怎么了、为什么");
    expect(ending.req.fallback).toEqual({ kind: "key-blunder", values: { turn: 9, unit: "手" } });
    expect(ending.req.maxChars).toBe(40);
    ending.resolve({ status: "said", text: "第九手那里你没挡，自己看看。" });
    await flush();
    const said = f.posts.filter((p) => p.type === "her" && p.kind === "ending").at(-1);
    expect(said.see).toMatchObject({ turn: 9 });
    expect(typeof said.see.recordId).toBe("string");
    // 深算交来另一手：只更新「看那一手」，不再叫她
    const n = f.calls.length;
    const deep = f.api.deepKey(said.see.recordId, game([...calm, ["you", 1, 1], ["her", 1, 1], ["you", 30, -40]]), "手");
    expect(deep).toMatchObject({ turn: 7, source: "deep" });
    expect(f.posts.at(-1)).toEqual({ type: "key-move", recordId: said.see.recordId, turn: 7 });
    expect(f.calls.length).toBe(n);
  });

  it("没说出来（没有字）就不带「看那一手」", async () => {
    const f = host({ now: () => T0 });
    playOut(f, "her");
    f.calls.filter((c) => c.req.kind === "ending").at(-1)!.resolve({ status: "fallback", reason: "off" });
    await flush();
    expect(f.posts.filter((p) => p.type === "her" && p.kind === "ending" && p.see)).toEqual([]);
  });

  it("下一局开局：上一盘输给你（这一局她到过必胜，是被翻盘）→ 嘴硬那句、opening 里有上一盘的事；隔 6 小时以上照旧", () => {
    let clock = T0;
    const f = host({ now: () => clock });
    playOut(f, "you");
    clock += 5 * 60_000;
    f.page({ type: "game-start", game: "gomoku", level: "normal", mode: "play", herColor: "white", by: "page" });
    // 开局只说一句：嘴硬那句是 opening 的退路
    const op = f.calls.filter((c) => c.req.kind === "opening").at(-1)!.req;
    expect(op.fallback).toMatchObject({ kind: "mood-comeback-0" });
    expect(op.event).toContain("上一盘（5 分钟前）主人赢了她，而且是她一度明显占上风、被主人翻盘的。");
    expect(op.style).toContain("嘴硬");
    // 同一局不提第二次
    f.page({ type: "game-start", game: "gomoku", level: "normal", mode: "play", herColor: "white", by: "page" });
    expect(f.calls.filter((c) => c.req.kind === "opening").at(-1)!.req.fallback).toMatchObject({ kind: "open-normal" });

    let c2 = T0;
    const g = host({ now: () => c2 });
    playOut(g, "you");
    c2 += 7 * H;
    g.page({ type: "game-start", game: "gomoku", level: "normal", mode: "play", herColor: "white", by: "page" });
    expect(g.calls.filter((c) => c.req.kind === "opening").at(-1)!.req.fallback).toMatchObject({ kind: "open-normal" });
  });

  it("关小窗以后过一会儿在桌面上提一句；设置里关了不说", { timeout: 30_000 }, () => { // 全量并行时偶尔超过 5 秒
    vi.useFakeTimers();
    try {
      let clock = T0;
      const f = host({ now: () => clock });
      playOut(f, "you");
      f.close();
      clock += DESK.maxMs;
      vi.advanceTimersByTime(DESK.maxMs);
      expect(f.reacts.at(-1)!.line).toEqual({ kind: "after-you-won-key", values: { game: "五子棋", turn: 9, unit: "手" } });

      const g = host({ now: () => T0 });
      playOut(g, "you");
      g.page({ type: "prefs", prefs: { afterTalk: false } });
      const before = g.reacts.length;
      g.close();
      vi.advanceTimersByTime(DESK.maxMs);
      expect(g.reacts.length).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
});
