// web/play/index.js 的类型（测试用）。
import type { GameEntry } from "../games/index.js";

export const LEVEL_NAME: Record<"easy" | "normal" | "hard" | "adaptive", string>;
export const UNDOS: Record<string, number | null>;
export const MIN_THINK_MS: number;
export const SAFE_PCT: number;
export const SWITCH_DELAY: number;
export function sealOf(result: { result: "you" | "her" | "draw" } | null | undefined): string;

export interface PlayHooks<R = unknown> {
  gen(): number;
  moves(): number;
  ended(): boolean;
  blocked(waiting: boolean): boolean;
  next(raws: (R | undefined)[]): number;
  analyze(k: number, done: (raw: R) => void): () => void;
  emit(k: number, before: R, after: R | null): void;
  dropStale?: boolean;
  clockOn(): boolean;
  held(): boolean;
  blitzMs(): number | import("../timing.js").LimitSpec;
  timeUp?(): void;
}

type SetBtn = (el: unknown, label: string, o?: Record<string, unknown>) => void;

export interface Play<R = unknown> {
  kind: string;
  an: {
    raws: (R | undefined)[];
    waiters: { k: number; fn(raw: R): void }[];
    emitted: Set<number>;
    running: { k: number; cancel(): void } | null;
    schedule(): void;
    stop(): void;
    reset(): void;
    cut(n: number, o?: { keepWaiters?: boolean }): void;
    got(k: number, raw: R): void;
    when(k: number, fn: (raw: R) => void): void;
    emit(k: number): void;
    carry(raws: (R | undefined)[] | undefined, n: number): void;
    seen(n: number): void;
  };
  clock: { left: number | null; stop(): void; pause(): void; resume(): void; start(ms: number | import("../timing.js").LimitSpec): void; hold(ms: unknown): void; moved(): void; turn(you: boolean): void; readonly persistent: boolean };
  syncClock(): void;
  levels(prefs: Record<string, unknown>, o: { mode: string; primer?: boolean; branch?: boolean }): { level: string; shownLevel: string | null; guideOwn: boolean };
  rungs(o: { level: string; mode: string; guideOwn: boolean; plan: { rung?: string; guide?: string } | null; fallback: string | null }): { gameRung: string | null; guideRung: string | null };
  leaveLevel(prefs: Record<string, unknown>, o: { plan: { rung?: string; guide?: string } | null; fallback: string | null; size?: number }): { level: string; gameRung: string | null };
  undosLeft(o: { mode: string; level: string; lockUndo: boolean; used: number; bonus?: number }): number | null;
  levelLine(o: { guide: boolean; level: string; guideLevel?: string; name?: string | null }): string;
  renderActs(a1: unknown, a2: unknown, a3: unknown, setBtn: SetBtn, s: Record<string, unknown>): void;
  branchActs(a1: unknown, a2: unknown, a3: unknown, setBtn: SetBtn, s: { undoLabel?: string; undo: Record<string, unknown>; hint: Record<string, unknown>; over: boolean }): void;
  act(k: number, s: { started: boolean; over: boolean; primer: boolean; guide: boolean }, f: { takeBack(): void; hint(): void; resign(): void }): "review" | "new" | null;
  branchAct(k: number, over: boolean, f: { takeBack(): void; hint(): void; backToReview?(): void }): null;
  freezeCommon(s: Record<string, unknown>): Record<string, unknown>;
  thawCommon(s: Record<string, unknown>, o: { fallback: string | null }): Record<string, any>;
  newMemory(): unknown;
}

/** 先别算的那一下过去了（新局页开局时棋盘滑完）：ctx.analysisHeld 挡下的分析接着算。 */
export function resumeAnalysis(): void;
export function createPlay<R = unknown>(game: GameEntry, ctx: { render(): void; busy(): boolean; tick?(): void; analysisHeld?(): boolean }, hooks: PlayHooks<R>): Play<R>;
/** 等效果层上那一下播完再做；her、analysis 各等各的。回 true：排上了，先别做。 */
export function createFxWait(left: () => number): (who: "her" | "analysis", fn: () => void) => boolean;
