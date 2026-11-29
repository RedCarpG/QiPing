// 象棋规则：perft、每种子的特殊走法和走不了的原因、将帅照面、将死困毙、长将长捉（docs/xiangqi.md §1.3）、
// 自然限着、无进攻子力、让子。
import { describe, expect, it } from "vitest";
import {
  BLACK,
  Game,
  HANDICAPS,
  KNIGHT,
  Position,
  RED,
  ROOK,
  START_FEN,
  handicapFen,
  iccs,
  parseIccs,
  perft,
  type Handicap,
} from "../web/xiangqi-rules.js";

const sq = (name: string) => (Number(name[1]) * 9 + name.charCodeAt(0) - 97);
const mv = (text: string) => parseIccs(text);
/** 走一串 ICCS 着法，每一步都要合法。 */
function playAll(g: Game, line: string) {
  for (const t of line.split(/\s+/).filter(Boolean)) {
    const why = g.whyNot(sq(t.slice(0, 2)), sq(t.slice(2)));
    expect(why, t).toBeNull();
    expect(g.play(mv(t)), t).toBe(true);
  }
}
const why = (g: Game, t: string) => g.whyNot(sq(t.slice(0, 2)), sq(t.slice(2)))?.key ?? null;

describe("perft（起始局面）", () => {
  it("第 1–4 层：44、1920、79666、3290240", { timeout: 60_000 }, () => {
    const pos = new Position();
    expect([1, 2, 3, 4].map((d) => perft(pos, d))).toEqual([44, 1920, 79666, 3290240]);
    // 走完、退完局面不变
    expect(pos.fen()).toBe(START_FEN);
  });

  it("FEN 进出", () => {
    const fen = "3akab2/9/4b4/6N2/9/9/9/9/4C4/4K4 w - - 0 1";
    expect(new Position(fen).fen()).toBe(fen);
    expect(() => new Position("9/9 w")).toThrow();
  });
});

describe("走法和走不了的原因", () => {
  it("蹩马腿、马走日字", () => {
    const g = new Game();
    // 红马 b0：往 a2、c2 能走；马腿 b1 空着
    expect(why(g, "b0c2")).toBeNull();
    expect(why(g, "b0d1")).toBe("knightLeg"); // 马腿 c0 有相
    expect(why(g, "b0b1")).toBe("knightShape");
  });

  it("塞象眼、相不能过河、相走田字", () => {
    const g = new Game({ fen: "3k5/9/9/9/9/9/9/2N6/9/2B1K4 w" });
    expect(why(g, "c0e2")).toBeNull();
    expect(why(g, "c0a2")).toBeNull();
    const blocked = new Game({ fen: "3k5/9/9/9/9/9/9/9/1N7/2B1K4 w" });
    expect(why(blocked, "c0a2")).toBe("bishopEye");
    const river = new Game({ fen: "3k5/9/9/p8/9/2B6/9/9/9/4K4 w" });
    expect(why(river, "c4e6")).toBe("bishopRiver");
    expect(why(river, "c4d5")).toBe("bishopRiver");
    expect(why(river, "c4d3")).toBe("bishopShape");
  });

  it("炮要隔一个子才能打；不吃子时不能跳", () => {
    const g = new Game();
    expect(why(g, "h2h9")).toBeNull(); // 隔 h7 的炮打马
    expect(why(g, "h2h7")).toBe("cannonScreen"); // 中间没子
    expect(why(g, "b2b9")).toBeNull();
    expect(why(g, "b2b8")).toBe("cannonBlocked");
    const two = new Game({ fen: "4k4/9/9/4p4/9/4p4/9/4p4/4C4/3K5 w" });
    expect(why(two, "e1e6")).toBe("cannonScreen"); // 隔两个
    expect(why(two, "e1e4")).toBeNull();
  });

  it("兵没过河只能往前；过了河能横走；不后退", () => {
    const g = new Game();
    expect(why(g, "e3e4")).toBeNull();
    expect(why(g, "e3d3")).toBe("pawnRiver");
    const crossed = new Game({ fen: "4k4/9/9/9/4P4/9/9/9/9/3K5 w" });
    expect(why(crossed, "e5d5")).toBeNull();
    expect(why(crossed, "e5e4")).toBe("pawnBack");
    expect(why(crossed, "e5e7")).toBe("pawnStep");
    // 黑卒同样（往下是前）
    const black = new Game({ fen: "4k4/9/9/9/9/4p4/9/9/9/3K5 b" });
    expect(why(black, "e4d4")).toBeNull();
    expect(why(black, "e4e5")).toBe("pawnBack");
    expect(black.whyNot(sq("e4"), sq("e5"))?.text).toBe("卒不能后退");
  });

  it("帅、仕不出九宫", () => {
    const g = new Game({ fen: "3k5/9/9/p8/9/9/9/9/9/3AK4 w" });
    expect(why(g, "e0f0")).toBeNull();
    expect(why(g, "d0e1")).toBeNull();
    const out = new Game({ fen: "4k4/9/9/p8/9/9/9/3A5/9/3K5 w" });
    expect(why(out, "d2c3")).toBe("advisorPalace");
    expect(why(out, "d0c0")).toBe("kingPalace");
    expect(why(out, "d0e1")).toBe("kingStep");
  });

  it("车走直线、中间有子挡着；不能吃自己的子；不是自己的子", () => {
    const g = new Game();
    expect(why(g, "a0a2")).toBeNull();
    expect(why(g, "a0a4")).toBe("rookBlocked");
    expect(why(g, "a0b1")).toBe("rookLine");
    expect(why(g, "a0b0")).toBe("own");
    expect(why(g, "a9a8")).toBe("notYourTurn");
    expect(why(g, "e5e6")).toBe("notYours");
  });
});

describe("将帅照面、将军", () => {
  it("走开中间那个子会照面：走不了", () => {
    const g = new Game({ fen: "4k4/9/9/9/4R4/9/9/9/9/4K4 w" });
    expect(why(g, "e5d5")).toBe("facing");
    expect(why(g, "e5e8")).toBeNull();
  });

  it("帅不能走到和将照面的那一格", () => {
    const g = new Game({ fen: "3k5/9/9/p8/9/9/9/9/9/4K4 w" });
    expect(why(g, "e0d0")).toBe("facing");
    expect(why(g, "e0e1")).toBeNull();
  });

  it("被将军时只能解将；走了自己被将的那一步不行", () => {
    // 黑车 e9 将军（红帅 e0，中间空着）……换成黑车在 e5
    const g = new Game({ fen: "3k5/9/9/9/4r4/9/9/9/R8/4K4 w" });
    expect(g.pos.inCheck(RED)).toBe(true);
    expect(why(g, "a1a2")).toBe("inCheck");
    expect(why(g, "a1e1")).toBeNull(); // 垫车
    expect(why(g, "e0f0")).toBeNull();
    expect(why(g, "e0d0")).toBe("facing");
  });
});

describe("将死、困毙、和棋", () => {
  it("双车错：将死", () => {
    const g = new Game({ fen: "4k4/1R7/R8/9/9/9/9/9/9/3K5 w" });
    playAll(g, "a7a9");
    expect(g.result).toEqual({ winner: RED, reason: "mate" });
    expect(g.legalMoves()).toEqual([]);
  });

  it("困毙算输", () => {
    const g = new Game({ fen: "4k4/R8/9/9/9/9/9/9/3R1R3/3K5 b" });
    expect(g.pos.inCheck(BLACK)).toBe(false);
    expect(g.result).toEqual({ winner: RED, reason: "stalemate" });
  });

  it("双方都只剩士象：和", () => {
    const g = new Game({ fen: "2bka4/9/9/9/9/9/9/9/9/2BAKA3 w" });
    expect(g.result).toEqual({ winner: null, reason: "material" });
  });

  it("自然限着：60 回合没吃子和；还剩几回合", () => {
    const g = new Game({ fen: "4k4/9/9/9/9/9/9/9/R8/3K5 w - - 116 1" });
    expect(g.roundsToRule60()).toBe(2);
    playAll(g, "a1a2 e9e8 a2a3");
    expect(g.over).toBe(false);
    playAll(g, "e8e9");
    expect(g.result).toEqual({ winner: null, reason: "rule60" });
    // 悔一步，计数一起退
    g.undo(1);
    expect(g.over).toBe(false);
    expect(g.roundsToRule60()).toBe(1);
  });
});

describe("长将长捉（§1.3）", () => {
  // 黑将只能在 e 线上下（d 线照面、f9 有士）；红车来回将
  const CHECK_FEN = "4ka3/9/9/9/9/9/9/9/R8/3K5 w";

  it("长将：第三次那一步走不了，换一步可以", () => {
    const g = new Game({ fen: CHECK_FEN });
    playAll(g, "a1a9 e9e8 a9a8 e8e9 a8a9 e9e8 a9a8 e8e9");
    expect(g.over).toBe(false);
    expect(why(g, "a8a9")).toBe("perpetualCheck");
    expect(g.whyNot(sq("a8"), sq("a9"))?.text).toBe("长将不能三次，换一步");
    expect(g.legalMoves()).not.toContain(mv("a8a9"));
    expect(why(g, "a8a7")).toBeNull();
    // 悔棋以后又能走了（重复的计数一起退）
    g.undo(4);
    expect(why(g, "a8a9")).toBeNull();
  });

  it("长捉同一个子（对方步步是闲）：捉的那一方走不了", () => {
    // 红车在 a 线上下，追着黑马 g7 ↔ h5 捉；马没根
    const g = new Game({ fen: "5k3/9/6n2/R8/9/9/9/9/9/3K5 w" });
    playAll(g, "a6a7 g7h5 a7a5 h5g7 a5a7 g7h5 a7a5 h5g7");
    expect(g.chases[0].length).toBe(1);
    expect(why(g, "a5a7")).toBe("perpetualChase");
    expect(why(g, "a5a6")).toBeNull();
  });

  it("双方都闲的三次重复：和", () => {
    const g = new Game({ fen: "3k5/9/9/9/9/9/9/9/9/R3K4 w" });
    playAll(g, "a0a1 d9d8 a1a0 d8d9 a0a1 d9d8 a1a0");
    expect(g.over).toBe(false);
    playAll(g, "d8d9");
    expect(g.result).toEqual({ winner: null, reason: "repetition" });
  });

  it("被长将的一方完成重复时不判和，等将的那一方变着", () => {
    const g = new Game({ fen: CHECK_FEN });
    // 开局就是「车 a8、将 e9、红走」：第 8 步黑 e8e9 让它第三次出现，是被将的一方走成的——不判和，
    // 下一步红再 a8a9 才不许走
    const h = new Game({ fen: "4ka3/R8/9/9/9/9/9/9/9/3K5 w" });
    playAll(h, "a8a9 e9e8 a9a8 e8e9 a8a9 e9e8 a9a8 e8e9");
    expect(h.over).toBe(false);
    expect(why(h, "a8a9")).toBe("perpetualCheck");
    void g;
  });
});

describe("让子", () => {
  const missing = (fen: string) => {
    const a = new Position(START_FEN).cells;
    const b = new Position(fen).cells;
    const out: string[] = [];
    for (let s = 0; s < 90; s++) if (a[s] !== b[s]) out.push("abcdefghi"[s % 9] + Math.floor(s / 9));
    return out.sort();
  };

  it("红方让：单马 b0、双马、单车 a0、车马 a0 + h0", () => {
    expect(missing(handicapFen("knight", RED))).toEqual(["b0"]);
    expect(missing(handicapFen("knights", RED))).toEqual(["b0", "h0"]);
    expect(missing(handicapFen("rook", RED))).toEqual(["a0"]);
    expect(missing(handicapFen("rookKnight", RED))).toEqual(["a0", "h0"]);
  });

  it("黑方让（她执黑让你）：左手边是 i 线那边", () => {
    expect(missing(handicapFen("knight", BLACK))).toEqual(["h9"]);
    expect(missing(handicapFen("rookKnight", BLACK))).toEqual(["b9", "i9"]);
    const p = new Position(handicapFen("rook", BLACK));
    expect(p.cells[sq("i9")]).toBe(0);
    expect(p.cells[sq("a9")]).toBe(8 | ROOK);
    expect(p.cells[sq("b9")]).toBe(8 | KNIGHT);
  });

  it("让先：黑先走；回合号照算", () => {
    const g = new Game({ fen: handicapFen("first", RED) });
    expect(g.turn).toBe(BLACK);
    expect(g.round).toBe(1);
    playAll(g, "h7e7");
    expect(g.round).toBe(2);
    for (const k of HANDICAPS) expect(() => new Game({ fen: handicapFen(k as Handicap, RED) })).not.toThrow();
  });

  it("ICCS 进出", () => {
    expect(iccs(mv("h2e2"))).toBe("h2e2");
    expect(parseIccs("x9")).toBe(-1);
  });
});
