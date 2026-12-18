// 性子（web/temper.js、docs/board-games/f4-design.md §3）：迟滞、封顶、克制度压强度、赢定了不换、换的次数、同种子可复现。
// 全是纯函数，不用钟。

import { describe, expect, it } from "vitest";
import { DELTA } from "../web/mimic.js";
import { GAP, MAX_HOT, MAX_SWAPS, S_CAP, S_FLOOR, freshState, paceOf, paceWait, SLOW_MAX, TEMPER_STAMP, MOODS, restraintOf, situationOf, temperOf, temperPick, goSurface, xiangqiSurface } from "../web/temper.js";
import { Game as GoGame } from "../web/go-rules.js";
import { Position, moveOf } from "../web/xiangqi-rules.js";
import { rng } from "./helpers.js";
import { DOUBT, herDoubts } from "../web/feel-moves.js";

/** 她视角的分序列（百分），最后一个是现在。 */
const lead = (v: number[]) => v;
const base = { game: "gomoku", r: 0.2 };

/** 一路喂分序列，回每手的结果。 */
function run(seq: number[][], r = 0.2) {
  let st = freshState();
  return seq.map((pcts, nth) => {
    const t = temperOf({ ...base, r, nth, pcts }, st);
    st = t.state;
    return t;
  });
}

describe("situationOf", () => {
  it("算 lead、swing、bite、tempo", () => {
    // 你最近三手让她的分一路往下掉
    const s = situationOf("gomoku", lead([40, 40, 30, 30, 15, 15, 0]));
    expect(s.lead).toBe(0);
    expect(s.swing).toBe(-22.5);
    expect(s.tempo).toBe(3);
    expect(situationOf("gomoku", [0, 0, 0, 50]).bite).toBe(true);
    expect(situationOf("gomoku", [0, 5, 0, 8]).bite).toBe(false);
  });
});

describe("temperOf", () => {
  it("局势平平：没有情绪", () => {
    const out = run([[0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]]);
    expect(out.every((o) => o.mood === "平" && o.s === 0)).toBe(true);
  });

  it("领先又稳：得意；强度封顶 S_CAP", () => {
    const seq = [0, 1, 2, 3, 4].map((k) => Array(2 * k + 3).fill(80));
    const last = run(seq).at(-1)!;
    expect(last.mood).toBe("得意");
    expect(last.s).toBeLessThanOrEqual(S_CAP + 1e-9);
    expect(last.s).toBeGreaterThanOrEqual(S_FLOOR);
  });

  it("克制度高：同样的局势强度压下去，低于下限当平", () => {
    const seq = [0, 1, 2, 3, 4].map((k) => Array(2 * k + 3).fill(80));
    const low = run(seq, 0.2).at(-1)!;
    const high = run(seq, 0.85).at(-1)!;
    expect(high.s).toBeLessThan(low.s);
    expect(high.mood).toBe("平");
    expect(restraintOf("gomoku", 8, 9)).toBeCloseTo(0.85);
    expect(restraintOf("gomoku", 0, 9)).toBeCloseTo(0.2);
  });

  it("迟滞：得意触发后至少撑 HOLD 手，分掉下来也不一手就变", () => {
    const hot = Array(7).fill(80);
    let st = freshState();
    const moods: string[] = [];
    // 前三手领先高、之后分回到 0
    for (let nth = 0; nth < 8; nth++) {
      const pcts = nth < 3 ? hot : Array(7).fill(nth < 5 ? 20 : 0);
      const t = temperOf({ ...base, nth, pcts }, st);
      st = t.state;
      moods.push(t.mood);
    }
    const first = moods.indexOf("得意");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(moods.slice(first, first + 3).every((m) => m === "得意")).toBe(true);
    // 最后退回平
    expect(moods.at(-1)).toBe("平");
  });

  it("急：分被追着掉", () => {
    const out = run([[0, 0, 0], [60, 60, 60, 60, 20], [60, 60, 60, 60, 60, 60, 0]]);
    expect(out.at(-1)!.mood === "急" || out.at(-1)!.mood === "上头").toBe(true);
  });

  it("上头一局最多 MAX_HOT 次", () => {
    let st = freshState();
    let entered = 0;
    let prev = "平";
    // 每隔一段来一次大动静（bite），中间平
    for (let nth = 0; nth < 40; nth++) {
      const spike = nth % 6 === 0;
      const pcts = spike ? [60, 60, 60, 60, 20, 20, 20].slice(0, 5).concat([-30]) : [0, 0, 0, 0, 0, 0];
      const t = temperOf({ ...base, nth, pcts }, st);
      st = t.state;
      if (t.mood === "上头" && prev !== "上头") entered++;
      prev = t.mood;
    }
    expect(entered).toBeLessThanOrEqual(MAX_HOT);
  });

  it("temperament 0.5 不改强度，高一点更大", () => {
    const seq = [0, 1, 2, 3, 4].map((k) => Array(2 * k + 3).fill(80));
    let st = freshState();
    let st2 = freshState();
    let a, b;
    seq.forEach((pcts, nth) => {
      a = temperOf({ ...base, nth, pcts, temperament: 0.5 }, st);
      b = temperOf({ ...base, nth, pcts, temperament: 0.9 }, st2);
      st = a.state;
      st2 = b.state;
    });
    expect(b!.s).toBeGreaterThanOrEqual(a!.s);
  });
});

describe("temperPick", () => {
  const cands = [
    { move: 1, score: 10 },
    { move: 2, score: 9 },
    { move: 3, score: 8 },
    { move: 4, score: -40 },
  ];
  const featsOf = (m: number) => ({ heat: m === 3 ? 1 : 0, act: m === 3 ? "攻" : "守" });
  const go = (o: Partial<Parameters<typeof temperPick>[1]> = {}) =>
    temperPick("gomoku", { mood: "上头", s: 0.6, state: freshState(), nth: 10, cands, engine: 1, featsOf, rng: () => 0, ...o } as Parameters<typeof temperPick>[1]);

  it("上头：在 Δ 以内按表面换（不看分），Δ 以外的不会选", () => {
    const r = go();
    expect(r.swapped).toBe(true);
    expect(r.move).toBe(3);
    expect(10 - cands.find((c) => c.move === r.move)!.score).toBeLessThanOrEqual(DELTA.gomoku * 2);
  });

  it("定胜负：不换，得意也不放", () => {
    expect(go({ decisive: () => true }).swapped).toBe(false);
    expect(go({ mood: "得意", decisive: () => true }).swapped).toBe(false);
  });

  it("平、沉：不换", () => {
    expect(go({ mood: "平" }).swapped).toBe(false);
    expect(go({ mood: "沉" }).swapped).toBe(false);
  });

  it("她本来那一手就在 Δ 以外：不碰", () => {
    expect(go({ engine: 4 }).swapped).toBe(false);
  });

  it("换了以后要隔 GAP 手、一局最多 MAX_SWAPS 次", () => {
    const r = go();
    expect(go({ state: r.state, nth: 10 + GAP - 1 }).swapped).toBe(false);
    expect(go({ state: r.state, nth: 10 + GAP }).swapped).toBe(true);
    let st = freshState();
    let n = 0;
    for (let nth = 0; nth < 200; nth += GAP) {
      const x = go({ state: st, nth, mood: "急" });
      st = x.state;
      if (x.swapped) n++;
    }
    expect(n).toBe(MAX_SWAPS.gomoku);
  });

  it("上头换的次数一局最多 MAX_HOT", () => {
    let st = freshState();
    let n = 0;
    for (let nth = 0; nth < 200; nth += GAP) {
      const x = go({ state: st, nth });
      st = x.state;
      if (x.swapped) n++;
    }
    expect(n).toBeLessThanOrEqual(MAX_HOT);
  });

  it("触发概率是强度：s 小多半不换；同一个种子结果一样", () => {
    const trial = (seed: number) => {
      const r = rng(seed);
      let swaps = 0;
      const out: number[] = [];
      for (let k = 0; k < 400; k++) {
        const x = go({ s: 0.25, rng: r, nth: 10 });
        out.push(x.move);
        if (x.swapped) swaps++;
      }
      return { swaps, out };
    };
    const a = trial(7);
    const b = trial(7);
    expect(a.out).toEqual(b.out);
    expect(a.swaps / 400).toBeGreaterThan(0.15);
    expect(a.swaps / 400).toBeLessThan(0.35);
  });
});

describe("paceOf", () => {
  it("急比平快、不犹豫；沉慢、更犹豫", () => {
    expect(paceOf("平").mul).toBe(1);
    expect(paceOf("急").mul).toBeLessThan(1);
    expect(paceOf("急").doubt).toBe(0);
    expect(paceOf("沉").mul).toBeGreaterThan(1);
    expect(paceOf("沉").doubt).toBeGreaterThan(1);
  });
});

describe("paceWait", () => {
  it("平照 minMs；急、上头、得意不低于地板；沉慢一点、最多多想 SLOW_MAX", () => {
    expect(paceWait("平", 350, 350)).toBe(350);
    expect(paceWait("急", 350, 350)).toBe(350);
    expect(paceWait("急", 2000, 350)).toBe(1000);
    expect(paceWait("上头", 2000, 350)).toBe(400);
    expect(paceWait("沉", 350, 350)).toBe(490);
    expect(paceWait("沉", 5000, 350)).toBe(5000 + SLOW_MAX);
  });
  it("快棋只快不慢", () => {
    expect(paceWait("沉", 350, 350, true)).toBe(350);
    expect(paceWait("急", 2000, 350, true)).toBe(1000);
  });
});

describe("犹豫跟着性子", () => {
  it("急、上头不犹豫；沉在前两手差得多一点时也犹豫", () => {
    const gap = DOUBT.gap * 1.4;
    expect(herDoubts({ ms: DOUBT.ms + 1, loose: paceOf("急").doubt })).toBe(false);
    expect(herDoubts({ best: 10, second: 10 - gap })).toBe(false);
    expect(herDoubts({ best: 10, second: 10 - gap, loose: paceOf("沉").doubt })).toBe(true);
    expect(herDoubts({ best: 10, second: 10 - gap, loose: paceOf("平").doubt })).toBe(false);
  });
});

describe("神色小印", () => {
  it("四种情绪各有一枚，平没有", () => {
    for (const m of MOODS) expect(TEMPER_STAMP[m]?.ch).toHaveLength(1);
    expect(TEMPER_STAMP.平).toBeUndefined();
  });
});

describe("xiangqiSurface", () => {
  // 红车在 a1（格号 9），黑卒在 i1（17），黑将 e9、红帅 e0
  const pos = new Position("4k4/9/9/9/9/9/9/9/R7p/3K5 w - - 0 1");
  it("吃子比走闲棋凶，吃得越大越凶", () => {
    const take = xiangqiSurface(pos, moveOf(9, 17));
    const quiet = xiangqiSurface(pos, moveOf(9, 10));
    expect(take.act).toBe("攻");
    expect(take.heat).toBeGreaterThan(quiet.heat);
    expect(quiet).toEqual({ heat: 0, act: "平" });
    const big = new Position("4k4/9/9/9/9/9/9/9/R7r/3K5 w - - 0 1");
    expect(xiangqiSurface(big, moveOf(9, 17)).heat).toBeGreaterThan(take.heat);
  });
  it("将军算攻，不改传进来的局面", () => {
    const before = pos.fen();
    const check = xiangqiSurface(pos, moveOf(9, 13));
    expect(check.act).toBe("攻");
    expect(check.heat).toBeGreaterThan(0);
    expect(pos.fen()).toBe(before);
  });
});

describe("goSurface", () => {
  // 黑 40、白 0（角）、黑 1：白角子只剩一口气（9）；白再走一手远处，轮到黑
  const g = new GoGame({ size: 9 });
  for (const c of [40, 0, 1, 70]) g.play(c);
  it("提子、打吃算攻，闲着的一点没有表面", () => {
    const quietG = new GoGame({ size: 9 });
    for (const c of [40, 0]) quietG.play(c);
    expect(goSurface(g.board, 9, g.turn)).toMatchObject({ act: "攻" });
    expect(goSurface(g.board, 9, g.turn).heat).toBeGreaterThan(0.4);
    expect(goSurface(quietG.board, 1, quietG.turn)).toMatchObject({ act: "攻" });
    expect(goSurface(g.board, 44, g.turn)).toEqual({ heat: 0, act: "平" });
  });
  it("不改传进来的盘，下不了的点没有表面", () => {
    const key = g.board.key();
    goSurface(g.board, 9, g.turn);
    expect(g.board.key()).toBe(key);
    expect(goSurface(g.board, 40, g.turn)).toEqual({ heat: 0, act: "平" });
  });
});
