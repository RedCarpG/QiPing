// 中文纵线记谱：规则书写法的例子（红中文、黑阿拉伯；直走写步数、斜走写纵线；前后、前中后、多兵带纵线；
// 仕相同线不用前后），每一个合法着法的记谱都不一样、读得回来。
import { describe, expect, it } from "vitest";
import { lineToChinese, normalize, parseChinese, rounds, toChinese } from "../web/xiangqi-notation.js";
import { Game, Position, START_FEN, iccs, parseIccs } from "../web/xiangqi-rules.js";
import { rng } from "./helpers.js";

const say = (fen: string, move: string) => toChinese(new Position(fen).cells, parseIccs(move));

describe("记谱", () => {
  it("开局的常见着法", () => {
    const pos = new Position(START_FEN);
    expect(toChinese(pos.cells, parseIccs("h2e2"))).toBe("炮二平五");
    expect(toChinese(pos.cells, parseIccs("h9g7"))).toBe("马8进7");
    expect(toChinese(pos.cells, parseIccs("a0a1"))).toBe("车九进一");
    expect(toChinese(pos.cells, parseIccs("b0c2"))).toBe("马八进七");
    expect(toChinese(pos.cells, parseIccs("d9e8"))).toBe("士4进5");
    expect(toChinese(pos.cells, parseIccs("g0e2"))).toBe("相三进五");
    expect(toChinese(pos.cells, parseIccs("c3c4"))).toBe("兵七进一");
    expect(toChinese(pos.cells, parseIccs("g6g5"))).toBe("卒7进1");
    expect(toChinese(pos.cells, parseIccs("b7b0"))).toBe("炮2进7");
  });

  it("退：黑炮 9 路退 1、红马退", () => {
    expect(say("4k4/9/9/8c/9/9/9/9/9/3K5 b", "i6i7")).toBe("炮9退1");
    expect(say("4k4/9/9/9/9/9/6N2/9/9/3K5 w", "g3f1")).toBe("马三退四");
  });

  it("同一纵线两个子：前、后", () => {
    // 红炮 e4、e2：前炮 e4
    const fen = "3k5/9/9/9/9/4C4/9/4C4/9/3K5 w";
    expect(say(fen, "e4f4")).toBe("前炮平四");
    expect(say(fen, "e2e3")).toBe("后炮进一");
    // 黑车 d9、d5：黑方往下是前，前车是 d5
    const b = "3r1k3/9/9/9/3r5/9/9/9/9/4K4 b";
    expect(say(b, "d5d3")).toBe("前车进2");
    expect(say(b, "d9d8")).toBe("后车进1");
  });

  it("三个兵：前、中、后；两条纵线上都有好几个兵：带纵线", () => {
    const three = "3k5/9/4P4/4P4/4P4/9/9/9/9/4K4 w";
    expect(say(three, "e7e8")).toBe("前兵进一");
    expect(say(three, "e6f6")).toBe("中兵平四");
    expect(say(three, "e5d5")).toBe("后兵平六");
    const two = "3k5/9/9/2P1P4/2P1P4/9/9/9/9/4K4 w";
    expect(say(two, "e6e7")).toBe("前兵五进一");
    expect(say(two, "c5b5")).toBe("后兵七平八");
  });

  it("仕相在同一条纵线上不用前后", () => {
    const fen = "3k5/9/9/9/9/9/9/3A5/9/3AK4 w";
    expect(say(fen, "d0e1")).toBe("仕六进五");
    expect(say(fen, "d2e1")).toBe("仕六退五");
  });

  it("回合编号；让先局第一回合红方空着", () => {
    expect(rounds(["炮二平五", "马8进7", "马二进三"])).toEqual(["1. 炮二平五 马8进7", "2. 马二进三"]);
    expect(rounds(["炮8平5", "炮二平五"], true)).toEqual(["1. …… 炮8平5", "2. 炮二平五"]);
  });

  it("读得回来：繁体、全角数字、红黑数字写混了", () => {
    const pos = new Position(START_FEN);
    expect(iccs(parseChinese(pos, "炮二平五"))).toBe("h2e2");
    expect(iccs(parseChinese(pos, "砲２平５"))).toBe("h2e2");
    expect(normalize(" 車 九 進 一 ")).toBe("车九进一");
    pos.make(parseIccs("h2e2"));
    expect(iccs(parseChinese(pos, "马八进七"))).toBe("h9g7");
    expect(parseChinese(pos, "马8进6")).toBe(-1);
  });

  it("设计里那一局（§3.3）逐步对得上", () => {
    const text = "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 兵七进一 卒7进1 车二进六 炮8平9 车二平三 炮9退1 马八进七 士4进5 车九进一 炮9平7 车三平四 马7进8 车九平六 马8进7";
    const g = new Game();
    const moves: number[] = [];
    for (const w of text.split(" ")) {
      const m = parseChinese(g.pos, w);
      expect(m, w).toBeGreaterThanOrEqual(0);
      moves.push(m);
      g.play(m);
    }
    expect(lineToChinese(new Position(START_FEN), moves).map((e) => e.text).join(" ")).toBe(text);
    expect(iccs(moves[moves.length - 1])).toBe("h5g3");
  });

  it("随机局面里每一步的记谱都不一样，读回来是同一步", { timeout: 30_000 }, () => {
    const r = rng(3);
    for (let game = 0; game < 30; game++) {
      const g = new Game();
      for (let ply = 0; ply < 60 && !g.over; ply++) {
        const moves = g.pos.legalMoves();
        const texts = moves.map((m) => toChinese(g.pos.cells, m));
        expect(new Set(texts).size).toBe(texts.length);
        for (const m of moves.slice(0, 6)) expect(parseChinese(g.pos, toChinese(g.pos.cells, m))).toBe(m);
        g.play(g.legalMoves()[Math.floor(r() * g.legalMoves().length)]);
      }
    }
  });
});
