// @ts-check
// 围棋游历的一关怎么下、怎么判（docs/board-games/journey-design.md §4.2 围棋那一列，R4）：
//   · 题（死活）、守（救活一块）：题库 web/puzzles/go-life.json、求解器 solvers/go.js 的 GoPuzzleRun；你执黑先走，
//     她每一步挑最难缠的应，你下到「定了」（净杀 / 净活）就过；错一次退回题面、她说为什么，错第二次这一关输了
//     （「悔一手」：错的那一次不算；「试错」：多一次）。
//   · 一盘（局、精英的局、关主）：GoLevelGame——带规则卡的一盘 9 路（小盘 7 路），中国规则数子；按事件记，存的就是这串事件，
//     关了再开照着重放回到同一手；插件拿同一串事件重放、用同一个种子判死子、数子，核对输赢。
//     局：你执黑，赢 margin 目以上（层越高要赢得越多）；关主：赢下来就行；关主「记仇」从那盘的转折点摆好的局面接着下。
//     两边连着停一手就数子；下到 n² × 2 手也数子（不让它下不完）。
// 不碰 DOM；页面、插件、模拟、单测共用。

import { BLACK, Game, ILLEGAL_TEXT, PASS, WHITE } from "../go-rules.js";
import { DeadStones, makeRng, newMemory } from "../go-engine.js";
import { GoLifeSolver, GoPuzzleRun } from "../solvers/go.js";
import { TWICE_FROM, startOf } from "./go-rules.js";

/** 题里错几次这一关算输（试错多一次）。 */
export const PUZZLE_TRIES = 2;
/** 页面里核每一手的节点上限。 */
export const GO_NODES = 600_000;
/** 事件里的「停一手」（格子号以外的一个数）。 */
export const PASS_CODE = 100;
/** 判死子：固定的种子、次数（页面、插件一样，判出来一样）。 */
export const SCORE_SEED = 20261117;
export const SCORE_SIMS = 1500;

const enc = (cell) => (cell < 0 ? PASS_CODE : cell);
const dec = (code) => (code === PASS_CODE ? PASS : code);

/**
 * 一盘带规则卡的围棋。spec（run.js 的 goLevelSpec）：{ size, you, komi, hc?, start?（摆好的局面）, margin（你要赢几目以上；0.5 是赢就行）, engine, clockMs? }。
 * rules：go-rules.js 的 goRulesOf。
 */
export class GoLevelGame {
  constructor(spec, rules) {
    this.spec = spec;
    this.rules = rules;
    this.you = spec.you ?? BLACK;
    this.her = 3 - this.you;
    this.start = startOf(spec, rules);
    this.n = this.start.size;
    this.cap = this.n * this.n * 2;
    /** 要赢几目以上（小盘照点数的比例减，至少赢就行）。 */
    const m = spec.margin ?? 0.5;
    this.need = rules.small && m > 0.5 ? Math.max(0.5, Math.round((m * this.n * this.n) / 81)) : m;
    /** @type {Game} */ this.game;
    /** @type {number} */ this.yourMoves;
    /** @type {number} */ this.herMoves;
    this.reset();
  }

  /** 回到这一关开头（再来一次、悔一手重放用）。 */
  reset() {
    const s = this.start;
    this.game = new Game({ size: s.size, komi: s.komi, setup: { black: s.black, white: s.white, turn: s.turn, ko: s.ko } });
    /** 事件：["y", 格] 你下（停一手是 PASS_CODE）· ["h", 格] 她下 · ["t"] 用连下（下一手下完还是你）· ["u"] 悔一手。 */
    this.log = [];
    this.yourMoves = 0;
    this.herMoves = 0;
    this.over = false;
    this.result = null;
    this.why = "";
    this.final = null;
    this.undoLeft = this.rules.undo;
    this.usedUndo = false;
    this.twiceLeft = this.rules.twice;
    this.twiceArmed = false;
    /** 她漏看的记忆（梯子上 persona 的那几级，一盘一份）。 */
    this.memory = newMemory();
  }

  get cells() {
    return this.game.cells;
  }

  get turn() {
    return this.game.turn;
  }

  get yourTurn() {
    return !this.over && this.turn === this.you;
  }

  /** 拷一份局面（捉弄的陷阱试下用）。 */
  copyGame() {
    const s = this.start;
    const g = new Game({ size: s.size, komi: s.komi, setup: { black: s.black, white: s.white, turn: s.turn, ko: s.ko } });
    for (const m of this.game.moves) {
      if (g.turn !== m.color) g.turn = m.color;
      g.play(m.cell);
    }
    return g;
  }

  /** 这一手为什么下不了（null 能下）。 */
  whyNot(cell) {
    if (this.over) return "这一关已经完了";
    const w = this.game.whyIllegal(cell);
    return w ? ILLEGAL_TEXT[w] : null;
  }

  /** 连下（卡）：下一手下完还是你。 */
  useTwice() {
    if (this.twiceLeft <= 0 || !this.yourTurn || this.twiceArmed || this.yourMoves < TWICE_FROM) return false;
    this.twiceLeft--;
    this.twiceArmed = true;
    this.log.push(["t"]);
    return true;
  }

  /** 你下（−1 停一手）：回 { ok, why?, over?, result?, again? }。 */
  play(cell) {
    if (!this.yourTurn) return { ok: false, why: "还没轮到你" };
    const why = this.whyNot(cell);
    if (why) return { ok: false, why };
    this.game.play(cell);
    this.log.push(["y", enc(cell)]);
    this.yourMoves++;
    if (this.twiceArmed && cell >= 0) {
      // 连下：轮回到你（不算她停一手）；刚提了一子留下的劫点对你不管
      this.twiceArmed = false;
      this.game.turn = this.you;
      this.game.board.ko = 0;
      return { ...this.after(), again: !this.over };
    }
    return this.after();
  }

  /** 她下（页面、模拟算出来的；−1 停一手）。 */
  herPlay(cell) {
    if (this.over || this.turn !== this.her) return { ok: false, why: "不是她下" };
    if (!this.game.play(cell)) {
      // 她那一手不合规则（不该发生）：停一手
      this.game.play(PASS);
      this.log.push(["h", PASS_CODE]);
    } else this.log.push(["h", enc(cell)]);
    this.herMoves++;
    return this.after();
  }

  after() {
    if (this.game.over) return this.finish("两边都停了一手，数子");
    if (this.game.moves.length >= this.cap) return this.finish("下到头了，数子");
    return { ok: true };
  }

  /** 数子（判死子用固定的种子）：回 { mine（你赢几目，负的是输）, margin（黑 − 白）, dead, owner, black, white, caps }。 */
  count() {
    const ds = new DeadStones(this.game, { rng: makeRng(SCORE_SEED), sims: SCORE_SIMS });
    while (!ds.step(1e9));
    const dead = /** @type {NonNullable<DeadStones["best"]>} 跑完 step 一定有 */ (ds.best).dead;
    const s = this.game.score(dead);
    const caps = this.game.captures;
    // 提子翻倍：下着当中提的子再算一遍（黑提的算黑的、白提的算白的）
    const extra = this.rules.caps ? caps[0] - caps[1] : 0;
    const margin = s.margin + extra;
    const mine = this.you === BLACK ? margin : -margin;
    return { mine, margin, dead, owner: s.owner, black: s.black + (extra > 0 ? extra : 0), white: s.white + (extra < 0 ? -extra : 0), caps: extra };
  }

  finish(why) {
    const c = this.count();
    this.final = c;
    const need = this.need;
    const win = c.mine >= need && c.mine > 0;
    const text = c.mine > 0 ? `你赢 ${c.mine} 目` : c.mine < 0 ? `你输 ${-c.mine} 目` : "和了";
    return this.end(win ? "win" : "lose", `${why}：${text}${win || c.mine <= 0 ? "" : `（要赢 ${need} 目以上）`}`);
  }

  end(result, why) {
    this.over = true;
    this.result = result;
    this.why = why;
    return { ok: true, over: true, result, why };
  }

  /** 悔一手（每关一次）：退回你上一手和她应的那一手（照事件重放）。 */
  undo() {
    if (this.undoLeft <= 0 || this.over || this.turn !== this.you) return false;
    const log = this.log.slice();
    let cut = -1;
    for (let j = log.length - 1; j >= 0; j--)
      if (log[j][0] === "y") {
        cut = j;
        break;
      }
    if (cut < 0) return false;
    // 连下那一手：连着的两手一起退
    if (cut > 0 && log[cut - 1][0] === "y" && log.slice(0, cut - 1).some((e) => e[0] === "t")) cut--;
    while (cut > 0 && log[cut - 1][0] === "t") cut--;
    const left = this.undoLeft - 1;
    this.reset();
    for (const e of log.slice(0, cut)) this.apply(e);
    this.undoLeft = left;
    this.usedUndo = true;
    this.log = [...log, ["u"]];
    return true;
  }

  /** 照一个事件走（重放用）。回 false：这一步不合规则。 */
  apply(e) {
    if (e[0] === "y") return this.play(dec(e[1])).ok;
    if (e[0] === "h") {
      if (this.over || this.turn !== this.her) return false;
      return this.herPlay(dec(e[1])).ok;
    }
    if (e[0] === "t") return this.useTwice();
    if (e[0] === "u") return this.undo();
    return false;
  }
}

/** 照事件重放一关（关了再开、插件核对）。回 { game, ok }。 */
export function replayGo(spec, rules, log) {
  const g = new GoLevelGame(spec, rules);
  if (!Array.isArray(log)) return { game: g, ok: false };
  for (const e of log) {
    if (!Array.isArray(e) || typeof e[0] !== "string") return { game: g, ok: false };
    if (!g.apply(e)) return { game: g, ok: false };
  }
  return { game: g, ok: true };
}

// ── 题（死活） ─────────────────────────────

/** 一道题的求解器（整题共用一份置换表）。 */
export const goPuzzleSolver = (p, nodeLimit = GO_NODES) => new GoLifeSolver(p, { nodeLimit });

/** 带卡再证（§4.3）：卡不改死活题的规矩，所以就是在页面里再证一次第一手还成（生成器，回 true / false）。 */
export function* goRecheck(p, solver) {
  const t = solver.root.clone();
  t.play(t.pt(p.first), solver.you);
  return yield* solver.wins(t, solver.her);
}

/**
 * 一道死活题的关。move(cell) 是生成器（页面切片），play(cell) 同步。
 * 事件：["y", 格] 你下（对的）· ["x", 格] 错的那一手（PASS_CODE 是快手超时）· ["r"] 退回题面 · ["u"] 悔一手（错的这一次不算）· ["s", 格] 透视。
 */
export class GoPuzzleLevel {
  constructor(p, rules, solver = goPuzzleSolver(p)) {
    this.p = p;
    this.rules = rules;
    this.solver = solver;
    this.run = new GoPuzzleRun(p, { solver });
    this.errors = 0;
    this.tries = PUZZLE_TRIES + (rules.tries ?? 0);
    this.undoLeft = rules.undo ?? 0;
    this.usedUndo = false;
    this.peekLeft = rules.peek ?? 0;
    this.over = false;
    this.result = null;
    this.log = [];
  }

  get you() {
    return this.solver.you;
  }

  *move(cell) {
    if (this.over) return { ok: false, why: "" };
    const r = yield* this.run.move(cell);
    return this.after(cell, r);
  }

  play(cell) {
    if (this.over) return { ok: false, why: "" };
    return this.after(cell, this.run.play(cell));
  }

  after(cell, r) {
    if (r.ok) {
      this.log.push(["y", cell]);
      if (r.done) {
        this.over = true;
        this.result = "win";
      }
      return r;
    }
    if (r.illegal || r.key === "unknown") return r;
    return this.wrong(cell, r);
  }

  /** 错一次（cell：错的那一手；PASS_CODE 是超时）。 */
  wrong(cell, r) {
    this.log.push(["x", cell]);
    if (this.undoLeft > 0) {
      this.undoLeft--;
      this.usedUndo = true;
      this.run.reset();
      this.log.push(["u"]);
      return { ...r, forgiven: true };
    }
    this.errors++;
    this.run.reset();
    this.log.push(["r"]);
    if (this.errors >= this.tries) {
      this.over = true;
      this.result = "lose";
      return { ...r, failed: true };
    }
    return { ...r, left: this.tries - this.errors };
  }

  /** 快手：这一手超时，算错一次。 */
  timeout() {
    if (this.over) return null;
    return this.wrong(PASS_CODE, { ok: false, why: "超时了。", key: "timeout" });
  }

  /** 透视（卡）：你下 cell 的话她怎么应（不改局面，用一次记一个事件）。生成器，回 { reply, ok, done? } 或 null。 */
  *peek(cell) {
    if (this.peekLeft <= 0 || this.over) return null;
    const r = yield* this.run.peek(cell);
    if (!r) return null;
    this.peekLeft--;
    this.log.push(["s", cell]);
    return r;
  }
}

/** 照存的事件把一道题摆回去（关了再开、插件核对）。 */
export function replayGoPuzzle(p, rules, log, solver) {
  const lv = new GoPuzzleLevel(p, rules, solver);
  for (const e of log ?? []) {
    if (!Array.isArray(e)) break;
    if (e[0] === "y") lv.play(e[1]);
    else if (e[0] === "x") {
      if (e[1] === PASS_CODE) lv.timeout();
      else lv.play(e[1]);
    } else if (e[0] === "s" && lv.peekLeft > 0) {
      lv.peekLeft--;
      lv.log.push(["s", e[1]]);
    }
  }
  return lv;
}

export { BLACK, WHITE, PASS };
