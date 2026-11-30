// 围棋逐手分析 go-analysis.js（G2a，docs/go.md §2.2、§3.1、§3.2）：战术错（准的）、损失分档、只报看得准的、切片（假的钟）。
import { describe, expect, it } from "vitest";
import { BLACK, Game, PASS, WHITE, cellOf, coordName } from "../web/go-rules.js";
import { makeRng, randomPlayer, simplePlayer } from "../web/go-engine.js";
import {
  Analysis,
  GameAnalysis,
  LOSS,
  buildPly,
  grade,
  observation,
  shouldIntercept,
  tactics,
  tacticsSteps,
  toPct,
  type GoRaw,
} from "../web/go-analysis.js";

const E = ".........";
/** 9 路字符画（只写中间几行也行：不够 9 行的上下补空行，第 top 行开始）→ Game（setup）。 */
function from(rows: string[], turn: number = BLACK, size = 9): Game {
  const all = rows.length === size ? rows : [...rows, ...Array(size - rows.length).fill(".".repeat(size))];
  const black: number[] = [];
  const white: number[] = [];
  all.forEach((r, y) => [...r].forEach((ch, x) => (ch === "x" ? black : ch === "o" ? white : []).push(y * size + x)));
  return new Game({ size, setup: { black, white, turn } });
}
const mid = (rows: string[]) => [E, E, E, ...rows];
const kinds = (g: Game, mv: string) => {
  const t = tactics(g, cellOf(mv, g.size)!);
  return { errors: t.errors.map((e) => e.kind), good: t.good.map((e) => e.kind), t };
};

describe("战术错（准的）", () => {
  it("送吃：下完自己 3 子只剩一口气", () => {
    const { errors, t } = kinds(from(mid(["...o.o...", "..oxx.o..", "...ooo..."])), "F5");
    expect(errors).toEqual(["selfAtari"]);
    expect(t.errors[0].size).toBe(3);
    expect(shouldIntercept(t)).toBe(true);
  });

  it("两子的送吃不报（弃子是正常下法，§2.2 只报 ≥ 3 子）", () => {
    expect(kinds(from(mid(["....oo...", "..ox..o..", "...ooo..."])), "E5").errors).toEqual([]);
  });

  it("该逃没逃：3 子被叫吃、G5 逃得掉，下在别处", () => {
    const { errors, t } = kinds(from(mid(["..oooo...", "..oxxx...", "..oooo..."])), "B2");
    expect(errors).toEqual(["ignoredAtari"]);
    expect(coordName(t.errors[0].at!, 9)).toBe("G5");
    // 逃了就没事
    expect(kinds(from(mid(["..oooo...", "..oxxx...", "..oooo..."])), "G5").errors).toEqual([]);
  });

  it("逃不掉的块不逃：不算错（该放就放）", () => {
    expect(kinds(from(mid(["..ooooo..", "..oxxx.o.", "..ooooo.."])), "B2").errors).toEqual([]);
  });

  it("逃征子：被叫吃的一子长出去，还是被征吃（不限大小）", () => {
    const { errors, t } = kinds(from(mid(["....o....", "...ox....", "....oo..."])), "F5");
    expect(errors).toEqual(["ladder"]);
    expect(shouldIntercept(t)).toBe(true);
  });

  it("填眼：两只眼的活棋自己填掉一只", () => {
    const { errors } = kinds(from(["x.x..xo..", "xxxxxxo..", "ooooooo.."]), "B9");
    expect(errors).toEqual(["fillEye"]);
  });

  it("自紧气：连上以后只剩两口气、被征吃（下之前安全）", () => {
    const { errors } = kinds(from(mid(["..oooo...", "..oxxx...", "..o..o...", "...o....."])), "D4");
    expect(errors).toEqual(["selfFill"]);
  });

  it("该提不提：白 3 子被叫吃、不提它就逃了（不拦，只记）", () => {
    const { errors, t } = kinds(from(mid(["..xxxx...", "..xooo...", "..xxxx..."])), "B2");
    expect(errors).toEqual(["missedCapture"]);
    expect(coordName(t.errors[0].at!, 9)).toBe("G5");
    expect(shouldIntercept(t)).toBe(false);
  });

  it("大龙：直三的黑龙（7 子）该补不补，白先就死", () => {
    const g = from(["x...xo...", "xxxxxo...", "oooooo..."]);
    expect(kinds(g, "J1").errors).toEqual(["dragon"]);
    expect(kinds(g, "C9").errors).toEqual([]);
  });

  it("好棋：吃掉 4 子、叫吃以后征得到、杀掉大龙", () => {
    expect(kinds(from(mid(["..xxxxx..", "..xoooo..", "..xxxxx.."])), "H5").good).toEqual(["capture"]);
    expect(kinds(from(mid(["....x....", "...xo....", ".....x..."])), "E4").good).toEqual(["ladder"]);
    expect(kinds(from(["o...oxx..", "oooooxx..", "xxxxxx..."]), "C9").good).toEqual(["kill"]);
  });

  it("平常的一手什么都不报；停一手什么都不报", () => {
    const g = from(mid(["..oooo...", "...xx....", E]));
    expect(kinds(g, "G7").errors).toEqual([]);
    expect(tactics(g, PASS)).toEqual({ captured: 0, errors: [], good: [] });
  });

  it("看不准的不报：大龙被围住但里面空点太多（> 10）就不算死活", () => {
    const g = from(["x......xo", "x......xo", "xxxxxxxxo", "ooooooooo"]);
    expect(kinds(g, "J1").errors).toEqual([]);
  });

  it("tacticsSteps 切片做完和 tactics 一样", () => {
    const g = from(["x...xo...", "xxxxxo...", "oooooo..."]);
    const it2 = tacticsSteps(g, cellOf("J1", 9)!);
    let r = it2.next();
    let n = 0;
    while (!r.done) {
      n++;
      r = it2.next();
    }
    expect(n).toBeGreaterThan(0);
    expect(r.value).toEqual(tactics(g, cellOf("J1", 9)!));
  });
});

describe("损失分档", () => {
  it("阈值：9 路 3 / 8 / 20，13、19 路 4 / 12 / 25", () => {
    expect(LOSS[9]).toEqual({ good: 3, slack: 8, blunder: 20 });
    expect([grade(0), grade(2.9), grade(3), grade(7.9), grade(8), grade(19.9), grade(20)]).toEqual(["good", "good", "ok", "ok", "slack", "slack", "blunder"]);
    expect([grade(11, 13), grade(12, 19), grade(25, 13)]).toEqual(["ok", "slack", "blunder"]);
  });

  const raw = (winrate: number, top: number[] = [], visits: number[] = []): GoRaw => ({
    winrate,
    score: 0,
    sims: 3000,
    top: top.map((cell, k) => ({ cell, visits: visits[k] ?? 100, winrate, score: 0 })),
    own: new Float32Array(81),
    over: false,
  });

  it("9 路：胜率掉 25 个百分点是大错；访问最多的那手是好棋；局势分从主人那边看", () => {
    const g = from(mid(["..oooo...", "...xx....", E]));
    const cell = cellOf("G7", 9)!;
    const p = buildPly({ game: g, cell, by: "you", turn: 1, before: raw(0.6, [cellOf("D3", 9)!]), after: raw(0.65), you: BLACK });
    expect(p.loss).toBe(25);
    expect(p.grade).toBe("blunder");
    expect(p.before).toBe(toPct(0.6));
    expect(p.score).toBe(-toPct(0.65));
    const q = buildPly({ game: g, cell, by: "you", turn: 1, before: raw(0.6, [cell]), after: raw(0.42), you: BLACK });
    expect(q.top).toBe(true);
    expect(q.grade).toBe("good");
    // 她走的：局势分从主人（白）看
    const h = buildPly({ game: g, cell, by: "her", turn: 1, before: raw(0.6, [cell]), after: raw(0.42), you: WHITE });
    expect(h.before).toBe(-toPct(0.6));
  });

  it("13、19 路：胜率差只当方向，不分档（rough）；有战术错还是大错", () => {
    const g = from(Array(13).fill(".".repeat(13)), BLACK, 13);
    const cell = cellOf("G7", 13)!;
    const p = buildPly({ game: g, cell, by: "you", turn: 1, before: raw(0.6, [0]), after: raw(0.8), you: BLACK });
    expect(p.rough).toBe(true);
    expect(p.loss).toBe(40);
    expect(p.grade).toBeNull();
    expect(observation(p).diff).toBeNull();
    const tac = { captured: 0, errors: [{ kind: "selfAtari" as const, size: 3, stones: [] }], good: [] };
    expect(buildPly({ game: g, cell, by: "you", turn: 1, before: raw(0.6, [0]), after: raw(0.8), you: BLACK, tactic: tac }).grade).toBe("blunder");
  });

  it("给水平分的观测：before、diff、大错、最好", () => {
    const g = from(mid(["..oooo...", "...xx....", E]));
    const cell = cellOf("G7", 9)!;
    const p = buildPly({ game: g, cell, by: "you", turn: 1, before: raw(0.55, [cell]), after: raw(0.45), you: BLACK });
    expect(observation(p)).toEqual({ before: toPct(0.55), diff: 0, only: false, blunder: false, best: true, tactical: 0 });
  });
});

describe("搜索和一盘的分析", () => {
  it("同一个局面、同一个种子，分析出来一样", () => {
    const g = new Game({ size: 9 });
    g.play(cellOf("E5", 9)!);
    const a = new Analysis(g, { sims: 400 }).run();
    const b = new Analysis(g, { sims: 400 }).run();
    expect(a.top).toEqual(b.top);
    expect(a.winrate).toBeGreaterThan(0);
    expect(a.winrate).toBeLessThan(1);
  });

  // 切片用假的钟（每问一次走 1 毫秒），在哪台机器上、别的测试同时跑都一样；真的每片多久（docs/features.md）用 bench/slice-timing.mjs 量
  it("一盘从头到尾：每手一个分析、战术错和单独算的一样；切片（假的钟）每片不超过切片长度 + 几次读钟", { timeout: 30_000 }, () => {
    const rng = makeRng(7);
    const g = new Game({ size: 9 });
    while (!g.over && g.moves.length < 40) g.play(g.turn === BLACK ? simplePlayer(g, rng) : randomPlayer(g, rng));
    let t = 0;
    const now = () => (t += 1);
    const a = new GameAnalysis(g, { you: BLACK, sims: 300, now });
    const slices: number[] = [];
    let done = false;
    while (!done) {
      const t0 = t;
      done = a.step(12);
      slices.push(t - t0);
    }
    expect(a.plies).toHaveLength(g.moves.length);
    // 第 5 手的战术错和单独算的一样
    const h = new Game({ size: 9 });
    for (const m of g.moves.slice(0, 5)) h.play(m.cell);
    expect(a.plies[5].errors).toEqual(tactics(h, g.moves[5].cell).errors);
    expect(a.plies.every((p, k) => p.turn === k + 1 && p.by === (g.moves[k].color === BLACK ? "you" : "her"))).toBe(true);
    // 每一片：读到 12 就让；越过的只有收尾那几次读钟（搜索那段结尾一次、这一片判断和记最长各一次……），每一片都查、不只看九成
    expect(slices.length).toBeGreaterThan(g.moves.length);
    expect(Math.max(...slices)).toBeLessThanOrEqual(12 + 5);
    expect(a.longest).toBeLessThanOrEqual(12 + 4);
  });
});
