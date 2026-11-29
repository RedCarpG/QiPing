// 页面算好的一手的分析（web/gomoku-analysis.js 算的数），插件这边查一遍范围再用（docs/minigames-ai.md §3.2）：
// 坐标是 0–224 的格子号、分数是整数、形是几个固定的词。拼给模型的字在 talk-text.ts。

export const CELLS = 225;
export const LABELS = ["five", "block-four", "open4", "four-three", "block-three", "double-three", "four", "three", "block", "build"] as const;
export type Label = (typeof LABELS)[number];
/** 刚下的这一手做成了这些：算「好棋」的形。 */
export const STRONG_LABELS: readonly Label[] = ["open4", "four-three", "double-three"];
export const SHAPES = ["open4", "four", "open3", "three"] as const;
export type ThreatShape = (typeof SHAPES)[number];
export const NOTES = ["five", "win", "lose", "forced", "search", "easy", "none", "guide"] as const;
export type HerNote = (typeof NOTES)[number];

export interface Suggestion {
  cell: number;
  label: Label;
}

/** 一条线上的威胁：dir 0 横、1 竖、2 左上到右下、3 左下到右上。 */
export interface Threat {
  who: "you" | "her";
  dir: number;
  stones: number[];
  shape: ThreatShape;
  five: number[];
  open4: number[];
  four: number[];
}

/** 第 turn 手（从 1 起）的分析：score 是下了以后的局势分（正数对主人有利，−100–100）。 */
export interface Ply {
  turn: number;
  cell: number;
  by: "you" | "her";
  /** 下之前的局势分。 */
  before: number;
  score: number;
  /** 你的这一手比最好的一手差多少（她的手是 null）。 */
  diff: number | null;
  /** 下之前给下的那一方的推荐（你那一手的「该下哪」）。 */
  best: Suggestion[];
  /** 现在该下的那一方的推荐。 */
  next: Suggestion[];
  /** 这一手做成了什么、挡住了什么。 */
  label: Label;
  /** 她这一手搜索的结论（她的手才有）。 */
  note?: HerNote;
  /** 下了以后盘面上的威胁。 */
  threats: Threat[];
  /** 下了以后主人能做成活三的点（最多 4 个）。 */
  threes: number[];
  /** 只有这一步能下（挡对方的冲四；「跟着你」的水平分不算这一手）。 */
  only?: true;
}

const int = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : null;
const cell = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < CELLS ? v : null);
const cells = (v: unknown, max: number): number[] =>
  Array.isArray(v)
    ? v
        .map(cell)
        .filter((c): c is number => c !== null)
        .slice(0, max)
    : [];
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null;

function suggestions(v: unknown): Suggestion[] {
  if (!Array.isArray(v)) return [];
  const out: Suggestion[] = [];
  for (const s of v.slice(0, 3)) {
    const c = cell((s as Suggestion)?.cell);
    const label = oneOf(LABELS, (s as Suggestion)?.label);
    if (c !== null && label) out.push({ cell: c, label });
  }
  return out;
}

function threatList(v: unknown): Threat[] {
  if (!Array.isArray(v)) return [];
  const out: Threat[] = [];
  for (const raw of v.slice(0, 12)) {
    const t = raw as Partial<Threat>;
    const who = t?.who === "you" || t?.who === "her" ? t.who : null;
    const dir = int(t?.dir, 0, 3);
    const shape = oneOf(SHAPES, t?.shape);
    const stones = cells(t?.stones, 6);
    if (!who || dir === null || !shape || stones.length < 2) continue;
    out.push({ who, dir, stones, shape, five: cells(t.five, 4), open4: cells(t.open4, 4), four: cells(t.four, 6) });
  }
  return out;
}

/** 页面发来的一手的分析；不对的回 null。 */
export function parsePly(raw: unknown): Ply | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const turn = int(m.turn, 1, CELLS);
  const c = cell(m.cell);
  const by = m.by === "you" || m.by === "her" ? m.by : null;
  const before = int(m.before, -100, 100);
  const score = int(m.score, -100, 100);
  const label = oneOf(LABELS, m.label) ?? "build";
  if (turn === null || c === null || !by || before === null || score === null) return null;
  const diff = by === "you" ? int(m.diff, 0, 200) : null;
  const note = by === "her" ? (oneOf(NOTES, m.note) ?? undefined) : undefined;
  return {
    turn,
    cell: c,
    by,
    before,
    score,
    diff,
    best: suggestions(m.best),
    next: suggestions(m.next),
    label,
    ...(note ? { note } : {}),
    threats: threatList(m.threats),
    threes: cells(m.threes, 4),
    ...(m.only === true ? { only: true as const } : {}),
  };
}

// ── 指导局里你用了什么帮助（docs/board-games/coaching.md §3.9、decisions.md §12 第 2、3 条）：三种棋同一套名字 ──────

/**
 * 页面在你落子时报的（上一手落子以后到这一手落子之间用过的都算这一手的）：
 * hint 要了提示、why 被拦以后问了「为什么？」、threats 看了威胁（象棋开着 T；五子棋落在她画着的威胁点上）、
 * confirm 被拦了但坚持走（不算用了帮助）、retracted 被拦以后收回改走、followed 走的就是她标的那一手、undo 悔棋以后重下。
 */
export const HELP_KINDS = ["hint", "why", "threats", "confirm", "retracted", "followed", "undo"] as const;
export type HelpKind = (typeof HELP_KINDS)[number];
/** 这一手用没用帮助（confirm 只是被拦过、照样走了，不算）。 */
export const aidedBy = (help: readonly string[] | undefined) => !!help?.some((h) => h !== "confirm");
/** 页面报的 help：只留认得的、去重。 */
export function parseHelp(v: unknown): HelpKind[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((h): h is HelpKind => (HELP_KINDS as readonly unknown[]).includes(h)))];
}
/** 给模型看的：每样帮助怎么说。 */
export const HELP_TEXT: Record<HelpKind, string> = {
  hint: "要了提示",
  why: "问了「为什么」",
  threats: "看了威胁",
  confirm: "",
  retracted: "被她拦下以后收回、换了一步",
  followed: "下的就是她标出来的那一手",
  undo: "悔棋以后重下",
};
