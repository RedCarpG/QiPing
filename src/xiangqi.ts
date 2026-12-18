// 象棋在插件这一半（docs/xiangqi.md，X1、X2）：照页面报的着法自己摆一份局面（web/xiangqi-rules.js，页面和插件共用），
// 不合法的不收；中文记谱也在这里按 ICCS 重算（不信页面给的字）。台词：开局、将军（隔几回合一次）、长将长捉第二次重复时提醒、
// 走不了的那几种（蹩马腿、塞象眼、照面……一局每种一次）、求和、终局。
// X2：页面报每个局面引擎算出来的数（raw），这里查一遍范围、按自己的局面重拼一步的分析（web/xiangqi-analysis.js 的 buildPly：
// 标签、威胁都按插件的局面重算），关键时刻在 xiangqi-moments.ts、给模型的文字在 xiangqi-talk-text.ts。纯函数和一个小状态，测试直接跑。

import { buildPly, type Raw, type XqPly } from "../web/xiangqi-analysis.js";
import { bookMoves } from "../web/xiangqi-book.js";
import { MATE } from "../web/xiangqi-engine.js";
import { toChinese } from "../web/xiangqi-notation.js";
import { jieqiText, jieqiXr, type JieqiRules } from "../web/jieqi.js";
import { BLACK, Game, HANDICAPS, HANDICAP_NAMES, Position, RED, START_FEN, handicapFen, type Color, type Handicap, type Reason } from "../web/xiangqi-rules.js";
import { worth } from "../web/xiangqi-tactics.js";
import { freshXqMoments, type XqMomentState } from "./xiangqi-moments.js";
import type { YourMove } from "./level.js";
import type { TalkMark } from "./talk-pace.js";

export { HANDICAPS, HANDICAP_NAMES, type Handicap, type Reason };
export const XQ_MAX_TURNS = 600;
export const XQ_REASONS: Reason[] = ["mate", "stalemate", "resign", "rule60", "repetition", "agreed", "material"];

export const XQ_THRESHOLDS = {
  /** 她将军时说「将！」：两次之间至少隔几回合。 */
  checkGap: 4,
};

/** 走不了的原因 → 台词（一局每种说一次；别的原因只在小窗里写一行，不说话）。 */
export const ILLEGAL_LINES: Record<string, string> = {
  knightLeg: "xq-knight-leg",
  bishopEye: "xq-bishop-eye",
  cannonScreen: "xq-cannon-screen",
  pawnRiver: "xq-pawn-river",
  facing: "xq-facing",
  check: "xq-self-check",
  inCheck: "xq-in-check",
  perpetualCheck: "xq-banned",
  perpetualChase: "xq-banned",
};

export interface XqLive {
  game: Game;
  /** 揭棋（R5）：这一局的规则；开局 FEN（带真身份）是 game.startFen。不是揭棋没有。 */
  jieqi?: { free: boolean; dark: boolean; legless: boolean; pawn: boolean };
  herColor: Color;
  mode: "play" | "guide";
  level: "easy" | "normal" | "hard";
  /** 「跟着你」（docs/adaptive-level.md §4；level 是 normal）：她用过的几段、试探局的检查点（index.ts 管）。 */
  adapt?: XqAdapt;
  /** 「最强」（X4）：她每步用本机的 Pikafish 下（level 是 hard）；不进梯子、不算水平分。 */
  strong?: boolean;
  /** 第几步的分析是 Pikafish 的尺子：水平分、突变、关键一手只用自带引擎算的步。 */
  pf?: Set<number>;
  handicap: Handicap;
  giver: "her" | "you";
  /** 每一步的中文记谱（插件算的）。 */
  texts: string[];
  /** 终局以后的局面（src/talk-pace.ts）。 */
  ended?: import("./talk-pace.js").EndedCtx;
  over: boolean;
  undoSaid: boolean;
  /** 她上一次说「将！」是第几回合。 */
  checkAt: number;
  /** 她上一次被你将、说了一句是第几回合。 */
  checkedAt: number;
  /** 说过的走不了的台词。 */
  illegalSaid: Set<string>;
  perpetualSaid: boolean;
  /** 第 k 步的分析在 plies[k - 1]（插件重拼的）。 */
  plies: (XqPly | undefined)[];
  /** 第 k 步吃了什么、值多少、谁吃的；这一步是不是开局库里的。 */
  caps: { role: number; worth: number; by: "you" | "her" }[];
  book: boolean[];
  moments: XqMomentState;
  blunders: number;
  goods: number;
  /** 你大错的是哪一类（棋风笔记「常犯的错」）。 */
  slips: string[];
  intercepts: number;
  /** 指导里拦住的那一步（「为什么？」讲它）。 */
  hypo: XqPly | null;
  /** 指导：第 k 步走之前你用了哪些帮助（页面报的，HELP_KINDS 里的）：help[k - 1]。 */
  help: string[][];
  /** 指导：被拦以后收回、改走的那一步没问题的次数；照提示走出了杀；自己（没用帮助）下出了好棋。 */
  fixed: number;
  hintMate: boolean;
  ownGood: boolean;
  /** 还没出字的那一句（你又走了一步就撤掉）。 */
  /** 最新的那一句，可能还没冒出来（src/talk-pace.ts）。 */
  pending: TalkMark | null;
  /** 你最近几步的时间（判下得快）。 */
  yours?: number[];
  /** 走完马上说过台词（将军、被将）的那一步：这一步的关键时刻不再说（src/talk-pace.ts）。 */
  lineAt?: number;
  /** 启蒙第十课那一盘（docs/primer.md §4.1）：下完就算这一课学过。 */
  primer?: boolean;
  /** 复盘里「从这里接着下」的那一盘（X3）：指点，不算成绩、不进记录、不交代给她。 */
  branch?: boolean;
  /** 争一手「亲手下」的那一盘（branch 的一种）：她一路不说话。 */
  hand?: boolean;
}

export interface XqAdapt {
  probe: boolean;
  segments: { rung: string; from: number }[];
  done: number[];
  switches: number;
  pending: { rung: string; up: boolean; at: number } | null;
  raised: boolean;
}

/**
 * 这一局你走的每一步（按先后）给水平分（docs/adaptive-level.md §3.2）：走之前的局势分（你那边看）、损失、只有一步能走、开局库里的；
 * 指点局里用了帮助的步（aided）损失记成 null（不算）。没算完的步停在那儿。
 */
export function xqYourMoves(x: XqLive): YourMove[] {
  const out: YourMove[] = [];
  const you: Color = x.herColor === RED ? BLACK : RED;
  const pos = new Position(x.game.startFen);
  for (let k = 0; k < x.game.moves.length; k++) {
    const mine = pos.side === you;
    if (mine) {
      const p = x.plies[k];
      if (!p) break;
      const used = x.mode === "guide" && aided(x.help[k]);
      // Pikafish 算的步：损失不算进水平分（尺子不一样，PIKA_CP 还没校准）
      const pf = !!x.pf?.has(k + 1);
      out.push({ before: p.before, diff: used || pf ? null : p.loss, ...(pos.legalMoves().length === 1 ? { only: true } : {}), ...(x.book[k] ? { book: true } : {}) });
    }
    pos.make(x.game.moves[k]);
  }
  return out;
}

/**
 * 局后点评挑关键一手用的步：同一局里尺子要一致。整局都是 Pikafish 算的就用 Pikafish 的（更准），整局都是自带的用自带的；
 * 两种混了的那一局只留多的那一种（一样多留自带的）。水平分、突变不看这个（Pikafish 的步一律不算，xqYourMoves）。
 */
export function xqRulerPlies(x: XqLive): (XqPly | undefined)[] {
  const done = x.plies.filter((p): p is XqPly => !!p);
  const pf = done.filter((p) => x.pf?.has(p.turn)).length;
  const own = done.length - pf;
  if (!pf || !own) return x.plies;
  const keepPf = pf > own;
  return x.plies.map((p) => (p && !!x.pf?.has(p.turn) !== keepPf ? undefined : p));
}

/** 和 xqYourMoves 一一对应：你走的每一步是这一局的第几步（从 1 起；局后深算用）。 */
export function xqYourTurns(x: XqLive): number[] {
  const out: number[] = [];
  const you: Color = x.herColor === RED ? BLACK : RED;
  const pos = new Position(x.game.startFen);
  for (let k = 0; k < x.game.moves.length; k++) {
    if (pos.side === you) {
      if (!x.plies[k]) break;
      out.push(k + 1);
    }
    pos.make(x.game.moves[k]);
  }
  return out;
}

/** 对局记录里的一局象棋按规则摆一遍：每一步是不是开局库里的、是不是只有一步能走（补算水平分用）。 */
export function xqMoveFlags(fen: string | undefined, moves: number[]): { book: boolean; only: boolean }[] {
  const start = fen ?? START_FEN;
  const pos = new Position(start);
  const out: { book: boolean; only: boolean }[] = [];
  for (const m of moves) {
    const legal = pos.legalMoves();
    if (!legal.includes(m)) break;
    out.push({ book: start === START_FEN && bookMoves(pos).some((e) => e.move === m), only: legal.length === 1 });
    pos.make(m);
  }
  return out;
}

/** 开一局：让子局从拿掉子的局面开始（giver 是谁让）。 */
export function startXq(o: { herColor: "red" | "black"; level: XqLive["level"]; handicap: Handicap; giver: "her" | "you"; mode?: "play" | "guide"; jieqi?: { fen: string; free: boolean; dark: boolean; legless?: boolean; pawn?: boolean } }): XqLive {
  const her: Color = o.herColor === "red" ? RED : BLACK;
  const giverColor: Color = o.giver === "her" ? her : her === RED ? BLACK : RED;
  const fen = o.jieqi ? o.jieqi.fen : o.handicap === "none" ? START_FEN : handicapFen(o.handicap, giverColor);
  const jq = o.jieqi ? { free: o.jieqi.free, dark: o.jieqi.dark, legless: !!o.jieqi.legless, pawn: !!o.jieqi.pawn } : undefined;
  return {
    ...(jq ? { jieqi: jq } : {}),
    game: new Game({ fen, xr: jq ? jieqiXr(jq as JieqiRules) : null }),
    herColor: her,
    mode: o.mode ?? "play",
    level: o.level,
    handicap: o.handicap,
    giver: o.giver,
    texts: [],
    over: false,
    undoSaid: false,
    checkAt: -99,
    checkedAt: -99,
    illegalSaid: new Set(),
    perpetualSaid: false,
    plies: [],
    caps: [],
    book: [],
    moments: freshXqMoments(),
    blunders: 0,
    goods: 0,
    slips: [],
    intercepts: 0,
    hypo: null,
    help: [],
    fixed: 0,
    hintMate: false,
    ownGood: false,
    pending: null,
  };
}

export interface XqMoveResult {
  text: string;
  check: boolean;
  capture: number;
  /** 这一步以后该说的台词（没有是 null）。 */
  line: { id: string; values: Record<string, string | number> } | null;
}

/** 页面报的一步：照规则走；走不了（悔过棋、过时的、不合法的）回 null。 */
export function xqMove(x: XqLive, turn: number, move: number, by: "you" | "her", help: string[] = []): XqMoveResult | null {
  const g = x.game;
  if (x.over || turn !== g.moves.length + 1) return null;
  const mover = g.turn;
  const you: Color = x.herColor === RED ? BLACK : RED;
  if ((by === "you") !== (mover === you)) return null;
  // 揭棋：「暗马二进三（车）」——括号里是走完翻出来的（这时双方都看见了）
  const text = x.jieqi ? jieqiText(g.pos.cells, move) : toChinese(g.pos.cells, move);
  const capture = g.pos.cells[move >> 7] ?? 0;
  const cap = capture ? { role: g.pos.roleAt(move >> 7), worth: worth(g.pos, move >> 7), by } : { role: 0, worth: 0, by };
  const book = g.startFen === START_FEN && bookMoves(g.pos).some((e) => e.move === move);
  if (!g.play(move)) return null;
  x.texts.push(text);
  x.caps.push(cap);
  x.book.push(book);
  x.help.push(by === "you" && x.mode === "guide" ? help : []);
  // 指导：照提示走出了杀
  if (by === "you" && g.result?.reason === "mate" && aided(help)) x.hintMate = true;
  const check = g.checks[g.checks.length - 1];
  let line: XqMoveResult["line"] = null;
  // 你长将、长捉到第二次重复：提醒一句（再来一次就不许走了）
  if (by === "you" && !x.perpetualSaid && repeatsBy(g, you) === 2) {
    x.perpetualSaid = true;
    line = { id: "xq-perpetual", values: {} };
  } else if (by === "her" && check && g.round - x.checkAt >= XQ_THRESHOLDS.checkGap && !g.over) {
    x.checkAt = g.round;
    line = { id: "xq-check", values: {} };  } else if (by === "you" && check && g.round - x.checkedAt >= XQ_THRESHOLDS.checkGap && !g.over) {
    // 你将她：她也说一句；将死那一步不说（终局那句接着说）
    x.checkedAt = g.round;
    line = { id: "xq-checked", values: {} };
  }
  return { text, check, capture, line };
}

/**
 * 刚走完的这个局面第几次出现、而且从第一次到现在 color 一方步步在将（或者步步在捉同一个子、对方步步是闲）：
 * 是的话回出现的次数，不是回 0。
 */
export function repeatsBy(g: Game, color: Color): number {
  const key = g.keys[g.keys.length - 1];
  const seen: number[] = [];
  for (let k = g.keys.length - 1; k >= 0; k--) {
    if (g.keys[k] === key) seen.push(k);
    if (k > 0 && g.captures[k - 1]) break;
  }
  if (seen.length < 2) return 0;
  const first = seen[seen.length - 1];
  const n = g.moves.length;
  const mine: number[] = [];
  const theirs: number[] = [];
  // 第 k 步（从 0 数）是谁下的：最后一步（n − 1）是 color
  for (let k = first; k < n; k++) ((n - 1 - k) % 2 === 0 ? mine : theirs).push(k);
  const allCheck = mine.length > 0 && mine.every((k) => g.checks[k]);
  let chase = mine.length > 0 && mine.every((k) => !g.checks[k]);
  if (chase) {
    let common = new Set(g.chases[mine[0]]);
    for (const k of mine.slice(1)) common = new Set(g.chases[k].filter((id) => common.has(id)));
    chase = common.size > 0 && theirs.every((k) => !g.checks[k] && !g.chases[k].length);
  }
  return allCheck || chase ? seen.length : 0;
}

export function xqUndo(x: XqLive, turn: number) {
  const g = x.game;
  if (turn < g.moves.length) g.undo(g.moves.length - turn);
  const n = g.moves.length;
  x.texts.length = n;
  x.caps.length = Math.min(x.caps.length, n);
  x.book.length = Math.min(x.book.length, n);
  x.plies.length = Math.min(x.plies.length, n);
  x.help.length = Math.min(x.help.length, n);
  if (x.pf) for (const t of [...x.pf]) if (t > n) x.pf.delete(t);
  x.hypo = null;
}

/** 指导里你能用的帮助（页面报的）。confirm 只是被拦过（照样走了），不算用了提示。 */
export const HELP_KINDS = ["hint", "why", "threats", "confirm", "retracted", "followed"] as const;
export const aided = (help: readonly string[] | undefined) => !!help?.some((h) => h !== "confirm");

const int = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : null;

/** 页面报的一个局面的 raw：查范围，候选着法要是这个局面里能走的；不对回 null。 */
export function parseRaw(v: unknown, pos: Position): Raw | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const score = int(r.score, -MATE, MATE);
  const mate = int(r.mate, -60, 60);
  const depth = int(r.depth, 0, 64);
  if (score === null || mate === null || depth === null || !Array.isArray(r.best)) return null;
  const legal = new Set(pos.legalMoves());
  const best: Raw["best"] = [];
  for (const e of r.best.slice(0, 5)) {
    const m = (e as { move?: unknown })?.move;
    const sc = int((e as { score?: unknown })?.score, -MATE, MATE);
    if (typeof m === "number" && legal.has(m) && sc !== null && !best.some((b) => b.move === m)) best.push({ move: m, score: sc });
  }
  // 主变：逐步照规则走得通的那一段（第一步要是 best[0]）
  const pv: number[] = [];
  if (Array.isArray(r.pv) && best.length && r.pv[0] === best[0].move) {
    const p = pos.copy();
    for (const m of r.pv.slice(0, 8)) {
      if (typeof m !== "number" || !p.legalMoves().includes(m)) break;
      pv.push(m);
      p.make(m);
    }
  }
  return { score, mate, depth, best, ...(pv.length ? { pv } : {}) };
}

/** 第 k 步以前的局面（插件自己的）。 */
export function xqPositionAt(x: XqLive, k: number): Position {
  const pos = new Position(x.game.startFen);
  for (const m of x.game.moves.slice(0, k)) pos.make(m);
  return pos;
}

/**
 * 页面报的第 turn 步的 raw（走之前、走了以后）：按插件自己的局面重拼一步的分析，存进 plies。悔过棋、过时的回 null。
 * 也用来拼指导里还没落的那一步（hypo：move 是那一步，不存）。
 */
export function xqPly(x: XqLive, m: { turn: number; before: unknown; after: unknown; move?: number }): XqPly | null {
  const g = x.game;
  const hypo = m.move !== undefined;
  if (hypo ? m.turn !== g.moves.length + 1 : m.turn < 1 || m.turn > g.moves.length) return null;
  const pos = xqPositionAt(x, m.turn - 1);
  const move = hypo ? m.move! : g.moves[m.turn - 1];
  if (!pos.legalMoves().includes(move)) return null;
  const before = parseRaw(m.before, pos);
  const next = pos.copy();
  next.make(move);
  const after = m.after === null ? null : parseRaw(m.after, next);
  if (!before) return null;
  const you: Color = x.herColor === RED ? BLACK : RED;
  const by = pos.side === you ? "you" : "her";
  const ply = buildPly({ pos, move, by, turn: m.turn, before, after, you });
  if (!hypo) x.plies[m.turn - 1] = ply;
  return ply;
}

/** 结果的说法（小结、台词用）：「将死」「她认输」。 */
export function xqResultText(o: { result: "you" | "her" | "draw"; reason: Reason; resigned: boolean; herResigned: boolean }): string {
  if (o.resigned) return "主人认输，她赢了";
  if (o.herResigned) return "她认输，主人赢了";
  const why = { mate: "将死", stalemate: "困毙", rule60: "60 回合没吃子", repetition: "三次重复", agreed: "双方同意", material: "双方都没有进攻的子", resign: "认输" }[o.reason];
  if (o.result === "draw") return `和棋（${why}）`;
  return `${o.result === "her" ? "她" : "主人"}赢了（${why}）`;
}

/** 让子的说法：「她让主人单马」。 */
export function handicapText(handicap: Handicap, giver: "her" | "you"): string {
  if (handicap === "none") return "";
  return `${giver === "her" ? "她让主人" : "主人让她"}${HANDICAP_NAMES[handicap].slice(1)}`;
}

// ── 让子她提议（docs/xiangqi.md §1.4、§9；X3）─────────────────────────────

/** 让子一档一档（她让你的方向）：不让 → 单马 → 双马 → 单车 → 车马。「让先」不在这一串里，不提议。 */
export const HC_LADDER: Handicap[] = ["none", "knight", "knights", "rook", "rookKnight"];
/** 连着几局同一个结果她提议。 */
export const HC_RUN = 3;

/** 同一难度、同一种让子连着的结果（象棋对弈）：key「档|让子|谁让」、谁赢、几局。 */
export interface HcRun {
  key: string;
  who: "you" | "her";
  n: number;
}

/** 一局完了更新连着的结果（指导、试探局、让先不算；和棋断开）。 */
export function hcRunNext(run: HcRun | null, end: { mode: string; level: string; handicap: Handicap; giver: "her" | "you"; result: "you" | "her" | "draw"; probe?: boolean }): HcRun | null {
  if (end.mode !== "play" || end.probe || end.handicap === "first") return run;
  if (end.result === "draw") return null;
  const key = `${end.level}|${end.handicap}|${end.handicap === "none" ? "her" : end.giver}`;
  if (run && run.key === key && run.who === end.result) return { ...run, n: run.n + 1 };
  return { key, who: end.result, n: 1 };
}

/**
 * 开局时看要不要提议改让子（连赢 3 局少让一点 / 你让她；连输 3 局多让一点 / 你少让）。cur 是这一局的设置。
 * 回 { handicap, giver, dir, line, what }（line 是那句台词的 id，what 填进去）或者 null。
 */
export function hcOfferOf(
  run: HcRun | null,
  cur: { mode: string; level: string; handicap: Handicap; giver: "her" | "you" },
): { handicap: Handicap; giver: "her" | "you"; dir: "less" | "more"; line: string; what: string } | null {
  if (!run || run.n < HC_RUN || cur.mode !== "play" || cur.handicap === "first") return null;
  if (run.key !== `${cur.level}|${cur.handicap}|${cur.handicap === "none" ? "her" : cur.giver}`) return null;
  // 她那边给你的好处：她让你是正、你让她是负
  const at = HC_LADDER.indexOf(cur.handicap);
  if (at < 0) return null;
  const v = cur.handicap === "none" ? 0 : cur.giver === "her" ? at : -at;
  const next = run.who === "you" ? v - 1 : v + 1;
  if (Math.abs(next) >= HC_LADDER.length) return null;
  const handicap = HC_LADDER[Math.abs(next)];
  const giver: "her" | "you" = next < 0 ? "you" : "her";
  const dir = run.who === "you" ? "less" : "more";
  const word = (h: Handicap) => HC_WHAT[h] ?? "";
  // 她说哪一句：她还在让你（少让 / 多让）、你让她（让我 / 少让我）
  if (dir === "less") return v > 0 ? { handicap, giver, dir, line: "xq-hc-less", what: word(cur.handicap) } : { handicap, giver, dir, line: "xq-hc-you-more", what: word(handicap) };
  return v >= 0 ? { handicap, giver, dir, line: "xq-hc-more", what: word(handicap) } : { handicap, giver, dir, line: "xq-hc-you-less", what: word(cur.handicap) };
}

const HC_WHAT: Partial<Record<Handicap, string>> = { knight: "一匹马", knights: "两匹马", rook: "一个车", rookKnight: "一车一马" };
