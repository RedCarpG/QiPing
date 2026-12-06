// 性子（web/temper.js、docs/board-games/f4-design.md §3）：迟滞、封顶、克制度压强度、赢定了不换、换的次数、同种子可复现。
// 全是纯函数，不用钟。

import { describe, expect, it } from "vitest";
import { DELTA } from "../web/mimic.js";
import { GAP, MAX_HOT, MAX_SWAPS, S_CAP, S_FLOOR, freshState, paceOf, restraintOf, situationOf, temperOf, temperPick } from "../web/temper.js";
import { rng } from "./helpers.js";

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
