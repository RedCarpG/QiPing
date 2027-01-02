// @ts-check
// 象棋游历的一关怎么下、怎么判（docs/board-games/journey-design.md §4.2 象棋那一列，R3）：
//   · 题（杀）：题库 web/puzzles/xiangqi-mate.json、求解器 solvers/xiangqi.js 的 MatePuzzleRun，按这一关的规则（卡）重新摆、重新证；
//     连将杀：每一步都要将军；错一次退回题面、她说为什么，错第二次这一关输了（「悔一手」：错的那一次不算）。
//   · 一盘（局、守、精英的局、关主）：XqLevelGame——带规则卡的一盘象棋（Game 管将死、困毙、长将、自然限着），按事件记，
//     存的就是这串事件，关了再开照着重放回到同一步；插件拿同一串事件重放一遍核对输赢。
//     局：从题库 xiangqi-play.json 的局面（你占优）接着下，limit 步以内赢（将死、困毙，或者她认输——插件核对时证你 5 步内杀得了）；
//     守：从 xiangqi-hold.json 的残局，你守 survive 个回合不被杀（和了也算守住）。
//     奇遇（R5）：一盘揭棋（web/jieqi.js），spec.jieqi 有种子；limit 步内将死她，或者走满 limit 步时吃的子比她多 lead 分（leadOf）。
//     「翻她」只扣她那一方、「士象自由」你翻开的士象不受限、「暗着吃」被吃的暗子不翻、比子力时你吃的暗子不算。
// 不碰 DOM；页面、插件、模拟、单测共用。

import { BLACK, Game, HIDDEN, KING, Position, RED, ROOK, START_FEN, colorOf, fromOf, iccs, moveOf, piece, toOf, typeOf } from "../xiangqi-rules.js";
import { dealFen, jieqiXr } from "../jieqi.js";
import { jieqiRulesOf } from "../games/xiangqi/variants.js";
import { MatePuzzleRun, Unknown, XqSolver, positionOf } from "../solvers/xiangqi.js";
import { sentryOf, withExtraRook, xrOf } from "./xq-rules.js";

/** 题里错几次这一关算输。 */
export const PUZZLE_TRIES = 2;
/** 页面里再证一道题、核对每一步的节点上限。 */
export const XQ_NODES = 400_000;
/** 她认输：你几步内杀得了（插件核对用同一个数）。 */
export const RESIGN_MATE = 5;

/** 让她一车换上以后（cells）：没将着你是 2；将着但轮到你、解得开是 1；别的 0。 */
function rookFair(fen, cells, rules, herFirst) {
  const p = new Position(fen);
  p.cells.set(cells);
  p.ids.fill(-1);
  p.rehash();
  p.xr = xrOf(rules);
  p.side = rules.you;
  if (!p.inCheck(rules.you)) return 2;
  return !herFirst && p.legalMoves().length ? 1 : 0;
}

/** 一局的开头那个局面：题库的局面 + 开局摆法的卡（让她一车）；先走两步、她先走时轮到她。 */
export function startFen(spec, rules) {
  const pos = new Position(spec.jieqi ? START_FEN : spec.fen);
  let cells = pos.cells;
  // 让她一车：她的一个卒、马或炮换成车，只换题库里量过、换了你还赢得了的那几格（spec.rook）；没写的（以前存着的一关）先换卒、没有卒换马、炮
  // 换上的车不能一开局就将着你：轮到你时可能已经被将死，轮到她时等于直接吃帅
  const herFirst = rules.two || spec.herFirst;
  if (rules.rook) cells = withExtraRook(cells, rules.her, rules.seed, (t) => rookFair(pos.fen(), t, rules, herFirst), spec.rook ?? null);
  pos.cells.set(cells);
  pos.ids.fill(-1);
  for (let s = 0, id = 0; s < 90; s++) if (pos.cells[s]) pos.ids[s] = id++;
  // 先走两步、「险途」5 档的关主（她先走）：开局轮到她
  if (herFirst) pos.side = rules.her;
  pos.rehash();
  // 揭棋：摆好以后把要扣的那几方洗一遍（让她一车换上的车也跟着洗进她的暗子里）
  if (spec.jieqi) return dealFen(spec.jieqi.seed, { base: pos.fen(), sides: jqRules(spec, rules).sides });
  return pos.fen();
}

/** 奇遇的揭棋这一关的规矩（web/jieqi.js 的 rules）：翻她只扣她、士象自由只给你、暗着吃。 */
/** @returns {import("./xq-level.js").XqJieqi} */
export function jqRules(spec, rules) {
  const you = spec.you ?? RED;
  /** @type {[boolean, boolean]} */
  const sides = [true, true];
  if (rules.jqHers) sides[you] = false;
  // 士象自由只给你（按方的花样），暗着吃整盘
  const who = [false, false];
  who[you] = true;
  const ids = [rules.jqFree ? "free-guard" : "", rules.jqDark ? "dark-capture" : ""].filter(Boolean);
  // jieqiRulesOf 按 VARIANTS 填 free、dark（按方的给 [红, 黑]）
  return /** @type {import("./xq-level.js").XqJieqi} */ ({ sides, ...jieqiRulesOf(ids, who) });
}

/** 揭棋的值（分）：车 9、马 4、炮 4.5、士象 2、兵 1。 */
const JQ_WORTH = [0, 0, 2, 2, 4, 9, 4.5, 1];

/** 揭棋那一关：你比她多吃了几分（暗着吃：你吃的暗子不算）。 */
export function leadOf(game, you, dark = false) {
  let d = 0;
  for (const cap of game.captures) {
    if (!cap) continue;
    const v = JQ_WORTH[typeOf(cap)] ?? 0;
    if (colorOf(cap) === you) d -= v;
    else if (!(dark && cap & HIDDEN)) d += v;
  }
  return d;
}

/**
 * 一盘带规则卡的象棋。spec（run.js 的 levelSpec）：{ fen, you, limit?（你最多走几步要赢）, survive?（守几个回合）, engine }。
 * rules：xq-rules.js 的 xqRulesOf。
 */
/** @typedef {import("./xq-level.js").XqLevelGame} XLG */
export class XqLevelGame {
  constructor(spec, rules) {
    this.spec = spec;
    this.rules = rules;
    this.you = spec.you ?? RED;
    this.her = this.you ^ 1;
    /** 奇遇的揭棋（R5）：这一关的规矩；不是揭棋 null。 */
    this.jq = spec.jieqi ? jqRules(spec, rules) : null;
    this.xr = this.jq ? jieqiXr(this.jq, xrOf(rules)) : xrOf(rules);
    this.fen0 = startFen(spec, rules);
    /** @type {XLG["game"]} */ this.game;
    /** @type {XLG["log"]} */ this.log;
    /** @type {number} */ this.yourMoves;
    /** @type {number} */ this.herMoves;
    /** @type {number} */ this.sentryId;
    this.reset();
  }

  /** 回到这一关开头（再来一次、悔一手重放用）。 */
  reset() {
    this.game = new Game({ fen: this.fen0, xr: this.xr });
    /** 事件：["y", 着] 你走 · ["h", 着] 她走 · ["u"] 悔一手 · ["w"] 用了预警 · ["g", 着] 护短拦了一次 · ["r"] 她认输。 */
    this.log = [];
    this.yourMoves = 0;
    this.herMoves = 0;
    this.over = false;
    this.result = null;
    this.why = "";
    this.undoLeft = this.rules.undo;
    this.usedUndo = false;
    this.warnLeft = this.rules.warn;
    this.guarded = 0;
    // 先走两步：开局她连走两步（不吃子、不将军）
    this.twoLeft = this.rules.two && this.game.pos.side === this.her ? 2 : 0;
    // 暗哨：你那个兵的编号（Position.ids 跟着子走）；翻出来以后 -1
    const s = this.rules.sentry && !this.jq ? sentryOf(this.game.pos.cells, this.you, this.rules.seed) : -1;
    this.sentryId = s >= 0 ? this.game.pos.ids[s] : -1;
    this.revealed = null;
    this.checkEnd();
  }

  get pos() {
    return this.game.pos;
  }

  get cells() {
    return this.game.pos.cells;
  }

  get turn() {
    return this.game.pos.side;
  }

  get yourTurn() {
    return !this.over && this.turn === this.you;
  }

  /** 暗哨现在在哪一格（翻了、被吃了回 -1）。 */
  sentryAt() {
    if (this.sentryId < 0) return -1;
    return this.game.pos.ids.indexOf(this.sentryId);
  }

  /** 从 from 走到 to 为什么不行（null 能走）。 */
  whyNot(from, to) {
    if (this.over) return "这一关已经完了";
    const w = this.game.whyNot(from, to);
    return w ? w.text : null;
  }

  /** 她现在能走的（先走两步那两步：不吃子、不将军）。 */
  herMoves0() {
    const list = this.game.legalMoves();
    if (!this.twoLeft) return list;
    const pos = this.game.pos;
    return list.filter((m) => {
      if (pos.cells[toOf(m)]) return false;
      pos.make(m);
      const check = pos.inCheck(pos.side);
      pos.unmake(m);
      return !check;
    });
  }

  /** 你走 m：回 { ok, why?, over?, result?, reveal? }。 */
  play(m) {
    if (!this.yourTurn) return { ok: false, why: "还没轮到你" };
    const why = this.whyNot(fromOf(m), toOf(m));
    if (why) return { ok: false, why };
    const sentry = this.sentryAt();
    const cap = this.game.pos.cells[toOf(m)];
    this.game.play(m);
    this.log.push(["y", m]);
    this.yourMoves++;
    let reveal = false;
    // 暗哨第一次吃子：翻出来是车
    if (sentry >= 0 && fromOf(m) === sentry && cap) {
      this.reveal(toOf(m));
      reveal = true;
    }
    const end = this.checkEnd();
    if (end) return { ...end, reveal };
    if (this.spec.survive && this.rounds() >= this.spec.survive) return { ...this.end("win", `守住了 ${this.spec.survive} 个回合`), reveal };
    if (this.spec.limit && this.yourMoves >= this.spec.limit) {
      // 揭棋：走满了比子力
      if (this.jq) {
        const d = this.lead();
        const need = this.spec.jieqi.lead;
        return { ...this.end(d >= need ? "win" : "lose", `走满 ${this.spec.limit} 步，${leadText(d)}${d >= need ? "" : `（要你多吃 ${need} 分）`}`), reveal };
      }
      return { ...this.end("lose", `${this.spec.limit} 步没赢下来`), reveal };
    }
    return { ok: true, reveal };
  }

  /** 揭棋：你比她多吃了几分。 */
  lead() {
    return this.jq ? leadOf(this.game, this.you, this.jq.dark) : 0;
  }

  /** 你走了几个回合（守：你每走一步算一个回合）。 */
  rounds() {
    return this.yourMoves;
  }

  reveal(at) {
    const pos = this.game.pos;
    pos.cells[at] = piece(this.you, ROOK);
    pos.rehash();
    this.game.keys[this.game.keys.length - 1] = pos.key();
    this.revealed = at;
    this.sentryId = -1;
    // 子变了：重新判（多了一个车，可能正好将死）
    this.game.result = null;
    this.game.evaluate();
  }

  /** 她走 m（页面、模拟算出来的）。 */
  herPlay(m) {
    if (this.over || this.turn !== this.her) return { ok: false, why: "不是她走" };
    if (!this.herMoves0().includes(m)) return { ok: false, why: this.twoLeft ? "先走两步：不能吃子、不能将军" : "她这一步不合规则" };
    if (this.twoLeft === 2) {
      // 先走两步的第一步：走完还是她（重摆一份局面，开局还没有历史）
      const pos = this.game.pos.copy();
      pos.make(m);
      pos.side = this.her;
      pos.rehash();
      const ids = Int8Array.from(pos.ids);
      this.game = new Game({ fen: pos.fen(), xr: this.xr });
      this.game.pos.ids.set(ids);
      this.twoLeft = 1;
      this.log.push(["h", m]);
      this.herMoves++;
      return { ok: true, again: true };
    }
    if (this.twoLeft === 1) this.twoLeft = 0;
    this.game.play(m);
    this.log.push(["h", m]);
    this.herMoves++;
    return this.checkEnd() ?? { ok: true };
  }

  /** 她认输（页面在她看到自己 RESIGN_MATE 步内被杀时报；插件核对时证一遍）。 */
  herResign() {
    // 揭棋里她不认输（核对「你几步内杀得了」要看暗子）
    if (this.over || this.turn !== this.her || this.jq) return false;
    this.log.push(["r"]);
    this.end("win", "她认输了");
    return true;
  }

  /** 预警：她这一步能吃的、能将军的（格子）。用一次记一个事件。 */
  useWarn() {
    if (this.warnLeft <= 0 || this.over) return null;
    this.warnLeft--;
    this.log.push(["w"]);
    return threats(this.game.pos, this.her);
  }

  /** 护短拦了一次（记下来；不改局面）。 */
  noteGuard(m) {
    this.guarded++;
    this.log.push(["g", m]);
  }

  checkEnd() {
    const r = this.game.result;
    if (!r) return null;
    if (r.winner === this.you) return this.end("win", r.reason === "stalemate" ? "她被困毙了" : "将死了");
    if (r.winner === this.her) return this.end("lose", r.reason === "stalemate" ? "你被困毙了" : "你被将死了");
    // 和棋：守的算守住了，别的算没赢
    return this.end(this.spec.survive ? "win" : "lose", r.reason === "repetition" ? "重复局面，和了" : r.reason === "rule60" ? "六十回合没吃子，和了" : "和了");
  }

  end(result, why) {
    this.over = true;
    this.result = result;
    this.why = why;
    return { ok: true, over: true, result, why };
  }

  /** 悔一手（每关一次）：退回你上一步和她应的那一步（照事件重放）。 */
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
    const left = this.undoLeft - 1;
    const warn = this.warnLeft;
    const guarded = this.guarded;
    this.reset();
    for (const e of log.slice(0, cut)) this.apply(e);
    this.undoLeft = left;
    this.warnLeft = warn;
    this.guarded = guarded;
    this.usedUndo = true;
    // 事件照真的先后记：退掉的留在里面，后面跟一个「悔」（重放时一样退回去）
    this.log = [...log, ["u"]];
    return true;
  }

  /** 照一个事件走（重放用）。回 false：这一步不合规则。 */
  apply(e) {
    if (e[0] === "y") return this.play(e[1]).ok;
    if (e[0] === "h") return this.herPlay(e[1]).ok;
    if (e[0] === "u") return this.undo();
    if (e[0] === "w") return this.useWarn() !== null;
    if (e[0] === "g") {
      this.noteGuard(e[1]);
      return true;
    }
    if (e[0] === "r") return this.herResign();
    return false;
  }
}

const fmt = (d) => (Number.isInteger(d) ? String(d) : d.toFixed(1)).replace("-", "−");

/** 揭棋比子力的那一句：领先「你多吃了 2 分」，落后「她多吃了 13 分」（不写负数），持平「吃的子一样多」。 */
export function leadText(d) {
  const r = Math.round(d * 10) / 10;
  if (r > 0) return `你多吃了 ${fmt(r)} 分`;
  if (r < 0) return `她多吃了 ${fmt(-r)} 分`;
  return "吃的子一样多";
}

/** by 一方这一步能吃的子、能将军的落点（预警）：回 { take: [格], check: [格] }。 */
export function threats(pos, by) {
  const p = pos.copy();
  p.side = by;
  p.rehash();
  const take = new Set();
  const check = new Set();
  for (const m of p.legalMoves()) {
    if (p.cells[toOf(m)]) take.add(toOf(m));
    p.make(m);
    if (p.inCheck(p.side)) check.add(toOf(m));
    p.unmake(m);
  }
  return { take: [...take], check: [...check] };
}

/** 照事件重放一关（关了再开、插件核对）。回 { game, ok }。 */
export function replayXq(spec, rules, log) {
  const g = new XqLevelGame(spec, rules);
  if (!Array.isArray(log)) return { game: g, ok: false };
  for (const e of log) {
    if (!Array.isArray(e) || typeof e[0] !== "string") return { game: g, ok: false };
    if (!g.apply(e)) return { game: g, ok: false };
  }
  return { game: g, ok: true };
}

/** 她认输对不对：轮到她、你 RESIGN_MATE 步内杀得了（先连将杀，再放开 3 步）。 */
export function resignOk(game, nodeLimit = 400_000) {
  const pos = game.pos.copy();
  pos.side = game.you;
  pos.rehash();
  const s = new XqSolver(pos, { nodeLimit });
  if (s.run(s.win(RESIGN_MATE)) === true) return true;
  const f = new XqSolver(pos.copy(), { nodeLimit, checksOnly: false });
  return f.run(f.win(3)) === true;
}

// ── 题（杀） ─────────────────────────────

/** 题的 xr：规则卡里改走法的（你是红）。 */
export const puzzleXr = (rules) => xrOf({ ...rules, you: RED });

/** 按这一关的规则摆一道题的求解器。 */
export function xqPuzzleSolver(p, rules, nodeLimit = XQ_NODES) {
  return new XqSolver(positionOf(p, puzzleXr(rules)), { nodeLimit });
}

/** 带卡再证（§4.3）：n 步内还杀得了（连将杀）。生成器，回 true / false。 */
export function* xqRecheck(p, solver) {
  return yield* solver.win(p.n);
}

/**
 * 一道杀题的关：MatePuzzleRun + 错几次。move(m) 是生成器（页面切片），play(m) 同步。
 * 事件：["y", 着] 你走（对的）· ["x", 着] 错的那一步 · ["r"] 退回题面 · ["u"] 悔一手（错的这一次不算，也退回题面）。
 */
export class XqPuzzleLevel {
  constructor(p, rules, solver = xqPuzzleSolver(p, rules)) {
    this.p = p;
    this.rules = rules;
    this.solver = solver;
    this.run = new MatePuzzleRun(p, { solver, xr: puzzleXr(rules) });
    this.errors = 0;
    this.undoLeft = rules.undo;
    this.usedUndo = false;
    this.over = false;
    this.result = null;
    this.log = [];
  }

  get you() {
    return RED;
  }

  *move(m) {
    if (this.over) return { ok: false, why: "" };
    const r = yield* this.run.move(m);
    return this.after(m, r);
  }

  play(m) {
    if (this.over) return { ok: false, why: "" };
    return this.after(m, this.run.play(m));
  }

  after(m, r) {
    if (r.ok) {
      this.log.push(["y", m]);
      if (r.done) {
        this.over = true;
        this.result = "win";
      }
      return r;
    }
    if (r.illegal || r.key === "unknown") return r;
    this.log.push(["x", m]);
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
    if (this.errors >= PUZZLE_TRIES) {
      this.over = true;
      this.result = "lose";
      return { ...r, failed: true };
    }
    return r;
  }
}

/** 照存的事件把一道题摆回去（关了再开、插件核对）。 */
export function replayXqPuzzle(p, rules, log, solver) {
  const lv = new XqPuzzleLevel(p, rules, solver);
  for (const e of log ?? []) {
    if (!Array.isArray(e)) break;
    if (e[0] === "y" || e[0] === "x") lv.play(e[1]);
  }
  return lv;
}

export { RED, BLACK, KING, iccs, moveOf, Unknown };
