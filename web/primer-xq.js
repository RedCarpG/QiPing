// @ts-check
// 象棋启蒙的判题（docs/primer.md §4.0）：一道题怎么摆、你点的 / 走的对不对、错在哪、她怎么应、三级提示，全用规则和引擎判，不靠模型。
// 页面（web/xiangqi-primer.js）、插件（src/primer.ts 按同一套判法再核一次）、构建时的检查（checkBank，bench/check-primer.mjs 和单测跑）都用这一份。
// 不碰 DOM。题库在 primer-xq-bank.js。
//
// 题的几种（kind）：
//   square   点格子：one（点一个，在 squares 里就对）或 all（点出全部，「好了」提交，集合一样才对）
//   targets  点出一个子能走的点：集合 == Game.targets(from)（quiet：只要不吃子的）
//   why      为什么走不了：pick "blocker" 点挡着的子（马腿、象眼、车前面那个子）；pick "reason" 从几个理由里挑（== whyNot 的 key）
//   choice   选择题：答案由规则算（rule），题里不写死
//   move     走子：goal 写「要做到什么」（吃到、将军、将死、困毙、杀法、垫、护住……），做到了就对，不写死哪一步；
//            steps > 1 时只练一方（每步从走完的局面重开、还是红走）；goal.mate = 2 时她每步挑最顽强的应
//   game     第十课那一盘指点局（页面交给对局那一套）

import { FINAL_EXAM, LESSONS, MATE_SHAPES_TEXT, PUZZLES } from "./primer-xq-bank.js";
import { bookMoves, openingName } from "./xiangqi-book.js";
import { guarded, mateInOne, mateShape, see, worth, capturesTo, emptyCannon } from "./xiangqi-tactics.js";
import {
  ADVISOR,
  BISHOP,
  BLACK,
  CANNON,
  Game,
  KING,
  KNIGHT,
  PAWN,
  Position,
  RED,
  ROOK,
  WHY,
  colorOf,
  fileOf,
  fromOf,
  moveOf,
  nameOf,
  piece,
  rankOf,
  square,
  toOf,
  typeOf,
} from "./xiangqi-rules.js";

// ── 坐标 ─────────────────────────────

/** "e4" → 格子号。 */
export const sq = (name) => {
  const f = name.charCodeAt(0) - 97;
  const r = Number(name.slice(1));
  if (!(f >= 0 && f <= 8 && r >= 0 && r <= 9)) throw new Error(`格子看不懂：${name}`);
  return square(f, r);
};
export const sqName = (s) => "abcdefghi"[fileOf(s)] + rankOf(s);
/** "e3e4" → 着法。 */
export const mv = (t) => moveOf(sq(t.slice(0, 2)), sq(t.slice(2)));
export const mvName = (m) => sqName(fromOf(m)) + sqName(toOf(m));

const LETTER = { k: KING, a: ADVISOR, b: BISHOP, n: KNIGHT, r: ROOK, c: CANNON, p: PAWN };

/** "Ke0 kd9 Ra4 na8"（大写红、小写黑）→ FEN（红走）。题库用它摆题，比手写 FEN 不容易错。 */
export function place(spec, side = "w") {
  const cells = new Array(90).fill(null);
  for (const tok of spec.trim().split(/\s+/)) {
    const ch = tok[0];
    const t = LETTER[ch.toLowerCase()];
    if (!t) throw new Error(`子看不懂：${tok}`);
    const s = sq(tok.slice(1));
    if (cells[s]) throw new Error(`一格两个子：${tok}`);
    cells[s] = ch;
  }
  const rows = [];
  for (let r = 9; r >= 0; r--) {
    let row = "";
    let gap = 0;
    for (let f = 0; f < 9; f++) {
      const c = cells[square(f, r)];
      if (!c) gap++;
      else {
        if (gap) row += gap;
        gap = 0;
        row += c;
      }
    }
    if (gap) row += gap;
    rows.push(row);
  }
  return `${rows.join("/")} ${side} - - 0 1`;
}

/** 题面的 FEN：fen、place，或者开局走几步（moves）。 */
export function fenOf(p) {
  if (p.fen) return p.fen;
  if (p.place) return place(p.place);
  if (p.moves) {
    const g = new Game();
    for (const t of p.moves) if (!g.play(mv(t))) throw new Error(`${p.id}：开局那几步走不了 ${t}`);
    return g.pos.fen();
  }
  return new Game().startFen;
}

/** 把轮到的一方换成 side（只练一方：每步从走完的局面重开，还是红走）。 */
const withSide = (fen, side) => fen.replace(/^(\S+)\s+[wb]/, `$1 ${side}`);

const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const sqs = (v) => list(v).map(sq);
const sameSet = (a, b) => a.length === b.length && new Set(a).size === new Set([...a, ...b]).size;

// ── 走子题的目标 ─────────────────────────────

/** 应将的三种：躲（动将）、垫（中间插一子）、吃（吃掉将军的子）。 */
export function answerType(pos, m) {
  const from = fromOf(m);
  const to = toOf(m);
  if (pos.roleAt(from) === KING) return "dodge";
  const side = pos.side;
  const checkers = capturesTo(pos, pos.kings[side], /** @type {import("./xiangqi-rules.js").Color} */ (side ^ 1)).map(fromOf);
  if (checkers.includes(to)) return "capture";
  return "block";
}
export const ANSWER_TEXT = { dodge: "躲（动帅）", block: "垫（中间插一个子）", capture: "吃（吃掉将军的子）" };

/** 黑方现在能走的（局面轮到红时换成黑看）。 */
function blackMoves(pos) {
  const p = pos.copy();
  p.side = BLACK;
  return p.legalMoves();
}

/** 红方 from 那个子能走到的（局面换成红走看）。 */
function redTargets(pos, from) {
  const p = pos.copy();
  p.side = RED;
  return p.legalMoves().filter((m) => fromOf(m) === from).map(toOf);
}

/**
 * 走了 m 以后 goal 做到了没有（一步的部分；mate ≥ 2 另算）。pos 是走之前的局面（轮到红），after 是走之后的。
 * 回 null 是做到了，否则回一句「为什么不对」。
 */
function goalMiss(goal, pos, m, after, p) {
  const to = toOf(m);
  const from = fromOf(m);
  const captured = pos.cells[to];
  if (goal.keep && from === sq(goal.keep)) return p.missKeep ?? "这题那个子不动，换一个子走。";
  if (goal.answer) {
    const t = answerType(pos, m);
    if (goal.answer !== "any" && t !== goal.answer) return `这样是${ANSWER_TEXT[t]}；这题要${ANSWER_TEXT[goal.answer]}。`;
  }
  if (goal.piece && pos.roleAt(from) !== LETTER[goal.piece]) return p.missPiece ?? `这题要走${nameOf(piece(RED, LETTER[goal.piece]))}。`;
  if (goal.capture) {
    const want = sqs(goal.capture);
    if (!want.includes(to)) return p.miss ?? (captured ? `吃的不是它。` : "这一步没吃到它。");
  }
  if (goal.minWorth && (!captured || worth(pos, to) < goal.minWorth)) return p.miss ?? "吃到的不够值。";
  if (goal.safe && captured && see(pos, m) < 0) return p.missSafe ?? `${nameOf(captured)}有人保护，吃了会被吃回去。`;
  if (goal.to && !sqs(goal.to).includes(to)) return p.miss ?? "还没走到圈着的那一点。";
  if (goal.check && !after.inCheck(BLACK)) return p.miss ?? "这一步没将到黑将。";
  if (goal.noLoss) {
    // 走完以后黑方吃得到便宜的子：丢子
    const p2 = after.copy();
    let lose = 0;
    for (const c of p2.legalMoves(true)) lose = Math.max(lose, see(p2, c));
    if (lose > 0) return p.missLoss ?? "这样应将会丢子。";
  }
  if (goal.notTarget) {
    const [f, t] = sqs(goal.notTarget);
    if (after.cells[f] && blackMoves(after).some((x) => fromOf(x) === f && toOf(x) === t)) return p.miss ?? "它还走得到那里。";
  }
  if (goal.canTake) {
    const [f, t] = sqs(goal.canTake);
    if (!after.cells[f] || !redTargets(after, f).includes(t)) return p.miss ?? "炮还打不到它。";
  }
  if (goal.emptyCannon && emptyCannon(after, RED) < 0) return p.miss ?? "炮和黑将中间还隔着子（或者没对着）。";
  if (goal.fewerKing) {
    const k = pos.kings[BLACK];
    const n = (q) => blackMoves(q).filter((x) => fromOf(x) === q.kings[BLACK]).length;
    if (!(n(after) < n(pos)) || after.kings[BLACK] !== k) return p.miss ?? "黑将能去的点没变少。";
  }
  if (goal.guarded && !guarded(after, sq(goal.guarded))) return p.miss ?? "那个子还是没人保护。";
  if (goal.mate === 1 || goal.shape || goal.stalemate) {
    const replies = after.legalMoves();
    const check = after.inCheck(BLACK);
    if (goal.stalemate) {
      if (check) return "这是将军；困毙是没将军、她却一步都走不了。";
      if (replies.length) return escapeText(after, replies);
    } else {
      if (!check) return "这一步没将军。";
      if (replies.length) return escapeText(after, replies);
      if (goal.shape && mateShape(after) !== goal.shape) return `将死了，不过不是${MATE_SHAPES_TEXT[goal.shape]}。`;
    }
  }
  if (goal.book && !goal.soft && !bookMoves(pos).some((b) => b.move === m)) return p.miss ?? "开局不这么走。";
  return null;
}

/** 将不死 / 困不住时，说她还能怎么走（挑一步最说明问题的）。 */
function escapeText(after, replies) {
  const k = after.kings[BLACK];
  const kingMove = replies.find((x) => fromOf(x) === k);
  if (kingMove) return `她的将还能走到${sqName(toOf(kingMove))}那一点。`;
  const cap = replies.find((x) => after.cells[toOf(x)]);
  if (cap) return `她能吃掉你的${nameOf(after.cells[toOf(cap)])}。`;
  return "她还有棋可走。";
}

// ── 两三步杀：她每步挑最顽强的应 ─────────────────────────────

/** 轮到红：n 步（红走 n 步）内能不能逼杀（黑怎么应都被将死）。 */
export function forcedMate(pos, n) {
  if (n <= 0) return false;
  for (const m of pos.legalMoves()) {
    pos.make(m);
    const ok = defended(pos, n);
    pos.unmake(m);
    if (ok) return true;
  }
  return false;
}

/** 轮到黑：怎么应都逃不出 n − 1 步内的杀。 */
function defended(pos, n) {
  const replies = pos.legalMoves();
  if (!replies.length) return pos.inCheck(pos.side); // 将死算；困毙也算赢，但「杀」的题只认将死
  if (n <= 1) return false;
  for (const r of replies) {
    pos.make(r);
    const ok = forcedMate(pos, n - 1);
    pos.unmake(r);
    if (!ok) return false;
  }
  return true;
}

/** 红能一步将死的着法（全部）。 */
export function matesInOne(pos) {
  const out = [];
  for (const m of pos.legalMoves()) {
    pos.make(m);
    if (!pos.legalMoves().length && pos.inCheck(pos.side)) out.push(m);
    pos.unmake(m);
  }
  return out;
}

/**
 * 她（黑）应哪一步：先挑让红「left 步内杀不了」的（你那一步不对，她就躲得开）；都躲不开就挑让红能杀的走法最少的；
 * 再一样就挑着法号最小的（页面、插件同一步）。
 */
export function stubbornReply(pos, left) {
  const replies = pos.legalMoves().sort((a, b) => a - b);
  let best = -1;
  let bestKey = Infinity;
  for (const r of replies) {
    pos.make(r);
    const mated = left > 0 && forcedMate(pos, left);
    const key = mated ? 1000 + matesInOne(pos).length : 0;
    pos.unmake(r);
    if (key < bestKey) {
      bestKey = key;
      best = r;
    }
  }
  return best;
}

// ── 一道题的过程 ─────────────────────────────

/**
 * 一道题做的过程（页面一道题一个；插件核对时照你做的那几下重放一遍）。
 * 记下你每一下（trace），插件用 replay(p, trace) 再判一次。
 */
/** @typedef {import("./primer-xq.js").Puzzle} PZ */
export class Puzzle {
  constructor(p) {
    this.p = p;
    this.start = fenOf(p);
    /** @type {PZ["game"]} */ this.game;
    /** @type {PZ["played"]} */ this.played;
    /** @type {number[]} */ this.picked;
    this.reset();
  }

  reset() {
    this.game = new Game({ fen: this.start });
    this.played = [];
    this.picked = [];
    this.done = false;
  }

  get pos() {
    return this.game.pos;
  }

  get cells() {
    return this.game.pos.cells;
  }

  /** 这道题要几步（红走几步）。 */
  get steps() {
    const g = this.p.goal ?? {};
    return g.mate >= 2 ? g.mate : (this.p.steps ?? 1);
  }

  /** 走子题：你走 from → to。回 { ok: false, why, key?, illegal? } 或 { ok: true, done, reply? }。 */
  /** @returns {import("./primer-xq.js").MoveResult} */
  move(from, to) {
    const p = this.p;
    if (p.kind !== "move" || this.done) return { ok: false, why: "这题不用走子。" };
    const why = this.game.whyNot(from, to);
    if (why) return { ok: false, why: why.text, key: why.key, illegal: true };
    const m = moveOf(from, to);
    const goal = p.goal ?? {};
    const before = this.pos.copy();
    // 一步一步的题：每一步都查不该走的（这一步动的不是该动的）
    if (goal.develop) {
      const role = before.roleAt(from);
      const want = goal.develop.map((c) => LETTER[c]);
      const done = this.played.map((x) => x.role);
      if (!want.includes(role) || done.includes(role)) return { ok: false, why: p.miss ?? "这一步动的不是还没出的车、马、炮。" };
    }
    this.game.play(m);
    const after = this.pos.copy();
    this.played.push({ move: m, role: before.roleAt(from) });
    const left = this.steps - this.yourMoves();
    if (goal.mate >= 2) {
      // 你最后一步：要将死；不是最后一步：将完她应，你还得能在剩下的步数里杀
      if (!after.legalMoves().length && after.inCheck(BLACK)) return this.finish();
      if (left <= 0 || !after.legalMoves().length) return this.fail(after.legalMoves().length ? escapeText(after, after.legalMoves()) : "这是困毙，不是将死。");
      const reply = stubbornReply(after.copy(), left);
      this.game.play(reply);
      if (!forcedMate(this.pos.copy(), left)) return this.fail(`她这样应，你${left === 1 ? "一步" : `${left} 步`}杀不了了。`, reply);
      return { ok: true, done: false, reply };
    }
    if (goal.develop) {
      if (left > 0) return this.next();
      return this.finish();
    }
    if (left > 0) {
      // 只练一方：中间这几步不判，最后一步判（要做到的可能中间就做到了：做到了就算对）
      if (!goalMiss(goal, before, m, after, p)) return this.finish();
      return this.next();
    }
    const miss = goalMiss(goal, before, m, after, p);
    if (miss) return this.fail(miss);
    return this.finish();
  }

  yourMoves() {
    return this.played.length;
  }

  /** 只练一方：这一步走完，还是红走（她不动）。 */
  next() {
    this.game = new Game({ fen: withSide(this.pos.fen(), "w") });
    return { ok: true, done: false };
  }

  fail(why, reply) {
    return { ok: false, why, ...(reply !== undefined ? { reply } : {}) };
  }

  finish() {
    this.done = true;
    const p = this.p;
    const out = { ok: true, done: true };
    if (p.goal?.book) {
      const m = this.played[0]?.move;
      const pos = new Game({ fen: this.start }).pos;
      const inBook = bookMoves(pos).some((b) => b.move === m);
      out.note = inBook ? `这一步开局里常见：${openingName([m]) ?? "开局库里有"}。` : (p.offBook ?? "也行。不过开局一般先出车、马、炮。");
    }
    return out;
  }

  /** 点格子（square、targets 的 all 一个个点；why 的 blocker 点一下就判）。回 { ok, why, done } 或 { toggled }。 */
  pick(s) {
    const p = this.p;
    if (this.done) return { ok: false, why: "" };
    if (p.kind === "square" && !p.all) return this.judgeSet([s]);
    if (p.kind === "why" && p.pick === "blocker") return this.judgeSet([s]);
    if (p.kind === "square" || p.kind === "targets") {
      const k = this.picked.indexOf(s);
      if (k >= 0) this.picked.splice(k, 1);
      else this.picked.push(s);
      return { toggled: true };
    }
    return { ok: false, why: "这题不用点格子。" };
  }

  /** 多选的「好了」。 */
  submit() {
    return this.judgeSet([...this.picked]);
  }

  /** 选择题、为什么（理由）：选第 i 个。 */
  choose(i) {
    const p = this.p;
    if (this.done) return { ok: false, why: "" };
    const opts = options(p);
    if (!(i >= 0 && i < opts.length)) return { ok: false, why: "" };
    const right = answerOf(p);
    if (i === right) {
      this.done = true;
      return { ok: true, done: true };
    }
    return { ok: false, why: opts[i].wrong ?? p.miss ?? "不是这个。" };
  }

  judgeSet(chosen) {
    const p = this.p;
    const want = answerOf(p);
    if (p.kind === "why" || (p.kind === "square" && !p.all)) {
      const s = chosen[0];
      if (want.includes(s)) {
        this.done = true;
        return { ok: true, done: true };
      }
      return { ok: false, why: (p.wrongAt && p.wrongAt[sqName(s)]) ?? p.miss ?? (p.kind === "why" ? "挡着的不是它。" : "不是这一点。"), at: s };
    }
    if (sameSet(chosen, want)) {
      this.done = true;
      return { ok: true, done: true };
    }
    const extra = chosen.filter((s) => !want.includes(s));
    const lack = want.filter((s) => !chosen.includes(s));
    const why = extra.length
      ? p.kind === "targets"
        ? `有 ${extra.length} 个点它去不了。`
        : `有 ${extra.length} 个点不对。`
      : `还少 ${lack.length} 个点。`;
    return { ok: false, why, extra, lack };
  }
}

/** 选择题、理由题的选项（{ text, wrong? }）。 */
export function options(p) {
  if (p.kind === "why" && p.pick === "reason") return p.reasons.map((k) => ({ text: whyText(p, k), key: k }));
  if (p.kind === "choice" && p.rule === "badOpening")
    return p.options.map((t) => ({ text: t.text, move: mv(t.move) }));
  return p.options ?? [];
}

/** 理由的字（照 WHY；黑方的子换成将士象卒）。 */
function whyText(p, k) {
  return WHY[k];
}

/**
 * 正确答案（规则算的，不写死）：square → 格子集合；targets → Game.targets；why blocker → 挡着的那一格；
 * why reason → whyNot 的 key 在选项里的位置；choice → rule 算的那一项。
 */
export function answerOf(p) {
  const fen = fenOf(p);
  if (p.kind === "square") return sqs(p.squares);
  if (p.kind === "targets") {
    const g = new Game({ fen: withSide(fen, colorOf(new Position(fen).cells[sq(p.from)]) === RED ? "w" : "b") });
    const all = g.targets(sq(p.from));
    return p.quiet ? all.filter((s) => !g.pos.cells[s]) : p.capturesOnly ? all.filter((s) => g.pos.cells[s]) : all;
  }
  if (p.kind === "why") {
    const g = new Game({ fen });
    const [from, to] = sqs([p.from, p.to]);
    const why = g.whyNot(from, to);
    if (!why) throw new Error(`${p.id}：这一步其实能走`);
    if (p.pick === "reason") return p.reasons.indexOf(why.key);
    return blockers(g.pos, from, to, why.key);
  }
  if (p.kind === "choice") {
    const opts = options(p);
    if (p.rule === "first") return new Position(fen).side === RED ? opts.findIndex((o) => o.red) : opts.findIndex((o) => !o.red);
    if (p.rule === "badOpening") {
      const pos = new Position(fen);
      const bad = opts.map((o, k) => ({ k, role: pos.roleAt(fromOf(o.move)) })).filter((x) => x.role === KING || x.role === ADVISOR);
      return bad.length === 1 ? bad[0].k : -1;
    }
    throw new Error(`${p.id}：不认得的 rule ${p.rule}`);
  }
  return null;
}

/** 走不了的那一步，挡着的子在哪（马腿、象眼、车 / 炮中间的子）。 */
export function blockers(pos, from, to, key) {
  const df = fileOf(to) - fileOf(from);
  const dr = rankOf(to) - rankOf(from);
  if (key === "knightLeg") return [Math.abs(dr) === 2 ? from + 9 * Math.sign(dr) : from + Math.sign(df)];
  if (key === "bishopEye") return [(from + to) / 2];
  if (key === "rookBlocked" || key === "cannonBlocked") {
    const step = df ? Math.sign(df) : 9 * Math.sign(dr);
    const out = [];
    for (let s = from + step; s !== to; s += step) if (pos.cells[s]) out.push(s);
    return out;
  }
  return [];
}

// ── 提示 ─────────────────────────────

/** 第 level 级提示（1 说方向、2 标点、3 演示）。回 { text } / { mark: 格子[] } / { demo: 着法[] }。 */
export function hintOf(p, level) {
  const h = p.hints ?? [];
  if (level <= 1) return { text: h[0] ?? "再想想。" };
  if (level === 2) return { mark: sqs(h[1]?.mark ?? []) };
  return demoOf(p);
}

/** 演示：走子题是一串着法（两步杀里她的应也在里面）；点格子的题是要点的那几点（一个个摆）。 */
export function demoOf(p) {
  const h = p.hints ?? [];
  const d = h[2]?.demo;
  if (d) return { demo: d.map(mv) };
  if (p.kind === "choice" || (p.kind === "why" && p.pick === "reason")) return { choose: answerOf(p) };
  // 点出能走的点：带上起点，演示时画出从这颗子走过去的路
  return p.kind === "targets" && p.from ? { points: answerOf(p), from: sq(p.from) } : { points: answerOf(p) };
}

/** 做过的那几下（插件核对用）：{ moves } / { picks } / { choose }。 */
export function replay(p, trace) {
  const z = new Puzzle(p);
  if (p.kind === "move") {
    for (const m of trace.moves ?? []) {
      if (typeof m !== "number") return false;
      const r = z.move(fromOf(m), toOf(m));
      if (!r.ok) return false;
      if (r.done) return true;
    }
    return false;
  }
  if (p.kind === "choice" || (p.kind === "why" && p.pick === "reason")) return !!z.choose(trace.choose).ok;
  if (p.kind === "square" && !p.all) return !!z.pick(trace.picks?.[0]).ok;
  if (p.kind === "why") return !!z.pick(trace.picks?.[0]).ok;
  if (p.kind === "square" || p.kind === "targets") {
    for (const s of trace.picks ?? []) z.pick(s);
    return !!z.submit().ok;
  }
  return p.kind === "game";
}

// ── 构建时的检查（docs/primer.md §2.2）─────────────────────────────

/**
 * 查一道题：摆得出来、两个将都在、不照面、开局不判和（相士那课留一个对方的卒）；目标做得到；
 * 演示的着法真能做到、标的点在答案或演示里；「一步」的题能做到的走法不多于 max。回问题的列表（空的是好的）。
 */
export function checkPuzzle(p) {
  const bad = [];
  const say = (t) => bad.push(`${p.id}：${t}`);
  let fen;
  try {
    fen = fenOf(p);
  } catch (e) {
    return [`${p.id}：${/** @type {Error} */ (e).message}`];
  }
  if (p.kind === "game") return bad;
  let pos;
  try {
    pos = new Position(fen);
  } catch (e) {
    return [`${p.id}：${/** @type {Error} */ (e).message}`];
  }
  if (pos.kingsFacing()) say("开局两个将照面");
  if (pos.inCheck(BLACK)) say("开局黑将被将军");
  if (pos.inCheck(RED) && p.goal?.answer === undefined) say("开局红帅被将军（只有应将的题可以）");
  if (!p.ask) say("没有题面");
  if (!Array.isArray(p.hints) || p.hints.length < 3 || typeof p.hints[0] !== "string") say("提示要三级（字、标点、演示）");
  const g = new Game({ fen });
  if (g.over && p.kind !== "square" && p.kind !== "choice") say(`开局就完了（${/** @type {NonNullable<typeof g.result>} 完了就有结果 */ (g.result).reason}）`);
  const want = (() => {
    try {
      return answerOf(p);
    } catch (e) {
      say(/** @type {Error} */ (e).message);
      return null;
    }
  })();
  if (p.kind === "square" || p.kind === "targets" || (p.kind === "why" && p.pick === "blocker")) {
    if (!want?.length) say("答案是空的");
    if (p.expect !== undefined && want && want.length !== p.expect) say(`答案 ${want.length} 个点，题里写的 ${p.expect} 个`);
  }
  if (p.kind === "why" && p.pick === "reason" && (want === null || want < 0)) say("理由里没有规则算出的那一个");
  if (p.kind === "choice" && (want === null || want < 0)) say("规则算不出唯一的答案");
  // 标的点：在答案里、或者是演示那几步的起点落点、或者题里写的 show
  const marks = sqs(p.hints?.[1]?.mark ?? []);
  if (!marks.length && p.kind !== "choice" && !(p.kind === "why" && p.pick === "reason")) say("第二级提示没标点");
  const demo = (p.hints?.[2]?.demo ?? []).map(mv);
  const near = new Set([...(Array.isArray(want) ? want : []), ...demo.flatMap((m) => [fromOf(m), toOf(m)]), ...sqs(p.show ?? []), ...sqs(p.from ?? []), ...sqs(p.to ?? [])]);
  // 演示那一步直线上中间的子（炮架、挡着的子）也算
  for (const m of demo) {
    const [a, b] = [fromOf(m), toOf(m)];
    const df = fileOf(b) - fileOf(a);
    const dr = rankOf(b) - rankOf(a);
    if (df && dr) continue;
    const step = df ? Math.sign(df) : 9 * Math.sign(dr);
    for (let s = a + step; s !== b; s += step) near.add(s);
  }
  for (const s of marks) if (!near.has(s)) say(`标的点 ${sqName(s)} 不在答案、演示里`);
  if (p.kind === "move") {
    if (!demo.length) say("走子题要演示的着法");
    // 演示真能做到
    const z = new Puzzle(p);
    let ok = false;
    for (let k = 0; k < demo.length; k++) {
      const m = demo[k];
      if (k > 0 && p.goal?.mate >= 2 && k % 2 === 1) {
        // 她的应：页面挑的那一步要和演示一样
        continue;
      }
      const r = z.move(fromOf(m), toOf(m));
      if (!r.ok) {
        say(`演示第 ${k + 1} 步不对：${r.why}`);
        break;
      }
      if (r.reply !== undefined && demo[k + 1] !== undefined && r.reply !== demo[k + 1]) say(`演示里她应 ${mvName(demo[k + 1])}，她实际挑 ${mvName(r.reply)}`);
      if (r.done) {
        ok = true;
        if (k !== demo.length - 1) say("演示比要的步数长");
        break;
      }
    }
    if (!ok && demo.length) say("演示走完了还没做到");
    // 一步的题：做得到的走法有几种
    if (z.steps === 1 && !p.goal?.develop) {
      const sols = solutions(p);
      if (!sols.length) say("没有一步做得到");
      if (p.max !== undefined && sols.length > p.max) say(`做得到的走法有 ${sols.length} 种（${sols.map(mvName).join(" ")}），题里说最多 ${p.max} 种`);
    }
    const goal = p.goal ?? {};
    if (goal.mate >= 2) {
      const q = new Position(fen);
      if (!forcedMate(q, goal.mate)) say(`不是 ${goal.mate} 步杀`);
      if (matesInOne(q).length) say("一步就能杀（题说两步）");
    }
    if (goal.answer && !pos.inCheck(RED)) say("应将的题开局要被将军");
  }
  return bad;
}

/** 一步的走子题：所有做得到的着法。 */
export function solutions(p) {
  const g = new Game({ fen: fenOf(p) });
  const out = [];
  for (const m of g.legalMoves()) {
    const z = new Puzzle(p);
    const r = z.move(fromOf(m), toOf(m));
    if (r.ok && r.done) out.push(m);
  }
  return out;
}

export { BLACK, RED };

/** 整个题库查一遍：每道题 checkPuzzle，加上课和题对得上、id 不重复、结业题都在。 */
export function checkBank() {
  const problems = [];
  const ids = new Set();
  for (const p of PUZZLES) {
    if (ids.has(p.id)) problems.push(`${p.id}：id 重复`);
    ids.add(p.id);
    if (!LESSONS.some((l) => l.id === p.lesson)) problems.push(`${p.id}：没有这一课 ${p.lesson}`);
    problems.push(...checkPuzzle(p));
  }
  for (const l of LESSONS) {
    const ps = PUZZLES.filter((p) => p.lesson === l.id && p.role !== "exam");
    if (ps[0]?.role !== "try") problems.push(`${l.id}：第一道不是试试看`);
    if (ps.at(-1)?.role !== "final") problems.push(`${l.id}：最后一道不是收题`);
    if (!PUZZLES.some((p) => p.lesson === l.id && p.role === "exam")) problems.push(`${l.id}：没有考一道`);
  }
  for (const id of FINAL_EXAM) if (!ids.has(id)) problems.push(`结业题 ${id} 不在题库里`);
  return { problems, count: PUZZLES.length };
}
