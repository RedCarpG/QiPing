// 给模型的文字（docs/minigames-ai.md §3.1）：用 §3.1 的例子（真的用页面的算法算的分析）拼出来，和设计里那一段对照。
// 和设计不一样的：「主人的机会」列的是能做成活三的点（设计里写的是子的周围）；推荐的括号里只写标签；
// 分数按 tanh(分 / 60000) 换算（设计写的 20000，见 web/gomoku-analysis.js 的 SCALE），所以下之前是 +2、差 102 分、推荐只剩 J9。
import { describe, expect, it } from "vitest";
import { buildPly } from "../web/gomoku-analysis.js";
import { parsePly, type Ply } from "../src/plies.js";
import { boardText, contextFull, contextLine, coord, grade, leaning, stateText, threatText, type GameView } from "../src/talk-text.js";
import { GAME, analyses, cell } from "./helpers.js";

const res = analyses(GAME);
const plies = GAME.map((c, j) => parsePly(buildPly({ moves: GAME, k: j + 1, cell: c, before: res[j], after: res[j + 1], you: 1, note: j === 9 ? "win" : "search" })) as Ply);
const view: GameView = { mode: "play", level: "normal", you: "black", moves: GAME, plies };
const NOTES = ["主人常漏看横线上的活三（10 局 4 次）", "喜欢开局下天元右下", "最近 10 局 3 胜 7 负"];

const EXAMPLE = `棋枰 · 五子棋 · 对弈（认真下） · 主人执黑（X），她执白（O） · 第 9 手刚下完，轮到她

   A B C D E F G H I J K L M N O
15 . . . . . . . . . . . . . . .
14 . . . . . . . . . . . . . . .
13 . . . . . . . . . . . . . . .
12 . . . . . . . . . . . . . . .
11 . . . . . . . . . . . . . . .
10 . . . . . . . . . . . . . . .
 9 . . . . . . O O O . . . . . .
 8 . . . . . X . X . . . . . . .
 7 . . . . . . X . X . . . . . .
 6 . . . . . . . . . X . . . . .
 5 . . . . . . . . . . O . . . .
 4 . . . . . . . . . . . . . . .
 3 . . . . . . . . . . . . . . .
 2 . . . . . . . . . . . . . . .
 1 . . . . . . . . . . . . . . .

走子：1.H8 2.H9 3.I7 4.G9 5.G7 6.I9 7.J6 8.K5 9.F8
最后一手：主人 F8

局势（正数对主人有利）：下第 9 手前 +2，下了以后 −100（她必胜）
她的威胁：G9-H9-I9 活三（两头空）；下 F9 或 J9 成活四，下 E9 或 K9 成冲四
主人的机会：没有能马上成四的；下 D10、E9、E8、G8 能做成活三
这一手：F8，比最好的一手（J9）差 102 分 → 大错（没挡活三）
推荐（下之前）：J9（挡活三）
她接下来：J9 成活四（算法已经落子，她必胜）

棋风笔记（插件本机记的，最近 10 局）：主人常漏看横线上的活三（10 局 4 次）；喜欢开局下天元右下；最近 10 局 3 胜 7 负。`;

describe("§3.1 的例子", () => {
  it("给 talk 的 state 和设计那一段一样（除了上面说的几处）", () => {
    expect(stateText(view, { at: 9, notes: NOTES })).toBe(EXAMPLE);
  });

  it("桌宠输入框的一行：第 9 手，轮到她，局势对她有利（她必胜）", () => {
    const at9 = { ...view, moves: GAME.slice(0, 9), plies: plies.slice(0, 9) };
    expect(contextLine(at9)).toBe("在和主人下五子棋（对弈·认真下），第 9 手，轮到她，局势对她有利（她必胜）");
    expect(contextLine(at9).length).toBeLessThanOrEqual(80);
  });

  it("桌宠输入框的全文：不带棋风笔记；对弈（认真下）里不带「现在下哪」的推荐", () => {
    const full = contextFull(view);
    expect(full).not.toContain("棋风笔记");
    expect(full).not.toContain("推荐（现在");
    expect(full).toContain("第 10 手刚下完，轮到主人");
    expect(full.length).toBeLessThanOrEqual(3000);
    expect(contextFull({ ...view, mode: "guide" })).toContain("推荐（现在主人下）：");
  });
});

describe("零件", () => {
  it("坐标：列 A–O（不跳 I），行从下往上，天元 H8", () => {
    expect(coord(cell("H8"))).toBe("H8");
    expect(coord(0)).toBe("A15");
    expect(coord(224)).toBe("O1");
  });
  it("文字棋盘：最后一手不在格子里标", () => {
    const b = boardText([112]);
    expect(b.split("\n")[8]).toBe(" 8 . . . . . . . X . . . . . . .");
    expect(b).not.toMatch(/\*|\[/);
  });
  it("一手好不好的说法", () => {
    expect([grade(136), grade(20), grade(8), grade(2)]).toEqual(["大错", "缓手", "还行", "好"]);
    expect(leaning(-100)).toBe("局势对她有利（她必胜）");
    expect(leaning(0)).toBe("局势差不多");
  });
  it("威胁的几种形", () => {
    expect(threatText({ who: "her", dir: 0, stones: [96, 97, 98, 99], shape: "four", five: [100], open4: [], four: [] })).toBe("G9-H9-I9-J9 冲四；下 K9 连五");
    expect(threatText({ who: "you", dir: 1, stones: [7, 22, 37], shape: "three", five: [], open4: [], four: [52] })).toBe("H15-H14-H13 眠三；下 H12 成冲四");
  });
  it("还没下：主人先下、没有分析那几行；最多 4000 字", () => {
    const s = stateText({ mode: "guide", level: "normal", you: "black", moves: [], plies: [] }, { notes: NOTES });
    expect(s.split("\n")[0]).toBe("棋枰 · 五子棋 · 指点（她教主人：不抢着赢，坏棋会拦） · 主人执黑（X），她执白（O） · 还没下，主人先下");
    expect(s).toContain("走子：（还没下）");
    expect(s).not.toContain("局势");
    expect(stateText(view).length).toBeLessThanOrEqual(4000);
  });
  it("一局完了：写谁赢的，不写「她接下来」", () => {
    const s = stateText(view, { result: "her", resigned: true });
    expect(s.split("\n")[0]).toContain("一共 10 手，主人认输，她赢了");
    expect(s).not.toContain("她接下来");
  });
  it("对弈里你问「我下哪」：不带推荐", () => {
    const s = stateText(view, { at: 9, recommend: false });
    expect(s).not.toContain("推荐");
  });
});
