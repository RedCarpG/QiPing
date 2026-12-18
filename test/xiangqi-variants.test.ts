// 象棋的规则花样表（web/games/xiangqi/variants.js，docs/shared-layer-plan.md §5）：游历的卡、揭棋的规则、新局笺、对局记录都引用它。
import { describe, expect, it } from "vitest";
import { JIEQI_KEYS, VARIANTS, jieqiOfRecord, jieqiRulesOf, sheetVariants, variantById, variantsOfJieqi, variantsOfPrefs, xrFlags } from "../web/games/xiangqi/variants.js";
import { CARDS, cardById } from "../web/journey/cards.js";
import { xqRulesOf, xrOf } from "../web/journey/xq-rules.js";
import { jqRules } from "../web/journey/xq-level.js";
import { JQ_DEFAULT, dealFen, newJieqi } from "../web/jieqi.js";
import { toPgn, toText } from "../web/xiangqi-export.js";
import { BLACK, KNIGHT, PAWN, RED, typeOf } from "../web/xiangqi-rules.js";
import { ruleVariants, sheetLine, sheetRows } from "../web/kinds.js";
import { GAME } from "../web/games/index.js";

describe("花样表", () => {
  it("id 不重复；登记里挂着这张表", () => {
    expect(new Set(VARIANTS.map((v) => v.id)).size).toBe(VARIANTS.length);
    expect(GAME.xiangqi.variants).toBe(VARIANTS);
    expect(GAME.gomoku.variants).toBeUndefined();
  });

  it("游历卡的 variant 都在表里；四张「你的规则」、两张揭棋的卡各指一条", () => {
    const linked = CARDS.filter((c) => "variant" in c);
    for (const c of linked) expect(variantById((c as { variant: string }).variant), c.id).not.toBeNull();
    expect(Object.fromEntries(linked.map((c) => [c.id, (c as { variant: string }).variant]))).toEqual({
      xHorse: "no-hobble",
      xBishop: "bishop-cross",
      xAdvisor: "advisor-out",
      xPawn: "pawn-sideways",
      xFree: "free-guard",
      xDark: "dark-capture",
    });
  });

  it("xqRulesOf 出的开关和照卡名一张张对的一样", () => {
    const yours = ["xHorse", "xBishop", "xAdvisor", "xPawn"];
    const flag = { xHorse: "legless", xBishop: "fly", xAdvisor: "advisor", xPawn: "pawn" } as const;
    // 每一种组合（16 种）加上揭棋两张、照面不算
    for (let mask = 0; mask < 16; mask++) {
      const hand = yours.filter((_, k) => mask & (1 << k));
      for (const extra of [[], ["xFree"], ["xDark", "xFace"], ["xFree", "xDark", "undo"]]) {
        const r = xqRulesOf([...hand, ...extra], { you: BLACK });
        expect(r.mine).toEqual({ legless: hand.includes("xHorse"), fly: hand.includes("xBishop"), advisor: hand.includes("xAdvisor"), pawn: hand.includes("xPawn") });
        for (const id of hand) expect(r.mine[flag[id as keyof typeof flag]]).toBe(true);
        expect(r.jqFree).toBe(extra.includes("xFree"));
        expect(r.jqDark).toBe(extra.includes("xDark"));
      }
    }
    expect(xrOf(xqRulesOf(["xPawn"], { you: RED }))).toEqual({ noFace: false, c: [{ legless: false, fly: false, advisor: false, pawn: true }, null] });
    expect(xrOf(xqRulesOf(["xFree", "xDark"], { you: RED }))).toBeNull();
  });

  it("不是象棋花样的卡不起作用（cardById 找得到、没有 variant）", () => {
    expect(cardById("undo")).not.toBeNull();
    expect(xqRulesOf(["undo", "double", "rocks"]).mine).toEqual(xrFlags([]));
  });

  it("游历揭棋的规矩：士象自由只给你，暗着吃整盘", () => {
    const spec = { you: BLACK };
    expect(jqRules(spec as never, xqRulesOf(["xFree", "xDark"], { you: BLACK }) as never)).toEqual({ sides: [true, true], free: [false, true], dark: true, legless: false, pawn: false });
    expect(jqRules(spec as never, xqRulesOf(["xReveal"], { you: BLACK }) as never)).toEqual({ sides: [true, false], free: [false, false], dark: false, legless: false, pawn: false });
  });

  it("揭棋的规则 ↔ 花样 id", () => {
    expect(JQ_DEFAULT).toEqual({ free: false, dark: false, legless: false, pawn: false, sides: [true, true] });
    expect(jieqiRulesOf(["free-guard"])).toEqual({ free: true, dark: false, legless: false, pawn: false });
    expect(jieqiRulesOf(["free-guard", "dark-capture"], [true, false])).toEqual({ free: [true, false], dark: true, legless: false, pawn: false });
    // 过河兵在揭棋里整盘双方一个开关，不按方
    expect(jieqiRulesOf(["pawn-sideways"], [true, false])).toEqual({ free: [false, false], dark: false, legless: false, pawn: true });
    expect(variantsOfJieqi({ free: false, dark: false, pawn: true })).toEqual(["pawn-sideways"]);
    expect(JIEQI_KEYS).toEqual(["free", "dark", "legless", "pawn"]);
    expect(variantsOfJieqi({ free: false, dark: false, legless: true })).toEqual(["no-hobble"]);
    expect(variantsOfJieqi({ free: true, dark: false })).toEqual(["free-guard"]);
    expect(variantsOfJieqi({ free: [false, true], dark: true })).toEqual(["free-guard", "dark-capture"]);
    expect(variantsOfJieqi({ free: false, dark: false })).toEqual([]);
    expect(variantsOfJieqi(null)).toEqual([]);
  });
});

describe("新局笺的细则", () => {
  it("揭棋出「士象自由」「马不蹩腿」「过河兵」三个开关，对弈不出", () => {
    expect(sheetVariants("jieqi").map((v) => v.name)).toEqual(["士象自由", "马不蹩腿", "过河兵"]);
    expect(ruleVariants("xiangqi", "jieqi").map((v) => v.id)).toEqual(["free-guard", "no-hobble", "pawn-sideways"]);
    expect(ruleVariants("xiangqi", "play")).toEqual([]);
    expect(ruleVariants("go", "jieqi")).toEqual([]);
    expect(sheetRows("xiangqi", "jieqi").jq).toBe(true);
  });

  it("设置 → 花样 id；笺头那一行照表写", () => {
    expect(variantsOfPrefs({ jqFree: true }, "jieqi")).toEqual(["free-guard"]);
    expect(variantsOfPrefs({ jqFree: false }, "jieqi")).toEqual([]);
    const p = { game: "xiangqi", mode: "jieqi", sides: { xiangqi: "first" } };
    expect(sheetLine("xiangqi", { ...p, jqFree: true })).toBe("揭棋 · 你执红先走 · 士象自由");
    expect(sheetLine("xiangqi", { ...p, jqFree: false })).toBe("揭棋 · 你执红先走");
    expect(variantsOfPrefs({ jqFree: true, jqPawn: true }, "jieqi")).toEqual(["free-guard", "pawn-sideways"]);
    expect(sheetLine("xiangqi", { ...p, jqPawn: true })).toBe("揭棋 · 你执红先走 · 过河兵");
    expect(sheetLine("xiangqi", { ...p, jqLegless: true, jqPawn: true })).toBe("揭棋 · 你执红先走 · 马不蹩腿 · 过河兵");
  });
});

describe("对局记录里的花样", () => {
  it("不是揭棋的回 null", () => {
    expect(jieqiOfRecord({})).toBeNull();
    expect(jieqiOfRecord(null)).toBeNull();
    expect(jieqiOfRecord({ variants: ["free-guard"] })).toBeNull();
  });

  it("旧记录 jieqi: { free, dark } 照旧读；新记录 jieqi: true + variants", () => {
    expect(jieqiOfRecord({ jieqi: { free: true, dark: false } })).toEqual({ free: true, dark: false, legless: false, pawn: false });
    expect(jieqiOfRecord({ jieqi: true, variants: ["free-guard", "dark-capture"] })).toEqual({ free: true, dark: true, legless: false, pawn: false });
    expect(jieqiOfRecord({ jieqi: true, variants: ["pawn-sideways"] })).toEqual({ free: false, dark: false, legless: false, pawn: true });
    expect(jieqiOfRecord({ jieqi: true, variants: [] })).toEqual({ free: false, dark: false, legless: false, pawn: false });
    expect(jieqiOfRecord({ jieqi: true })).toEqual({ free: false, dark: false, legless: false, pawn: false });
  });

  it("同一局旧写法、新写法导出的棋谱一样", () => {
    const g = newJieqi({ seed: 7, rules: { ...JQ_DEFAULT, free: true } });
    const fen = g.startFen;
    const moves: number[] = [];
    for (let k = 0; k < 12 && !g.over; k++) {
      const m = g.pos.legalMoves()[k % 3] ?? g.pos.legalMoves()[0];
      g.play(m);
      moves.push(m);
    }
    expect(fen).toBe(dealFen(7));
    const base = { game: "xiangqi", fen, mode: "play", level: "normal", you: "red", result: null, turns: moves.length, startedAt: Date.UTC(2026, 11, 2) };
    const old = { ...base, jieqi: { free: true, dark: true } };
    const now = { ...base, jieqi: true, variants: variantsOfJieqi({ free: true, dark: true }) };
    expect(toText(now, moves)).toBe(toText(old, moves));
    expect(toPgn(now, moves)).toBe(toPgn(old, moves));
    expect(toText(now, moves)).toContain("士象自由、暗着吃");
  });
});

describe("揭棋的过河兵、马不蹩腿", () => {
  // 红兵（翻开的）站在自己这半盘的正中，左右都空；两边的将不在一条线上
  const FEN = "3k5/9/9/9/9/9/4P4/9/9/5K3 w - - 0 1";
  const pawnMoves = (g: ReturnType<typeof newJieqi>) => {
    const at = [...g.pos.cells.keys()].find((s) => typeOf(g.pos.cells[s]) === PAWN);
    return g.pos.legalMoves().filter((m) => (m & 127) === at).length;
  };

  it("开了：翻开的兵没过河也能横走；不开照旧只能往前", () => {
    const on = newJieqi({ seed: 1, rules: { ...JQ_DEFAULT, sides: [false, false], pawn: true }, base: FEN });
    const off = newJieqi({ seed: 1, rules: { ...JQ_DEFAULT, sides: [false, false] }, base: FEN });
    expect(pawnMoves(off)).toBe(1);
    expect(pawnMoves(on)).toBe(3);
  });

  it("马不蹩腿：翻开的马蹩着腿也能跳；不开照旧被蹩", () => {
    // 红马在 e3，正前方 e4 有自己的兵蹩着往上那两步
    const fen = "3k5/9/9/9/9/4P4/4N4/9/9/5K3 w - - 0 1";
    const knightMoves = (g: ReturnType<typeof newJieqi>) => {
      const at = [...g.pos.cells.keys()].find((s) => typeOf(g.pos.cells[s]) === KNIGHT);
      return g.pos.legalMoves().filter((m) => (m & 127) === at).length;
    };
    const on = newJieqi({ seed: 1, rules: { ...JQ_DEFAULT, sides: [false, false], legless: true }, base: fen });
    const off = newJieqi({ seed: 1, rules: { ...JQ_DEFAULT, sides: [false, false] }, base: fen });
    expect(knightMoves(on) - knightMoves(off)).toBe(2);
  });

  it("暗着的兵不管这个开关（照位置往前走一步）", () => {
    const g = newJieqi({ seed: 3, rules: { ...JQ_DEFAULT, pawn: true } });
    const plain = newJieqi({ seed: 3, rules: JQ_DEFAULT });
    const both = newJieqi({ seed: 3, rules: { ...JQ_DEFAULT, pawn: true, legless: true } });
    expect(both.pos.legalMoves().slice().sort()).toEqual(plain.pos.legalMoves().slice().sort());
    expect(g.pos.legalMoves().slice().sort()).toEqual(plain.pos.legalMoves().slice().sort());
  });

  it("记录、棋谱带上过河兵", () => {
    const g = newJieqi({ seed: 7, rules: { ...JQ_DEFAULT, pawn: true } });
    const meta = { game: "xiangqi", fen: g.startFen, mode: "play", level: "normal", you: "red", result: null, turns: 0, startedAt: Date.UTC(2026, 11, 18), jieqi: true, variants: ["pawn-sideways"] };
    expect(toText(meta, [])).toContain("过河兵");
    expect(toPgn(meta, [])).toContain('[JieqiRules "pawn"]');
  });
});

