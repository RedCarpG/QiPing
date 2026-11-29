// 棋缘（docs/board-games/bond.md §3.1、§3.2、§3.6）：默契每一行、防刷、阶段、只升不降、坏文件、流水重算；她记下的事。
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BondStore,
  LIMITS,
  STAGES,
  addGame,
  addReview,
  bondView,
  comebackOf,
  emptyBond,
  gamePoints,
  markTold,
  openingNews,
  parseBond,
  recompute,
  stageFor,
  type BondData,
  type BondGame,
} from "../src/bond.js";
import { LEDGER, LedgerStore, emptyLedger, eventsOf, markRecalled, pickRecall, recallText, record, remove, settle } from "../src/ledger.js";

const DAY = 86_400_000;
const T0 = new Date(2026, 10, 1, 20, 0, 0).getTime();
let seq = 0;

/** 一局正常下完的五子棋（每局走子不同）。 */
function game(over: Partial<BondGame> = {}): BondGame {
  const n = ++seq;
  return {
    game: "gomoku",
    mode: "play",
    level: "normal",
    result: "her",
    resigned: false,
    turns: 30,
    yourMoves: 15,
    thinkMs: 15 * 6000,
    blunders: 1,
    goods: 0,
    undos: 0,
    scores: [],
    moves: [n % 225, (n * 7 + 1) % 225, ...Array.from({ length: 28 }, (_, k) => k + 30)],
    at: T0,
    ...over,
  };
}

const pointsOf = (d: BondData) => d.total;

describe("默契怎么攒（§3.1）", () => {
  it("下完一局 3，输赢、和一样", () => {
    for (const result of ["you", "her", "draw"] as const) {
      const d = emptyBond();
      d.firsts = ["game:gomoku", "win:gomoku:normal", "lost:gomoku:normal"];
      addGame(d, game({ result }));
      expect(pointsOf(d)).toBe(3);
    }
  });

  it("第一次：赢她（每种棋每一档一次）、第一次下完一种棋，各 3；她第一次赢你「认真」是 0 分的记号", () => {
    const d = emptyBond();
    const o = addGame(d, game({ result: "you" }));
    expect(o.firsts).toEqual(["win:gomoku:normal", "game:gomoku"]);
    expect(d.total).toBe(3 + 3 + 3);
    addGame(d, game({ result: "you", at: T0 + DAY }));
    expect(d.total).toBe(9 + 3);
    const o3 = addGame(d, game({ result: "her", at: T0 + 2 * DAY }));
    expect(o3.firsts).toEqual(["lost:gomoku:normal"]);
    expect(d.total).toBe(12 + 3);
    addGame(d, game({ result: "you", level: "hard", at: T0 + 3 * DAY }));
    expect(d.firsts).toContain("win:gomoku:hard");
    expect(d.total).toBe(15 + 6);
  });

  it("好棋每次 1、一局最多 2；翻盘 2", () => {
    const d = emptyBond();
    d.firsts = ["game:gomoku", "win:gomoku:normal"];
    addGame(d, game({ goods: 5 }));
    expect(d.total).toBe(3 + 2);
    const scores = [0, -20, -70, -40, 10, 30, 100];
    const o = addGame(d, game({ result: "you", scores, at: T0 + DAY }));
    expect(o.comeback).toEqual({ turn: 5 });
    expect(d.total).toBe(5 + 3 + 2);
  });

  it("翻盘：没到 −60、或者输了，都不算；和了算", () => {
    expect(comebackOf(game({ result: "you", scores: [0, -50, 20] }))).toBeNull();
    expect(comebackOf(game({ result: "her", scores: [0, -80, 20] }))).toBeNull();
    expect(comebackOf(game({ result: "draw", scores: [0, -80, null, -10] }))).toEqual({ turn: 2 });
  });

  it("复盘 2：停过 2 个转折点或者 60 秒，一局只算一次", () => {
    const d = emptyBond();
    expect(addReview(d, { recordId: "r1", points: 1, seconds: 30, at: T0 }).added).toBe(false);
    expect(addReview(d, { recordId: "r1", points: 2, seconds: 0, at: T0 }).added).toBe(true);
    expect(addReview(d, { recordId: "r1", points: 5, seconds: 300, at: T0 }).added).toBe(false);
    expect(addReview(d, { recordId: "r2", points: 0, seconds: 61, at: T0 }).added).toBe(true);
    expect(d.total).toBe(4);
  });

  it("每天递减：一天 10 盘只长前 6 盘的（3 全 + 3 半）", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 10].map(gamePoints)).toEqual([3, 3, 3, 1, 1, 1, 0, 0]);
    const d = emptyBond();
    d.firsts = ["game:gomoku", "lost:gomoku:normal"];
    for (let k = 0; k < 10; k++) addGame(d, game({ at: T0 + k * 60_000 }));
    expect(d.total).toBe(9 + 3);
    // 第二天重新数
    addGame(d, game({ at: T0 + DAY }));
    expect(d.total).toBe(15);
  });

  it("一天加起来最多 20", () => {
    const d = emptyBond();
    for (let k = 0; k < 6; k++) addGame(d, game({ goods: 2, result: "you", level: (["easy", "normal", "hard"] as const)[k % 3], at: T0 + k }));
    for (let k = 0; k < 5; k++) addReview(d, { recordId: `r${k}`, points: 3, seconds: 0, at: T0 + 10 });
    expect(d.total).toBe(LIMITS.dayCap);
    expect(d.today.points).toBe(20);
  });

  it("防刷：开局认输（不到 10 手）、乱点（每手 < 1.5 秒且大错 > 1/3）、和最近一局一样的不算", () => {
    const d = emptyBond();
    expect(addGame(d, game({ turns: 9, resigned: true })).why).toBe("short");
    expect(addGame(d, game({ yourMoves: 15, thinkMs: 15 * 1000, blunders: 6 })).why).toBe("spam");
    // 快但没乱下、乱下但不快：都算
    expect(addGame(d, game({ yourMoves: 15, thinkMs: 15 * 1000, blunders: 5 })).counted).toBe(true);
    expect(addGame(d, game({ yourMoves: 15, thinkMs: 15 * 2000, blunders: 9 })).counted).toBe(true);
    const g = game();
    expect(addGame(d, g).counted).toBe(true);
    expect(addGame(d, { ...g, at: T0 + DAY }).why).toBe("repeat");
    // 不算的局不长天数、不改连胜
    expect(d.days).toEqual(["2026-11-01"]);
  });

  it("一天 20 盘乱点 + 开局认输：默契不超过上限，也不长天数", () => {
    const d = emptyBond();
    for (let k = 0; k < 20; k++) {
      addGame(d, game({ yourMoves: 12, thinkMs: 12 * 400, blunders: 8, at: T0 + k * 30_000 }));
      addGame(d, game({ turns: 4, yourMoves: 2, resigned: true, at: T0 + k * 30_000 + 1 }));
    }
    expect(d.total).toBe(0);
    expect(d.days).toEqual([]);
    // 一天 20 盘正经下：也不超过 20
    const e = emptyBond();
    for (let k = 0; k < 20; k++) addGame(e, game({ goods: 2, result: k % 2 ? "you" : "her", at: T0 + k * 600_000 }));
    expect(e.total).toBeLessThanOrEqual(LIMITS.dayCap);
    expect(e.days.length).toBe(1);
  });

  it("第 100 盘是一次「第一次」", () => {
    const d = emptyBond();
    d.played = 99;
    d.firsts = ["game:gomoku", "lost:gomoku:normal"];
    expect(addGame(d, game()).firsts).toEqual(["games:100"]);
  });

  it("不衰减：两周不下，默契、阶段不变，开局时她只提一句「好久没下了」", () => {
    const d = emptyBond();
    addGame(d, game());
    const before = JSON.stringify(d);
    expect(openingNews(d, T0 + 13 * DAY).awayDays).toBeNull();
    expect(openingNews(d, T0 + 15 * DAY).awayDays).toBe(15);
    expect(JSON.stringify(d)).toBe(before);
  });
});

describe("阶段（§3.2）", () => {
  it("要默契且天数：一天刷到 30 也还是初识，第 3 天才到认得", () => {
    const d = emptyBond();
    d.total = 1000;
    expect(stageFor(d)).toBe(0);
    d.days = ["2026-11-01", "2026-11-02"];
    expect(stageFor(d)).toBe(0);
    d.days.push("2026-11-03");
    expect(stageFor(d)).toBe(1);
  });

  it("老对手还要双方各赢过对方一盘「认真」以上", () => {
    const d = emptyBond();
    d.total = 400;
    d.days = Array.from({ length: 30 }, (_, k) => `2026-10-${String(k + 1).padStart(2, "0")}`);
    expect(stageFor(d)).toBe(2);
    d.firsts = ["win:gomoku:easy", "lost:gomoku:normal"];
    expect(stageFor(d)).toBe(2);
    d.firsts.push("win:go:hard");
    expect(stageFor(d)).toBe(3);
  });

  it("只升不降；到了一段记日子，下一次开局她说一句、解锁的进「最近解锁的」", () => {
    const d = emptyBond();
    d.firsts = ["game:gomoku", "lost:gomoku:normal"];
    let up: number | null = null;
    let k = 0;
    for (; k < 10 && up === null; k++) up = addGame(d, game({ goods: 2, at: T0 + k * DAY })).stageUp;
    expect(up).toBe(1);
    expect(k).toBe(6);
    expect(d.stages.map((s) => s.stage)).toEqual([1]);
    expect(openingNews(d, T0 + k * DAY).stage).toBe(1);
    expect(bondView(d).unlocked).toEqual([]);
    markTold(d, 1, T0 + k * DAY);
    expect(openingNews(d, T0 + k * DAY).stage).toBeNull();
    expect(bondView(d)).toMatchObject({ name: "熟识", line: STAGES[1].line, unlocked: [expect.stringContaining("旧事")], more: true });
    // 默契被改小了（比如手改了文件）阶段也不掉
    d.total = 0;
    expect(stageFor(d)).toBe(1);
  });

  it("「她和你」页的东西里没有数", () => {
    const d = emptyBond();
    d.total = 77;
    expect(JSON.stringify(bondView(d))).not.toMatch(/77|total|points/);
  });
});

describe("存（§3.6）", () => {
  const dir = () => tmpDir("bond-");

  it("存了再读一样；流水重算对得上", () => {
    const p = join(dir(), "bond.json");
    const s = new BondStore(p, { report: () => {} });
    for (let k = 0; k < 12; k++) addGame(s.data, game({ goods: 1, result: k % 3 ? "her" : "you", at: T0 + k * DAY, scores: k === 4 ? [-80, 10] : [] }));
    addReview(s.data, { recordId: "x", points: 3, seconds: 0, at: T0 });
    s.save();
    const again = new BondStore(p, { report: () => {} });
    expect(again.data).toEqual(s.data);
    expect(recompute(again.data)).toMatchObject({ ok: true, total: s.data.total });
  });

  it("流水满了：丢掉的记进 carry，重算还是对得上", () => {
    const d = emptyBond();
    for (let k = 0; k < LIMITS.flow + 300; k++) addGame(d, game({ at: T0 + k * DAY }));
    expect(d.flow.length).toBe(LIMITS.flow);
    expect(d.carry).toBeGreaterThan(0);
    expect(recompute(d).ok).toBe(true);
  });

  it("默契和流水对不上：照流水的改，记一行", () => {
    const p = join(dir(), "bond.json");
    const d = emptyBond();
    addGame(d, game({ result: "you" }));
    writeFileSync(p, JSON.stringify({ ...d, total: 999 }));
    const warns: string[] = [];
    const s = new BondStore(p, { report: () => {}, warn: (t) => warns.push(t) });
    expect(s.data.total).toBe(9);
    expect(warns[0]).toMatch(/对不上/);
  });

  it("坏文件放到一边、⚠ 一行、从头开始", () => {
    const folder = dir();
    const p = join(folder, "bond.json");
    writeFileSync(p, "{ 这不是 json");
    const reports: string[] = [];
    const s = new BondStore(p, { report: (t, h) => reports.push(`${t} | ${h}`), now: () => 123 });
    expect(s.data).toEqual(emptyBond());
    expect(existsSync(p)).toBe(false);
    expect(readdirSync(folder)).toEqual(["bond.json.bad-123"]);
    expect(reports[0]).toMatch(/棋缘（bond\.json）读不出来.*bond\.json\.bad-123/);
    // 版本比这份代码新（降级、从新版本导入）：不当坏文件，不改名、不存（不然第一次存盘就清零了）
    const newer = JSON.stringify({ v: 9, flow: [] });
    writeFileSync(p, newer);
    const n = new BondStore(p, { report: (t) => reports.push(t), now: () => 456 });
    expect(reports.at(-1)).toMatch(/棋缘（bond\.json）是新版本的棋枰存的/);
    expect(n.save()).toBe(false);
    expect(readdirSync(folder).sort()).toEqual(["bond.json", "bond.json.bad-123"]);
    expect(readFileSync(p, "utf8")).toBe(newer);
    // ledger 同样
    const lp = join(folder, "ledger.json");
    writeFileSync(lp, "[]");
    const l = new LedgerStore(lp, { report: (t) => reports.push(t), now: () => 789 });
    expect(l.data).toEqual(emptyLedger());
    expect(reports.at(-1)).toMatch(/旧事（ledger\.json）读不出来/);
  });

  it("读的时候查外来的数据：坏的条目丢掉", () => {
    const d = parseBond({ v: 1, flow: [{ at: 1, ev: "game", pts: 3 }, { at: "x", ev: "game" }, { at: 2, ev: "hack", pts: 1e9 }], total: 3, stage: 99, days: ["2026-11-01", "nope"] });
    expect(d.flow.length).toBe(1);
    expect(d.stage).toBe(STAGES.length - 1);
    expect(d.days).toEqual(["2026-11-01"]);
  });

  it("清掉棋缘：回到初识", () => {
    const p = join(dir(), "bond.json");
    const s = new BondStore(p, { report: () => {} });
    s.data.stage = 3;
    s.reset();
    expect(JSON.parse(readFileSync(p, "utf8"))).toMatchObject({ stage: 0, total: 0, flow: [] });
  });
});

describe("她记下的事（§3.3）", () => {
  const counted = (g: BondGame, d = emptyBond()) => ({ g, out: addGame(d, g), d });

  it("恩：第一次在「认真 / 全力」赢她；零大错的胜局；连输还接着下（她嘴上不说）", () => {
    const { g, out } = counted(game({ result: "you", level: "hard" }));
    expect(eventsOf(g, out).map((e) => [e.kind, e.text])).toEqual([["en", "你第一次在「全力以赴」赢她"]]);
    const d = emptyBond();
    d.firsts = ["win:gomoku:normal", "game:gomoku"];
    const c = counted(game({ result: "you", blunders: 0 }), d);
    expect(eventsOf(c.g, c.out)[0]).toMatchObject({ kind: "en", key: "clean" });
    const e = emptyBond();
    e.streak = { gomoku: { you: 0, her: 3 } };
    e.firsts = ["game:gomoku", "lost:gomoku:normal"];
    const k = counted(game(), e);
    expect(eventsOf(k.g, k.out).find((x) => x.key === "kept-on")).toMatchObject({ kind: "en", quiet: true, text: "你连输了 3 盘还接着下" });
  });

  it("仇：翻盘、你连赢 3 盘；趣：悔 6 次、必胜却认输、她连赢 3 盘", () => {
    const d = emptyBond();
    d.firsts = ["win:gomoku:normal", "game:gomoku", "lost:gomoku:normal"];
    const a = counted(game({ result: "you", scores: [-70, -30, 5] }), d);
    expect(eventsOf(a.g, a.out).map((e) => e.text)).toContain("第 3 手翻盘，她到现在不服");
    d.streak = { gomoku: { you: 2, her: 0 } };
    const b = counted(game({ result: "you" }), d);
    expect(eventsOf(b.g, b.out).map((e) => e.text)).toContain("你连赢了她 3 盘");
    const c = counted(game({ undos: 7, resigned: true, scores: [10, 100] }), d);
    expect(eventsOf(c.g, c.out).map((e) => [e.kind, e.text])).toEqual([
      ["qu", "你一局悔了 7 次棋"],
      ["qu", "你下了必胜却认输"],
    ]);
    d.streak = { gomoku: { you: 0, her: 2 } };
    const h = counted(game(), d);
    expect(eventsOf(h.g, h.out).map((e) => e.text)).toContain("她连赢了你 3 盘");
  });

  it("不算的局不记；让着你、指导里的连胜不算", () => {
    const { g, out } = counted(game({ turns: 5, undos: 9 }));
    expect(eventsOf(g, out)).toEqual([]);
    const d = emptyBond();
    d.streak = { gomoku: { you: 2, her: 0 } };
    const e = counted(game({ result: "you", level: "easy" }), d);
    expect(eventsOf(e.g, e.out).some((x) => x.key.startsWith("streak"))).toBe(false);
  });

  it("同一种事 7 天内只记一次；最多 100 条，满了丢最旧的「趣」", () => {
    const l = emptyLedger();
    const ev = [{ kind: "qu" as const, key: "undos", text: "你一局悔了 6 次棋" }];
    expect(record(l, ev, { at: T0, game: "gomoku" }).length).toBe(1);
    expect(record(l, ev, { at: T0 + 6 * DAY, game: "gomoku" }).length).toBe(0);
    expect(record(l, ev, { at: T0 + 8 * DAY, game: "gomoku" }).length).toBe(1);
    for (let k = 0; k < LEDGER.max; k++) record(l, [{ kind: "chou", key: `c${k}`, text: "仇" }], { at: T0 + k, game: "gomoku" });
    expect(l.items.length).toBe(LEDGER.max);
    expect(l.items.filter((x) => x.kind === "qu").length).toBe(0);
  });

  it("每局最多提一件、1/3 的机会；同种棋、最近的优先；最近 5 局提过的、嘴上不说的、删了的、过去了的不挑", () => {
    const l = emptyLedger();
    record(l, [{ kind: "chou", key: "comeback", text: "第 31 手翻盘，她到现在不服" }], { at: T0, game: "gomoku", rec: "r1" });
    record(l, [{ kind: "en", key: "first-win-hard", text: "你第一次在「全力以赴」赢她" }], { at: T0 + DAY, game: "go" });
    record(l, [{ kind: "en", key: "kept-on", text: "你连输了 3 盘还接着下", quiet: true }], { at: T0 + 2 * DAY, game: "gomoku" });
    expect(pickRecall(l, "gomoku", () => 0.5)).toBeNull();
    const x = pickRecall(l, "gomoku", () => 0.1);
    expect(x?.key).toBe("comeback");
    markRecalled(l, x!.id, T0 + 3 * DAY);
    // 接下来 4 局只剩围棋那件
    for (let k = 0; k < 4; k++) expect(pickRecall(l, "gomoku", () => 0)?.key).toBe("first-win-hard");
    expect(pickRecall(l, "gomoku", () => 0)?.key).toBe("comeback");
    expect(recallText(l.items[1], "gomoku").state).toMatch(/^可以提的一件旧事（围棋）：11-02 你第一次在「全力以赴」赢她/);
    expect(remove(l, x!.id)).toBe(true);
    record(l, [{ kind: "qu", key: "welsh", text: "你赖了赌注", crack: true }], { at: T0 + 9 * DAY, game: "gomoku" });
    settle(l);
    expect(pickRecall(l, "gomoku", () => 0)?.key).toBe("first-win-hard");
  });

  it("存了再读一样；坏的条目丢掉", () => {
    const p = join(tmpDir("ledger-"), "ledger.json");
    const s = new LedgerStore(p, { report: () => {} });
    record(s.data, [{ kind: "chou", key: "comeback", text: "第 31 手翻盘，她到现在不服" }], { at: T0, game: "gomoku", rec: "r1" });
    s.save();
    expect(new LedgerStore(p, { report: () => {} }).data).toEqual(s.data);
    writeFileSync(p, JSON.stringify({ v: 1, items: [{ id: "m1", at: 1, kind: "evil", text: "x", game: "gomoku" }, { id: "m9", at: 1, kind: "en", text: "x", game: "go" }] }));
    const r = new LedgerStore(p, { report: () => {} }).data;
    expect(r.items.map((x) => x.id)).toEqual(["m9"]);
    expect(r.seq).toBe(9);
  });
});

describe("改名（wording.md）：存的数据不改键名，旧文件照读", () => {
  it("bond.json 存的是阶段的序号、解锁的 id：旧文件读出来阶段叫「熟识」、解锁的叫「提旧事」", () => {
    const d = parseBond({ v: 1, total: 40, stage: 1, told: 1, stages: [{ stage: 1, at: T0 }], unlocked: [{ id: "recall", at: T0 }], firsts: [], flow: [], recent: [] });
    expect(bondView(d)).toMatchObject({ name: "熟识", unlocked: ["提旧事：开局时她偶尔提一件旧事"] });
    expect(STAGES.map((s) => s.name)).toEqual(["初识", "熟识", "棋友", "老对手", "知己"]);
  });

  it("ledger.json 存的是 kind 的键（en / chou / qu / shi）：旧文件里的「她教你」「她笑你」显示成「师」「趣」", async () => {
    const { ledgerView, parseLedger } = await import("../src/ledger.js");
    const items = [
      { id: "m1", at: T0, kind: "shi", key: "graduate", text: "你连着三盘指导没让她拦过", game: "gomoku" },
      { id: "m2", at: T0, kind: "qu", key: "undo-6", text: "一局悔了 6 次", game: "gomoku" },
    ];
    const d = parseLedger({ v: 1, items, seq: 2, recalled: [] });
    expect(ledgerView(d).map((x) => x.tag).sort()).toEqual(["师", "趣"]);
    // 拼好存下的字里的旧名字读的时候换掉
    expect(ledgerView(d).find((x) => x.id === "m1")!.text).toBe("你连着三盘指点没让她拦过");
    const old = parseLedger({ v: 1, seq: 2, recalled: [], items: [
      { id: "m3", at: T0, kind: "en", key: "first-win-hard", text: "你第一次在「全力」赢她", game: "xiangqi" },
      { id: "m4", at: T0, kind: "en", key: "clean", text: "你一局零大错赢了她（让着你）", game: "gomoku" },
    ] });
    expect(old.items.map((x) => x.text)).toEqual(["你第一次在「全力以赴」赢她", "你一局零大错赢了她（手下留情）"]);
  });
});
