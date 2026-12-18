// 揭棋（docs/board-games/journey-design.md §4.9、plan-done.md §9 R5）：开局摆暗子、暗子按位置走、翻开、士象自由、暗着吃、记谱；
// 不偷看：给她的视图里没有真身份，暗子身份全换一遍（剩下的子一样），她这一步不变。
import { describe, expect, it } from "vitest";
import { JQ_DEFAULT, JieqiSearch, QS_YIELD, dealFen, hiddenWorth, isJieqiFen, jieqiSteps, jieqiText, jieqiView, newJieqi, publicFen } from "../web/jieqi.js";
import { ADVISOR, BISHOP, BLACK, CANNON, Game, HIDDEN, KING, KNIGHT, PAWN, Position, RED, ROOK, START_FEN, parseIccs, typeOf } from "../web/xiangqi-rules.js";

const sq = (name: string) => Number(name[1]) * 9 + name.charCodeAt(0) - 97;
const targets = (g: Game, from: string) =>
  g
    .targets(sq(from))
    .map((s) => "abcdefghi"[s % 9] + Math.floor(s / 9))
    .sort();
const play = (g: Game, line: string) => {
  for (const t of line.split(/\s+/).filter(Boolean)) expect(g.play(parseIccs(t)), t).toBe(true);
};
/** 固定的钟：搜索只看层数，不看时间（结果可重现）。 */
const fixed = { now: () => 0, rng: () => 0.5, maxDepth: 2 };

describe("开局：将帅明着，每方 15 个暗子在本方原来的位置上洗过", () => {
  it("同一个种子摆出来一样；不同种子不一样；子还是那 15 个", () => {
    expect(dealFen(5)).toBe(dealFen(5));
    expect(dealFen(5)).not.toBe(dealFen(6));
    const pos = new Position(dealFen(5));
    for (const color of [RED, BLACK]) {
      const n = [0, 0, 0, 0, 0, 0, 0, 0];
      let hidden = 0;
      for (let s = 0; s < 90; s++) {
        const p = pos.cells[s];
        if (!p || (p >> 3) % 2 !== color) continue;
        if (typeOf(p) === KING) expect(p & HIDDEN).toBe(0);
        else {
          expect(p & HIDDEN).toBe(HIDDEN);
          hidden++;
        }
        n[typeOf(p)]++;
      }
      expect(hidden).toBe(15);
      expect(n).toEqual([0, 1, 2, 2, 2, 2, 2, 5]);
    }
    // 站的位置和开局一样（只是扣着）
    expect(publicFen(pos)).toBe("xxxxkxxxx/9/1x5x1/x1x1x1x1x/9/9/X1X1X1X1X/1X5X1/9/XXXXKXXXX w - - 0 1");
    expect(isJieqiFen(dealFen(5))).toBe(true);
    expect(isJieqiFen(START_FEN)).toBe(false);
  });

  it("FEN 来回一样（暗子写 *，不知道的写 x）", () => {
    const fen = dealFen(9);
    expect(new Position(fen).fen()).toBe(fen);
    const pub = publicFen(new Position(fen));
    expect(new Position(pub).fen()).toBe(pub);
  });

  it("「翻她」只扣一方", () => {
    const pos = new Position(dealFen(3, { sides: [false, true] }));
    let red = 0;
    let black = 0;
    for (let s = 0; s < 90; s++) if (pos.cells[s] & HIDDEN) ((pos.cells[s] >> 3) % 2 === RED ? red++ : black++);
    expect([red, black]).toEqual([0, 15]);
  });
});

describe("暗子按它站的位置走，走一步翻开", () => {
  // 红方：马位 b0 上其实是车，炮位 b2 上其实是马，士位 d0 其实是兵，相位 c0 其实是炮
  const fen = "1r1k5/9/9/9/1P7/9/9/1*N7/9/1*R*C*PK4 w - - 0 1";
  it("马位上的暗子按马走（蹩腿照算），翻出来是车，以后按车走", () => {
    const g = new Game({ fen: "3k5/9/9/9/9/9/9/9/9/1*R2K4 w - - 0 1" });
    expect(targets(g, "b0")).toEqual(["a2", "c2", "d1"]);
    play(g, "b0c2");
    expect(g.pos.cells[sq("c2")]).toBe(ROOK);
    play(g, "d9d8");
    expect(targets(g, "c2")).toContain("c9");
    // 退一步：变回暗子
    g.undo(2);
    expect(g.pos.cells[sq("b0")]).toBe(ROOK | HIDDEN);
  });

  it("炮位上的暗子按炮走（隔一个子打），士位只在九宫，相位不过河、塞象眼", () => {
    const g = new Game({ fen });
    // b2 炮位：隔着 b5 打 b9 的车；b5 是自己的，b6 过不去
    expect(targets(g, "b2")).toContain("b9");
    expect(targets(g, "b2")).not.toContain("b6");
    // d0 士位：只到 e1
    expect(targets(g, "d0")).toEqual(["e1"]);
    // c0 相位：a2 / e2；b1 上放个子塞住象眼
    expect(targets(g, "c0")).toEqual(["a2", "e2"]);
    const g2 = new Game({ fen: "3k5/9/9/9/9/9/9/9/1P7/2*C1K4 w - - 0 1" });
    expect(targets(g2, "c0")).toEqual(["e2"]);
  });

  it("暗子能吃子、能将军；吃的时候翻开", () => {
    // 红方炮位 b2 的暗子（其实是兵）隔着 b5 打 b9 的黑车
    const g = new Game({ fen: "1r1k5/9/9/9/1p7/9/9/1*P7/9/4K4 w - - 0 1" });
    play(g, "b2b9");
    expect(g.pos.cells[sq("b9")]).toBe(PAWN);
    // 暗子将军：车位 i0 上的暗子（其实是兵）按车将着 i9 线；走到 d0 的车位暗子将着 d9 的将
    const g4 = new Game({ fen: "3k5/9/9/9/9/9/9/9/9/4K3*P b - - 0 1" });
    expect(g4.pos.attacked(sq("i9"), RED)).toBe(true);
    const g5 = new Game({ fen: "3k5/9/9/9/9/9/9/9/9/*P3K4 w - - 0 1" });
    play(g5, "a0a1");
    expect(g5.pos.cells[sq("a1")]).toBe(PAWN);
  });

  it("翻在九宫外的士、过了河的相：默认照象棋本来的规矩，「士象自由」能走", () => {
    // 车位 a0 的暗子其实是仕，走到 a4 翻开（黑方留一个卒：不然只剩仕判「无进攻子力」和了）
    const plain = new Game({ fen: "3k4p/9/9/9/9/9/9/9/9/*A3K4 w - - 0 1" });
    play(plain, "a0a4 d9d8");
    expect(plain.pos.cells[sq("a4")]).toBe(ADVISOR);
    expect(targets(plain, "a4")).toEqual([]);
    const free = newJieqi({ seed: 1, rules: { ...JQ_DEFAULT, free: true } });
    const g = new Game({ fen: "3k4p/9/9/9/9/9/9/9/9/*A3K4 w - - 0 1", xr: free.pos.xr });
    play(g, "a0a4 d9d8");
    expect(targets(g, "a4")).toEqual(["b3", "b5"]);
    // 相翻在河边（车位 i0 → i4），自由的能过河
    const g2 = new Game({ fen: "3k4p/9/9/9/9/9/9/9/9/4K3*B w - - 0 1", xr: free.pos.xr });
    play(g2, "i0i4 d9d8");
    expect(targets(g2, "i4")).toEqual(["g2", "g6"]);
    const g3 = new Game({ fen: "3k4p/9/9/9/9/9/9/9/9/4K3*B w - - 0 1" });
    play(g3, "i0i4 d9d8");
    expect(targets(g3, "i4")).toEqual(["g2"]);
  });

  it("暗子不管「你的规则」卡（马不蹩腿只给翻开的马）", () => {
    const g = new Game({ fen: "3k5/9/9/9/9/9/9/9/1P7/1*N2K4 w - - 0 1", xr: { c: [{ legless: true }, null] } });
    // b0 马位、马腿 b1 有子：暗子照蹩腿算
    expect(targets(g, "b0")).toEqual(["d1"]);
  });

  it("暗子都当能进攻：只剩暗士位的子也不判「无进攻子力」", () => {
    const g = new Game({ fen: "3k5/9/9/9/9/9/9/9/9/3*RK4 w - - 0 1" });
    expect(g.result).toBeNull();
  });
});

describe("记谱、每一步翻出来的", () => {
  it("暗子写「暗」+ 位置的子名，括号里是翻出来的", () => {
    const g = new Game({ fen: "3k5/9/9/9/9/9/9/9/9/1*R2K4 w - - 0 1" });
    expect(jieqiText(g.pos.cells, parseIccs("b0c2"))).toBe("暗马八进七（车）");
  });

  it("被吃的暗子：默认翻开；暗着吃不翻", () => {
    const fen = "3k5/9/9/9/9/9/9/1*p7/9/1R2K4 w - - 0 1";
    const steps = jieqiSteps(fen, [parseIccs("b0b2")]);
    expect(steps[0].capShown).toBe(true);
    expect(typeOf(steps[0].cap)).toBe(PAWN);
    expect(jieqiSteps(fen, [parseIccs("b0b2")], { ...JQ_DEFAULT, dark: true })[0].capShown).toBe(false);
  });
});

describe("不偷看", () => {
  /** 把还扣着的暗子的真身份在它们之间换一遍（剩下的子一样），再照原来的着法走一遍。 */
  function shuffled(g: Game, k: number): Game {
    const start = new Position(g.startFen);
    const still = [];
    for (let s = 0; s < 90; s++) if (g.pos.cells[s] & HIDDEN) still.push(s);
    for (const color of [RED, BLACK]) {
      const at = still.filter((s) => (start.cells[s] >> 3) % 2 === color);
      const types = at.map((s) => typeOf(start.cells[s]));
      // 转 k 格（k 和长度互质时每个都换了位置）
      at.forEach((s, j) => (start.cells[s] = (color << 3) | types[(j + k) % types.length] | HIDDEN));
    }
    const h = new Game({ fen: start.fen(), xr: g.pos.xr });
    for (const m of g.moves) expect(h.play(m)).toBe(true);
    return h;
  }

  it("视图里没有真身份：FEN 只有 x / X，剩下的子按公开的算", () => {
    const g = newJieqi({ seed: 11 });
    const v = jieqiView(g);
    expect(v.fen).not.toMatch(/\*/);
    expect(v.pool[RED]).toEqual([0, 0, 2, 2, 2, 2, 2, 5]);
    expect(() => new JieqiSearch({ ...v, fen: g.pos.fen() })).toThrow();
    // 暗子的期望子力：4800 / 15 = 320
    expect(hiddenWorth(v.pool[RED])).toBe(320);
  });

  it("走了几步以后，暗子身份全换一遍，她这一步不变（三个局面、两种换法）", () => {
    for (const seed of [21, 22, 23]) {
      const g = newJieqi({ seed });
      // 双方各走几步（用她自己的引擎，固定层数）
      for (let k = 0; k < 6 && !g.over; k++) g.play(new JieqiSearch(jieqiView(g), "normal", { ...fixed, maxDepth: 1 }).run().move);
      const a = jieqiView(g);
      const move = new JieqiSearch(a, "normal", fixed).run();
      for (const k of [1, 2]) {
        const h = shuffled(g, k);
        expect(h.pos.fen()).not.toBe(g.pos.fen());
        const b = jieqiView(h);
        expect(b).toEqual(a);
        const other = new JieqiSearch(b, "normal", fixed).run();
        expect(other.move).toBe(move.move);
        expect(other.score).toBe(move.score);
      }
    }
  }, 120_000);

  it("暗着吃：被吃的暗子还算在「没露面的」里", () => {
    const fen = "3k5/9/9/9/9/9/9/1*p7/9/1R2K4 w - - 0 1";
    const g = new Game({ fen });
    play(g, "b0b2");
    expect(jieqiView(g).pool[BLACK][PAWN]).toBe(0);
    expect(jieqiView(g, { ...JQ_DEFAULT, dark: true }).pool[BLACK][PAWN]).toBe(1);
  });
});

describe("她的引擎", () => {
  it("看得出明着的便宜：车白吃一个没保护的车", () => {
    const g = new Game({ fen: "5k3/9/9/9/9/r8/9/9/9/R3K4 w - - 0 1" });
    expect(new JieqiSearch(jieqiView(g), "hard", fixed).run().move).toBe(parseIccs("a0a4"));
  });

  it("一步杀照走", () => {
    const g = new Game({ fen: "3k5/R8/9/9/9/9/9/9/9/1R2K4 w - - 0 1" });
    const best = new JieqiSearch(jieqiView(g), "hard", { ...fixed, maxDepth: 3 }).run();
    expect(best.mate).toBe(1);
    g.play(best.move);
    expect(g.result?.reason).toBe("mate");
  });

  it("切片跑：到时间就停，有一步", () => {
    let t = 0;
    const s = new JieqiSearch(jieqiView(newJieqi({ seed: 4 })), "easy", { now: () => (t += 5), rng: () => 0.1 });
    let n = 0;
    while (!s.step(10)) n++;
    expect(s.best?.move).toBeGreaterThanOrEqual(0);
    expect(n).toBeLessThan(200);
    void [ADVISOR, BISHOP, CANNON, KNIGHT, ROOK];
  });

  it("吃过子、线打开以后静态搜索也让出时间片：两次让出之间的结点数有上限（不会一段算上几十万个结点、页面卡住）", () => {
    // 炮位暗子隔着暗子吃马位暗子：轮到她，暗子吃暗子、翻子一种种乘，静态搜索最重的局面
    const g = newJieqi({ seed: 7 });
    play(g, "b2b9");
    const s = new JieqiSearch(jieqiView(g), "hard", { now: () => 0, rng: () => 0.5, maxDepth: 2 });
    // 一步步拨搜索的生成器（step 按时间切，这里按让出的次数看）
    const inner = s as unknown as { it: Iterator<unknown>; nodes: number };
    let worst = 0;
    let prev = inner.nodes;
    for (let k = 0; k < 3000 && !inner.it.next().done; k++) {
      worst = Math.max(worst, inner.nodes - prev);
      prev = inner.nodes;
    }
    expect(inner.nodes).toBeGreaterThan(200_000);
    expect(worst).toBeLessThanOrEqual(2 * QS_YIELD);
    // 要真算二十多万个结点：全套一起跑、机器忙时会超过默认的 5 秒
  }, 30_000);
});

describe("插件那一半（src/xiangqi.ts、她的局面文字）", () => {
  it("照页面给的开局摆、走暗子；记谱带翻出来的；给她看的局面不写真身份", async () => {
    const { startXq, xqMove } = await import("../src/xiangqi.js");
    const { boardText, pieceList, materialText } = await import("../src/xiangqi-talk-text.js");
    const fen = dealFen(77);
    const x = startXq({ herColor: "black", level: "normal", handicap: "none", giver: "her", jieqi: { fen, free: true, dark: false } });
    expect(x.jieqi).toEqual({ free: true, dark: false, legless: false, pawn: false });
    expect(x.game.pos.xr?.c[0]?.free).toBe(true);
    const r = xqMove(x, 1, parseIccs("b2b9"), "you");
    expect(r?.text).toMatch(/^暗炮八进七（.）$/);
    const pos = x.game.pos;
    const text = [boardText(pos), pieceList(pos, RED), pieceList(pos, BLACK), materialText(pos, RED)].join("\n");
    // 还扣着的子：只写 X / x 和「暗子」，不出真身份（翻开的那一个照写）
    expect(boardText(pos).split("\n")[1]).toMatch(/^ 9 x x x x k x x x x$|^ 9 x [A-Za-z] x x k x x x x$/);
    expect(text).toContain("扣着的暗子");
    expect(text).toContain("扣着的主人");
  });

  it("过河兵：插件那边双方都按开着验着法", async () => {
    const { startXq } = await import("../src/xiangqi.js");
    const x = startXq({ herColor: "black", level: "normal", handicap: "none", giver: "her", jieqi: { fen: dealFen(5), free: false, dark: false, pawn: true } });
    expect(x.jieqi).toEqual({ free: false, dark: false, legless: false, pawn: true });
    expect(x.game.pos.xr?.c[0]?.pawn).toBe(true);
    expect(x.game.pos.xr?.c[1]?.pawn).toBe(true);
    expect(x.game.pos.xr?.c[0]?.free).toBeFalsy();
  });

  it("开局消息里的过河兵：认 true，别的当没开", async () => {
    const { parse } = await import("../src/protocol.js");
    const start = (jieqi: unknown) => parse({ type: "game-start", game: "xiangqi", level: "normal", mode: "play", herColor: "black", jieqi }) as { jieqi?: { pawn: boolean } } | null;
    expect(start({ fen: dealFen(5), free: false, dark: false, pawn: true })?.jieqi?.pawn).toBe(true);
    expect(start({ fen: dealFen(5), free: false, dark: false, pawn: "yes" })?.jieqi?.pawn).toBe(false);
    expect(start({ fen: dealFen(5), free: false, dark: false })?.jieqi?.pawn).toBe(false);
    expect((start({ fen: dealFen(5), free: false, dark: false, legless: true })?.jieqi as { legless?: boolean } | undefined)?.legless).toBe(true);
  });
});
