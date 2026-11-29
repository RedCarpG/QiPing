// 围棋的梯子 L1（docs/adaptive-level.md §5.4、§8、§10）：没有 persona 时和改之前一模一样；漏看「同一块一直看不见」；
// 赢定了只在保得住的几点里挑；梯子单调、原来三档还是那三档。时间一律假的钟或按模拟次数。
import { describe, expect, it } from "vitest";
import { MISS_KINDS, Search, makeRng, newMemory, searchSpec, type Persona } from "../web/go-engine.js";
import { Game, WHITE } from "../web/go-rules.js";
import { GO, GO_QUALITY, LADDERS, findRung, rungSearch, type Rung } from "../web/rungs.js";
import { at, gameFrom } from "./go-helpers.js";

/** 假的钟：每问一次走 0.5 毫秒。 */
function fakeClock() {
  let t = 0;
  return () => (t += 0.5);
}

/**
 * 改之前（旧版）的引擎自己下的四局（9 路，前 30 手）：[黑的档, 白的档, 种子] → 每一手。
 * 手下留情 300 次模拟按平方抽、认真 60 毫秒、全力以赴 120 毫秒带多想（假的钟），一个种子从头用到尾。改了引擎这里会红。
 */
const SPEC = { easy: { sims: 300, pick: "soft" as const }, normal: { ms: 60, pick: "best" as const }, hard: { ms: 120, pick: "best" as const, extend: true } };
const BEFORE: [keyof typeof SPEC, keyof typeof SPEC, number, number[]][] = [
  ["easy", "easy", 1, [21, 31, 22, 23, 14, 15, 24, 32, 30, 13, 12, 5, 7, 60, 52, 43, 34, 42, 41, 40, 50, 51, 59, 68, 69, 70, 79, 78, 77, 76]],
  ["easy", "normal", 2, [29, 11, 1, 3, 24, 32, 50, 48, 40, 33, 23, 25, 16, 17, 34, 43, 42, 60, 52, 44, 26, 51, 41, 31, 39, 30, 21, 22, 13, 31]],
  ["normal", "hard", 3, [20, 21, 12, 13, 30, 22, 31, 40, 41, 39, 49, 47, 56, 29, 32, 50, 51, 59, 67, 58, 60, 68, 77, 11, 19, 10, 1, 66, 57, 69]],
  ["hard", "easy", 4, [58, 56, 57, 39, 48, 47, 40, 30, 38, 37, 29, 31, 32, 23, 33, 41, 42, 50, 59, 46, 49, 66, 21, 22, 20, 11, 10, 12, 13, 14]],
];

describe("没有 persona：和改之前一模一样", () => {
  for (const [a, b, seed, moves] of BEFORE) {
    it(`${a} 对 ${b}（种子 ${seed}）`, { timeout: 30_000 }, () => {
      const g = new Game({ size: 9 });
      const rng = makeRng(seed);
      while (!g.over && g.moves.length < 30) {
        const s = new Search(g, { ...SPEC[g.moves.length % 2 ? b : a], rng, now: fakeClock() });
        while (!s.step(12)) {}
        g.play(s.best!.cell);
      }
      expect(g.moves.map((m) => m.cell)).toEqual(moves);
    });
  }

  it("梯子上原来的三档就是 level，没有 persona；参数还是 LEVELS 那一份", () => {
    const byLevel: Record<string, Rung> = Object.fromEntries(GO.filter((r) => r.level).map((r) => [r.level!, r]));
    expect(Object.keys(byLevel).sort()).toEqual(["easy", "hard", "normal"]);
    for (const r of Object.values(byLevel)) {
      expect(r.persona).toBeUndefined();
      expect(rungSearch(r)).toEqual({ level: r.level, persona: null });
    }
    expect(searchSpec("easy", null, 9)).toEqual({ sims: 3000, pick: "soft", extend: false });
    expect(searchSpec("normal", null, 9)).toEqual({ ms: 2000, pick: "best", extend: false });
    expect(searchSpec("hard", null, 19)).toEqual({ ms: 10000, pick: "best", extend: true });
    // persona 的模拟次数按路数放大（手下留情 3 千 / 4 千 / 4 千的比例）
    expect(searchSpec("normal", { sims: 300 }, 9).sims).toBe(300);
    expect(searchSpec("normal", { sims: 300 }, 19).sims).toBe(400);
  });
});

// 白 E5 被叫吃（只剩 F5 一口气），往 F5 长出去还是被征吃（一路征到边）。轮到白（她）。
const LADDER = [".........", ".........", ".........", "....x....", "...xo....", "....xx...", ".........", ".........", "........."];
const one = (miss: Persona["miss"], sims = 60): Persona => ({ sims, ...(miss ? { miss } : {}) });
function pick(rows: string[], persona: Persona, seed: number, memory = newMemory(), safe?: number[]) {
  const g = gameFrom(rows, { turn: WHITE });
  const s = new Search(g, { sims: persona.sims, rng: makeRng(seed), persona, memory, ...(safe ? { safe } : {}) });
  while (!s.step(1e9)) {}
  return { cell: s.best!.cell, g, s, memory };
}

describe("漏看", () => {
  it("看不出征子的照样逃（越逃越大），看得出的不逃", () => {
    for (let seed = 0; seed < 10; seed++) {
      const blind = pick(LADDER, one({ ladder: 1 }), seed);
      expect(blind.cell, `种子 ${seed}`).toBe(at(blind.g, "F5"));
      expect([...blind.s.blind!][0]).toMatch(/^ladder:/);
      const seen = pick(LADDER, one({ ladder: 0 }), seed);
      expect(seen.cell, `种子 ${seed}`).not.toBe(at(seen.g, "F5"));
      expect(seen.s.blind).toBeNull();
    }
  });

  it("同一块一直看不见（或一直看得见）：下一手不重抽", { timeout: 30_000 }, () => {
    let hid = 0;
    for (let seed = 0; seed < 24; seed++) {
      const memory = newMemory();
      const first = pick(LADDER, one({ ladder: 0.5 }), seed, memory);
      const was = first.s.blind !== null;
      if (was) hid++;
      expect(memory.blind.size).toBe(1);
      expect(memory.misses.length).toBe(was ? 1 : 0);
      // 同一块、同一份记忆，换别的种子再问五次：结果不变，也不再抽
      for (let k = 1; k <= 5; k++) {
        const again = pick(LADDER, one({ ladder: 0.5 }), seed * 31 + k, memory);
        expect(again.s.blind !== null, `种子 ${seed} 第 ${k} 次`).toBe(was);
      }
      expect(memory.blind.size).toBe(1);
      expect(memory.misses.length).toBe(was ? 1 : 0);
    }
    // 一半上下（24 次里 6–18 次）
    expect(hid).toBeGreaterThanOrEqual(6);
    expect(hid).toBeLessThanOrEqual(18);
  });

  it("没注意被叫吃（atari）：不给逃的先验；种类就这两种", () => {
    expect(MISS_KINDS).toEqual(["ladder", "atari"]);
    const p = pick(LADDER, one({ atari: 1 }), 1);
    expect([...p.memory.blind.keys()][0]).toMatch(/^atari:/);
    expect(p.memory.misses[0].kind).toBe("atari");
  });
});

describe("赢定了不送", () => {
  it("给了保得住的几点就只在那里面挑；看不见的一半重新看见", () => {
    const persona: Persona = { sims: 80, top: 6, power: 1, miss: { ladder: 1 } };
    let reseen = 0;
    for (let seed = 0; seed < 20; seed++) {
      const g0 = gameFrom(LADDER, { turn: WHITE });
      const safe = [at(g0, "C3"), at(g0, "G7")];
      const p = pick(LADDER, persona, seed, newMemory(), safe);
      expect(safe, `种子 ${seed}`).toContain(p.cell);
      if (!p.s.blind) reseen++;
    }
    expect(reseen).toBeGreaterThanOrEqual(4);
    expect(reseen).toBeLessThanOrEqual(16);
  });

  it("没有 persona 的原来三档不看 safe", () => {
    const g = gameFrom(LADDER, { turn: WHITE });
    const a = new Search(g, { sims: 200, rng: makeRng(5), safe: [at(g, "A1")] });
    const b = new Search(g, { sims: 200, rng: makeRng(5) });
    while (!a.step(1e9)) {}
    while (!b.step(1e9)) {}
    expect(a.best!.cell).toBe(b.best!.cell);
  });
});

describe("梯子", () => {
  it("单调、相邻差 20–200（实测 46–166；全力以赴和认真分不开，写成 +20）；原来三档在里面；有换算", () => {
    expect(LADDERS.go).toBe(GO);
    for (let i = 1; i < GO.length; i++) {
      const gap = GO[i].rating - GO[i - 1].rating;
      expect(gap, `${GO[i - 1].id} → ${GO[i].id}`).toBeGreaterThanOrEqual(20);
      expect(gap, `${GO[i - 1].id} → ${GO[i].id}`).toBeLessThanOrEqual(200);
    }
    expect(GO.find((r) => r.level === "normal")!.rating).toBe(1500);
    expect(findRung("go", GO[0].id)).toBe(GO[0]);
    expect(GO_QUALITY.beta).toHaveLength(4);
    expect(GO_QUALITY.sigmaQ30).toBeGreaterThan(0);
  });

  it("persona 同一个种子走出同样的棋（按模拟次数，不看钟）", { timeout: 30_000 }, () => {
    const play = () => {
      const g = new Game({ size: 9 });
      const rng = makeRng(11);
      const mem = [newMemory(), newMemory()];
      const rungs = [GO[0], GO[1]];
      while (!g.over && g.moves.length < 24) {
        const k = g.moves.length % 2;
        const persona = { ...(rungs[k].persona as Persona), sims: 120 };
        const s = new Search(g, { sims: 120, rng, persona, memory: mem[k] });
        while (!s.step(1e9)) {}
        g.play(s.best!.cell);
      }
      return g.moves.map((m) => m.cell);
    };
    expect(play()).toEqual(play());
  });
});
