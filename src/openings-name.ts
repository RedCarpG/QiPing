// 开局起名（docs/board-games/bond.md §3.3「开局起名」）：哪几手算「一路开局」、哪些本来有名字、模板名、验模型起的名。
// 插件判「常下」和「是同一路」；名字由模型在终局那句里起（用「」括着说出来），插件取出来验，不合格或叫不了模型用模板名。
// 五子棋：前 3 手（连珠的开局本来就按前 3 子定），按 8 种对称归一；象棋：开局库的名字 + 你偏离开局库的第一步（左右对称归一）；
// 围棋：你的前两手各是哪种点（三三、星、小目……）、在不在同一个角。象棋、围棋的标准开局（中炮、二连星……）叫原名，不另起。

import { BLACK as XQ_BLACK, CANNON, KNIGHT, PAWN, Position, ROOK, BISHOP, ADVISOR, START_FEN, fileOf, fromOf, moveOf, rankOf, square, toOf } from "../web/xiangqi-rules.js";
import { bookMoves, inX1Book, openingName } from "../web/xiangqi-book.js";
import { goPoint } from "../web/mimic.js";
import type { BoardGame, OpeningEntry } from "./bond.js";
import { extra } from "./style-parts.js";

/** 同一路下了这么多次（还没有名字）她就起一个。 */
export const NAME_AFTER = 3;
/** 开局名最多留这么多个。 */
export const MAX_NAMES = 40;

export interface PastGameLite {
  you: string;
  moves: number[];
  size?: number;
  fen?: string;
  handicap?: number;
}

export interface Opening {
  game: BoardGame;
  key: string;
  /** 本来有名字的（象棋开局库、围棋常见布局）：她叫原名，不另起。 */
  std?: string;
  /**
   * 象棋：开局库 X3 补全以前这一局算的那一路（库补全后成了标准开局的，以前起的名字还认：先找 key、找不到找它）。
   */
  alias?: string;
  /** 这一路是什么（页面上那一行灰字）。 */
  desc: string;
  /** 叫不了模型、模型起的不合格时用的。 */
  template: string;
  /** 下到第几手（从 1 起）就认得出这一路了（开局时她叫名字在这一手以后）。 */
  at: number;
}

// ── 五子棋 ─────────────────────────────

const SYM: ((x: number, y: number) => [number, number])[] = [
  (x, y) => [x, y],
  (x, y) => [-x, y],
  (x, y) => [x, -y],
  (x, y) => [-x, -y],
  (x, y) => [y, x],
  (x, y) => [-y, x],
  (x, y) => [y, -x],
  (x, y) => [-y, -x],
];
const SIDE = (x: number, y: number) => (!x && !y ? "天元" : `${x < 0 ? "左" : x > 0 ? "右" : ""}${y < 0 ? "上" : y > 0 ? "下" : ""}` || "天元");
const SHAPE_WORD: Record<string, string> = { "0-1": "直连", "1-1": "斜连", "0-2": "直跳", "2-2": "斜跳", "1-2": "小飞", "1-3": "大飞", "2-3": "大飞", "0-3": "远跳" };

function gomokuOpening(g: PastGameLite): Opening | null {
  if (g.moves.length < 3) return null;
  const pts = g.moves.slice(0, 3).map((c) => [(c % 15) - 7, Math.floor(c / 15) - 7] as [number, number]);
  const forms = SYM.map((t) => pts.map(([x, y]) => t(x, y).join(",")).join(";")).sort();
  const you = g.you === "white" ? "white" : "black";
  const [p1, , p3] = pts;
  const dx = Math.abs(p3[0] - p1[0]);
  const dy = Math.abs(p3[1] - p1[1]);
  const shape = SHAPE_WORD[`${Math.min(dx, dy)}-${Math.max(dx, dy)}`] ?? "远投";
  const side = SIDE(p1[0], p1[1]);
  return {
    game: "gomoku",
    key: `gomoku:${you}:${forms[0]}`,
    desc: `五子棋 · 你执${you === "black" ? "黑" : "白"}，前三手${side === "天元" ? "从天元起" : `从天元${side}起`}`,
    template: `${side}${shape}`,
    at: 3,
  };
}

// ── 象棋 ─────────────────────────────

const VERB: Record<number, string> = { [ROOK]: "出车", [KNIGHT]: "跳马", [CANNON]: "架炮", [PAWN]: "挺兵", [BISHOP]: "飞相", [ADVISOR]: "上士", 1: "动帅" };
const mirrorMove = (m: number) => {
  const f = (s: number) => square(8 - fileOf(s), rankOf(s));
  return moveOf(f(fromOf(m)), f(toOf(m)));
};

/** 红方第一步是哪一类（模板名的头两个字）。 */
function xqBase(pos0: Position, first: number): string {
  const role = pos0.roleAt(fromOf(first));
  const f = fileOf(toOf(first));
  if (role === CANNON) return f === 4 ? "中炮" : f === 3 || f === 5 ? "过宫炮" : "炮";
  if (role === BISHOP) return "飞相";
  if (role === PAWN) return "仙人";
  if (role === KNIGHT) return "起马";
  return "怪招";
}

/** 一局在库里走了几步（第一步出谱前的步数，最多 12 步）。inBook：哪个库。 */
function bookRun(moves: number[], inBook: (pos: Position, m: number) => boolean): number {
  const pos = new Position(START_FEN);
  let k = 0;
  for (; k < moves.length && k < 12; k++) {
    if (!inBook(pos, moves[k])) break;
    pos.make(moves[k]);
  }
  return k;
}

/**
 * 只认开局局面不让子的（让子局不起名）。标准开局（一直在库里，或者先出谱的是她）按现在的库（X3 补全的）认、叫原名；
 * 你出谱的那一路的 key 按 X1 的库算（库补全以后已经起好的名字、攒的次数还对得上）。
 */
function xiangqiOpening(g: PastGameLite): Opening | null {
  if (g.fen && g.fen !== START_FEN) return null;
  if (!g.moves.length) return null;
  const you = g.you === "black" ? XQ_BLACK : 0;
  const yourSlip = (k: number) => !(k >= 12 || k >= g.moves.length || k % 2 !== you);
  const k = bookRun(g.moves, (pos, m) => bookMoves(pos).some((e) => e.move === m));
  const k1 = bookRun(g.moves, inX1Book);
  const old = yourSlip(k1) ? customOpening(g, k1, you) : null;
  if (!yourSlip(k)) {
    const std = openingName(g.moves.slice(0, k));
    if (!std) return null;
    return { game: "xiangqi", key: `xiangqi:std:${std}`, std, desc: `象棋 · ${std}`, template: std, at: k, ...(old ? { alias: old.key } : {}) };
  }
  return old ?? customOpening(g, k, you);
}

/** 你在第 k 步（从 0 数）出谱的那一路。 */
function customOpening(g: PastGameLite, k: number, you: number): Opening {
  const pos = new Position(START_FEN);
  for (const m of g.moves.slice(0, k)) pos.make(m);
  const std = openingName(g.moves.slice(0, k));
  const side = you === XQ_BLACK ? "黑" : "红";
  const prefix = g.moves.slice(0, k + 1);
  const a = prefix.join(",");
  const b = prefix.map(mirrorMove).join(",");
  const role = pos.roleAt(fromOf(g.moves[k]));
  const base = xqBase(new Position(START_FEN), g.moves[0]);
  return {
    game: "xiangqi",
    key: `xiangqi:${side}:${a < b ? a : b}`,
    desc: `象棋 · 你执${side}，${std ? `${std}里` : "开局"}第 ${Math.floor(k / 2) + 1} 回合换了一步`,
    template: `${base}${VERB[role] ?? "变"}`,
    at: k + 1,
  };
}

// ── 围棋 ─────────────────────────────

/** 一点在哪个角（0–3），天元和正中的线上回 −1。 */
function cornerOf(n: number, cell: number) {
  const c = (n - 1) / 2;
  const x = cell % n;
  const y = Math.floor(cell / n);
  if (x === c || y === c) return -1;
  return (x > c ? 1 : 0) + (y > c ? 2 : 0);
}

function goOpening(g: PastGameLite): Opening | null {
  if (g.handicap) return null;
  const n = g.size ?? 9;
  const youFirst = g.you !== "white";
  const mine: number[] = [];
  g.moves.forEach((c, k) => {
    if ((k % 2 === 0) === youFirst && c >= 0 && mine.length < 2) mine.push(c);
  });
  if (mine.length < 2) return null;
  const at = g.moves.indexOf(mine[1]) + 1;
  const t1 = goPoint(n, mine[0]);
  const t2 = goPoint(n, mine[1]);
  const c1 = cornerOf(n, mine[0]);
  const c2 = cornerOf(n, mine[1]);
  const rel = c1 < 0 || c2 < 0 ? "中" : c1 === c2 ? "同角" : c1 + c2 === 3 ? "对角" : "邻角";
  const pair = [t1, t2].sort().join("");
  let std: string | undefined;
  if (t1 === "天元") std = "天元开局";
  else if (n >= 13 && t1 === "星" && t2 === "星" && rel === "邻角") std = "二连星";
  else if (n >= 13 && t1 === "星" && t2 === "星" && rel === "对角") std = "对角星";
  else if (n >= 13 && pair === ["星", "小目"].sort().join("") && rel !== "同角") std = "星小目";
  const word = (t: string) => (t === "腹" ? "中腹" : t);
  const template = t1 === t2 ? `双${word(t1)}` : `${word(t1)}${word(t2)}`;
  const desc = `围棋 ${n} 路 · 你执${youFirst ? "黑" : "白"}，前两手${word(t1)}、${word(t2)}${rel === "中" ? "" : `（${rel}）`}`;
  return { game: "go", key: std ? `go:std:${std}` : `go:${n}:${youFirst ? "b" : "w"}:${t1}|${t2}|${rel}`, ...(std ? { std } : {}), desc, template, at };
}

/** 这局是哪一路开局（还认不出、让子局、本来就没意义的回 null）。 */
export function openingOf(game: BoardGame, g: PastGameLite): Opening | null {
  try {
    if (game === "gomoku") return gomokuOpening(g);
    if (game === "xiangqi") return xiangqiOpening(g);
    return goOpening(g);
  } catch {
    return null;
  }
}

// ── 名字 ─────────────────────────────

/** 不雅的字：名字里有就不要。 */
const BAD = /[死屎屁尿操妈逼贱蠢傻滚杀尸鬼]/;

/** 2–6 个汉字、不重名、不在不雅词表里。 */
export function validName(s: string, taken: string[]): boolean {
  return /^[一-鿿]{2,6}$/.test(s) && !taken.includes(s) && !BAD.test(s);
}

/** 从她的话里取名字（「」或『』括着的第一个合格的）。 */
export function nameFromText(text: string | null, taken: string[]): string | null {
  if (!text) return null;
  for (const m of text.matchAll(/[「『]([^」』]{1,12})[」』]/g)) {
    const s = m[1].trim();
    if (validName(s, taken)) return s;
  }
  return null;
}

const NUM = ["", "二", "三", "四", "五", "六", "七", "八", "九"];
/** 模板名；重名了后面加「二」「三」（还是 2–6 个字）。 */
export function templateName(o: Opening, taken: string[]): string {
  const base = o.template.replace(/[^一-鿿]/g, "").slice(0, 5) || "无名";
  const head = base.length < 2 ? `${base}局` : base;
  for (const k of NUM) {
    const s = `${head}${k}`.slice(0, 6);
    if (validName(s, taken)) return s;
  }
  return `${head.slice(0, 4)}变`;
}

/** 模型起名时 style 多的一句（ending）。 */
export const NAME_STYLE = extra(
  "name",
  "这局开局主人已经下过好几次了：顺口给这路开局起个 2–6 个汉字的名字，用「」括起来说（比如「……这路我叫它「右下小飞」」），名字要像棋的说法，别用不雅的字；",
);

// ── 记在 bond.json 里的那几路 ─────────────────────────────


export const takenNames = (list: OpeningEntry[]) => list.filter((x) => x.name && !x.gone).map((x) => x.name as string);

/** 这局下完：这一路多算一次。回那一条和「该起名了」（下够了次数、还没名字、你没删过）。标准开局不记。 */
export function countOpening(list: OpeningEntry[], o: Opening, keep = 60): { entry: OpeningEntry | null; due: boolean } {
  if (o.std) return { entry: null, due: false };
  let e = list.find((x) => x.key === o.key);
  if (!e) {
    e = { key: o.key, game: o.game, n: 0, desc: o.desc };
    list.push(e);
    // 满了：先丢没名字、次数最少的
    while (list.length > keep) {
      const k = list.reduce((bi, x, i) => (!x.name && (list[bi].name || x.n < list[bi].n) ? i : bi), 0);
      list.splice(k, 1);
    }
  }
  e.n++;
  return { entry: e, due: !e.name && !e.gone && e.n >= NAME_AFTER };
}

/** 起好名字（模型的合格就用，不然模板）。回定下的名字。 */
export function giveName(list: OpeningEntry[], e: OpeningEntry, o: Opening, text: string | null, at: number): string {
  const taken = takenNames(list);
  const fromHer = nameFromText(text, taken);
  e.name = fromHer ?? templateName(o, taken);
  e.by = fromHer ? "her" : "tpl";
  e.at = at;
  return e.name;
}

/** 你改名：不合格回为什么。 */
export function renameOpening(list: OpeningEntry[], key: string, name: string): string | null {
  const e = list.find((x) => x.key === key && x.name && !x.gone);
  if (!e) return "没有这一路";
  const s = name.trim();
  if (!/^[一-鿿]{2,6}$/.test(s)) return "名字要 2–6 个汉字";
  if (BAD.test(s)) return "换个字吧";
  if (takenNames(list).some((n) => n === s && n !== e.name)) return "已经有这个名字了";
  e.name = s;
  e.by = "you";
  return null;
}

/** 你删掉一个名字：她不再叫，也不再给这一路起名。 */
export function removeOpening(list: OpeningEntry[], key: string): boolean {
  const e = list.find((x) => x.key === key && x.name && !x.gone);
  if (!e) return false;
  delete e.name;
  delete e.by;
  e.gone = true;
  return true;
}

/** 这一局是不是一路有名字的开局（她开局时叫它）。 */
export function namedOf(list: OpeningEntry[], key: string, alias?: string): OpeningEntry | null {
  return list.find((x) => x.key === key && x.name && !x.gone) ?? (alias ? (list.find((x) => x.key === alias && x.name && !x.gone) ?? null) : null);
}

/** 「棋缘」页：有名字的那几路（新起的在前）。 */
export function openingsView(list: OpeningEntry[]) {
  return list
    .filter((x) => x.name && !x.gone)
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .map((x) => ({ key: x.key, game: x.game, name: x.name as string, desc: x.desc, by: x.by ?? "tpl" }));
}
