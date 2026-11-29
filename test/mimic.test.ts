// 棋风学你（docs/board-games/bond.md §3.3、web/mimic.js）：只在「和最好的差不超过 Δ」的几步里挑最像你的，不让她变弱。
// 用自对弈摆出一批真局面，每个局面拿分析的候选和她引擎本来的那一步，看换过的那一步和最好的差多少（损失）。
// 钟都是假的（一次加 1），不靠真实时间。

import { describe, expect, it } from "vitest";
import { DELTA, describe as describeProfile, goFeatures, gomokuFeatures, likeness, pickLike, profileOf, xiangqiFeatures, yourFeatures, type Profile } from "../web/mimic.js";
import { Search as GSearch } from "../web/gomoku-ai.js";
import { Analysis as GAnalysis, toPct as gPct } from "../web/gomoku-analysis.js";
import { newGame, play } from "../web/gomoku-rules.js";
import { Analysis as XAnalysis, toPct as xPct } from "../web/xiangqi-analysis.js";
import { Search as XSearch } from "../web/xiangqi-engine.js";
import { Game as XGame } from "../web/xiangqi-rules.js";
import { Analysis as GoAnalysis } from "../web/go-analysis.js";
import { Game as GoGame } from "../web/go-rules.js";
import { rng } from "./helpers.js";

function fakeClock() {
  let t = 0;
  return () => (t += 1);
}

/** 五子棋自对弈：每一手的局面（下之前的 cells、轮到谁）和着法。 */
function gomokuGames(n: number, len: number) {
  const games: { moves: number[] }[] = [];
  const spots: { cells: Int8Array; color: 1 | 2; nth: number }[] = [];
  for (let s = 0; s < n; s++) {
    const g = newGame();
    const r = rng(100 + s);
    // 开局前两手随机一点，局面才不一样
    const first = [112, 112 + 1 + 15 * (s % 3), 112 - 16 + (s % 2) * 2];
    for (const c of first) play(g, c % 15, Math.floor(c / 15));
    while (g.moves.length < len && !g.over) {
      spots.push({ cells: new Int8Array(g.cells), color: g.turn, nth: Math.floor(g.moves.length / 2) });
      const best = new GSearch(g.cells, g.turn, "easy", { rng: r, now: fakeClock(), budgetMs: 400 }).run();
      play(g, best.move % 15, Math.floor(best.move / 15));
    }
    games.push({ moves: [...g.moves] });
  }
  return { games, spots };
}

describe("学你：你的样子", () => {
  it("局数、手数不够不学；够了每样特征是个分布（加起来是 1）", () => {
    const { games } = gomokuGames(4, 14);
    expect(profileOf("gomoku", games.slice(0, 2).map((g) => ({ you: "black", moves: g.moves })))).toBeNull();
    const p = profileOf("gomoku", games.map((g) => ({ you: "black", moves: g.moves })))!;
    expect(p.games).toBe(4);
    for (const dist of Object.values(p.f)) expect(Object.values(dist).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
    expect(Object.keys(p.f)).toEqual(expect.arrayContaining(["act", "dir", "touch", "ring", "side"]));
  });

  it("特征：五子棋天元、贴着；象棋哪个子、进退；围棋几线、哪种点", () => {
    const cells = new Int8Array(225);
    cells[112] = 2;
    expect(gomokuFeatures(cells, 1, 113, 0)).toMatchObject({ ring: "1", touch: "贴" });
    const x = new XGame();
    const pos = x.pos;
    const cannon = pos.legalMoves().find((m) => pos.roleAt(m & 127) === 6 && (m >> 7) % 9 === 4)!;
    expect(xiangqiFeatures(pos, cannon, 0)).toMatchObject({ piece: "6", open: "6", fwd: "平", cap: "走" });
    const go = new GoGame({ size: 19 });
    expect(goFeatures(go.cells, 19, 1, 3 * 19 + 3, 0)).toMatchObject({ line: "4", open: "星", touch: "离" });
    expect(goFeatures(go.cells, 19, 1, 2 * 19 + 2, 0).open).toBe("三三");
  });

  it("说成几句给她（不带数）", () => {
    const p: Profile = { game: "gomoku", games: 5, f: { ring: { "0": 0.8, "1": 0.2 }, act: { 攻: 0.7, 守: 0.3 }, touch: { 贴: 0.7, 离: 0.3 }, dir: { "0": 0.5, "-": 0.5 } } };
    const d = describeProfile(p);
    expect(d[0]).toBe("开局爱下在天元上");
    expect(d).toContain("爱先做自己的棋");
    expect(d.join("")).not.toMatch(/\d/);
  });
});

describe("学你：只在差不多好的几步里挑", () => {
  const profile: Profile = { game: "gomoku", games: 5, f: { touch: { 贴: 1 }, act: { 守: 1 } } };
  const feats = (m: number) => (m === 2 ? { touch: "贴", act: "守" } : { touch: "离", act: "攻" });

  it("差得多的不换；她本来那步差得多（梯子上故意的）也不碰；分出胜负的不碰", () => {
    const cands = [
      { move: 1, score: 10 },
      { move: 2, score: 4 },
    ];
    expect(pickLike({ cands, engine: 1, delta: 3, profile, featsOf: feats })).toEqual({ move: 1, mimic: false });
    expect(pickLike({ cands, engine: 1, delta: 6, profile, featsOf: feats })).toEqual({ move: 2, mimic: true });
    expect(pickLike({ cands: [...cands, { move: 3, score: -20 }], engine: 3, delta: 6, profile, featsOf: feats }).move).toBe(3);
    expect(pickLike({ cands, engine: 1, delta: 6, profile, featsOf: feats, decisive: () => true }).mimic).toBe(false);
    expect(pickLike({ cands, engine: 1, delta: 6, profile: null, featsOf: feats }).mimic).toBe(false);
  });

  it("五子棋：一批自对弈局面里，换过的每一步和最好的都差不超过 3 分（局势分）", { timeout: 30_000 }, () => {
    const { games, spots } = gomokuGames(3, 22);
    const p = profileOf("gomoku", games.map((g) => ({ you: "black", moves: g.moves })))!;
    let changed = 0;
    let worst = 0;
    for (const s of spots) {
      const res = new GAnalysis(s.cells, s.color, { now: fakeClock(), budgetMs: 1e9, depth: 2 }).run();
      const cands = res.ranked.map((r: { i: number; score: number }) => ({ move: r.i, score: gPct(r.score) }));
      const engine = cands[Math.min(1, cands.length - 1)]?.move ?? cands[0].move;
      const pick = pickLike({ cands, engine, delta: DELTA.gomoku, profile: p, featsOf: (c) => gomokuFeatures(s.cells, s.color, c, s.nth), decisive: (t) => Math.abs(t) >= 90 });
      const top = Math.max(...cands.map((c) => c.score));
      const got = cands.find((c) => c.move === pick.move)!.score;
      const mine = cands.find((c) => c.move === engine)!.score;
      if (pick.mimic) {
        changed++;
        expect(top - got).toBeLessThanOrEqual(DELTA.gomoku);
        expect(top - mine).toBeLessThanOrEqual(DELTA.gomoku);
        // 换过去的不比她本来那步差出 Δ
        expect(mine - got).toBeLessThanOrEqual(DELTA.gomoku);
        expect(likeness(p, gomokuFeatures(s.cells, s.color, pick.move, s.nth))).toBeGreaterThan(likeness(p, gomokuFeatures(s.cells, s.color, engine, s.nth)));
      } else expect(pick.move).toBe(engine);
      worst = Math.max(worst, top - got - Math.max(0, top - mine));
    }
    expect(spots.length).toBeGreaterThan(30);
    expect(changed).toBeGreaterThan(0);
    expect(worst).toBeLessThanOrEqual(DELTA.gomoku);
  });

  it("象棋：自对弈局面里，换过的每一步和最好的差不超过 30 分", () => {
    const r = rng(7);
    let changed = 0;
    let n = 0;
    const games: { you: string; moves: number[] }[] = [];
    for (let s = 0; s < 3; s++) {
      const g = new XGame();
      for (let k = 0; k < 16 && !g.over; k++) {
        const raw = new XAnalysis(g, { now: fakeClock(), budgetMs: 1e9, maxDepth: 2 }).run();
        const best = new XSearch(g, "easy", { now: fakeClock(), rng: r, maxDepth: 2, book: false }).run();
        if (games.length >= 1) {
          const p = profileOf("xiangqi", games)!;
          const cands = raw.best.map((e: { move: number; score: number }) => ({ move: e.move, score: e.score }));
          const top = Math.max(...cands.map((c: { score: number }) => c.score));
          const pick = pickLike({ cands, engine: best.move, delta: DELTA.xiangqi, profile: p, featsOf: (m) => xiangqiFeatures(g.pos, m, Math.floor(k / 2)), decisive: (t) => Math.abs(xPct(t)) >= 90 });
          n++;
          if (pick.mimic) {
            changed++;
            expect(top - cands.find((c: { move: number }) => c.move === pick.move)!.score).toBeLessThanOrEqual(DELTA.xiangqi);
          } else expect(pick.move).toBe(best.move);
        }
        g.play(best.move);
      }
      games.push({ you: "red", moves: [...g.moves] }, { you: "black", moves: [...g.moves] }, { you: "red", moves: [...g.moves] });
    }
    expect(n).toBeGreaterThan(20);
    // 开局阶段差不多好的几步多：至少换过一次
    expect(changed).toBeGreaterThan(0);
  });

  it("围棋 9 路：换过的每一手和最好的胜率差不超过 2%", () => {
    const g = new GoGame({ size: 9 });
    const mine = [20, 24, 56, 60, 40, 30];
    const past = [
      { you: "black", moves: [20, 60, 24, 56, 40, 31, 30, 22, 50, 58, 21, 59, 23, 57] },
      { you: "black", moves: [20, 60, 24, 56, 30, 41, 32, 49, 39, 33] },
      { you: "black", moves: [24, 56, 20, 60, 22, 50, 29, 51, 38, 42] },
    ];
    const p = profileOf("go", past)!;
    expect(p).not.toBeNull();
    for (const c of mine) {
      const raw = new GoAnalysis(g, { sims: 300, seed: 3, now: fakeClock() }).run();
      // 和页面一样：访问太少的胜率不准，只看访问数到最多那一点十分之一的
      const most = Math.max(...raw.top.map((t: { visits: number }) => t.visits));
      const cands = raw.top.filter((t: { visits: number }) => t.visits >= most / 10).map((t: { cell: number; winrate: number }) => ({ move: t.cell, score: t.winrate }));
      const top = Math.max(...cands.map((x: { score: number }) => x.score));
      const pick = pickLike({ cands, engine: cands[0].move, delta: DELTA.go, profile: p, featsOf: (cell) => goFeatures(g.cells, 9, g.turn, cell, 0) });
      if (pick.mimic) expect(top - cands.find((x: { move: number }) => x.move === pick.move)!.score).toBeLessThanOrEqual(DELTA.go);
      else expect(pick.move).toBe(cands[0].move);
      g.play(c);
    }
    expect(yourFeatures("go", past[0]).length).toBe(7);
  });
});
