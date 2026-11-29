// 象棋引擎的 UCI 文字和插件里的数互相换（docs/xiangqi.md §2.5，X4）：着法（ICCS，h2e2，和 UCI 一样）、局面（起始 FEN + 着法）、
// info 行（depth、multipv、score cp / mate、wdl、pv）→ 分析用的 raw（web/xiangqi-analysis.js 的 Raw：从轮到的一方看）。
// 只有纯函数，不碰进程（进程在 src/pikafish.ts）。

import { MATE } from "../web/xiangqi-engine.js";
import { Game, iccs, parseIccs } from "../web/xiangqi-rules.js";
import type { Raw } from "../web/xiangqi-analysis.js";

/**
 * Pikafish 的 cp 换成自带引擎的分要乘的数（自带引擎：兵 100、马 400、车 900）。
 * **没校准**（云端没有 Pikafish）：先按 1 用，阈值（亏了 60、大错 250）照旧；在你电脑上用 bench/pikafish-scale.mjs 量一遍再改。
 */
export const PIKA_CP = 1;

/** 着法 → UCI（h2e2）。 */
export const toUci = (m: number): string => iccs(m);

/** UCI → 着法；认不出的回 -1。 */
export function fromUci(text: string): number {
  return /^[a-i][0-9][a-i][0-9]$/.test(text) ? parseIccs(text) : -1;
}

/** position 命令：起始 FEN + 着法（引擎自己按着法记重复局面）。 */
export function positionCmd(startFen: string, moves: readonly number[]): string {
  return `position fen ${startFen.trim()}${moves.length ? ` moves ${moves.map(toUci).join(" ")}` : ""}`;
}

/** 照规则把着法走一遍（走不通的回 null）：插件不信页面报来的局面。 */
export function replay(startFen: string, moves: readonly number[]): Game | null {
  let g: Game;
  try {
    g = new Game({ fen: startFen });
  } catch {
    return null;
  }
  for (const m of moves) if (!g.play(m)) return null;
  return g;
}

/** 一行 info 里的东西（没有的不写）。 */
export interface UciInfo {
  depth?: number;
  multipv?: number;
  cp?: number;
  mate?: number;
  /** 千分之几：胜、和、负（轮到的一方看）。 */
  wdl?: [number, number, number];
  nodes?: number;
  pv?: string[];
  /** 这一行是 lowerbound / upperbound（不准的分，不用）。 */
  bound?: boolean;
}

/** 解析一行 `info …`；不是 info 或者只是 `info string` 的回 null。 */
export function parseInfo(line: string): UciInfo | null {
  const t = line.trim().split(/\s+/);
  if (t[0] !== "info" || t[1] === "string") return null;
  const out: UciInfo = {};
  for (let i = 1; i < t.length; i++) {
    const k = t[i];
    const num = (j: number) => {
      const v = Number(t[j]);
      return Number.isFinite(v) ? v : undefined;
    };
    if (k === "depth") out.depth = num(++i);
    else if (k === "multipv") out.multipv = num(++i);
    else if (k === "nodes") out.nodes = num(++i);
    else if (k === "score") {
      const kind = t[++i];
      const v = num(++i);
      if (kind === "cp" && v !== undefined) out.cp = v;
      else if (kind === "mate" && v !== undefined) out.mate = v;
      if (t[i + 1] === "lowerbound" || t[i + 1] === "upperbound") {
        out.bound = true;
        i++;
      }
    } else if (k === "wdl") {
      const w = num(i + 1);
      const d = num(i + 2);
      const l = num(i + 3);
      if (w !== undefined && d !== undefined && l !== undefined) out.wdl = [w, d, l];
      i += 3;
    } else if (k === "pv") {
      out.pv = t.slice(i + 1);
      break;
    } else if (k === "seldepth" || k === "time" || k === "nps" || k === "hashfull" || k === "tbhits" || k === "currmovenumber" || k === "currmove") i++;
  }
  return out;
}

/** UCI 的 mate N（N 步杀，正的是轮到的一方杀对方）→ 自带引擎的分（MATE − 层数）。 */
export function mateScore(n: number): number {
  if (n > 0) return MATE - (2 * n - 1);
  if (n < 0) return -(MATE - 2 * -n);
  return -MATE;
}

/** 一行的分（自带引擎的尺度，轮到的一方看）。 */
export function scoreOf(i: UciInfo, scale = PIKA_CP): number | null {
  if (i.mate !== undefined) return mateScore(i.mate);
  if (i.cp !== undefined) return Math.round(i.cp * scale);
  return null;
}

/**
 * 一次 go 的 info 行 → raw：每个 multipv 取最深、不是 bound 的那一行；best 按分排（最多 5 个）；pv 是第一条的主变（最多 8 步）。
 * legal：规则（§1.3）许可的着法；引擎推荐的不在里面就去掉（长将长捉它判得和我们不一样时取下一个）。全被去掉了回 null。
 */
export function rawOf(infos: readonly UciInfo[], legal?: ReadonlySet<number>, scale = PIKA_CP): (Raw & { wdl?: [number, number, number] }) | null {
  const lines = new Map<number, UciInfo>();
  for (const i of infos) {
    if (i.bound || !i.pv?.length || scoreOf(i, scale) === null) continue;
    const k = i.multipv ?? 1;
    const was = lines.get(k);
    if (!was || (i.depth ?? 0) >= (was.depth ?? 0)) lines.set(k, i);
  }
  const ok = (m: number) => m >= 0 && (!legal || legal.has(m));
  const rows = [...lines.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, i]) => ({ i, move: fromUci(i.pv![0]), score: scoreOf(i, scale)! }))
    .filter((r) => ok(r.move));
  // 没有能用的 info（只回了 bestmove、或者推荐的都被规则禁了）：分不知道，不给（退回自带引擎）
  if (!rows.length) return null;
  rows.sort((a, b) => b.score - a.score);
  const top = rows[0];
  const pv: number[] = [];
  for (const s of top.i.pv!.slice(0, 8)) {
    const m = fromUci(s);
    if (m < 0) break;
    pv.push(m);
  }
  return {
    score: top.score,
    mate: top.i.mate ?? 0,
    depth: Math.min(...rows.map((r) => r.i.depth ?? 0)),
    best: rows.slice(0, 5).map((r) => ({ move: r.move, score: r.score })),
    pv,
    ...(top.i.wdl ? { wdl: top.i.wdl } : {}),
  };
}

/** `id name Pikafish <日期>` → { name, version }。 */
export function parseId(line: string): { name: string; version: string } | null {
  const m = /^id name\s+(.+?)\s*$/.exec(line.trim());
  if (!m) return null;
  const full = m[1].slice(0, 80);
  const v = /(\d{4}-\d{2}-\d{2}|dev-[\w-]+|\d+(?:\.\d+)+)/.exec(full);
  return { name: full, version: v ? v[1] : "" };
}
