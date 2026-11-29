// 棋风笔记（docs/minigames-ai.md §3.8）：插件数据文件夹里 style.json，只在本机。
// 最近 20 局的几样数（胜负、手数、大错、好棋、漏看的是哪条线、开局落在天元哪一边），开局时拼成两三行给她（talk 的 state 里）。
// 默认不写进长期记忆（设置里能开：开了一周写一句小结，要插件有长期记忆的权限）。

import { existsSync, readFileSync } from "node:fs";
import { writeJsonAtomic } from "./json-file.js";
import type { Ply } from "./plies.js";
import type { Level, Mode } from "./talk-text.js";

export const KEEP_GAMES = 20;
const DIR_NAME = ["横线", "竖线", "左上到右下的斜线", "左下到右上的斜线"];

/** 漏看的一次：哪条线、什么形。 */
export interface Missed {
  dir: number;
  shape: "活三" | "冲四";
}

export interface StyleGame {
  at: number;
  mode: Mode;
  level: Level;
  you: "black" | "white";
  result: "you" | "her" | "draw";
  turns: number;
  undos: number;
  blunders: number;
  goods: number;
  missed: Missed[];
  /** 你前 3 手落在天元哪一边（右下、左上……）；都在天元上是 undefined。 */
  side?: string;
}

/** 象棋的一局（docs/xiangqi.md §3.5）。 */
export interface XqStyleGame {
  at: number;
  mode: Mode;
  level: Level;
  you: "red" | "black";
  result: "you" | "her" | "draw";
  /** 怎么完的：将死、困毙、认输……（xiangqi-rules.js 的 Reason）。 */
  reason: string;
  rounds: number;
  blunders: number;
  /** 你大错的是哪一类（XQ_SLIPS 的键）。 */
  slips: string[];
  /** 开局：你执红的第一步、执黑应的第一步（XQ_OPENING 的键）。 */
  opening?: string;
  /** 开局名（开局库认得的那一路，X3：「中炮对屏风马」）；让子局、一步都没进库的没有。 */
  name?: string;
  handicap: string;
}

/** 大错的种类 → 笔记里的说法。 */
export const XQ_SLIPS: Record<string, string> = {
  mate: "漏看她的杀",
  missed: "错过了自己的杀",
  hang: "白送大子",
  tactic: "漏看她的抽将、捉双",
  chase: "漏看她的捉子",
  other: "算漏了",
};
/** 开局的种类 → 说法。 */
export const XQ_OPENING: Record<string, string> = {
  center: "中炮",
  bishop: "飞相",
  pawn: "仙人指路",
  knight: "起马",
  "b-cannon": "架中炮对攻",
  "b-knight": "跳马应",
  "b-pawn": "挺卒应",
  "b-bishop": "飞象应",
  other: "别的开局",
};

export interface StyleData {
  v: 1;
  games: StyleGame[];
  /** 象棋另记（最近 20 局）。 */
  xiangqi?: XqStyleGame[];
  /** 上次写进长期记忆的时间。 */
  memoryAt?: number;
}

export const emptyStyle = (): StyleData => ({ v: 1, games: [] });

export function loadStyle(file: string): StyleData {
  try {
    if (!existsSync(file)) return emptyStyle();
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<StyleData>;
    return {
      v: 1,
      games: Array.isArray(raw.games) ? raw.games.slice(-KEEP_GAMES) : [],
      ...(Array.isArray(raw.xiangqi) ? { xiangqi: raw.xiangqi.filter((g) => g && typeof g === "object").slice(-KEEP_GAMES) } : {}),
      ...(typeof raw.memoryAt === "number" ? { memoryAt: raw.memoryAt } : {}),
    };
  } catch {
    return emptyStyle();
  }
}

export function saveStyle(file: string, data: StyleData) {
  writeJsonAtomic(file, data, 1);
}

export function addGame(data: StyleData, game: StyleGame): StyleData {
  data.games.push(game);
  if (data.games.length > KEEP_GAMES) data.games.splice(0, data.games.length - KEEP_GAMES);
  return data;
}

/** 你大错的那一手漏看的是哪条线：最好的一手落在她的哪条威胁上（下之前那一手的分析里的威胁）。 */
export function missedOf(prev: Ply | undefined, ply: Ply): Missed | null {
  const best = ply.best[0];
  if (!prev || !best) return null;
  for (const t of prev.threats) {
    if (t.who !== "her") continue;
    if (t.shape === "open3" && (t.open4.includes(best.cell) || t.four.includes(best.cell))) return { dir: t.dir, shape: "活三" };
    if ((t.shape === "four" || t.shape === "open4") && t.five.includes(best.cell)) return { dir: t.dir, shape: "冲四" };
  }
  return null;
}

/** 你前 3 手落在天元的哪一边（棋盘上的上下左右：行号大的是上）。 */
export function sideOf(cells: number[]): string | undefined {
  const count: Record<string, number> = {};
  for (const c of cells) {
    const x = (c % 15) - 7;
    const y = Math.floor(c / 15) - 7;
    if (!x && !y) continue;
    const name = `${y < 0 ? "上" : y > 0 ? "下" : ""}${x < 0 ? "左" : x > 0 ? "右" : ""}`;
    const key = name.length === 2 ? name[1] + name[0] : name; // 「右下」「左上」的说法
    count[key] = (count[key] ?? 0) + 1;
  }
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  return best?.[0];
}

/** 拼给她的几行（最多 3 行；没几局时少写）。 */
export function notesLines(data: StyleData): string[] {
  const recent = data.games.slice(-10);
  if (!recent.length) return [];
  const lines: string[] = [];
  const missed = recent.flatMap((g) => g.missed);
  if (missed.length >= 2) {
    const by = new Map<string, number>();
    for (const m of missed) by.set(`${m.dir}|${m.shape}`, (by.get(`${m.dir}|${m.shape}`) ?? 0) + 1);
    const [key, n] = [...by.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n >= 2) {
      const [dir, shape] = key.split("|");
      lines.push(`主人常漏看${DIR_NAME[Number(dir)]}上的${shape}（${recent.length} 局 ${n} 次）`);
    }
  }
  const sides = recent.map((g) => g.side).filter((s): s is string => !!s);
  if (sides.length >= 3) {
    const count = new Map<string, number>();
    for (const s of sides) count.set(s, (count.get(s) ?? 0) + 1);
    const [side, n] = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n >= Math.ceil(sides.length / 2)) lines.push(`喜欢开局下天元${side}`);
  }
  const w = recent.filter((g) => g.result === "you").length;
  const l = recent.filter((g) => g.result === "her").length;
  const d = recent.length - w - l;
  lines.push(`最近 ${recent.length} 局 ${w} 胜 ${l} 负${d ? ` ${d} 和` : ""}`);
  const older = data.games.slice(-20, -10);
  if (older.length >= 5 && lines.length < 3) {
    const avg = (gs: StyleGame[]) => gs.reduce((s, g) => s + g.blunders, 0) / gs.length;
    const a = avg(recent);
    const b = avg(older);
    if (Math.abs(a - b) >= 0.3) lines.push(`这 ${recent.length} 局平均每局大错 ${a.toFixed(1)} 次，比之前${a < b ? "少" : "多"}了`);
  }
  return lines.slice(0, 3);
}

/** 一周一次写进长期记忆的一句话小结（开了「棋风笔记告诉她的长期记忆」才用）。 */
export function weeklySummary(data: StyleData, now: number): string | null {
  const week = data.games.filter((g) => now - g.at < 7 * 86_400_000);
  if (week.length < 3) return null;
  const lines = notesLines({ v: 1, games: week });
  return `和主人下五子棋（这一周 ${week.length} 局）：${lines.join("；")}。`.slice(0, 120);
}

// ── 象棋（docs/xiangqi.md §3.5）─────────────────────────────

export function addXqGame(data: StyleData, game: XqStyleGame): StyleData {
  const list = (data.xiangqi ??= []);
  list.push(game);
  if (list.length > KEEP_GAMES) list.splice(0, list.length - KEEP_GAMES);
  return data;
}

/** 象棋拼给她的几行（最多 3 行）：爱下的开局、常犯的错、最近几局的胜负。 */
export function xqNotesLines(data: StyleData): string[] {
  const recent = (data.xiangqi ?? []).slice(-10);
  if (!recent.length) return [];
  const lines: string[] = [];
  const top = (keys: string[]) => {
    const count = new Map<string, number>();
    for (const k of keys) count.set(k, (count.get(k) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0];
  };
  for (const side of ["red", "black"] as const) {
    const games = recent.filter((g) => g.you === side);
    // 开局名（X3）：同一路下得多的先说名字；没有再说第一步是哪一类
    const names = games.filter((g) => g.name).map((g) => g.name!);
    const n = names.length >= 3 ? top(names) : undefined;
    if (n && n[1] >= 3 && n[1] >= Math.ceil(names.length / 2)) {
      lines.push(`主人执${side === "red" ? "红" : "黑"}常下「${n[0]}」（${games.length} 局 ${n[1]} 次）`);
      continue;
    }
    const ops = games.filter((g) => g.opening && g.opening !== "other").map((g) => g.opening!);
    const t = ops.length >= 3 ? top(ops) : undefined;
    if (t && t[1] >= Math.ceil(ops.length / 2)) lines.push(`主人执${side === "red" ? "红爱下" : "黑爱"}${XQ_OPENING[t[0]] ?? t[0]}（${games.length} 局 ${t[1]} 次）`);
  }
  const slips = recent.flatMap((g) => g.slips);
  const t = slips.length >= 2 ? top(slips) : undefined;
  if (t && t[1] >= 2) lines.push(`常${(XQ_SLIPS[t[0]] ?? t[0]).replace(/^常/, "")}（${recent.length} 局 ${t[1]} 次）`);
  const w = recent.filter((g) => g.result === "you").length;
  const l = recent.filter((g) => g.result === "her").length;
  const d = recent.length - w - l;
  lines.push(`最近 ${recent.length} 局象棋 ${w} 胜 ${l} 负${d ? ` ${d} 和` : ""}`);
  return lines.slice(-3);
}

