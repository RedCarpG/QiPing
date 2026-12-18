// 象棋 X3（docs/xiangqi.md §7）：复盘转折点挑选、杀法回放、pv 摆出来；开局库补全和开局名；Q2 开局起名库补全后旧名还认；
// 导出棋谱（中文记谱、ICCS 格式 PGN）再读回来一样；让子她提议；复盘讲解的字。
import { describe, expect, it } from "vitest";
import { buildPly, type Raw } from "../web/xiangqi-analysis.js";
import { LINES, STAGES, X1_ICCS, bookDepth, buildBook, inX1Book, openingName } from "../web/xiangqi-book.js";
import { parsePgn, toPgn, toText } from "../web/xiangqi-export.js";
import { lineGhosts, lossWords, mateReplay, xqPlyLine, xqPointLabel, xqTurningPoints } from "../web/xiangqi-review.js";
import { BLACK, Game, Position, RED, START_FEN, handicapFen, iccs, parseIccs } from "../web/xiangqi-rules.js";
import { countOpening, giveName, namedOf, openingOf } from "../src/openings-name.js";
import { emptyBond } from "../src/bond.js";
import { hcOfferOf, hcRunNext, parseRaw, type HcRun } from "../src/xiangqi.js";
import { xqMateText, xqPointFits, xqPointPlain, xqPointText, xqSummaryText } from "../src/xiangqi-review.js";
import type { XqView } from "../src/xiangqi-talk-text.js";
import { addXqGame, emptyStyle, xqNotesLines } from "../src/style-notes.js";
import { rng } from "./helpers.js";
import { toChinese as toCn } from "../web/xiangqi-notation.js";

const I = (s: string) => s.split(" ").map(parseIccs);

/**
 * 一盘真下出来的（红随手走、黑用全力那档；分是分析一步步算的，生成脚本不进 git）：红第 15 步车九平八送车（炮2进3 吃）、
 * 第 23 步炮八进四、第 25 步马五进三又各丢一子；她第 39 步起有杀，第 44 步马6进4 双将杀。
 */
const GAME = I(
  "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0 h6h0 a9b9 g3g4 g5g4 h0h6 g7f5 b2b6 f5h6 e1g2 b9b6 e2e6 c7e6 c2a1 b6b1 e3e4 b1a1 g2e1 a1d1 e1g2 d1d0 e0e1 e6d4 e4e5 d4f3 e1f1 h7f7 e5f5 f3d2",
);
const SCORES = [1, 1, 1, 3, 2, 25, 2, 13, 4, 14, -14, 3, 1, 11, -81, -81, -98, -98, -98, -98, -98, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -99, -100, -100, -100, -100, -100, -100];
const LOSSES = [6, 0, 0, 8, 6, 92, 95, 45, 38, 40, 113, 67, 3, 0, 499, 0, 438, 0, 74, 0, 0, 0, 840, 0, 512, 0, 174, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

describe("复盘：转折点", () => {
  const pts = xqTurningPoints({ startFen: START_FEN, moves: GAME, scores: SCORES, losses: LOSSES, you: RED });

  it("你损失 ≥ 150 分的几步是大错；她吃大子、她的杀开始的那一步是灰的；最多 8 个，按步数排", () => {
    expect(pts.length).toBeLessThanOrEqual(8);
    expect(pts.map((p) => p.turn)).toEqual([...pts.map((p) => p.turn)].sort((a, b) => a - b));
    const bad = pts.filter((p) => p.kind === "bad").map((p) => p.turn);
    expect(bad).toEqual(expect.arrayContaining([15, 23, 25]));
    // 第 17 步损失 438 分也是大错，但只留 8 个、分量小的让出去（第 17 步挤不进前 8 也行，进了就得是大错）
    for (const p of pts) if (p.kind === "bad") expect(LOSSES[p.turn - 1]).toBeGreaterThanOrEqual(150);
    // 第 16 步炮2进3 吃车：吃大子
    expect(pts).toContainEqual(expect.objectContaining({ turn: 16, kind: "take" }));
    // 第 39 步起她有杀（局势分第一次到 −100）
    expect(pts).toContainEqual(expect.objectContaining({ turn: 39, kind: "mate" }));
    // 大错、好棋只会是你的步（红：单数步）
    for (const p of pts) if (p.kind === "bad" || p.kind === "good") expect(p.turn % 2).toBe(1);
  });

  it("好棋：没亏、局势分涨 ≥ 15；抽将；弃子（净送马炮以上而分没掉）", () => {
    // 摆一个能抽将的局面：红车在 e 线后面藏着炮，炮走开就将军、还捉着黑车
    const moves = I("h2e2 h9g7 h0g2 i9h9");
    const s = xqTurningPoints({ startFen: START_FEN, moves, scores: [2, 2, 20, 18], losses: [0, 0, 0, 0], you: RED });
    expect(s).toEqual([{ turn: 3, kind: "good", weight: 18 * 8 }]);
    // 没算的步（null）不算转折点
    expect(xqTurningPoints({ startFen: START_FEN, moves, scores: [null, null, null, null], losses: [null, null, null, null], you: RED })).toEqual([]);
  });

  it("执黑：你的步是双数步", () => {
    const s = xqTurningPoints({ startFen: START_FEN, moves: GAME, scores: SCORES.map((x) => -x), losses: LOSSES, you: BLACK });
    for (const p of s) if (p.kind === "bad" || p.kind === "good") expect(p.turn % 2).toBe(0);
  });

  it("插件和页面挑的一样（同一个函数、同一份记录）：讲之前对一遍种类", () => {
    const pos = new Position(START_FEN);
    for (const m of GAME.slice(0, 14)) pos.make(m);
    const raw = (move: number, score: number): Raw => ({ score, mate: 0, depth: 6, best: [{ move, score }], pv: [move] });
    const p15 = buildPly({ pos, move: GAME[14], by: "you", turn: 15, before: raw(parseIccs("h6g6"), 40), after: raw(GAME[15], 460), you: RED });
    expect(xqPointFits("bad", p15)).toBe(true);
    const p16 = { ...p15, by: "her" as const };
    expect(xqPointFits("bad", p16)).toBe(false);
    expect(xqPointFits("take", p16)).toBe(true);
  });
});

describe("复盘：杀法回放、pv 摆出来", () => {
  it("将死的一局：从赢的一方连将（或者一直有杀）那一步摆到最后，认得杀形", () => {
    const r = mateReplay({ startFen: START_FEN, moves: GAME, scores: SCORES, you: RED })!;
    expect(r).toMatchObject({ to: 44, shape: "double", winner: BLACK });
    // 你第 39 步兵五进一以后她一直有杀：从她第 40 步摆（第 39 步以后的局面）
    expect(r.from).toBe(39);
    expect(mateReplay({ startFen: START_FEN, moves: GAME.slice(0, 40), scores: SCORES })).toBeNull();
  });

  it("把一串着法摆出来：落点标 1 2 3，走开了的子不标；走不通的停住", () => {
    const pos = new Position(START_FEN);
    const r = lineGhosts(pos, I("h2e2 h9g7 e2e6 g7e6"));
    expect(r.moves.length).toBe(4);
    // 炮五进四吃中卒（落点 e6）被马7进5 吃回：e6 上标的是第 4 步
    expect(r.ghosts.at(-1)).toEqual({ s: parseIccs("g7e6") >> 7, n: 4 });
    // 炮二平五落在 e2、马8进7 落在 g7，后来都走开了：只剩第 4 步
    expect(r.ghosts).toEqual([{ s: parseIccs("g7e6") >> 7, n: 4 }]);
    expect(lineGhosts(pos, I("h2e2 h9g7")).ghosts.map((x) => x.n)).toEqual([1, 2]);
    expect(lineGhosts(pos, I("h2e2 a0a5")).moves.length).toBe(1);
  });

  it("列表里那一行、不是转折点的那一步", () => {
    expect(xqPointLabel({ turn: 15, text: "车九平八", by: "you", kind: "bad", loss: 499 })).toBe("第 15 步 车九平八 · 大错（亏了差不多一个马（炮））");
    expect(xqPointLabel({ turn: 39, text: "马5进4", by: "her", kind: "mate", score: -100 })).toBe("第 39 步她 马5进4 · 她有杀了");
    expect(xqPointLabel({ turn: 16, text: "炮2进3", by: "her", kind: "take", captured: 5, capName: "车" })).toBe("第 16 步她 炮2进3 · 吃车");
    expect(xqPlyLine({ turn: 1, text: "炮二平五", by: "you", labels: ["center"], loss: 6, grade: "ok", mate: 0 })).toBe("第 1 步 炮二平五 · 架中炮 · 好");
    expect(xqPlyLine({ turn: 2, text: "马8进7", by: "her", labels: ["knightOut"], loss: 0, grade: "ok", mate: 0 })).toBe("第 2 步她 马8进7 · 跳马");
  });
});

describe("开局库补全、开局名", () => {
  it("每一路走得通、中文记谱和 ICCS 对得上；X1 那 21 路原样留着", () => {
    const { errors } = buildBook();
    expect(errors).toEqual([]);
    expect(LINES.length).toBeGreaterThanOrEqual(34);
    expect(X1_ICCS.length).toBe(21);
    expect(X1_ICCS[0]).toBe("h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 h7i7 h6g6 i7i8 b0c2 d9e8 a0a1 i8g8 g6f6 g7h5");
    for (const [, name] of STAGES) expect(name.length).toBeGreaterThan(1);
    // 名字不重
    expect(new Set(LINES.map((l) => l[0])).size).toBe(LINES.length);
  });

  it("常见布局叫得出名字（按局面认：换着法次序、左右对称都认）", () => {
    expect(openingName(I("h2e2"))).toBe("中炮");
    expect(openingName(I("b2e2"))).toBe("中炮"); // 炮八平五
    expect(openingName(I("h2e2 h9g7 h0g2 i9h9 i0h0 b9c7"))).toBe("中炮对屏风马");
    // 换个次序：先马2进3、再车9平8，走到同一个局面
    expect(openingName(I("h2e2 b9c7 h0g2 h9g7 i0h0 i9h9"))).toBe("中炮对屏风马");
    expect(openingName(I("h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6"))).toBe("中炮过河车对屏风马");
    expect(openingName(I("h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 b0c2"))).toBe("中炮七路马对屏风马");
    // 库里没有的次序走到的局面：名字停在上一个认得的
    expect(openingName(I("h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 b0c2"))).toBe("中炮对屏风马");
    expect(openingName(I("h2e2 h9g7 h0g2 b7f7"))).toBe("中炮对反宫马");
    expect(openingName(I("h2e2 h7e7"))).toBe("顺炮");
    expect(openingName(I("h2e2 b7e7"))).toBe("中炮对列炮");
    expect(openingName(I("c3c4"))).toBe("仙人指路");
    expect(openingName(I("c3c4 b7c7"))).toBe("仙人指路对卒底炮");
    expect(openingName(I("g3g4"))).toBe("仙人指路"); // 兵三进一（对称）
    expect(openingName(I("g0e2"))).toBe("飞相局");
    expect(openingName(I("g0e2 h7e7"))).toBe("飞相对左中炮");
    expect(openingName(I("h0g2"))).toBe("起马局");
    expect(openingName(I("h2d2"))).toBe("过宫炮");
    // 走出库以后名字停在最后一个在库里的局面
    expect(openingName(I("h2e2 h9g7 a3a4"))).toBe("中炮对进马");
    expect(openingName(I("a3a4"))).toBeNull();
    expect(bookDepth(I("h2e2 h9g7 a3a4"))).toBe(2);
  });

  it("X1 的库还查得到（Q2 起名用），新加的那几路不在里面", () => {
    const p = new Position(START_FEN);
    expect(inX1Book(p, parseIccs("h2e2"))).toBe(true);
    expect(inX1Book(p, parseIccs("e3e4"))).toBe(false); // 中兵局是 X3 加的
    for (const m of I("h2e2 h9g7 h0g2 b7f7 i0h0 b9c7 g3g4 i9h9 b0a2 c6c5")) p.make(m);
    expect(inX1Book(p, parseIccs("b2c2"))).toBe(false); // 五七炮对反宫马的第 11 步
  });
});

describe("棋缘 Q2：开局起名和补全后的库对齐", () => {
  // 五七炮对反宫马：X1 的库里第 11 步（炮八平七）出谱，是「你的变化」；X3 补全以后这是标准开局
  const game = { you: "red", moves: I("h2e2 h9g7 h0g2 b7f7 i0h0 b9c7 g3g4 i9h9 b0a2 c6c5 b2c2 a6a5") };

  it("标准开局按现在的库叫原名，以前起的名字照旧找得到（alias）", () => {
    const o = openingOf("xiangqi", game)!;
    expect(o.std).toBe("五七炮对反宫马");
    expect(o.key).toBe("xiangqi:std:五七炮对反宫马");
    expect(o.alias).toMatch(/^xiangqi:红:/);
    // 以前（X1 的库）这一路攒够了次数、起了名
    const list = emptyBond().openings;
    list.push({ key: o.alias!, game: "xiangqi", n: 3, desc: "象棋 · 你执红，中炮对反宫马里第 6 回合换了一步" });
    giveName(list, list[0], { ...o, std: undefined, key: o.alias!, template: "中炮架炮" }, "这路我叫它「五七连环」", 1);
    expect(namedOf(list, o.key, o.alias)?.name).toBe("五七连环");
    // 标准开局不再攒次数
    expect(countOpening(list, o)).toEqual({ entry: null, due: false });
  });

  it("你自己出谱的：key 还按 X1 的库算（老数据对得上）", () => {
    const mine = openingOf("xiangqi", { you: "red", moves: I("h2e2 h9g7 a3a4 i9h9") })!;
    expect(mine.std).toBeUndefined();
    expect(mine.key).toMatch(/^xiangqi:红:/);
    expect(mine.at).toBe(3);
    expect(mine.template).toBe("中炮挺兵");
    // 新库也不认识的出谱：和以前一样
    const again = openingOf("xiangqi", { you: "red", moves: I("h2e2 h9g7 a3a4 i9h9 a4a5") })!;
    expect(again.key).toBe(mine.key);
  });
});

describe("导出棋谱", () => {
  const meta = { game: "xiangqi", mode: "play", level: "normal", you: "red", result: "her" as const, reason: "mate", turns: GAME.length, startedAt: new Date(2026, 10, 17, 21, 40).getTime() };

  it("PGN（ICCS）写出去再读回来一样：着法、结果、标签", () => {
    const pgn = toPgn(meta, GAME);
    expect(pgn).toContain('[Format "ICCS"]');
    expect(pgn).toContain('[Result "0-1"]');
    expect(pgn).toContain('[Red "我"]');
    expect(pgn).toContain('[Opening "中炮过河车对屏风马左马盘河"]');
    expect(pgn).toMatch(/^1\. H2-E2 H9-G7 2\. H0-G2 I9-H9/m);
    const back = parsePgn(pgn);
    expect(back.moves).toEqual(GAME);
    expect(back.fen).toBe(START_FEN);
    expect(back.result).toBe("0-1");
    expect(back.tags.Date).toBe("2026.11.17");
    for (const line of pgn.split("\n")) expect(line.length).toBeLessThanOrEqual(80);
  });

  it("随机下的几盘、让子局、让先（黑先走）都读得回来", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const r = rng(seed);
      const kind = (["none", "knight", "rookKnight", "first", "knights", "rook"] as const)[seed - 1];
      const fen = kind === "none" ? START_FEN : handicapFen(kind, seed % 2 ? RED : BLACK);
      const g = new Game({ fen });
      while (!g.over && g.moves.length < 80) {
        const l = g.legalMoves();
        g.play(l[Math.floor(r() * l.length)]);
      }
      const m = { ...meta, ...(fen !== START_FEN ? { fen, xqHandicap: kind, giver: "her" as const } : {}), result: null };
      const back = parsePgn(toPgn(m, g.moves));
      expect(back.moves.map(iccs)).toEqual(g.moves.map(iccs));
      expect(back.fen).toBe(fen);
      expect(back.result).toBe("*");
    }
  });

  it("别的软件写的 PGN（带注释、变着、小写着法）也认；走不通的丢错", () => {
    const text = '[Game "Chinese Chess"]\n[Format "ICCS"]\n\n1. h2-e2 {中炮} h9-g7 (1... h7-e7 2. h0-g2) 2. H0G2 ; 跳马\n I9-H9 *\n';
    expect(parsePgn(text).moves.map(iccs)).toEqual(["h2e2", "h9g7", "h0g2", "i9h9"]);
    expect(() => parsePgn("1. H2-E2 H2-E2")).toThrow(/第 2 步/);
  });

  it("中文记谱的文本：头几行（日期、玩法、开局、结果），一回合一行", () => {
    const t = toText({ ...meta, xqHandicap: undefined }, GAME);
    const lines = t.split("\n");
    expect(lines[0]).toBe("象棋 · 2026-11-17 21:40");
    expect(lines[1]).toBe("对弈（认真下） · 你执红");
    expect(lines[2]).toBe("开局：中炮过河车对屏风马左马盘河");
    expect(lines[3]).toBe("结果：她胜（将死） · 一共 44 步");
    expect(lines[5]).toBe("  1. 炮二平五 马8进7");
    expect(lines[26]).toBe(" 22. 兵五平四 马6进4");
    const hc = toText({ ...meta, fen: handicapFen("first", RED), xqHandicap: "first", giver: "her", you: "black", result: null }, [parseIccs("b9c7")]);
    expect(hc).toContain("她让你先");
    expect(hc).toContain("  1. …… 马2进3");
  });
});

describe("让子她提议", () => {
  const end = (result: "you" | "her" | "draw", o: Partial<{ handicap: "none" | "knight" | "knights" | "first"; giver: "her" | "you"; mode: string; level: string }> = {}) => ({
    mode: o.mode ?? "play",
    level: o.level ?? "normal",
    handicap: o.handicap ?? "knight",
    giver: o.giver ?? ("her" as const),
    result,
  });
  const run = (...results: ("you" | "her" | "draw")[]) => results.reduce<HcRun | null>((r, x) => hcRunNext(r, end(x)), null);

  it("同一难度、同一种让子连赢 3 局：她提议少让（让单马 → 不让）", () => {
    expect(hcOfferOf(run("you", "you"), { mode: "play", level: "normal", handicap: "knight", giver: "her" })).toBeNull();
    const o = hcOfferOf(run("her", "you", "you", "you"), { mode: "play", level: "normal", handicap: "knight", giver: "her" });
    expect(o).toEqual({ handicap: "none", giver: "her", dir: "less", line: "xq-hc-less", what: "一匹马" });
  });

  it("连输 3 局：她提议多让一档（让单马 → 让双马；不让 → 让单马）", () => {
    expect(hcOfferOf(run("her", "her", "her"), { mode: "play", level: "normal", handicap: "knight", giver: "her" })).toMatchObject({ handicap: "knights", giver: "her", dir: "more", line: "xq-hc-more", what: "两匹马" });
    const r = ["her", "her", "her"].reduce<HcRun | null>((x, y) => hcRunNext(x, end(y as "her", { handicap: "none" })), null);
    expect(hcOfferOf(r, { mode: "play", level: "normal", handicap: "none", giver: "her" })).toMatchObject({ handicap: "knight", giver: "her", what: "一匹马" });
  });

  it("不让子还连赢 3 局：她想要你让她一匹马；你让她还连输：她说少让一点", () => {
    const r = ["you", "you", "you"].reduce<HcRun | null>((x, y) => hcRunNext(x, end(y as "you", { handicap: "none" })), null);
    expect(hcOfferOf(r, { mode: "play", level: "normal", handicap: "none", giver: "her" })).toMatchObject({ handicap: "knight", giver: "you", line: "xq-hc-you-more" });
    const r2 = ["her", "her", "her"].reduce<HcRun | null>((x, y) => hcRunNext(x, end(y as "her", { handicap: "knights", giver: "you" })), null);
    expect(hcOfferOf(r2, { mode: "play", level: "normal", handicap: "knights", giver: "you" })).toMatchObject({ handicap: "knight", giver: "you", line: "xq-hc-you-less", what: "两匹马" });
  });

  it("和棋断开；换了难度、让子不算一串；指导、让先不算", () => {
    expect(run("you", "you", "draw", "you")?.n).toBe(1);
    expect(hcOfferOf(run("you", "you", "you"), { mode: "play", level: "hard", handicap: "knight", giver: "her" })).toBeNull();
    expect(hcRunNext(null, end("you", { mode: "guide" }))).toBeNull();
    expect(hcRunNext(null, end("you", { handicap: "first" }))).toBeNull();
    // 已经让到车马还连输：不再多让
    const r = ["her", "her", "her"].reduce<HcRun | null>((x, y) => hcRunNext(x, { ...end(y as "her"), handicap: "rookKnight" }), null);
    expect(hcOfferOf(r, { mode: "play", level: "normal", handicap: "rookKnight", giver: "her" })).toBeNull();
  });
});

describe("复盘讲解的字（插件）", () => {
  const plies: XqView["plies"] = [];
  const g = new Game();
  const tx: string[] = [];
  for (const m of GAME) {
    tx.push(toCn(g.pos.cells, m));
    g.play(m);
  }
  const view: XqView = { mode: "play", level: "normal", you: RED, startFen: START_FEN, moves: GAME, texts: tx, plies, handicap: "none", giver: "her" };
  const pos14 = new Position(START_FEN);
  for (const m of GAME.slice(0, 14)) pos14.make(m);
  const before = parseRaw({ score: 40, mate: 0, depth: 6, best: [{ move: parseIccs("h6g6"), score: 40 }], pv: I("h6g6 c6c5 g6g5") }, pos14)!;
  const next = pos14.copy();
  next.make(GAME[14]);
  const after = parseRaw({ score: 460, mate: 0, depth: 6, best: [{ move: GAME[15], score: 460 }], pv: [GAME[15]] }, next)!;
  const ply = buildPly({ pos: pos14, move: GAME[14], by: "you", turn: 15, before, after, you: RED });

  it("pv 照规则走得通的那一段留下（插件不信页面的）", () => {
    expect(before.pv?.map(iccs)).toEqual(["h6g6", "c6c5", "g6g5"]);
    expect(parseRaw({ score: 0, mate: 0, depth: 1, best: [{ move: parseIccs("h6g6"), score: 0 }], pv: I("h6g6 a0a9") }, pos14)?.pv?.map(iccs)).toEqual(["h6g6"]);
    expect(ply.line?.map(iccs)).toEqual(["h6g6", "c6c5", "g6g5"]);
  });

  it("大错那一段：该走的那一路写成记谱，最多两步记谱的口气；叫不了模型那句", () => {
    const t = xqPointText("bad", ply, view);
    expect(t.event).toContain("复盘，讲第 15 步");
    expect(t.event).toContain("该走的那一路");
    expect(t.event).toContain("车二平三");
    expect(t.style).toContain("最多两步记谱");
    expect(xqPointPlain("bad", ply, view)).toBe(`第 15 步 车九平八：${lossWords(ply.loss!)}；该走 车二平三 卒3进1 车三退一。`);
  });

  it("总评带开局名、转折点；杀法回放带杀形", () => {
    const s = xqSummaryText({ mode: "play", level: "normal", result: "her", resultText: "她赢了（将死）", opening: "中炮过河车对屏风马" }, view, [{ kind: "bad", ply }]);
    expect(s.event).toContain("开局：中炮过河车对屏风马");
    expect(s.event).toContain("第 15 步 车九平八 大错");
    const r = mateReplay({ startFen: START_FEN, moves: GAME, scores: SCORES, you: RED })!;
    const m = xqMateText(view, r);
    expect(m.event).toContain("杀形「双将」");
    expect(m.plain).toBe(`杀法：双将（第 40–44 步，她杀的）：${tx.slice(-3).join(" ")}。`);
  });

  it("棋风笔记：同一路开局下得多，笔记里叫它的名字", () => {
    let st = emptyStyle();
    for (let k = 0; k < 4; k++)
      st = addXqGame(st, { at: k, mode: "play", level: "normal", you: "red", result: "her", reason: "mate", rounds: 30, blunders: 1, slips: [], opening: "center", name: "中炮对屏风马", handicap: "none" });
    expect(xqNotesLines(st)[0]).toBe("主人执红常下「中炮对屏风马」（4 局 4 次）");
  });
});

describe("亏了多少按子力说", () => {
  it("取最近的那一档，不写分数", () => {
    expect(lossWords(950)).toBe("亏了差不多一个车");
    expect(lossWords(1400)).toBe("亏了一车还多");
    expect(lossWords(499)).toBe("亏了差不多一个马（炮）");
    expect(lossWords(200)).toBe("亏了差不多一个士（象）");
    expect(lossWords(100)).toBe("亏了差不多一个兵");
    expect(lossWords(30)).toBe("亏了一点");
    for (const l of [30, 100, 499, 950]) expect(lossWords(l)).not.toMatch(/\d/);
  });
});
