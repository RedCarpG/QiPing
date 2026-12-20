// 指导局统一成师徒（docs/board-games/coaching.md §3.9、decisions.md §12）：
// 不记仇、不记「她笑你」；用了帮助的好棋是老师的口气、不加默契；「她教你」每件 +1（一局最多 2，算进每天 20）；
// 扳回来、出师；「第一次自己下出好棋」每种棋各一次。
import { describe, expect, it } from "vitest";
import { LIMITS, addGame, addTeach, emptyBond, parseBond, type BondGame } from "../src/bond.js";
import { emptyLedger, eventsOf, guideEvents, ownBefore, record } from "../src/ledger.js";
import { freshMoments, judge } from "../src/moments.js";
import { aidedBy, parseHelp, type Ply } from "../src/plies.js";
import { helpText, stateText, type GameView } from "../src/talk-text.js";

const T0 = new Date(2026, 10, 1, 20, 0, 0).getTime();
let seq = 0;

function game(over: Partial<BondGame> = {}): BondGame {
  const n = ++seq;
  return {
    game: "gomoku",
    mode: "guide",
    level: "normal",
    result: "her",
    resigned: false,
    turns: 30,
    yourMoves: 15,
    thinkMs: 15 * 6000,
    blunders: 0,
    goods: 0,
    intercepts: 0,
    undos: 0,
    scores: [],
    moves: [n % 225, (n * 7 + 1) % 225, ...Array.from({ length: 28 }, (_, k) => k + 30)],
    at: T0,
    ...over,
  };
}

const ply = (o: Partial<Ply>): Ply => ({ turn: 9, cell: 110, by: "you", before: 0, score: 0, diff: 0, best: [], next: [], label: "build", threats: [], threes: [], ...o });

describe("指导局不记仇、不记「她笑你」", () => {
  it("翻盘、悔 6 次、必胜却认输：对弈里记仇、记她笑你；指导局里一条都不记，翻盘记成「她教你」的扳回来", () => {
    const scores = [10, -70, -40, 20, 100];
    const play = game({ mode: "play", result: "her", resigned: true, undos: 6, scores: [10, -70, 5, 100] });
    const d1 = emptyBond();
    const p = eventsOf(play, addGame(d1, play)).map((e) => e.kind);
    expect(p).toContain("qu");

    const d = emptyBond();
    const g = game({ result: "you", undos: 8, scores });
    const ev = eventsOf(g, addGame(d, g));
    expect(ev.map((e) => e.kind)).toEqual(["shi"]);
    expect(ev[0]).toMatchObject({ key: "guide-comeback", text: "指点局里你从劣势下回来了" });

    const r = game({ result: "her", resigned: true, undos: 6, scores: [10, 40, 100] });
    expect(eventsOf(r, addGame(emptyBond(), r))).toEqual([]);
  });

  it("指导局的翻盘照「翻盘」+2；第一次赢她、连胜只看对弈", () => {
    const d = emptyBond();
    d.firsts = ["game:gomoku"];
    const out = addGame(d, game({ result: "you", scores: [-70, -40, 20] }));
    expect(out.gained.map((e) => [e.ev, e.pts])).toEqual([
      ["game", 3],
      ["comeback", 2],
    ]);
    expect(d.streak.gomoku).toBeUndefined();
  });
});

describe("用了帮助的好棋（§12 第 2、3 条）", () => {
  it("用了提示、拦、威胁点、悔棋重下的好棋是 you-followed（老师的口气，台词 followed）；局势突变不说；自己下的照旧是 you-good", () => {
    const good = ply({ turn: 12, diff: 0, before: 10, score: 40 });
    expect(judge(good, [], freshMoments(), { guide: true, aided: true })).toEqual({ id: "you-followed", weight: "normal", line: "followed" });
    expect(judge(good, [], freshMoments(), { guide: true, aided: false })?.id).toBe("you-good");
    expect(judge(good, [], freshMoments(), { guide: false, aided: true })?.id).toBe("you-good");
    const plies: Ply[] = [];
    plies[10] = ply({ turn: 11, by: "her", score: -10 });
    const sw = ply({ turn: 13, by: "her", diff: null, score: 25 });
    expect(judge(sw, plies, freshMoments(), { guide: true, aided: false })?.id).toBe("swing");
    expect(judge(sw, plies, freshMoments(), { guide: true, aided: true })).toBeNull();
    // 大错照常说（那正是要教的）
    expect(judge(ply({ diff: 60, before: 0, score: -60 }), [], freshMoments(), { guide: true, aided: true })?.id).toBe("you-blunder");
  });

  it("哪些算用了帮助：hint why threats retracted followed undo 算；只有 confirm（被拦了照样下）不算；页面报的只留认得的", () => {
    for (const h of ["hint", "why", "threats", "retracted", "followed", "undo"]) expect(aidedBy([h])).toBe(true);
    expect(aidedBy(["confirm"])).toBe(false);
    expect(aidedBy(undefined)).toBe(false);
    expect(parseHelp(["undo", "hint", "hint", "bogus", 3])).toEqual(["undo", "hint"]);
  });

  it("给模型的文字写明这一手用了提示（悔棋重下也写）；没用写「是自己下的」", () => {
    const help: string[][] = [];
    help[8] = ["undo", "threats"];
    expect(helpText(help, 9)).toBe("这是指点局，主人第 9 手用了提示：悔棋以后重下、下在她画出来的威胁点上");
    const view: GameView = { mode: "guide", level: "normal", you: "black", moves: [112, 113, 97, 98, 82, 83, 67, 68, 52], plies: [], help };
    view.plies[8] = ply({ turn: 9, cell: 52, before: 10, score: 40 });
    expect(stateText(view)).toContain("这是指点局，主人第 9 手用了提示：悔棋以后重下、下在她画出来的威胁点上（靠这些拿到的好处是正常的，别当惊喜）");
    view.help = [];
    expect(stateText(view)).toContain("这是指点局，主人第 9 手没用提示，是自己下的");
    expect(stateText({ ...view, mode: "play" })).not.toContain("指导局");
  });
});

describe("默契（§12 第 1 条）", () => {
  it("下完照常 3；好棋只算交进来的（用了帮助的不交）；「她教你」每件 +1、一局最多 2；算进每天 20", () => {
    const d = emptyBond();
    d.firsts = ["game:gomoku"];
    const g = game({ goods: 1 });
    addGame(d, g);
    expect(d.total).toBe(3 + 1);
    expect(addTeach(d, g, 3).entry).toMatchObject({ ev: "teach", pts: LIMITS.teachPerGame });
    expect(d.total).toBe(6);
    expect(addTeach(d, g, 0).entry).toBeNull();
    // 每天 20：已经 19 分，再来两件只加 1
    d.today.points = 19;
    expect(addTeach(d, g, 2).entry?.pts).toBe(1);
    expect(d.today.points).toBe(20);
    expect(addTeach(d, g, 2).entry).toBeNull();
  });
});

describe("出师（§12 第 4、5 条）", () => {
  it("同一种棋连着 3 盘指导没被拦、没大错：出师，一辈子一次；被拦过或者大错就重数；对弈不算", () => {
    const d = emptyBond();
    expect(addGame(d, game()).graduated).toBeUndefined();
    expect(addGame(d, game({ intercepts: 1 })).graduated).toBeUndefined();
    expect(d.guideRun.gomoku).toBe(0);
    addGame(d, game());
    addGame(d, game({ mode: "play" })); // 对弈不打断、也不算
    expect(addGame(d, game({ blunders: 1 })).graduated).toBeUndefined();
    addGame(d, game());
    addGame(d, game());
    const out = addGame(d, game());
    expect(out.graduated).toBe(true);
    expect(eventsOf(game(), out).map((e) => e.text)).toContain("你连着三盘指点没让她拦过");
    for (let k = 0; k < 3; k++) expect(addGame(d, game()).graduated).toBeUndefined();
    // 象棋另算
    for (let k = 0; k < 2; k++) addGame(d, game({ game: "xiangqi", turns: 60 }));
    expect(addGame(d, game({ game: "xiangqi", turns: 60 })).graduated).toBe(true);
    // 存了再读一样
    const back = parseBond(JSON.parse(JSON.stringify(d)));
    expect(back.graduated).toEqual(["gomoku", "xiangqi"]);
    expect(back.guideRun).toEqual(d.guideRun);
  });

  it("中途退出指点的那一盘不算出师：连着的盘数不加也不清", () => {
    const d = emptyBond();
    addGame(d, game());
    addGame(d, game());
    expect(addGame(d, game({ guideOff: true })).graduated).toBeUndefined();
    expect(d.guideRun.gomoku).toBe(2);
    expect(addGame(d, game({ guideOff: true, intercepts: 2 })).graduated).toBeUndefined();
    expect(d.guideRun.gomoku).toBe(2);
    expect(addGame(d, game()).graduated).toBe(true);
  });

  it("太短不算的局不动连着的盘数", () => {
    const d = emptyBond();
    addGame(d, game());
    addGame(d, game({ turns: 4 }));
    expect(d.guideRun.gomoku).toBe(1);
  });
});

describe("「她教你」页面那边的几件（§3.9）", () => {
  it("拦下改对、照提示挡住（五子棋）/ 找到杀（象棋）/ 救活（围棋，G2）、第一次自己下出好棋", () => {
    const l = emptyLedger();
    expect(guideEvents("gomoku", { fixed: 2, hint: true, ownGood: true }, l).map((e) => [e.key, e.text])).toEqual([
      ["guide-fixed", "她拦下你一步坏棋，你改对了"],
      ["guide-hint-block", "你照她的提示挡住了"],
      ["guide-own-gomoku", "你第一次没用提示，自己下出了好棋"],
    ]);
    expect(guideEvents("xiangqi", { fixed: 0, hint: true, ownGood: false }, l)[0].text).toBe("你照她的提示找到了杀");
    expect(guideEvents("go", { fixed: 0, hint: true, ownGood: false }, l)[0].text).toBe("你照她的提示救活了一块");
  });

  it("「第一次自己下出好棋」每种棋各一次；老数据里的 guide-own 当象棋的", () => {
    const l = emptyLedger();
    record(l, [{ kind: "shi", key: "guide-own", text: "你第一次没用提示，自己下出了好棋" }], { at: T0, game: "xiangqi" });
    expect(ownBefore(l, "xiangqi")).toBe(true);
    expect(ownBefore(l, "gomoku")).toBe(false);
    expect(guideEvents("xiangqi", { fixed: 0, hint: false, ownGood: true }, l)).toEqual([]);
    const g = guideEvents("gomoku", { fixed: 0, hint: false, ownGood: true }, l);
    record(l, g, { at: T0 + 1, game: "gomoku" });
    expect(ownBefore(l, "gomoku")).toBe(true);
    // 很久以后也不再记
    expect(guideEvents("gomoku", { fixed: 0, hint: false, ownGood: true }, l)).toEqual([]);
  });
});
