// 棋谱本（docs/board-games/bond.md §3.4、§3.6，Q3）：值得留的局收进来，存一份副本（对局记录删了、清了也还在）。
// 判哪局能收全由这里（算法判，模板写的字）；她在终局后提议（一天最多一次），你点「收下」才收；对局记录里任一局你也能自己收。
// 存法：插件数据目录 album.json（目录：每页一行摘要、今天提过没有、用过哪几路开局赢她）+ album/<id>.json（一页一个文件：整局的副本、
// 为什么收、关键一手、题记、赌注）。每种棋最多 30 页，满了收新的要先挑一页换掉。

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toPgn as xqPgn, toText as xqText } from "../web/xiangqi-export.js";
import { toSgf } from "../web/go-export.js";
import { toText as gomokuText } from "../web/gomoku-export.js";
import { GAME_NAME, LEVEL_TEXT, STAGES, type BoardGame, type BondLevel } from "./bond.js";
import { JsonFile, dayOf, objectOf } from "./json-file.js";
import { ID as RECORD_ID, type GameRecord } from "./records.js";

export const ALBUM = {
  /** 每种棋最多几页。 */
  perGame: 30,
  /** 题记最多几个字。 */
  inscription: 20,
  /** 「知己」以后她输得服气：局势对你有利（≥ 这么多分）连着这么多手。 */
  graceStage: 4,
  graceScore: 30,
  graceTurns: 30,
  /** 零大错的胜局：你至少下了这么多手。 */
  cleanMoves: 10,
  /** 一局好棋这么多次。 */
  goods: 2,
} as const;

/** 为什么收（一条一行，算法写的字）。key 是哪一种（排先后、模板题记用）。 */
export interface AlbumReason {
  key: AlbumReasonKey;
  text: string;
}
export type AlbumReasonKey = "first-win" | "comeback" | "clean" | "goods" | "named" | "wager" | "graduate" | "primer" | "grace" | "you";

/** 一局完了交进来判的（和哪种棋无关的几样）。 */
export interface AlbumFacts {
  game: BoardGame;
  mode: "play" | "guide";
  level: BondLevel;
  result: "you" | "her" | "draw";
  /** 棋缘算了这一局（开局认输、乱点、重复的不算，也不收）。 */
  counted: boolean;
  /** 这局新拿到的「第一次」（bond.ts 的 GameOutcome.firsts）。 */
  firsts: string[];
  comeback: { turn: number } | null;
  blunders: number;
  goods: number;
  yourMoves: number;
  /** 每一手下了以后的局势分（对你：正的你好）。 */
  scores: (number | null)[];
  graduated: boolean;
  /** 启蒙最后那一盘（结业）。 */
  primerDone?: boolean;
  /** 这一盘赌了（赌的是什么）。 */
  bet?: string | null;
  /** 用她起名的那路开局赢了：那路的 key 和名字。 */
  named?: { key: string; name: string } | null;
  /** 到没到「知己」（她输得服气那一条要）：插件问 access().reach(ALBUM.graceStage)，这里不自己比阶段。 */
  grace: boolean;
}

const unitOf = (game: BoardGame) => (game === "xiangqi" ? "步" : "手");

/** 局势一直对你有利（≥ graceScore）最长连着几手。 */
export function graceRun(scores: (number | null)[]): number {
  let best = 0;
  let run = 0;
  for (const s of scores) {
    if (s !== null && s >= ALBUM.graceScore) best = Math.max(best, ++run);
    else if (s !== null) run = 0;
  }
  return best;
}

/**
 * 这一局能不能收、为什么（docs/board-games/bond.md §3.4 那几条，任一条就能收）。namedWins：用过哪几路开局赢过她（只收第一盘）。
 * 不算的局（开局认输、乱点、重复）一条都不给；结业那一盘照收（启蒙的局不算默契）。
 */
export function albumReasons(f: AlbumFacts, namedWins: readonly string[] = []): AlbumReason[] {
  const out: AlbumReason[] = [];
  if (f.primerDone) out.push({ key: "primer", text: `启蒙结业的那一盘：学完了${GAME_NAME[f.game]}` });
  if (!f.counted) return out;
  const won = f.result === "you";
  for (const k of f.firsts) {
    const m = /^win:([a-z]+):(easy|normal|hard)$/.exec(k);
    if (m && m[1] === f.game) out.push({ key: "first-win", text: `第一次在「${LEVEL_TEXT[m[2] as BondLevel]}」赢她` });
  }
  if (f.comeback) out.push({ key: "comeback", text: `第 ${f.comeback.turn} ${unitOf(f.game)}翻盘${f.result === "draw" ? "，扳成了和棋" : ""}` });
  if (f.graduated) out.push({ key: "graduate", text: "出师：连着三盘指点没让她拦过" });
  if (won && f.mode === "play" && f.level !== "easy" && f.blunders === 0 && f.yourMoves >= ALBUM.cleanMoves) out.push({ key: "clean", text: `一局零大错赢了她（${LEVEL_TEXT[f.level]}）` });
  if (f.goods >= ALBUM.goods) out.push({ key: "goods", text: `这局下出了 ${f.goods} 次好棋` });
  if (won && f.named && !namedWins.includes(f.named.key)) out.push({ key: "named", text: `用「${f.named.name}」第一次赢她` });
  if (f.bet) out.push({ key: "wager", text: `赌注局：${f.bet}` });
  if (won && f.grace && graceRun(f.scores) >= ALBUM.graceTurns) out.push({ key: "grace", text: "她输得服气：这盘你一直占着上风" });
  return out;
}

/** 关键一手：翻盘的那一手；不然是局势对你涨得最多的那一手（没有分的回 null）。 */
export function keyTurn(scores: (number | null)[], comeback: { turn: number } | null): number | null {
  if (comeback?.turn) return comeback.turn;
  let best = 0;
  let turn: number | null = null;
  let prev: number | null = null;
  scores.forEach((s, k) => {
    if (s === null) return;
    if (prev !== null && s - prev > best) {
      best = s - prev;
      turn = k + 1;
    }
    prev = s;
  });
  return best >= 20 ? turn : null;
}

/** 从对局记录里看得出的几条（你自己从「以前的」收的那局用）：只有翻盘看得出来，别的要当时的判定。 */
export function recordReasons(r: GameRecord): { reasons: AlbumReason[]; key: number | null } {
  const game = r.meta.game ?? "gomoku";
  const scores = r.moves.map((m) => m.score);
  let min = Infinity;
  let minAt = 0;
  scores.forEach((s, k) => {
    if (s !== null && s < min) {
      min = s;
      minAt = k + 1;
    }
  });
  const reasons: AlbumReason[] = [{ key: "you", text: "你自己收的" }];
  let cb: { turn: number } | null = null;
  if (min <= -60 && r.meta.result !== "her" && r.meta.result !== null) {
    let turn = minAt;
    let prev: number | null = null;
    scores.forEach((s, k) => {
      if (s === null) return;
      if (k + 1 > minAt && prev !== null && prev < 0 && s >= 0 && turn === minAt) turn = k + 1;
      prev = s;
    });
    cb = { turn };
    reasons.push({ key: "comeback", text: `第 ${turn} ${unitOf(game)}翻盘` });
  }
  return { reasons, key: keyTurn(scores, cb) };
}

/** 叫不了模型时的题记（模板，最多 20 字）。 */
export function templateInscription(reasons: readonly AlbumReason[], game: BoardGame): string {
  const k = reasons.find((r) => r.key !== "you")?.key ?? "you";
  const T: Record<AlbumReasonKey, string> = {
    "first-win": "头一回输给你。记下了。",
    comeback: "这盘翻得……我不服。",
    clean: "一手没错。这次算你干净。",
    goods: "这几手，下得像样。",
    named: "你那路开局，这回走通了。",
    wager: "赌过的一盘。认账。",
    graduate: "可以不用我看着了。",
    primer: `${GAME_NAME[game]}，算是学会了。`,
    grace: "这盘，服气。",
    you: "你想留的，就留着。",
  };
  return T[k];
}

/** 她的题记（模型写的）收拾成一行：去引号、去换行、最多 20 字；空的回 null。 */
export function cleanInscription(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = text
    .replace(/[\r\n]+/g, " ")
    .replace(/^[\s「『"“'（(]+|[\s」』"”'）)]+$/g, "")
    .trim();
  if (!t) return null;
  return [...t].slice(0, ALBUM.inscription).join("");
}

// ── 数据 ─────────────────────────────

export interface AlbumEntry {
  id: string;
  game: BoardGame;
  /** 那一局开始的时间（排序、写日期）、收的时间。 */
  startedAt: number;
  savedAt: number;
  result: "you" | "her" | "draw" | null;
  /** 第一条「为什么收」（列表里写）。 */
  why: string;
}

export interface AlbumInscription {
  text: string;
  /** her：她用模型写的；tpl：叫不了模型，用的模板（还能点「让她写一句」再叫一次）。 */
  by: "her" | "tpl";
  at: number;
}

export interface AlbumPage {
  v: 1;
  id: string;
  /** 整局的副本（对局记录删了也在）。 */
  record: GameRecord;
  reasons: AlbumReason[];
  key: number | null;
  inscription: AlbumInscription | null;
  /** 这一盘赌的是什么（有的话）。 */
  bet?: string;
  /** 赌「题字」赢的人题的一行。 */
  ink?: AlbumInk;
  /** 收的时候你们是什么交情。 */
  stage: number;
  savedAt: number;
}

/** 赌「题字」赢的人题的一行。 */
export interface AlbumInk {
  by: "you" | "her";
  text: string;
}

export interface AlbumData {
  v: 1;
  pages: AlbumEntry[];
  /** 她今天提议过了（本机日期）。 */
  offerDay: string;
  /** 用过这几路开局（开局名的 key）赢过她，「第一盘」只收一次。 */
  namedWins: string[];
}

export const emptyAlbum = (): AlbumData => ({ v: 1, pages: [], offerDay: "", namedWins: [] });

const isGame = (v: unknown): v is BoardGame => v === "gomoku" || v === "go" || v === "xiangqi";

export function parseAlbum(raw: unknown): AlbumData {
  const o = objectOf(raw);
  if (o.v !== 1) throw new Error(`不认得的版本 ${String(o.v)}`);
  const d = emptyAlbum();
  if (Array.isArray(o.pages))
    d.pages = o.pages
      .filter((p): p is Record<string, unknown> => !!p && typeof p === "object" && typeof p.id === "string" && RECORD_ID.test(p.id) && isGame(p.game))
      .map((p) => ({
        id: p.id as string,
        game: p.game as BoardGame,
        startedAt: typeof p.startedAt === "number" ? p.startedAt : 0,
        savedAt: typeof p.savedAt === "number" ? p.savedAt : 0,
        result: p.result === "you" || p.result === "her" || p.result === "draw" ? p.result : null,
        why: typeof p.why === "string" ? p.why.slice(0, 60) : "",
      }));
  if (typeof o.offerDay === "string") d.offerDay = o.offerDay;
  if (Array.isArray(o.namedWins)) d.namedWins = o.namedWins.filter((x): x is string => typeof x === "string").slice(-200);
  return d;
}

function inkOf(v: unknown): { ink?: AlbumInk } {
  const k = v as Partial<AlbumInk> | null | undefined;
  return k && typeof k === "object" && typeof k.text === "string" && (k.by === "you" || k.by === "her") ? { ink: { by: k.by, text: k.text.slice(0, 40) } } : {};
}

function parsePage(raw: unknown, id: string): AlbumPage | null {
  try {
    const o = objectOf(raw);
    const r = o.record as GameRecord | undefined;
    if (o.v !== 1 || o.id !== id || !r || r.id !== id || !Array.isArray(r.moves) || !Array.isArray(r.talk) || !r.meta) return null;
    const reasons = Array.isArray(o.reasons) ? (o.reasons as AlbumReason[]).filter((x) => x && typeof x.text === "string" && typeof x.key === "string") : [];
    const ins = o.inscription as AlbumInscription | null | undefined;
    return {
      v: 1,
      id,
      record: r,
      reasons,
      key: typeof o.key === "number" ? o.key : null,
      inscription: ins && typeof ins.text === "string" && (ins.by === "her" || ins.by === "tpl") ? { text: ins.text.slice(0, 40), by: ins.by, at: typeof ins.at === "number" ? ins.at : 0 } : null,
      ...(typeof o.bet === "string" ? { bet: o.bet } : {}),
      ...inkOf(o.ink),
      stage: typeof o.stage === "number" ? o.stage : 0,
      savedAt: typeof o.savedAt === "number" ? o.savedAt : 0,
    };
  } catch {
    return null;
  }
}

export interface AlbumHooks {
  report(text: string, hint?: string): void;
  clear?(): void;
  now?: () => number;
  onError?: (e: unknown) => void;
}

/** 收一页要的。 */
export interface AddPage {
  record: GameRecord;
  reasons: AlbumReason[];
  key: number | null;
  bet?: string | null;
  ink?: AlbumInk | null;
  stage: number;
  /** 满了：换掉这一页。 */
  replace?: string;
}

export type AddResult = { ok: true; page: AlbumPage } | { ok: false; why: "full" | "have" | "bad" | "io" };

/** album.json + album/<id>.json。目录读不出来照 JsonFile 的规矩放一边、⚠；一页读不出来就当没有（目录里去掉）。 */
export class AlbumStore {
  data: AlbumData;
  private readonly file: JsonFile<AlbumData>;
  private readonly dir: string;
  private readonly now: () => number;

  constructor(
    path: string,
    dir: string,
    private readonly hooks: AlbumHooks,
  ) {
    this.dir = dir;
    this.now = hooks.now ?? Date.now;
    this.file = new JsonFile({ path, fallback: emptyAlbum, parse: parseAlbum, what: "棋谱本", report: hooks.report, clear: hooks.clear, now: hooks.now });
    this.data = this.file.load();
    // 目录丢了（读不出来放到一边）但页还在：照页文件补回来
    if (!this.data.pages.length && existsSync(dir)) this.rebuild();
  }

  save() {
    return this.file.save(this.data);
  }

  private pageFile(id: string): string | null {
    return RECORD_ID.test(id) ? join(this.dir, `${id}.json`) : null;
  }

  private rebuild() {
    try {
      for (const f of readdirSync(this.dir)) {
        const id = f.replace(/\.json$/, "");
        const p = this.page(id);
        if (p) this.data.pages.push(entryOf(p));
      }
      if (this.data.pages.length) this.save();
    } catch {
      // 读不了就算了
    }
  }

  has(id: string) {
    return this.data.pages.some((p) => p.id === id);
  }

  /** 这种棋有几页。 */
  count(game: BoardGame) {
    return this.data.pages.filter((p) => p.game === game).length;
  }

  full(game: BoardGame) {
    return this.count(game) >= ALBUM.perGame;
  }

  page(id: string): AlbumPage | null {
    const f = this.pageFile(id);
    if (!f || !existsSync(f)) return null;
    try {
      return parsePage(JSON.parse(readFileSync(f, "utf8")), id);
    } catch {
      return null;
    }
  }

  private writePage(p: AlbumPage): boolean {
    const f = this.pageFile(p.id);
    if (!f) return false;
    const tmp = `${f}.${process.pid}.tmp`;
    try {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(tmp, JSON.stringify(p));
      renameSync(tmp, f);
      return true;
    } catch (e) {
      rmSync(tmp, { force: true });
      this.hooks.onError?.(e);
      this.hooks.report(`棋谱本这一页存不了：${e instanceof Error ? e.message : String(e)}`, "看看数据文件夹能不能写");
      return false;
    }
  }

  /** 收一页（整局复制一份）。满了要给 replace（换掉同一种棋的哪一页）。 */
  add(a: AddPage): AddResult {
    const r = a.record;
    if (!r || !RECORD_ID.test(r.id) || r.meta.result === null) return { ok: false, why: "bad" };
    if (this.has(r.id)) return { ok: false, why: "have" };
    const game = r.meta.game ?? "gomoku";
    if (this.full(game)) {
      const gone = a.replace ? this.data.pages.find((p) => p.id === a.replace && p.game === game) : null;
      if (!gone) return { ok: false, why: "full" };
      this.remove(gone.id);
    }
    const page: AlbumPage = {
      v: 1,
      id: r.id,
      record: JSON.parse(JSON.stringify(r)) as GameRecord,
      reasons: a.reasons.length ? a.reasons : [{ key: "you", text: "你自己收的" }],
      key: a.key,
      inscription: null,
      ...(a.bet ? { bet: a.bet } : {}),
      ...(a.ink ? { ink: a.ink } : {}),
      stage: a.stage,
      savedAt: this.now(),
    };
    if (!this.writePage(page)) return { ok: false, why: "io" };
    this.data.pages.push(entryOf(page));
    this.data.pages.sort((x, y) => y.startedAt - x.startedAt);
    this.save();
    return { ok: true, page };
  }

  /** 赌「题字」题好了（这一局在本子里才写）。 */
  setInk(id: string, ink: AlbumInk): boolean {
    const p = this.page(id);
    if (!p) return false;
    p.ink = ink;
    return this.writePage(p);
  }

  /** 题记写好了（她的、模板的）。 */
  inscribe(id: string, ins: AlbumInscription): boolean {
    const p = this.page(id);
    if (!p) return false;
    p.inscription = ins;
    return this.writePage(p);
  }

  remove(id: string): boolean {
    const at = this.data.pages.findIndex((p) => p.id === id);
    if (at < 0) return false;
    this.data.pages.splice(at, 1);
    const f = this.pageFile(id);
    if (f) rmSync(f, { force: true });
    this.save();
    return true;
  }

  /** 「清掉棋谱本」。 */
  clear() {
    for (const p of this.data.pages) {
      const f = this.pageFile(p.id);
      if (f) rmSync(f, { force: true });
    }
    this.data = { ...emptyAlbum(), offerDay: this.data.offerDay };
    this.save();
  }

  /** 她今天提议过没有（一天最多一次）。 */
  offeredToday(at: number) {
    return this.data.offerDay === dayOf(at);
  }

  markOffered(at: number) {
    this.data.offerDay = dayOf(at);
    this.save();
  }

  noteNamedWin(key: string) {
    if (this.data.namedWins.includes(key)) return;
    this.data.namedWins.push(key);
    this.save();
  }
}

export function entryOf(p: AlbumPage): AlbumEntry {
  return {
    id: p.id,
    game: p.record.meta.game ?? "gomoku",
    startedAt: p.record.meta.startedAt,
    savedAt: p.savedAt,
    result: p.record.meta.result,
    why: p.reasons[0]?.text ?? "",
  };
}

// ── 页面看的样子 ─────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");
const md = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const RESULT_TEXT = { you: "你赢", her: "她赢", draw: "和棋" } as const;
const MODE_TEXT = { play: "对弈", guide: "指点" } as const;
const LEVEL_NAME: Record<string, string> = { easy: "手下留情", normal: "认真", hard: "全力以赴", adaptive: "棋逢对手" };
const SIDE: Record<string, string> = { black: "执黑", white: "执白", red: "执红" };

/** 「棋缘」页的棋谱本列表（新的在前）。 */
export function albumList(d: AlbumData) {
  return d.pages.map((p) => ({ id: p.id, game: p.game, date: md(p.startedAt), result: p.result ? RESULT_TEXT[p.result] : "没下完", why: p.why }));
}

/** 一页的样子（页面画详情用）。 */
export function pageView(p: AlbumPage, recordThere: boolean) {
  const m = p.record.meta;
  const game = m.game ?? "gomoku";
  const head = [
    GAME_NAME[game] + (game === "go" && m.size ? ` ${m.size} 路` : ""),
    MODE_TEXT[m.mode as "play"] ?? "",
    m.mode === "guide" ? "" : (LEVEL_NAME[m.level] ?? ""),
    SIDE[m.you] ?? "",
  ].filter(Boolean);
  return {
    id: p.id,
    game,
    date: dayOf(m.startedAt),
    head: head.join(" · "),
    result: m.result ? RESULT_TEXT[m.result] : "没下完",
    moves: p.record.moves.length,
    unit: unitOf(game),
    reasons: p.reasons.map((r) => r.text),
    key: p.key,
    inscription: p.inscription,
    bet: p.bet ?? null,
    ink: p.ink ?? null,
    stage: STAGES[p.stage]?.name ?? "",
    /** 对局记录里还有这一局（没有的话「看这局」先放回去）。 */
    there: recordThere,
  };
}

// ── 导出 ─────────────────────────────

/** 一页导出成哪几个文件（名字 → 内容）：五子棋文本、围棋 SGF、象棋中文记谱 + PGN（和对局记录里的导出一样）。 */
export function exportFiles(p: AlbumPage): { name: string; text: string }[] {
  const r = p.record;
  const game = r.meta.game ?? "gomoku";
  const moves = r.moves.map((m) => m.cell);
  const base = `album-${game}-${r.id}`;
  if (game === "go") {
    const comments: Record<number, string> = {};
    const top = [p.inscription ? `题记：${p.inscription.text}` : "", `为什么收：${p.reasons.map((x) => x.text).join("；")}`, r.review?.summary ?? ""].filter(Boolean).join("\n");
    comments[0] = top;
    for (const [t, text] of Object.entries(r.review?.points ?? {})) if (Number(t) > 0) comments[Number(t)] = text;
    return [{ name: `${base}.sgf`, text: toSgf(r.meta, moves, comments) }];
  }
  if (game === "xiangqi") {
    const meta = { ...r.meta, startedAt: r.meta.startedAt };
    return [
      { name: `${base}.pgn`, text: xqPgn(meta, moves) },
      { name: `${base}.txt`, text: xqText(meta, moves) },
    ];
  }
  return [{ name: `${base}.txt`, text: gomokuText(r.meta, moves) }];
}

/** 整本的 Markdown：每页的字（日期、结果、题记、为什么收、赌注）+ 棋谱（五子棋、象棋的文本照抄，围棋写 SGF）。 */
export function albumMarkdown(pages: AlbumPage[], at: number): string {
  const out = [`# 棋谱本`, "", `导出于 ${dayOf(at)}，一共 ${pages.length} 页。`, ""];
  for (const p of pages) {
    const v = pageView(p, true);
    out.push(`## ${v.date} · ${v.head} · ${v.result}（${v.moves} ${v.unit}）`, "");
    if (p.inscription) out.push(`> ${p.inscription.text}${p.inscription.by === "her" ? "　——她题" : ""}`, "");
    out.push(...p.reasons.map((r) => `- ${r.text}`));
    if (v.key) out.push(`- 关键一手：第 ${v.key} ${v.unit}`);
    if (p.bet) out.push(`- 赌注：${p.bet}`);
    if (p.ink) out.push(`- 题字：${p.ink.text}（${p.ink.by === "you" ? "你题的" : "她题的"}）`);
    out.push("");
    for (const f of exportFiles(p)) {
      if (f.name.endsWith(".pgn")) continue;
      out.push("```" + (f.name.endsWith(".sgf") ? "sgf" : "text"), f.text.trimEnd(), "```", "");
    }
  }
  return out.join("\n");
}
