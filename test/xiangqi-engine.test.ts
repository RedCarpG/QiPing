// 象棋自带引擎：杀法题（暴力核过几步杀）、开局库、不走长将、三档互下拉得开、对随机走全胜、切片不卡页面。
// 用假的钟（每问一次走 1 毫秒），在哪台机器上跑结果都一样；真的速度在 docs/features.md（scripts 里的实测）。
import { describe, expect, it } from "vitest";
import { LINES, bookMoves, buildBook, openingName } from "../web/xiangqi-book.js";
import { Search, bestMove, clearTable, mateIn, type Level } from "../web/xiangqi-engine.js";
import { parseChinese } from "../web/xiangqi-notation.js";
import { BLACK, Game, Position, RED, START_FEN, handicapFen, iccs, parseIccs } from "../web/xiangqi-rules.js";
import { runSliced } from "../web/think.js";
import { rng } from "./helpers.js";

function fakeClock() {
  let t = 0;
  return () => (t += 1);
}

/** 攻方 n 步内一定能将死吗（暴力，不剪枝；只给子少的残局用）。 */
function canMate(pos: Position, n: number): boolean {
  for (const m of pos.legalMoves()) {
    pos.make(m);
    const ok = defenderLost(pos, n);
    pos.unmake(m);
    if (ok) return true;
  }
  return false;
}
function defenderLost(pos: Position, n: number): boolean {
  const moves = pos.legalMoves();
  if (!moves.length) return true;
  if (n <= 1) return false;
  for (const m of moves) {
    pos.make(m);
    const ok = canMate(pos, n - 1);
    pos.unmake(m);
    if (!ok) return false;
  }
  return true;
}

describe("杀法题", () => {
  const PUZZLES: [string, string, number][] = [
    ["双车错", "4k4/1R7/R8/9/9/9/9/9/9/3K5 w", 1],
    ["车炮：白脸将配合", "3k5/4a4/3a5/9/9/9/9/9/4R4/1C2K4 w", 2],
    ["马炮：马后炮", "3akab2/9/4b4/6N2/9/9/9/9/4C4/4K4 w", 3],
    ["马炮：四步杀", "4ka3/4a4/9/9/9/9/9/2N6/2C6/3K5 w", 4],
  ];

  for (const [name, fen, n] of PUZZLES) {
    it(`${name}：${n} 步杀（全力、认真都找得到）`, { timeout: 60_000 }, () => {
      const pos = new Position(fen);
      if (n <= 3) {
        expect(canMate(pos, n)).toBe(true);
        if (n > 1) expect(canMate(pos, n - 1)).toBe(false);
      }
      for (const level of ["hard", "normal"] as Level[]) {
        clearTable();
        // 假的钟每 16 个节点走 1 毫秒，比真的慢约 6 倍：给 20 秒（相当于真的 3 秒左右）
        const r = bestMove({ fen }, level, { now: fakeClock(), rng: rng(1), budgetMs: 20_000 });
        expect(r.mate, `${level} ${iccs(r.move)}`).toBe(n);
        // 照她算的走一步，对方怎么应都还在 n 步杀里（第一步已经算了一步）
        if (n >= 2 && n <= 3) {
          pos.make(r.move);
          expect(defenderLost(pos, n)).toBe(true);
          pos.unmake(r.move);
        }
      }
    });
  }

  it("没有能走的回 -1；分换成几步杀", () => {
    const g = new Game({ fen: "4k4/R8/9/9/9/9/9/9/3R1R3/3K5 b" });
    expect(bestMove(g, "hard", { now: fakeClock() }).move).toBe(-1);
    expect(mateIn(29995)).toBe(3);
    expect(mateIn(120)).toBe(0);
  });
});

describe("开局库", () => {
  it("每一路都走得通、中文记谱和 ICCS 那一串对得上（左右对称的也补上了）", () => {
    const { errors, map } = buildBook();
    expect(errors).toEqual([]);
    for (const [name, , , chinese, line] of LINES) {
      const g = new Game();
      const got = chinese.split(" ").map((w) => {
        const m = parseChinese(g.pos, w);
        expect(m, `${name} ${w}`).toBeGreaterThanOrEqual(0);
        expect(g.play(m), `${name} ${w}`).toBe(true);
        return iccs(m);
      });
      expect(got.join(" "), name).toBe(line);
    }
    expect(LINES.length).toBeGreaterThanOrEqual(20);
    const start = bookMoves(new Position(START_FEN)).map((e) => iccs(e.move));
    expect(start).toContain("h2e2");
    expect(start).toContain("b2e2"); // 炮八平五（对称）
    expect(map.size).toBeGreaterThan(100);
  });

  it("开局按库走、带名字；全力只走主流；让子局不用库", () => {
    const g = new Game();
    for (const level of ["easy", "normal", "hard"] as Level[]) {
      const r = bestMove(g, level, { now: fakeClock(), rng: rng(2) });
      expect(r.note).toBe("book");
      expect(bookMoves(g.pos).map((e) => e.move)).toContain(r.move);
    }
    for (let seed = 0; seed < 20; seed++) {
      const r = bestMove(g, "hard", { now: fakeClock(), rng: rng(seed) });
      expect(bookMoves(g.pos).find((e) => e.move === r.move)?.main).toBe(true);
    }
    const h = new Game({ fen: handicapFen("knight", RED) });
    expect(bestMove(h, "normal", { now: fakeClock(), budgetMs: 50 }).note).toBe("search");
  });

  it("开局名", () => {
    const pos = new Position(START_FEN);
    const moves = "炮二平五 马8进7 马二进三 车9平8 车一平二 马2进3 兵七进一 卒7进1 车二进六 炮8平9".split(" ").map((w) => {
      const m = parseChinese(pos, w);
      pos.make(m);
      return m;
    });
    expect(openingName(moves)).toBe("中炮过河车对屏风马平炮兑车");
    expect(openingName([parseIccs("a3a4")])).toBe(null);
  });
});

describe("规矩", () => {
  it("不走长将不许走的那一步", () => {
    const g = new Game({ fen: "4ka3/9/9/9/9/9/9/9/R8/3K5 w" });
    for (const t of "a1a9 e9e8 a9a8 e8e9 a8a9 e9e8 a9a8 e8e9".split(" ")) g.play(parseIccs(t));
    expect(g.legalMoves()).not.toContain(parseIccs("a8a9"));
    for (const level of ["easy", "normal", "hard"] as Level[]) {
      const r = bestMove(g, level, { now: fakeClock(), rng: rng(3), budgetMs: 200 });
      expect(iccs(r.move)).not.toBe("a8a9");
      expect(g.whyNot(r.move & 127, r.move >> 7)).toBeNull();
    }
  });

  it("能白吃车就吃", () => {
    // 黑车 e5 没根，红车 a5 一步吃掉
    const fen = "5k3/9/9/9/R3r4/9/9/9/9/3K5 w";
    for (const level of ["easy", "normal", "hard"] as Level[]) {
      expect(iccs(bestMove({ fen }, level, { now: fakeClock(), rng: rng(4), budgetMs: 100 }).move)).toBe("a5e5");
    }
  });
});

/** 下一局：红 a、黑 b（random 是随便走）；回赢的颜色，null 是和。 */
function playOut(red: Level | "random", black: Level | "random", seed: number, budgets: Record<Level, number>, maxPlies = 240) {
  const r = rng(seed);
  const g = new Game();
  clearTable();
  while (!g.over && g.moves.length < maxPlies) {
    const who = g.turn === RED ? red : black;
    const moves = g.legalMoves();
    const m = who === "random" ? moves[Math.floor(r() * moves.length)] : bestMove(g, who, { now: fakeClock(), rng: r, budgetMs: budgets[who] }).move;
    expect(g.play(m)).toBe(true);
  }
  return g.result?.winner ?? null;
}

describe("三档拉得开", () => {
  // 时间是假的钟（每 16 个节点 1 毫秒），按真的预算缩成 1/10，测试跑得快
  const BUDGET: Record<Level, number> = { easy: 30, normal: 150, hard: 400 };

  it("对随机走：让着你也全胜", { timeout: 120_000 }, () => {
    for (let seed = 0; seed < 10; seed++) {
      const easyRed = seed % 2 === 0;
      const w = playOut(easyRed ? "easy" : "random", easyRed ? "random" : "easy", seed, BUDGET);
      expect(w).toBe(easyRed ? RED : BLACK);
    }
  });

  it("认真赢让着你、全力不输认真（红黑轮换）", { timeout: 300_000 }, () => {
    const score = (a: Level, b: Level, games: number) => {
      let s = 0;
      for (let k = 0; k < games; k++) {
        const aRed = k % 2 === 0;
        const w = playOut(aRed ? a : b, aRed ? b : a, 100 + k, BUDGET);
        if (w === null) s += 0.5;
        else if ((w === RED) === aRed) s += 1;
      }
      return s;
    };
    const normalEasy = score("normal", "easy", 6);
    const hardNormal = score("hard", "normal", 6);
    console.log(`认真对让着你 ${normalEasy}/6，全力对认真 ${hardNormal}/6`);
    expect(normalEasy).toBeGreaterThanOrEqual(5);
    expect(hardNormal).toBeGreaterThanOrEqual(3.5);
  });
});

describe("切片", () => {
  // 假的钟（每问一次走 1 毫秒）查「每段到切片长度就让、到预算就停、中途停得下」；真的每段多久（docs/features.md：十几毫秒）用 bench/slice-timing.mjs 量
  it("每段不超过切片长度 + 一次推进；到预算就停；中途停得下", { timeout: 30_000 }, async () => {
    const g = new Game();
    for (const t of "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5".split(" ")) g.play(parseIccs(t));
    let clock = 0;
    const now = () => (clock += 1);
    const s = new Search(g, "normal", { budgetMs: 400, book: false, now });
    const started = clock;
    let max = 0;
    let slices = 0;
    await new Promise<void>((resolve) => {
      const wrapped = {
        step(ms: number) {
          const a = clock;
          const done = s.step(ms);
          max = Math.max(max, clock - a);
          slices++;
          return done;
        },
        get best() {
          return s.best;
        },
      };
      runSliced(wrapped, () => resolve());
    });
    expect(s.best?.move).toBeGreaterThanOrEqual(0);
    expect(g.legalMoves()).toContain(s.best!.move);
    expect(slices).toBeGreaterThan(1);
    // 开头读一次钟定这一段的终点，读到终点就让（迭代加深开新一层前也看一次钟，最多再多一次）
    expect(max).toBeLessThanOrEqual(12 + 2);
    expect(clock - started).toBeLessThanOrEqual(400 + 2);
    const t = new Search(g, "hard", { budgetMs: 4000, book: false, now });
    const stop = runSliced(t, () => {
      throw new Error("停了还算完");
    });
    stop();
  });
});
