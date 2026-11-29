// 一盘下完以后她要有反应，分两项：
//   A. 这局的关键一手：从每一手的局势分里挑「局势变化最大」的那一手（算法挑，没有明显的就不点评），事实交给 ending；
//   B. 情绪延续：下一局开局按上一局（输给你、被翻盘、连赢你、你连输）换开局那句和口气；关了小窗过一会儿她在桌面上提一句刚才那盘。
// 纯函数 + 一个小文件 aftermath.json（不进棋缘、旧事，不加默契）。index.ts 只接几行。

import type { XqPly } from "../web/xiangqi-analysis.js";
import { toChinese } from "../web/xiangqi-notation.js";
import { FINALE, isFinale, type Face, type Finale } from "./finale.js";
import { JsonFile } from "./json-file.js";
import type { Ply } from "./plies.js";
import { coord, leaning, type GameView } from "./talk-text.js";
import { positionOf, xqLeaning, type XqView } from "./xiangqi-talk-text.js";

// ── A. 关键一手 ─────────────────────────────

/**
 * 一手的局势（主人看，−100–100；±100 是必胜 / 有杀）。五子棋是 Ply 的 before / score，象棋是 XqPly 的 before / score，
 * 局后深算（另一个会话在做）交来的也照这个样子。before 不知道的手（null）跳过。
 */
export interface KeyPly {
  turn: number;
  by: "you" | "her";
  before: number | null;
  score: number | null;
}

/** 关键一手是哪一种：你的大错、她的失误被你抓住（turn 是你抓住的那一手，slip 是她那一手）、你的好棋扭转。 */
export type KeyKind = "blunder" | "caught" | "turn";

export interface KeyMove {
  /** 第几手（从 1 起）：「看那一手」跳到这里。 */
  turn: number;
  kind: KeyKind;
  /** caught：她失误的那一手（turn − 1）。 */
  slip?: number;
  /** 局势从多少变到多少（主人看）：只在插件里用，给模型的换成档（keyFacts）。 */
  from: number;
  to: number;
  /** 挑它的分（变化量 + 过线的加分），比大小用。 */
  weight: number;
  /** 哪一份分析挑的：live 对局里的浅分析，deep 局后深算。 */
  source: "live" | "deep";
}

/**
 * 挑法的门槛（分都是主人看的局势分，−100–100）：
 * - 变化量 ≥ swing（35）才算「明显」：和五子棋大错的线（THRESHOLDS.blunder）一样；象棋局势分换算过（tanh），35 大约是「好」到「差不多」再往下一档。
 * - 局势「过线」（从一边到另一边：≥ 20 到 ≤ −20，或者反过来）加 cross（15）分：同样掉 40，从好到坏比从大优到优更关键。
 * - 前 minTurn（4）手不挑：开局的浅分析起伏大，不当回事。
 * - 两边都已经是必胜 / 有杀（|分| ≥ 100）的手不挑：大局已定。
 */
export const KEY = { swing: 35, cross: 15, crossLine: 20, minTurn: 4, sure: 100 } as const;

const clamp = (n: number) => Math.max(-100, Math.min(100, n));
const crossed = (a: number, b: number) => (a >= KEY.crossLine && b <= -KEY.crossLine) || (a <= -KEY.crossLine && b >= KEY.crossLine);

/**
 * 这局的关键一手；没有明显的回 null（不点评）。plies 按手排（下标无所谓，看 turn）。
 * - blunder：你的一手，局势掉了 ≥ 35（before → score）。
 * - caught：她的一手局势涨了 ≥ 35（她失误），你下一手没还回去（你那手以后仍比她失误前高 ≥ 35）；指向你那一手。
 * - turn：你的一手，局势涨了 ≥ 35（浅分析没看出来的好棋，扭转）。
 * 同分挑后面的（越到后面越关键）。
 */
export function pickKey(plies: readonly (KeyPly | undefined)[], source: KeyMove["source"] = "live"): KeyMove | null {
  const byTurn = new Map<number, KeyPly>();
  for (const p of plies) if (p && Number.isInteger(p.turn) && p.turn >= 1) byTurn.set(p.turn, p);
  let best: KeyMove | null = null;
  const consider = (k: KeyMove) => {
    if (!best || k.weight >= best.weight) best = k;
  };
  for (const p of [...byTurn.values()].sort((a, b) => a.turn - b.turn)) {
    if (p.turn <= KEY.minTurn || p.before === null || p.score === null) continue;
    const from = clamp(p.before);
    const to = clamp(p.score);
    if (Math.abs(from) >= KEY.sure && Math.abs(to) >= KEY.sure && Math.sign(from) === Math.sign(to)) continue;
    const delta = to - from;
    const bonus = crossed(from, to) ? KEY.cross : 0;
    if (p.by === "you" && -delta >= KEY.swing) consider({ turn: p.turn, kind: "blunder", from, to, weight: -delta + bonus, source });
    else if (p.by === "you" && delta >= KEY.swing) consider({ turn: p.turn, kind: "turn", from, to, weight: delta + bonus, source });
    else if (p.by === "her" && delta >= KEY.swing) {
      const reply = byTurn.get(p.turn + 1);
      if (!reply || reply.by !== "you" || reply.score === null) continue;
      const kept = clamp(reply.score);
      if (kept - from < KEY.swing) continue; // 你没抓住（又还回去了）
      consider({ turn: p.turn + 1, slip: p.turn, kind: "caught", from, to: kept, weight: kept - from + (crossed(from, kept) ? KEY.cross : 0), source });
    }
  }
  return best;
}

/** 给 keyFacts 的：这种棋怎么写一手、局势怎么说（照 stateText 的写法：五子棋 leaning，象棋 xqLeaning）。 */
export interface KeyWords {
  /** 「手」（五子棋、围棋）或「步」（象棋）。 */
  unit: string;
  /** 局势的档：「局势对主人有利」「主人好」这类，不带分。 */
  lean(score: number): string;
  /** 第 k 手下的是什么：「J9」「车九平六」。 */
  move(k: number): string;
  /** 第 k 手当时更好的一手（你的手不是最好的才有）：「K10」「兵三进一」。 */
  better?(k: number): string | null;
}

/**
 * 关键一手给模型的事实（放进 ending 的 event）：不带内部分数，局势用档说（「从『主人好』变成『她好』」）。
 * 「第 23 手主人下了 J9，局势从『局势对主人有利』变成『局势对她有利』；当时 K10 更好。」
 */
export function keyFacts(key: KeyMove, w: KeyWords): string {
  const from = w.lean(key.from);
  const to = w.lean(key.to);
  const shift = from === to ? `局势一下子变了不少（都还是「${to}」，但差了一截）` : `局势从「${from}」变成「${to}」`;
  const head = `这局的关键一手（插件按局势变化挑的）：`;
  if (key.kind === "caught") {
    const slip = key.slip ?? key.turn - 1;
    return `${head}第 ${slip} ${w.unit}她下了 ${w.move(slip)}，是她的失误；第 ${key.turn} ${w.unit}主人下了 ${w.move(key.turn)}，抓住了，${shift}。`;
  }
  if (key.kind === "turn") return `${head}第 ${key.turn} ${w.unit}主人下了 ${w.move(key.turn)}，是好棋，${shift}。`;
  const better = w.better?.(key.turn);
  return `${head}第 ${key.turn} ${w.unit}主人下了 ${w.move(key.turn)}，是大错，${shift}${better ? `；当时 ${better} 更好` : ""}。`;
}

/** 五子棋：一手写坐标，局势照 leaning（「局势对主人有利」）。 */
export const gomokuWords = (view: Pick<GameView, "moves" | "plies">): KeyWords => ({
  unit: "手",
  lean: leaning,
  move: (k) => coord(view.moves[k - 1]),
  better: (k) => {
    const p = view.plies[k - 1];
    const b = p?.best.find((s) => s.cell !== p.cell);
    return p && p.by === "you" && (p.diff ?? 0) > 3 && b ? coord(b.cell) : null;
  },
});
export const gomokuKeyPlies = (plies: readonly (Ply | undefined)[]): KeyPly[] =>
  plies.filter((p): p is Ply => !!p).map((p) => ({ turn: p.turn, by: p.by, before: p.before, score: p.score }));

/** 象棋：一步写中文记谱，局势照 xqLeaning（「主人好」「她大优」）。 */
export const xqWords = (v: XqView): KeyWords => ({
  unit: "步",
  lean: (s) => `局势${xqLeaning(s)}`,
  move: (k) => v.texts[k - 1] ?? toChinese(positionOf(v, k - 1).cells, v.moves[k - 1]),
  better: (k) => {
    const p = v.plies[k - 1];
    const b = p?.best[0];
    return p && p.by === "you" && p.grade !== "ok" && b && b.move !== p.move ? toChinese(positionOf(v, k - 1).cells, b.move) : null;
  },
});
export const xqKeyPlies = (plies: readonly (XqPly | undefined)[]): KeyPly[] =>
  plies.filter((p): p is XqPly => !!p).map((p) => ({ turn: p.turn, by: p.by, before: p.before, score: p.score }));

/** ending 里加的口气：关键一手用她自己的话点一句。 */
export const KEY_STYLE = "再用你自己的口气点一下这局的关键一手（说第几手、怎么了），别报分数，别念「插件」「局势分」。";
/** 对弈里：只点出关键一手是第几手，不讲怎么了、为什么（复盘、「看那一手」里再讲）。 */
export const KEY_STYLE_PLAY = "再用你自己的口气一句点出这局的关键一手是第几手就够，别讲怎么了、为什么（复盘里再讲），别报分数，别念「插件」「局势分」。";

/** 叫不了模型时 ending 说哪句（台词 key-<kind>，带 {turn}、{unit}）。 */
export const keyLine = (key: KeyMove, unit: string) => ({ kind: `key-${key.kind}`, values: { turn: key.turn, unit } });

// ── B. 情绪延续 ─────────────────────────────

export type GameKind = "gomoku" | "xiangqi" | "go";
export const GAME_NAME: Record<GameKind, string> = { gomoku: "五子棋", xiangqi: "象棋", go: "围棋" };

/** 最近下完的一局（不算换一手、启蒙第十课那一盘）。情绪只看对弈（mode play），桌面那句对弈、指点都提。 */
export interface LastGame {
  game: GameKind;
  mode: "play" | "guide";
  result: "you" | "her" | "draw";
  /** 一局完了的时间。 */
  at: number;
  /** 你赢的、局中她一度明显领先（局势到过 ≤ −comeback）：被翻盘。 */
  comeback: boolean;
  resigned: boolean;
  moves: number;
  recordId?: string;
  key?: { turn: number; kind: KeyKind; unit: string } | null;
  /** 这局是表里的哪一行（finale.ts）：桌面那句照它带表情、时刻。旧文件没有。 */
  finale?: Finale;
}

export interface AftermathData {
  v: 1;
  last: LastGame | null;
  /** 连着谁赢（和棋断掉）：who 赢了 n 盘。 */
  streak: { who: "you" | "her" | null; n: number };
  /** 回到桌面那句：哪一天（本机日期）说了几次、说过的是哪一局。 */
  desk: { day: string; n: number; said: string | null };
  /** 开局已经按哪一局（那一局完了的时间）说过情绪了：一局只说一次。 */
  moodTold: number | null;
}

export const emptyAftermath = (): AftermathData => ({ v: 1, last: null, streak: { who: null, n: 0 }, desk: { day: "", n: 0, said: null }, moodTold: null });

export function parseAftermath(raw: unknown): AftermathData {
  const r = raw as Partial<AftermathData> | null;
  if (!r || typeof r !== "object" || r.v !== 1) throw new Error("bad");
  const out = emptyAftermath();
  const l = r.last as Partial<LastGame> | null | undefined;
  if (l && (l.game === "gomoku" || l.game === "xiangqi" || l.game === "go") && (l.result === "you" || l.result === "her" || l.result === "draw") && typeof l.at === "number") {
    const k = l.key;
    out.last = {
      game: l.game,
      mode: l.mode === "guide" ? "guide" : "play",
      result: l.result,
      at: l.at,
      comeback: l.comeback === true,
      resigned: l.resigned === true,
      moves: typeof l.moves === "number" ? l.moves : 0,
      ...(typeof l.recordId === "string" ? { recordId: l.recordId } : {}),
      ...(isFinale(l.finale) ? { finale: l.finale } : {}),
      key: k && typeof k.turn === "number" && (k.kind === "blunder" || k.kind === "caught" || k.kind === "turn") ? { turn: k.turn, kind: k.kind, unit: k.unit === "步" ? "步" : "手" } : null,
    };
  }
  const s = r.streak;
  if (s && (s.who === "you" || s.who === "her") && typeof s.n === "number" && s.n > 0) out.streak = { who: s.who, n: Math.floor(s.n) };
  const d = r.desk;
  if (d && typeof d.day === "string" && typeof d.n === "number") out.desk = { day: d.day, n: d.n, said: typeof d.said === "string" ? d.said : null };
  if (typeof r.moodTold === "number") out.moodTold = r.moodTold;
  return out;
}

/** 被翻盘的线：你赢的局里，局势到过 ≤ −60（「她很有利 / 她大优」）。 */
export const COMEBACK = 60;

/** 一局的局势里到过多低（主人看）。没有分（围棋）回 null。 */
export function lowest(scores: readonly (number | null | undefined)[]): number | null {
  let min: number | null = null;
  for (const s of scores) if (typeof s === "number" && (min === null || s < min)) min = s;
  return min;
}

/** 一局完了记下来（只记算情绪的那种局）。 */
export function noteGame(d: AftermathData, g: Omit<LastGame, "comeback"> & { lowest: number | null }): AftermathData {
  const { lowest: low, ...rest } = g;
  d.last = { ...rest, comeback: g.result === "you" && low !== null && low <= -COMEBACK };
  // 连胜连败只算对弈
  if (g.mode !== "play") return d;
  if (g.result === "draw") d.streak = { who: null, n: 0 };
  else d.streak = d.streak.who === g.result ? { who: g.result, n: d.streak.n + 1 } : { who: g.result, n: 1 };
  return d;
}

/** 情绪延续的由头：lost 上一局输给你、comeback 被你翻盘、smug 连赢你、soft 你连输得多了（收着点）。 */
export type MoodReason = "lost" | "comeback" | "smug" | "soft";

/**
 * 门槛：隔了 > 6 小时不提；她连赢 ≥ 3 盘得意；连赢到 ≥ 5 盘、或者你连输 ≥ 3 盘里最后一盘是认输的，她收着点（不嘲笑）。
 * 简报里「连赢你 ≥ 3 → 得意」和「你连输 ≥ 3 → 收着」是同一件事，这里按连输的程度分开：3–4 盘得意，5 盘起、或者你认输了收着。
 */
export const MOOD = { staleMs: 6 * 3600_000, smug: 3, soft: 5 } as const;

export interface Mood {
  reason: MoodReason;
  /** 台词：mood-<由头>-<口气档>（0 初识，1 熟识、棋友，2 老对手、知己）。 */
  line: string;
  /** 给模型的事实（放进 opening 的 event）和口气（style）。 */
  event: string;
  style: string;
}

/** 棋缘阶段 → 口气档。 */
export const toneOf = (stage: number) => (stage <= 0 ? 0 : stage <= 2 ? 1 : 2);

const TONE: Record<MoodReason, [string, string, string]> = {
  lost: [
    "你们刚认识：客气一点，嘴上说下一盘再来，别太冲。",
    "熟了：嘴硬，说上一盘不算、是没认真。",
    "老对手、知己了：嘴硬到底，像下战书，敢放狠话。",
  ],
  comeback: [
    "你们刚认识：客气一点，承认上一盘是被他扳回来的，说这盘会小心。",
    "熟了：嘴硬，说上一盘明明是她占上风、不算。",
    "老对手、知己了：最不服，记仇地说上一盘是她自己送的，这盘讨回来。",
  ],
  smug: [
    "你们刚认识：淡淡地得意一下，客气。",
    "熟了：得意，可以轻轻挤兑一句。",
    "老对手、知己了：敢说，得意地挑衅他扳回一盘。",
  ],
  soft: [
    "你们刚认识：客气地说慢慢来，不提输了几盘。",
    "熟了：收着点，轻轻鼓励，可以说换个下法试试；不提输了几盘。",
    "老对手、知己了：像亲近的人那样，说陪他多下几盘，不急；不提输了几盘。",
  ],
};

/**
 * 下一局开局的情绪（没有由头回 null）：只看最近一局（三种棋一起算），隔了 > 6 小时不提。
 * game：这局下什么（和上一局不是同一种棋时事实里写上一局是什么棋）。
 */
export function moodOf(d: AftermathData, now: number, stage: number, game: GameKind): Mood | null {
  const last = d.last;
  if (!last || last.mode !== "play" || d.moodTold === last.at || now - last.at > MOOD.staleMs || now < last.at) return null;
  const tone = toneOf(stage);
  const what = last.game === game ? "上一盘" : `上一盘${GAME_NAME[last.game]}`;
  const ago = Math.max(1, Math.round((now - last.at) / 60_000));
  const when = ago < 60 ? `${ago} 分钟前` : `${Math.round(ago / 60)} 小时前`;
  let reason: MoodReason | null = null;
  let fact = "";
  if (last.result === "you") {
    reason = last.comeback ? "comeback" : "lost";
    fact = last.comeback ? `${what}（${when}）主人赢了她，而且是她一度明显占上风、被主人翻盘的。` : `${what}（${when}）主人赢了她。`;
    if (d.streak.who === "you" && d.streak.n >= 2) fact += `主人已经连赢她 ${d.streak.n} 盘了。`;
  } else if (last.result === "her" && d.streak.who === "her" && d.streak.n >= MOOD.smug) {
    reason = d.streak.n >= MOOD.soft || last.resigned ? "soft" : "smug";
    fact = reason === "soft" ? `${what}（${when}）她赢了，主人这一阵连着输了几盘${last.resigned ? "，上一盘是认输的" : ""}。` : `${what}（${when}）她赢了，她已经连赢主人 ${d.streak.n} 盘。`;
  }
  if (!reason) return null;
  const head: Record<MoodReason, string> = {
    lost: "开局嘴硬：上一盘不算。",
    comeback: "开局嘴硬：上一盘是被翻盘的，她不服。",
    smug: "开局得意一下。",
    soft: "她收着点，不嘲笑、不比分。",
  };
  return {
    reason,
    line: `mood-${reason}-${tone}`,
    event: `（插件给的）${fact}`,
    style: `${head[reason]}${TONE[reason][tone]}别报比分，别说「连胜」「连败」这类词。`,
  };
}

// ── B. 回到桌面后她提一句 ─────────────────────────────

/**
 * 关了小窗以后过 3–10 分钟（随机）她在桌面上提一句刚才那盘：
 * - 只提这次开着小窗时下完的那一局（一局完了到关小窗不超过 freshMs，30 分钟）、一局最多一次；
 * - 每天最多 perDay（3）次；全屏、打游戏模式、免打扰、专注、不在电脑前时不说（到点那一刻看，不攒着）；
 * - 小窗又开了、又开了一局：不说；设置里「局后她提一句」关了：不说。
 * 主线的 games.talk 只在一局开着时能叫（onStart 到 onStop），这时小窗已经关了，所以只用台词（pet.react 的 line，不走模型）。
 */
export const DESK = { minMs: 3 * 60_000, maxMs: 10 * 60_000, freshMs: 30 * 60_000, perDay: 3 } as const;

export const deskDelay = (rng: () => number) => Math.round(DESK.minMs + rng() * (DESK.maxMs - DESK.minMs));

export const dayOf = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** 这一刻她在不在意被打扰（主线 cirra.status 的那几样）。 */
export interface DeskStatus {
  fullscreen: boolean;
  gameMode: boolean;
  dnd: boolean;
  focus: boolean;
  away: boolean | null;
}
export const quiet = (s: DeskStatus | null) => !!s && (s.fullscreen || s.gameMode || s.dnd || s.focus || s.away === true);

/** 关小窗时：要不要排一句（回那一局的 id，不排回 null）。closedAt：关小窗的时间；on：设置里的开关。 */
export function deskDue(d: AftermathData, closedAt: number, on: boolean): string | null {
  const last = d.last;
  if (!on || !last?.recordId) return null;
  if (closedAt - last.at > DESK.freshMs || closedAt < last.at) return null;
  if (d.desk.said === last.recordId) return null;
  return last.recordId;
}

/** 到点了：能不能说（不能说回原因，测试用）。 */
export function deskCheck(d: AftermathData, id: string, now: number, o: { on: boolean; open: boolean; status: DeskStatus | null }): "ok" | "off" | "open" | "quiet" | "day" | "stale" | "said" {
  if (!o.on) return "off";
  if (o.open) return "open";
  if (d.last?.recordId !== id) return "stale";
  if (d.desk.said === id) return "said";
  if (quiet(o.status)) return "quiet";
  const day = dayOf(now);
  if (d.desk.day === day && d.desk.n >= DESK.perDay) return "day";
  return "ok";
}

/** 说了：记下（今天的数 +1、这一局说过了）。 */
export function deskSaid(d: AftermathData, id: string, now: number): AftermathData {
  const day = dayOf(now);
  d.desk = { day, n: d.desk.day === day ? d.desk.n + 1 : 1, said: id };
  return d;
}

/** 桌面那句用哪种台词：after-<谁赢>[-key]，带 {game}、{turn}、{unit}；face 照那一局在表里的那一行（finale.ts，旧记录没有就不带，用台词自己的）。 */
export function deskLine(last: LastGame): { kind: string; values: Record<string, string | number>; face?: Face } {
  const who = last.result === "you" ? "you-won" : last.result === "her" ? "she-won" : "draw";
  const values: Record<string, string | number> = { game: GAME_NAME[last.game] };
  const face = last.finale ? { face: FINALE[last.finale] } : {};
  if (last.key && last.result !== "draw") return { kind: `after-${who}-key`, values: { ...values, turn: last.key.turn, unit: last.key.unit }, ...face };
  return { kind: `after-${who}`, values, ...face };
}

// ── 文件 ─────────────────────────────

export class AftermathStore {
  data: AftermathData;
  private readonly file: JsonFile<AftermathData>;
  constructor(path: string, hooks: { report(text: string, hint?: string): void; clear?(): void; now?: () => number }) {
    this.file = new JsonFile({ path, fallback: emptyAftermath, parse: parseAftermath, what: "局后的小事", report: hooks.report, clear: hooks.clear, now: hooks.now });
    this.data = this.file.load();
  }
  save() {
    return this.file.save(this.data);
  }
}

/**
 * 回到桌面那句的计时：关小窗时排（closed），小窗又开了撤掉（opened）。到点按 deskCheck 看能不能说，能说用台词说一句。
 * say 回她真说出来没有（台词被关了、限速丢了是 false，不记次数）。
 */
export function deskTimer(o: {
  store: AftermathStore;
  now: () => number;
  rng: () => number;
  on: () => boolean;
  open: () => boolean;
  status: () => DeskStatus | null;
  say: (line: { kind: string; values: Record<string, string | number>; face?: Face }) => boolean;
  log?: (why: string) => void;
}) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    closed() {
      stop();
      const id = deskDue(o.store.data, o.now(), o.on());
      if (!id) return;
      timer = setTimeout(() => {
        timer = null;
        const why = deskCheck(o.store.data, id, o.now(), { on: o.on(), open: o.open(), status: o.status() });
        if (why !== "ok") return o.log?.(why);
        const last = o.store.data.last!;
        if (!o.say(deskLine(last))) return o.log?.("not-said");
        deskSaid(o.store.data, id, o.now());
        o.store.save();
      }, deskDelay(o.rng));
      (timer as { unref?: () => void }).unref?.();
    },
    opened: stop,
    get pending() {
      return timer !== null;
    },
  };
}
