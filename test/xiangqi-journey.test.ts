// 象棋游历（R3，docs/board-games/journey-design.md §4、plan-done.md §9）：「你的规则」卡的走法（限深 perft，对着一份独立写的参考走法生成）、
// 一关的规则和事件（藏车（暗哨）、先走两步、让她一车、悔一手、她认输）、杀题的判法、关主（护短、学你、捉弄）、插件核对和局外（一种棋一份）。
// 都按节点数 / 假的钟，不用真实时钟。
import { describe, expect, it } from "vitest";
import { CARDS, XQ_START_POOL, XQ_UNLOCKS, cardById, cardsOf } from "../web/journey/cards.js";
import { XQ_BOSSES, guardVerdict, makeXqSearch, mimicMove, xqTrap } from "../web/journey/xq-her.js";
import { XqLevelGame, XqPuzzleLevel, replayXq, resignOk, startFen, threats, xqPuzzleSolver, xqRecheck } from "../web/journey/xq-level.js";
import { xqRulesOf, xrOf } from "../web/journey/xq-rules.js";
import { choose, levelSpec, newRun, pick, type Run } from "../web/journey/run.js";
import { MatePuzzleRun, XqSolver, checkMate, lostWithin, mainLine } from "../web/solvers/xiangqi.js";
import { ADVISOR, BISHOP, BLACK, CANNON, Game, KING, KNIGHT, PAWN, Position, RED, ROOK, START_FEN, colorOf, iccs, parseIccs, perft, typeOf, type XRules } from "../web/xiangqi-rules.js";
import { XIANGQI_KIT, XQ_BANK, bossesOf, emptyJourney, handle, journeyView, parseJourneyMsg, poolOf, unlocksFor } from "../src/journey.js";
import type { LevelSpec } from "../web/journey/run.js";

/** 开一趟、出发那一次都不要（底子：开一趟先三选一），直接上地图。 */
const mapRun = (o: Parameters<typeof newRun>[0]): Run => {
  const r = newRun(o);
  return r.phase === "pick" ? pick(r, null) : r;
};

const fake = () => {
  let t = 0;
  return () => (t += 1);
};
const mv = (t: string) => parseIccs(t);

// ── 参考走法（独立写的：按坐标一格格算，不用 xiangqi-rules.js 的表） ─────────────

type Flags = { legless?: boolean; fly?: boolean; advisor?: boolean; pawn?: boolean };
const inB = (f: number, r: number) => f >= 0 && f < 9 && r >= 0 && r < 10;
const sq = (f: number, r: number) => r * 9 + f;
const own = (r: number, c: number) => (c === RED ? r <= 4 : r >= 5);
const inPalace = (f: number, r: number, c: number) => f >= 3 && f <= 5 && (c === RED ? r <= 2 : r >= 7);

/** 一方的伪合法着（参考）。 */
function refPseudo(cells: Int8Array, c: number, fl: Flags | null): number[] {
  const out: number[] = [];
  const add = (s: number, f: number, r: number) => {
    if (!inB(f, r)) return;
    const q = cells[sq(f, r)];
    if (q && colorOf(q) === c) return;
    out.push(s | (sq(f, r) << 7));
  };
  for (let s = 0; s < 90; s++) {
    const p = cells[s];
    if (!p || colorOf(p) !== c) continue;
    const f = s % 9;
    const r = Math.floor(s / 9);
    const t = typeOf(p);
    if (t === KING) for (const [df, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) inPalace(f + df, r + dr, c) && add(s, f + df, r + dr);
    if (t === ADVISOR)
      for (const [df, dr] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const ok = fl?.advisor ? inB(f + df, r + dr) && own(r + dr, c) : inPalace(f + df, r + dr, c);
        if (ok) add(s, f + df, r + dr);
      }
    if (t === BISHOP)
      for (const [df, dr] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        if (!inB(f + 2 * df, r + 2 * dr) || cells[sq(f + df, r + dr)]) continue;
        if (!fl?.fly && !own(r + 2 * dr, c)) continue;
        add(s, f + 2 * df, r + 2 * dr);
      }
    if (t === KNIGHT)
      for (const [lf, lr, a, b] of [[1, 0, 2, 1], [1, 0, 2, -1], [-1, 0, -2, 1], [-1, 0, -2, -1], [0, 1, 1, 2], [0, 1, -1, 2], [0, -1, 1, -2], [0, -1, -1, -2]]) {
        if (!inB(f + a, r + b)) continue;
        if (!fl?.legless && cells[sq(f + lf, r + lr)]) continue;
        add(s, f + a, r + b);
      }
    if (t === ROOK || t === CANNON)
      for (const [df, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let x = f + df;
        let y = r + dr;
        let jumped = false;
        while (inB(x, y)) {
          const q = cells[sq(x, y)];
          if (!jumped) {
            if (!q) add(s, x, y);
            else if (t === ROOK) {
              add(s, x, y);
              break;
            } else jumped = true;
          } else if (q) {
            add(s, x, y);
            break;
          }
          x += df;
          y += dr;
        }
      }
    if (t === PAWN) {
      const fwd = c === RED ? 1 : -1;
      add(s, f, r + fwd);
      if (fl?.pawn || !own(r, c)) {
        add(s, f - 1, r);
        add(s, f + 1, r);
      }
    }
  }
  return out;
}

/** c 的将在不在被将（参考：对方的伪合法着能不能吃到将；照面另算）。 */
function refInCheck(cells: Int8Array, c: number, xr: XRules | null): boolean {
  const k = cells.findIndex((p) => !!p && typeOf(p) === KING && colorOf(p) === c);
  const them = refPseudo(cells, c ^ 1, xr?.c[c ^ 1] ?? null);
  if (them.some((m) => m >> 7 === k)) return true;
  if (xr?.noFace) return false;
  const o = cells.findIndex((p) => !!p && typeOf(p) === KING && colorOf(p) !== c);
  if (k % 9 !== o % 9) return false;
  for (let s = Math.min(k, o) + 9; s < Math.max(k, o); s += 9) if (cells[s]) return false;
  return true;
}

function refPerft(cells: Int8Array, side: number, xr: XRules | null, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of refPseudo(cells, side, xr?.c[side] ?? null)) {
    const from = m & 127;
    const to = m >> 7;
    const p = cells[from];
    const cap = cells[to];
    cells[to] = p;
    cells[from] = 0;
    if (!refInCheck(cells, side, xr)) n += refPerft(cells, side ^ 1, xr, depth - 1);
    cells[from] = p;
    cells[to] = cap;
  }
  return n;
}

const POSITIONS = [
  START_FEN,
  "r1ba1a3/4kn3/2n1b4/pNp1p1p1p/4c4/6P2/P1P2R2P/1CcC5/9/2BAKAB2 w - - 0 1",
  "3k5/4a4/4b4/2N6/9/2B6/4P4/4A4/9/3AK4 w - - 0 1",
  "4ka3/9/4b4/p8/2P6/9/9/B8/4A4/3K5 b - - 0 1",
];
const SIDE_CARDS: [string, keyof Flags][] = [
  ["xHorse", "legless"],
  ["xBishop", "fly"],
  ["xAdvisor", "advisor"],
  ["xPawn", "pawn"],
];

describe("「你的规则」卡：限深 perft（§4.4）", () => {
  for (const [card, flag] of SIDE_CARDS)
    it(`「${cardById(card)!.name}」：和参考走法一样到 3 层；只改你（红）那一方`, { timeout: 30_000 }, () => {
      const rules = xqRulesOf([card], { you: RED });
      const xr = xrOf(rules)!;
      expect(xr.c[RED]![flag]).toBe(true);
      expect(xr.c[BLACK]).toBeNull();
      let changed = 0;
      for (const fen of POSITIONS) {
        const a = new Position(fen);
        a.xr = xr;
        const b = new Position(fen);
        expect(perft(a, 3)).toBe(refPerft(Int8Array.from(a.cells), a.side, xr, 3));
        if (perft(a, 1) !== perft(b, 1) || perft(a, 2) !== perft(b, 2)) changed++;
        // 黑那一方的伪合法着一样多（卡只管你那一方）
        const bufA = new Array(128);
        const bufB = new Array(128);
        expect(a.generate(bufA, false, BLACK)).toBe(b.generate(bufB, false, BLACK));
      }
      expect(changed).toBeGreaterThan(0);
    });

  it("你执黑时卡管黑那一方", () => {
    const xr = xrOf(xqRulesOf(["xHorse", "xPawn"], { you: BLACK }))!;
    expect(xr.c[RED]).toBeNull();
    expect(xr.c[BLACK]).toEqual({ legless: true, fly: false, advisor: false, pawn: true });
    const p = new Position(POSITIONS[3]);
    p.xr = xr;
    expect(perft(p, 3)).toBe(refPerft(Int8Array.from(p.cells), p.side, xr, 3));
  });

  it("「照面不算」：双方；和参考一样，照面那一步能走了", () => {
    const xr = xrOf(xqRulesOf(["xFace"], { you: RED }))!;
    expect(xr.noFace).toBe(true);
    const fen = "4k4/9/9/9/9/2P6/9/9/9/3K5 w - - 0 1";
    const a = new Position(fen);
    a.xr = xr;
    expect(perft(a, 3)).toBe(refPerft(Int8Array.from(a.cells), a.side, xr, 3));
    const std = new Game({ fen });
    const card = new Game({ fen, xr });
    // 帅进到 e 线（和将照面）：平时不许，带卡能走
    expect(std.whyNot(mv("d0e0") & 127, mv("d0e0") >> 7)).not.toBeNull();
    expect(card.whyNot(mv("d0e0") & 127, mv("d0e0") >> 7)).toBeNull();
  });

  it("没有卡时 xr 是 null，走法一点不变", () => {
    expect(xrOf(xqRulesOf([], {}))).toBeNull();
    const a = new Position();
    expect(perft(a, 3)).toBe(79666);
  });

  it("Game.whyNot：放开的走法能走；别的照标准说原因", () => {
    const xr = xrOf(xqRulesOf(["xHorse"], { you: RED }))!;
    // 马腿被塞住的马（b0 马、b1 有子）
    const fen = "4k4/9/9/9/9/9/9/9/1P7/1N1K5 w - - 0 1";
    const g = new Game({ fen, xr });
    expect(g.whyNot(mv("b0c2") & 127, mv("b0c2") >> 7)).toBeNull();
    expect(new Game({ fen }).whyNot(mv("b0c2") & 127, mv("b0c2") >> 7)?.key).toBe("knightLeg");
    expect(g.whyNot(mv("b0b2") & 127, mv("b0b2") >> 7)?.key).toBe("knightShape");
  });
});

// ── 杀题求解器 ─────────────────────────────

describe("杀题求解器（solvers/xiangqi.js）", () => {
  it("一步杀：双车错；困毙也算杀（闲着的杀只在放开时算）", () => {
    // 红车 a8 封住 8 线，车 b0 进底线将军：b0-b9 杀
    const s = new XqSolver(new Position("4k4/R8/9/9/9/9/9/9/9/1R1K5 w - - 0 1"));
    expect(s.run(s.dist(3))).toBe(1);
    // 困毙：黑将 d9，e 线、8 线都被车封着，黑没有别的子；红帅闲走一步，黑一步也走不了
    const fen = "3k5/R8/9/9/9/9/9/9/4R4/5K3 w - - 0 1";
    const f = new XqSolver(new Position(fen), { checksOnly: false });
    expect(f.run(f.win(1))).toBe(true);
    const c = new XqSolver(new Position(fen));
    expect(c.run(c.win(1))).toBe(false);
  });

  it("题库每一档至少有题；第一步、主线照题面", () => {
    for (const n of [1, 2, 3, 4, 5]) expect(XQ_BANK.mate.filter((p) => p.n === n).length).toBeGreaterThan(20);
    const p = XQ_BANK.mate.find((q) => q.n === 3)!;
    const line = mainLine(p)!;
    expect(line[0]).toBe(p.first);
    expect(line.length).toBe(2 * p.n - 1);
  });

  it("一道题怎么下：不将军的、慢了的算错，对的她最顽强地应", () => {
    const p = XQ_BANK.mate.find((q) => q.n === 2)!;
    const run = new MatePuzzleRun(p);
    const pos = new Position(p.fen);
    const quiet = pos.legalMoves().find((m) => {
      pos.make(m);
      const c = pos.inCheck(pos.side);
      pos.unmake(m);
      return !c;
    });
    if (quiet !== undefined) expect(run.play(quiet)).toMatchObject({ ok: false, key: "quiet" });
    const r = run.play(mv(p.first));
    expect(r.ok).toBe(true);
    expect(r.reply).toBeGreaterThanOrEqual(0);
    const line = mainLine({ ...p, fen: run.pos.fen(), n: 1 })!;
    expect(run.play(mv(line[0]))).toMatchObject({ ok: true, done: true });
  });

  it("带卡再证：「照面不算」把靠照面的杀变成死题", () => {
    // 白脸将：红帅 e0 和红车配合，黑将 e9 只能往旁边、旁边被照面封住
    const facing = XQ_BANK.mate.find((p) => {
      const off = xqPuzzleSolver(p, xqRulesOf(["xFace"], { type: "puzzle" }), 200_000);
      return off.run(xqRecheck(p, off)) === false;
    });
    expect(facing).toBeTruthy();
    const on = xqPuzzleSolver(facing!, xqRulesOf([], { type: "puzzle" }), 200_000);
    expect(on.run(xqRecheck(facing!, on))).toBe(true);
  });

  it("守：2 回合内没有强制杀（全宽）", () => {
    const h = XQ_BANK.hold[0];
    expect(lostWithin(h.fen, 2, { nodeLimit: 600_000 })).toBe(false);
  });

  it("checkMate：少一步、第一步不对都证不过", () => {
    const p = XQ_BANK.mate.find((q) => q.n === 2)!;
    expect(checkMate(p, { mode: "checks" }).ok).toBe(true);
    expect(checkMate({ ...p, n: 3 }, { mode: "checks" }).ok).toBe(false);
    expect(checkMate({ ...p, first: "a0a1" }, { mode: "checks" }).ok).toBe(false);
  });
});

// ── 一关 ─────────────────────────────

const PLAY = XQ_BANK.play[0];
const spec = (o: Partial<LevelSpec> = {}): LevelSpec => ({ type: "game", you: RED, fen: PLAY.fen, limit: 25, engine: { rung: "X4" }, ...o }) as LevelSpec;

/** 她的一步（假钟，浅一点）。 */
function herMove(g: XqLevelGame): number {
  const s = makeXqSearch(g, { rung: "X4" }, g.rules, { now: fake(), rng: () => 0.5, maxDepth: 2, budgetMs: 1e9 });
  return s.run()!.move;
}

describe("象棋一关（xq-level.js）", () => {
  it("事件重放回到同一步；悔一手退你和她各一步", () => {
    const rules = xqRulesOf(["undo"], { you: RED });
    const g = new XqLevelGame(spec(), rules);
    for (let k = 0; k < 3; k++) {
      g.play(g.game.legalMoves()[0]);
      g.herPlay(herMove(g));
    }
    const fen = g.pos.fen();
    expect(replayXq(spec(), rules, g.log).game.pos.fen()).toBe(fen);
    expect(g.undo()).toBe(true);
    expect(g.undo()).toBe(false);
    expect(g.yourMoves).toBe(2);
    const back = replayXq(spec(), rules, g.log);
    expect(back.ok).toBe(true);
    expect(back.game.pos.fen()).toBe(g.pos.fen());
    expect(back.game.undoLeft).toBe(0);
  });

  it("「让她一车」换上的车不会一开局就把你将死；轮到她先走时不会正将着你", () => {
    for (const p of [...XQ_BANK.play!, ...XQ_BANK.hold!])
      for (const seed of [1, 2, 3])
        for (const cards of [["xRook"], ["xRook", "xFace"], ["xRook", "xTwo"]]) {
          const g = new XqLevelGame({ type: "game", you: RED, fen: p.fen, limit: 25 } as LevelSpec, xqRulesOf(cards, { you: RED, seed }));
          expect(g.over, `${p.id} ${cards}`).toBe(false);
          if (g.turn === g.her) expect(g.pos.inCheck(RED), `${p.id} ${cards}`).toBe(false);
        }
  });

  it("「让她一车」：她多一个车（换掉一个卒，没有卒换马、炮；都没有就不起作用）", () => {
    const rooks = (fen: string) => [...new Position(fen).cells].filter((p) => p && colorOf(p) === BLACK && typeOf(p) === ROOK).length;
    const r0 = xqRulesOf([], { you: RED });
    const r1 = xqRulesOf(["xRook"], { you: RED, seed: 3 });
    expect(rooks(startFen(spec({ fen: START_FEN }), r1))).toBe(rooks(START_FEN) + 1);
    const bare = "4k4/9/9/9/9/9/9/9/4R4/4K4 w - - 0 1";
    expect(rooks(startFen(spec({ fen: bare }), r1))).toBe(0);
    const horse = "3nk4/9/9/9/9/9/9/9/4R4/4K4 w - - 0 1";
    expect(rooks(startFen(spec({ fen: horse }), r1))).toBe(1);
    expect(rooks(startFen(spec({ fen: "3ak4/9/9/9/9/9/9/9/4R4/4K4 w - - 0 1" }), r1))).toBe(0);
    expect(startFen(spec({ fen: bare }), r0)).toBe(new Position(bare).fen());
  });

  it("带着「让她一车」：局、守、关主都挑换得的局面，真的多一个车；没带时照旧、不写 rook", () => {
    const rooks = (fen: string) => [...new Position(fen).cells].filter((p) => p && colorOf(p) === BLACK && typeOf(p) === ROOK).length;
    const base = mapRun({ id: "x", seed: 5, game: "xiangqi" } as never);
    for (const [type, layers] of [["game", [1, 2, 3, 4]], ["defend", [1, 2, 3, 4]], ["boss", [5]]] as const)
      for (const layer of layers)
        for (const used of [[], XQ_BANK.play.slice(0, 120).map((p) => p.id)]) {
          const run = { ...base, usedPuzzles: used, cards: ["xRook"] };
          const node = { id: `${layer}-0`, layer, type, next: [] } as never;
          const s = levelSpec(run as Run, node, XQ_BANK as never);
          expect(s.rook!.length, `${type} ${layer}`).toBeGreaterThan(0);
          const rules = xqRulesOf(["xRook"], { you: RED, seed: 3, node: `${layer}-0` });
          expect(rooks(startFen(s as never, rules)), `${type} ${layer} ${s.from}`).toBe(rooks(s.fen!) + 1);
          if (type !== "boss") {
            const bare = { ...run, cards: [] };
            expect(levelSpec(bare as Run, node, XQ_BANK as never).rook).toBeUndefined();
            expect(levelSpec(bare as Run, node, XQ_BANK as never, "xRook").rook!.length).toBeGreaterThan(0);
          }
        }
  });

  it("「让她一车」只换量过的那几格；给了空的就不换", () => {
    const rules = xqRulesOf(["xRook"], { you: RED, seed: 3 });
    const two = "3nk1n2/9/9/9/9/9/9/9/4R4/4K4 w - - 0 1";
    expect(new Position(startFen(spec({ fen: two, rook: [87] } as never), rules)).cells[87]).toBe(new Position("4k1r2/9/9/9/9/9/9/9/9/4K4 w - - 0 1").cells[87]);
    expect(startFen(spec({ fen: two, rook: [] } as never), rules)).toBe(new Position(two).fen());
  });

  it("「先走两步」：她先连走两步，不能吃子、不能将军", () => {
    const rules = xqRulesOf(["xTwo"], { you: RED });
    const g = new XqLevelGame(spec({ fen: START_FEN }), rules);
    expect(g.turn).toBe(BLACK);
    expect(g.twoLeft).toBe(2);
    const legal = g.herMoves0();
    expect(legal.every((m) => !g.pos.cells[m >> 7])).toBe(true);
    expect(g.herPlay(mv("h7e7")).ok).toBe(true);
    expect(g.turn).toBe(BLACK);
    // 第二步不能将军：炮 e7 → e3 打兵将军…不，炮隔兵打不到帅；用将军的那一步（炮 e7xe3 吃兵）试
    expect(g.herPlay(mv("e7e3")).ok).toBe(false);
    expect(g.herPlay(mv("b7e7")).ok).toBe(false); // e7 有自己的炮
    expect(g.herPlay(mv("b9c7")).ok).toBe(true);
    expect(g.turn).toBe(RED);
    expect(replayXq(spec({ fen: START_FEN }), rules, g.log).game.pos.fen()).toBe(g.pos.fen());
  });

  it("「藏车」（§4.4 的「暗哨」）：你的一个兵第一次吃子时翻成车；她不知道（她的局面里还是兵）", () => {
    const fen = "4k4/9/9/9/2p6/2P6/9/9/9/3K5 w - - 0 1";
    const rules = xqRulesOf(["xSentry"], { you: RED, seed: 1 });
    const g = new XqLevelGame(spec({ fen }), rules);
    expect(g.sentryAt()).toBe(parseIccs("c4c4") & 127);
    const r = g.play(mv("c4c5"));
    expect(r.reveal).toBe(true);
    expect(typeOf(g.pos.cells[parseIccs("c5c5") & 127])).toBe(ROOK);
    expect(g.sentryAt()).toBe(-1);
    expect(replayXq(spec({ fen }), rules, g.log).game.pos.fen()).toBe(g.pos.fen());
  });

  it("守：守够回合算赢；局：步数用完算输", () => {
    const h = XQ_BANK.hold[0];
    const hold = new XqLevelGame(spec({ fen: h.fen, survive: 1, limit: undefined, defend: true }), xqRulesOf([], { you: RED }));
    // 走一步她一步杀不了的
    const safe = hold.game.legalMoves().find((m) => {
      const p = hold.pos.copy();
      p.make(m);
      const s = new XqSolver(p, { nodeLimit: 50_000 });
      return s.run(s.win(1)) === false;
    })!;
    const r = hold.play(safe);
    expect(r).toMatchObject({ over: true, result: "win" });
    const g = new XqLevelGame(spec({ limit: 1 }), xqRulesOf([], { you: RED }));
    const pos = g.pos.copy();
    const quiet = pos.legalMoves().find((m) => {
      pos.make(m);
      const ok = !pos.inCheck(pos.side);
      pos.unmake(m);
      return ok;
    })!;
    expect(g.play(quiet)).toMatchObject({ over: true, result: "lose" });
  });

  it("她认输：你 5 步内杀得了才算", () => {
    const mate = XQ_BANK.mate.find((p) => p.n === 3)!;
    const g = new XqLevelGame(spec({ fen: mate.fen.replace(" w ", " b ") }), xqRulesOf([], { you: RED }));
    expect(resignOk(g)).toBe(true);
    const even = new XqLevelGame(spec({ fen: START_FEN.replace(" w ", " b ") }), xqRulesOf([], { you: RED }));
    expect(resignOk(even, 50_000)).toBe(false);
  });

  it("预知（§4.4 的「预警」）：她能吃的、能将军的", () => {
    const pos = new Position("4k4/9/9/9/9/2N1r4/9/9/9/3K5 w - - 0 1");
    const t = threats(pos, BLACK);
    expect(t.take).toContain(parseIccs("c4c4") & 127);
    expect(t.check.length).toBeGreaterThan(0);
  });

  it("杀题的关：错两次输；悔一手那一次不算", () => {
    const p = XQ_BANK.mate.find((q) => q.n === 2)!;
    const lv = new XqPuzzleLevel(p, xqRulesOf(["undo"], { type: "puzzle" }));
    const wrong = new Position(p.fen).legalMoves().find((m) => iccs(m) !== p.first)!;
    expect(lv.play(wrong).forgiven).toBe(true);
    lv.play(wrong);
    expect(lv.over).toBe(false);
    expect(lv.play(wrong).failed).toBe(true);
    expect(lv.result).toBe("lose");
  });
});

// ── 关主 ─────────────────────────────

describe("关主（xq-her.js，§4.5）", () => {
  it("五种：较真、捉弄、急性子、护短（棋友）、学你（老对手）", () => {
    expect(XQ_BOSSES.map((b) => b.id)).toEqual(["serious", "tease", "hasty", "guard", "mirror"]);
    const d = emptyJourney();
    expect(bossesOf(d, XIANGQI_KIT, 1)).toEqual(["serious", "tease"]);
    d.stats.walked = 1;
    expect(bossesOf(d, XIANGQI_KIT, 2)).toEqual(["serious", "tease", "hasty", "guard"]);
    expect(bossesOf(d, XIANGQI_KIT, 3)).toContain("mirror");
  });

  it("护短：你这一步比最好的差 200 分以上才拦", () => {
    const best = { move: 1, score: 100, depth: 3, note: "search", nodes: 0, ms: 0, mate: 0, pv: [], book: null, scores: [{ move: 1, score: 100, avg: 0 }, { move: 2, score: 50, avg: 0 }, { move: 3, score: -400, avg: 0 }] };
    expect(guardVerdict(best as never, 2)).toBeNull();
    expect(guardVerdict(best as never, 3)).toMatchObject({ loss: 500 });
    expect(guardVerdict(best as never, 1)).toBeNull();
  });

  it("学你：在差不多好的几步里挑最像你的（只挑车的样子）", () => {
    const g = new XqLevelGame(spec({ fen: START_FEN }), xqRulesOf([], { you: RED }));
    g.play(mv("h2e2"));
    const best = makeXqSearch(g, { rung: "X12", mimic: true }, g.rules, { now: fake(), rng: () => 0.5, maxDepth: 3, budgetMs: 1e9 }).run()!;
    const profile = { game: "xiangqi" as const, games: 5, f: { piece: { "5": 1 }, open: { "5": 1 } } };
    const pick = mimicMove(g, best, profile);
    const role = g.pos.roleAt(pick.move & 127);
    if (pick.mimic) expect(role).toBe(ROOK);
    expect(best.scores.find((e) => e.move === pick.move)!.score).toBeGreaterThanOrEqual(best.score - 30);
  });

  it("捉弄：找得到陷阱时，那一步在她差不多好的几步里", () => {
    const g = new XqLevelGame(spec({ fen: PLAY.fen }), xqRulesOf([], { you: RED }));
    g.play(g.game.legalMoves()[0]);
    const best = makeXqSearch(g, { rung: "X10", trap: true }, g.rules, { now: fake(), rng: () => 0.5, maxDepth: 3, budgetMs: 1e9 }).run()!;
    const t = xqTrap(g, best, { now: fake() });
    if (t) expect(best.scores.some((e) => e.move === t.move)).toBe(true);
  });
});

// ── 卡、地图、插件 ─────────────────────────────

describe("象棋的卡和插件（§4.4、§4.6）", () => {
  it("象棋 12 张 + 揭棋的两张（R5：士象自由、暗着吃；「翻她」放出来了）+ 通用 3 张（旧账只有围棋有）；每张都有名字、规则、引擎怎么判", () => {
    const xq = cardsOf("xiangqi");
    expect(xq.filter((c) => c.kind !== "general").length).toBe(14);
    expect(xq.filter((c) => c.game === "xiangqi" && !c.later).length).toBe(13);
    expect(cardById("xReveal")!.later).toBeFalsy();
    for (const id of ["xReveal", "xFree", "xDark"]) expect(cardById(id)!.applies).toEqual(["odd"]);
    for (const c of xq) expect(c.name && c.text && c.how).toBeTruthy();
    expect(XQ_START_POOL.every((id) => xq.some((c) => c.id === id))).toBe(true);
    expect(XQ_UNLOCKS.every((u) => xq.some((c) => c.id === u.card))).toBe(true);
    // 五子棋的卡不在象棋里
    expect(xq.some((c) => c.id === "rocks")).toBe(false);
    expect(CARDS.length).toBe(cardsOf("gomoku").length + 13 + 12);
  });

  it("一趟：象棋的地图没解锁时没有奇遇；关主从象棋那五种里挑；三份题库都挑得到", () => {
    const run = mapRun({ game: "xiangqi", seed: 5, odd: false, bosses: ["serious", "guard"] });
    expect(run.game).toBe("xiangqi");
    expect(run.map.layers.flat().some((n) => n.type === "odd")).toBe(false);
    expect(["serious", "guard"]).toContain(run.boss.id);
    const first = choose(run, "0-0", XQ_BANK as never);
    expect(first.level!.spec.type).toBe("puzzle");
    expect(first.level!.spec.candidates!.every((p) => (p as unknown as { n: number }).n === 1)).toBe(true);
  });

  it("插件：一种棋一份；象棋的消息带 game，事件按象棋查", () => {
    expect(parseJourneyMsg({ type: "journey-start", serious: 0, game: "xiangqi" })).toEqual({ type: "journey-start", serious: 0, game: "xiangqi" });
    expect(parseJourneyMsg({ type: "journey-progress", game: "xiangqi", log: [["y", 9000]], ms: 1 })).not.toBeNull();
    expect(parseJourneyMsg({ type: "journey-progress", game: "xiangqi", log: [["d"]], ms: 1 })).toBeNull();
    expect(parseJourneyMsg({ type: "journey-progress", log: [["y", 9000]], ms: 1 })).toBeNull();
    const d = emptyJourney();
    expect(poolOf(d, XIANGQI_KIT)).toEqual(XQ_START_POOL);
    const o = { at: 1, stage: 1, seed: () => 11 };
    const ev = handle(d, { type: "journey-start", serious: 0, game: "xiangqi" }, o);
    expect(ev[0].kind).toBe("start");
    expect(d.active!.game).toBe("xiangqi");
    expect(journeyView(d, 1, XIANGQI_KIT).game).toBe("xiangqi");
    expect(journeyView(d, 1, XIANGQI_KIT).locked.map((l) => l.id)).toContain("xHorse");
  });

  it("插件核对：杀题照事件重放才算过；报赢了但没杀成的不收", () => {
    const d = emptyJourney();
    const o = { at: 1, stage: 1, seed: () => 11 };
    handle(d, { type: "journey-start", serious: 0, game: "xiangqi" }, o);
    handle(d, { type: "journey-pick", id: null, drop: null, game: "xiangqi" }, o);
    handle(d, { type: "journey-choose", node: "0-0", game: "xiangqi" }, o);
    const p = d.active!.level!.spec.candidates![0] as unknown as { id: string; fen: string; n: number; first: string };
    handle(d, { type: "journey-puzzle", id: p.id, game: "xiangqi" }, o);
    const bad = handle(d, { type: "journey-finish", game: "xiangqi", result: "win", why: "", log: [], ms: 1, board: null, moves: 0, trapped: false }, o);
    expect(bad[0].kind).toBe("error");
    const line = mainLine(p)!;
    const log = line.filter((_, k) => k % 2 === 0).map((t) => ["y", parseIccs(t)]);
    const ok = handle(d, { type: "journey-finish", game: "xiangqi", result: "win", why: "", log, ms: 1000, board: null, moves: 1, trapped: false }, o);
    expect(ok.some((e) => e.kind === "passed")).toBe(true);
    expect(d.active!.phase).toBe("pick");
    expect(d.active!.offer).toMatchObject({ kind: "pick" });
  });

  it("解锁：象棋自己的那一张表", () => {
    const d = emptyJourney();
    d.stats.walked = 1;
    d.stats.cleared = 1;
    expect(unlocksFor(d, 1, XIANGQI_KIT).sort()).toEqual(["xHorse"]);
    // 到了「棋友」：奇遇格有了，揭棋的三张一起进卡池
    expect(unlocksFor(d, 2, XIANGQI_KIT).sort()).toEqual(["xDark", "xFree", "xHorse", "xReveal"].sort());
  });
});
