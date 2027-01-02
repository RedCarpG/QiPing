// 对局记录（docs/minigames-ai.md §3.10）：插件数据目录 records/ 下，一局一个文件（按月分文件夹），records/index.json 每局一行摘要。
// 记走子、她这局说的（台词和模型的都记，照主线回传的）、你问的（侧边栏、桌宠输入框）、复盘讲过的；通知、别的闲聊插件收不到，自然不进。
// 写：开局建文件；每一手、每一句攒 2 秒写一次，一局完了、关小窗马上写。留最近 200 局，开局时删掉更早的（封着的那几盘不删）。

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Level, Mode } from "./talk-text.js";

export const KEEP = 200;
export const FLUSH_MS = 2000;
export const ID = /^(\d{4})(\d{2})(\d{2})-(\d{6})-([0-9a-f]{4})$/;

export type Result = "you" | "her" | "draw";

export interface RecordMeta {
  /** 哪种棋（没写的是五子棋，旧记录都是）。 */
  game?: "gomoku" | "go" | "xiangqi";
  /** 象棋：让子局的开局 FEN（不让子的没有）、让子、谁让谁、怎么完的。着法的 cell 是 ICCS 着法的整数（from | to << 7）。 */
  fen?: string;
  xqHandicap?: string;
  giver?: "her" | "you";
  reason?: string;
  /**
   * 揭棋（R5）：fen 是开局（扣着的子带真身份，「*」+ 字母）。现在写 true，这一局的规则在 variants 里；
   * 旧记录写的是 { free, dark } 对象，读的时候走 web/games/xiangqi/variants.js 的 jieqiOfRecord，两种都认。
   */
  jieqi?: true | { free: boolean; dark: boolean };
  /** 这一局开着的规则花样（象棋：web/games/xiangqi/variants.js 的 id，「free-guard」「dark-capture」……）。揭棋的记录都写（一条没开是空的）。 */
  variants?: string[];
  /** 围棋：路数、让子、贴目（白贴；让子局另有黑还白 handicap 目）。 */
  size?: number;
  handicap?: number;
  komi?: number;
  /** 围棋数子的结果：黑 − 白（目，含贴目）；判死的子（格子号）。认输的没有。 */
  margin?: number;
  dead?: number[];
  /** 她认输的（resigned 是你认输）。 */
  herResigned?: boolean;
  /** 限时里你那炷香烧完了（resigned 也是 true）。 */
  timeout?: true;
  mode: Mode;
  level: Level;
  /** 五子棋「跟着你」：她这一局用过的几段（梯子上的哪一级、从第几手起）、是不是试探局（docs/adaptive-level.md §4.7）。 */
  rungs?: { rung: string; from: number }[];
  probe?: true;
  /** 象棋「最强」（X4）：她用本机的 Pikafish 下的（level 是 hard）。 */
  strong?: true;
  /** 象棋是 red / black。 */
  you: "black" | "white" | "red";
  /** 没下完是 null。 */
  result: Result | null;
  resigned?: boolean;
  turns: number;
  startedAt: number;
  endedAt?: number;
  undos?: number;
  /** 调试模式里下的（docs/board-games/debug-mode.md「调试模式」）：照记，不算棋缘、水平分，不进棋谱本。 */
  debug?: true;
}

export interface RecordMove {
  /** 格子号；围棋停一手是 −1。 */
  cell: number;
  by: "you" | "her";
  /** 下了以后的局势分（算完了才有）。 */
  score: number | null;
  /** 你的这一手差多少（她的手是 null）。 */
  diff: number | null;
  /** 只有这一步能下（挡冲四；水平分不算这一手，docs/adaptive-level.md §3.2）。 */
  only?: true;
  /** 象棋：这一步的分、差是 Pikafish 算的；复盘照用，水平分补算不用。 */
  pf?: true;
  /**
   * 指导局里你这一手下之前用了哪些帮助（plies.ts 的 HELP_KINDS；docs/board-games/coaching.md §3.9）。
   * 现在只存；以后水平分补算可以只跳过用了帮助的手，不用跳过整局（src/level.ts 还没用它）。
   */
  help?: string[];
  /** 围棋：这一手的战术错几个（准的那些，go-analysis.js 的 errors；给以后的围棋梯子当观测，docs/adaptive-level.md §3.6）。 */
  tactical?: number;
}

export interface RecordTalk {
  turn: number;
  at: number;
  who: "her" | "you";
  /** 她说的：line 台词 / say / model 模型（照主线回传的）；你问的：sidebar 侧边栏 / pet 桌宠输入框。 */
  via: "line" | "say" | "model" | "sidebar" | "pet";
  kind?: string;
  text: string;
}

export interface GameRecord {
  id: string;
  v: 1;
  meta: RecordMeta;
  moves: RecordMove[];
  talk: RecordTalk[];
  review?: { summary?: string; points: Record<string, string> };
}

export interface IndexRow {
  id: string;
  game?: "gomoku" | "go" | "xiangqi";
  size?: number;
  handicap?: number;
  xqHandicap?: string;
  /** 揭棋（列表里写「揭棋」）。 */
  jieqi?: true;
  startedAt: number;
  mode: Mode;
  level: Level;
  you: "black" | "white" | "red";
  result: Result | null;
  resigned?: boolean;
  turns: number;
  herSaid: number;
  youAsked: number;
  reviewed: boolean;
  debug?: true;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** 记录 id：本机时间 + 4 位随机（20261115-214012-a3f9）。 */
/** 给页面的一局记录（就是文件里的那份，字都截过）。 */
export function recordForPage(r: GameRecord) {
  return { id: r.id, meta: r.meta, moves: r.moves, talk: r.talk, review: r.review ?? null };
}
export type PageRecord = ReturnType<typeof recordForPage>;

export function newId(now: number, rng: () => number): string {
  const d = new Date(now);
  const hex = Math.floor(rng() * 0x10000)
    .toString(16)
    .padStart(4, "0")
    .slice(-4);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${hex}`;
}

export function rowOf(r: GameRecord): IndexRow {
  return {
    id: r.id,
    ...(r.meta.game === "go" ? { game: "go" as const, size: r.meta.size, ...(r.meta.handicap ? { handicap: r.meta.handicap } : {}) } : {}),
    ...(r.meta.game === "xiangqi" ? { game: "xiangqi" as const, ...(r.meta.xqHandicap ? { xqHandicap: r.meta.xqHandicap } : {}), ...(r.meta.jieqi ? { jieqi: true as const } : {}) } : {}),
    startedAt: r.meta.startedAt,
    mode: r.meta.mode,
    level: r.meta.level,
    you: r.meta.you,
    result: r.meta.result,
    ...(r.meta.resigned ? { resigned: true } : {}),
    turns: r.moves.length,
    herSaid: r.talk.filter((t) => t.who === "her").length,
    youAsked: r.talk.filter((t) => t.who === "you").length,
    reviewed: !!r.review && (!!r.review.summary || Object.keys(r.review.points).length > 0),
    ...(r.meta.debug ? { debug: true as const } : {}),
  };
}

function writeJson(file: string, data: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  // 先写到旁边再换名：写到一半关掉不会留下半个文件
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data));
  renameSync(tmp, file);
}

/** 读不出来的索引改名放到一边（挪不动就算了：反正马上用重建的盖掉）。 */
function asideIndex(file: string, now: () => number) {
  try {
    renameSync(file, `${file}.bad-${now()}`);
  } catch {
    // 挪不动
  }
}

export interface RecordsOptions {
  now?: () => number;
  rng?: () => number;
  keep?: number;
  flushMs?: number;
  /** 这一局是不是封着（还要接着下）：清旧记录时不删。 */
  sealed?: (id: string) => boolean;
  /** 写失败时（磁盘满了这类）。 */
  onError?: (e: unknown) => void;
}

export class Records {
  readonly dir: string;
  private readonly now: () => number;
  private readonly rng: () => number;
  private readonly keep: number;
  private readonly flushMs: number;
  private readonly sealed: (id: string) => boolean;
  private readonly onError: (e: unknown) => void;
  private rows: IndexRow[];
  private timer: ReturnType<typeof setTimeout> | null = null;
  current: GameRecord | null = null;

  constructor(dir: string, opts: RecordsOptions = {}) {
    this.dir = dir;
    this.now = opts.now ?? Date.now;
    this.rng = opts.rng ?? Math.random;
    this.keep = opts.keep ?? KEEP;
    this.flushMs = opts.flushMs ?? FLUSH_MS;
    this.sealed = opts.sealed ?? (() => false);
    this.onError = opts.onError ?? (() => {});
    this.rows = this.readIndex();
  }

  private get indexFile() {
    return join(this.dir, "index.json");
  }

  /** 记录 id 对应的文件（id 不对回 null，别的路径一概不碰）。 */
  fileOf(id: string): string | null {
    const m = ID.exec(id);
    return m ? join(this.dir, `${m[1]}-${m[2]}`, `${id}.json`) : null;
  }

  /**
   * 读索引。读不出来（坏了、被删了）不能回空：下一局 begin() 一写，索引只剩一行，以前的局从棋录里消失、文件留着永远清不掉。
   * 坏的那份改名放到一边（index.json.bad-<时间>），再从各月文件夹里的对局文件重建一份、马上写回。
   */
  private readIndex(): IndexRow[] {
    if (existsSync(this.indexFile)) {
      try {
        const raw = JSON.parse(readFileSync(this.indexFile, "utf8")) as { rows?: IndexRow[] };
        if (Array.isArray(raw?.rows)) return raw.rows.filter((r) => r && typeof r.id === "string" && ID.test(r.id));
      } catch {
        // 下面重建
      }
      asideIndex(this.indexFile, this.now);
    }
    const rows = this.scanRows();
    if (rows.length) {
      try {
        writeJson(this.indexFile, { v: 1, rows });
      } catch (e) {
        this.onError(e);
      }
    }
    return rows;
  }

  /** 各月文件夹里能读的对局文件 → 索引行，新的在前。 */
  private scanRows(): IndexRow[] {
    const rows: IndexRow[] = [];
    let months: string[];
    try {
      months = readdirSync(this.dir).filter((d) => /^\d{4}-\d{2}$/.test(d));
    } catch {
      return rows;
    }
    for (const m of months) {
      let files: string[];
      try {
        files = readdirSync(join(this.dir, m));
      } catch {
        continue;
      }
      for (const f of files) {
        const id = f.endsWith(".json") ? f.slice(0, -5) : "";
        if (!ID.test(id)) continue;
        const r = this.load(id);
        if (r) rows.push(rowOf(r));
      }
    }
    return rows.sort((a, b) => b.startedAt - a.startedAt);
  }

  /** 开一局：上一局没下一手的扔掉；留最近 keep 局。 */
  begin(meta: Omit<RecordMeta, "result" | "turns" | "startedAt">): GameRecord {
    this.flush();
    if (this.current && this.current.moves.length === 0) this.remove(this.current.id);
    const startedAt = this.now();
    let id = newId(startedAt, this.rng);
    while (this.rows.some((r) => r.id === id)) id = newId(startedAt, this.rng);
    this.current = { id, v: 1, meta: { ...meta, result: null, turns: 0, startedAt }, moves: [], talk: [] };
    this.rows.unshift(rowOf(this.current));
    this.prune();
    this.flush(true);
    return this.current;
  }

  private prune() {
    // 封着的那几局排在 keep 局以外也留着，解了封的下次开局再清
    const old = this.rows.splice(this.keep);
    this.rows.push(...old.filter((r) => this.sealed(r.id)));
    const gone = old.filter((r) => !this.sealed(r.id));
    for (const r of gone) {
      const f = this.fileOf(r.id);
      if (f) rmSync(f, { force: true });
    }
    if (gone.length) this.dropEmptyMonths();
  }

  private dropEmptyMonths() {
    try {
      for (const d of readdirSync(this.dir, { withFileTypes: true })) {
        if (d.isDirectory() && /^\d{4}-\d{2}$/.test(d.name) && readdirSync(join(this.dir, d.name)).length === 0)
          rmSync(join(this.dir, d.name), { recursive: true, force: true });
      }
    } catch {
      // 没有就算了
    }
  }

  private remove(id: string) {
    this.rows = this.rows.filter((r) => r.id !== id);
    const f = this.fileOf(id);
    if (f) rmSync(f, { force: true });
    if (this.current?.id === id) this.current = null;
  }

  /** 这一局改了：2 秒后写。 */
  touch() {
    if (!this.current) return;
    const row = rowOf(this.current);
    const at = this.rows.findIndex((r) => r.id === row.id);
    if (at >= 0) this.rows[at] = row;
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), this.flushMs);
    (this.timer as { unref?: () => void }).unref?.();
  }

  addMove(m: RecordMove) {
    if (!this.current) return;
    this.current.moves.push(m);
    this.current.meta.turns = this.current.moves.length;
    this.touch();
  }

  /** 第 turn 手（从 1 起）的分算完了。 */
  scoreMove(turn: number, score: number, diff: number | null, only = false, pf = false) {
    const m = this.current?.moves[turn - 1];
    if (!m) return;
    m.score = score;
    m.diff = diff;
    if (only) m.only = true;
    if (pf) m.pf = true;
    else delete m.pf;
    this.touch();
  }

  /** 第 turn 手补几项（围棋的战术错个数）。 */
  noteMove(turn: number, extra: Pick<RecordMove, "tactical">) {
    const m = this.current?.moves[turn - 1];
    if (!m) return;
    Object.assign(m, extra);
    this.touch();
  }

  /** 这一局的 meta 补几项（「跟着你」换了一级）。 */
  setMeta(extra: Pick<RecordMeta, "rungs">) {
    if (!this.current) return;
    Object.assign(this.current.meta, extra);
    this.touch();
  }

  /** 悔棋：退到 turn 手。 */
  truncate(turn: number) {
    if (!this.current) return;
    this.current.moves.length = Math.min(this.current.moves.length, Math.max(0, turn));
    this.current.meta.turns = this.current.moves.length;
    this.current.meta.undos = (this.current.meta.undos ?? 0) + 1;
    this.touch();
  }

  addTalk(t: Omit<RecordTalk, "at"> & { at?: number }) {
    if (!this.current || !t.text) return;
    this.current.talk.push({ ...t, at: t.at ?? this.now(), text: t.text.slice(0, 400) });
    this.touch();
  }

  end(result: Result, resigned: boolean, extra: Pick<RecordMeta, "margin" | "dead" | "herResigned" | "reason" | "timeout"> = {}) {
    if (!this.current) return;
    Object.assign(this.current.meta, { result, endedAt: this.now(), ...(resigned ? { resigned: true } : {}), ...extra });
    this.touch();
    this.flush();
  }

  /**
   * 封盘（docs/board-games-ui.md U2）：这一局先放下（写好，不再是「这一局」），返回它的 id；没下一手的也留着（切回来接着下）。
   * 之后别的棋开新局不会把它当成「上一局没下一手」删掉。
   */
  park(): string | null {
    if (!this.current) return null;
    this.flush(true);
    const id = this.current.id;
    this.current = null;
    return id;
  }

  /** 切回封着的那一局：照 id 读回来接着记；读不到、已经下完了的不接（返回 false）。 */
  resume(id: string | null): boolean {
    if (!id) return false;
    this.flush();
    const r = this.load(id);
    if (!r || r.meta.result !== null) return false;
    if (!this.rows.some((row) => row.id === id)) return false;
    this.current = r;
    return true;
  }

  /** 马上写（一局完了、关小窗）。force：这一局没改也写一遍。 */
  flush(force = false) {
    if (this.timer) clearTimeout(this.timer);
    const due = force || this.timer !== null;
    this.timer = null;
    if (!due) return;
    try {
      if (this.current) {
        const row = rowOf(this.current);
        const at = this.rows.findIndex((r) => r.id === row.id);
        if (at >= 0) this.rows[at] = row;
        const f = this.fileOf(this.current.id);
        if (f) writeJson(f, this.current);
      }
      writeJson(this.indexFile, { v: 1, rows: this.rows });
    } catch (e) {
      this.onError(e);
    }
  }

  /** 最近的几局（新的在前）。 */
  list(offset = 0, n = 30): { rows: IndexRow[]; total: number } {
    return { rows: this.rows.slice(offset, offset + n), total: this.rows.length };
  }

  load(id: string): GameRecord | null {
    if (this.current?.id === id) return this.current;
    const f = this.fileOf(id);
    if (!f || !existsSync(f)) return null;
    try {
      const r = JSON.parse(readFileSync(f, "utf8")) as GameRecord;
      return r && r.id === id && Array.isArray(r.moves) && Array.isArray(r.talk) ? r : null;
    } catch {
      return null;
    }
  }

  /** 复盘讲过的存进那一局（以前的局也行）。 */
  saveReview(id: string, review: { summary?: string; point?: [number, string] }) {
    const r = this.load(id);
    if (!r) return;
    r.review ??= { points: {} };
    if (review.summary) r.review.summary = review.summary.slice(0, 400);
    if (review.point) r.review.points[String(review.point[0])] = review.point[1].slice(0, 400);
    const at = this.rows.findIndex((x) => x.id === id);
    if (at >= 0) this.rows[at] = rowOf(r);
    if (r === this.current) this.touch();
    else {
      try {
        const f = this.fileOf(id);
        if (f) writeJson(f, r);
        writeJson(this.indexFile, { v: 1, rows: this.rows });
      } catch (e) {
        this.onError(e);
      }
    }
  }

  /**
   * 放回一局（棋谱本里的副本，对局记录里删了、清了的）：写回那个月的文件夹、按开局时间插进目录。已经有了回 true 不动。
   * 不在这里删更早的：下一次开局时照常只留最近 keep 局（放回来的老局可能又被删掉，棋谱本里的副本还在，能再放回来）。
   */
  restore(r: GameRecord): boolean {
    if (!ID.test(r.id)) return false;
    if (this.load(r.id)) return true;
    const f = this.fileOf(r.id);
    if (!f) return false;
    try {
      writeJson(f, r);
      const row = rowOf(r);
      this.rows = this.rows.filter((x) => x.id !== r.id);
      const at = this.rows.findIndex((x) => x.startedAt < row.startedAt);
      this.rows.splice(at < 0 ? this.rows.length : at, 0, row);
      writeJson(this.indexFile, { v: 1, rows: this.rows });
      return true;
    } catch (e) {
      this.onError(e);
      return false;
    }
  }

  /** 「清掉对局记录」：全删（正在下的这一局留着，从头记）。 */
  clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const keep = this.current;
    this.rows = [];
    try {
      for (const d of existsSync(this.dir) ? readdirSync(this.dir) : []) rmSync(join(this.dir, d), { recursive: true, force: true });
    } catch (e) {
      this.onError(e);
    }
    if (keep) {
      this.rows.unshift(rowOf(keep));
      this.flush(true);
    }
  }
}
