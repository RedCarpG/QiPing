/** 一种棋的登记（web/games/<棋种>/index.js）。规则、引擎这几份是原模块的命名空间，类型看各自的 .d.ts。 */
export interface GameEntry {
  id: string;
  /** 界面上的全名（「象棋」）、签上的一个字（「象」）。 */
  name: string;
  char: string;
  /** 执子那一行：执先走的、执后走的。 */
  sides: { first: string; second: string };
  /** 记谱单位：「手」「步」；一手怎么说：「下」「走」。 */
  unit: string;
  verb: string;
  /** 棋盘的三个开关（§3.3）：子在交叉点上还是格子里、落子还是选子再走、点在子上看不清时换成圈。size：几路；reset：再来一局时盘上的子收回罐里（sweep）还是滑回开局的位置（home）。 */
  board: { kind: "points" | "squares"; input: "place" | "select-target" | "select-path"; markShape: "dot" | "ring"; size(prefs?: Record<string, unknown>): number; reset: "sweep" | "home" };
  /** 启蒙那一格是哪个玩法：残局（puzzle）还是启蒙（primer）。 */
  practice: "puzzle" | "primer";
  /** 启蒙那一格是启蒙的棋，另外还有「残局」。 */
  puzzle?: boolean;
  /** 新局笺上多出来的玩法（象棋的揭棋）。 */
  extraModes: string[];
  /** 新局笺：细则里这种棋自己那一行（goSet 路数 · 让子、xqHc 让子）；指点局里还出的花样（五子棋连珠禁手）。 */
  sheet: { set: "goSet" | "xqHc" | null; guideVariants: "renju" | null };
  /** 试音、落子的声音。 */
  cue: string;
  /** 新局笺上的设置是不是让子局；执子那一行点不了时底下那一句。 */
  handicap(prefs: Record<string, unknown>): boolean;
  handicapNote(prefs: Record<string, unknown>, mode?: string): string;
  /** 新局笺标题后面那一行小字（side 是 sideOf 算好的执子）。 */
  line(prefs: Record<string, unknown>, side: string): string;
  /** 对弈怎么下（笺头小字、「对弈」的悬停）。 */
  playTip: string;
  /** 复盘页有哪几样：记谱、再想一手、争一手、亲手下。 */
  review: { moves: boolean; retry: boolean; contest: boolean; hand: boolean; analyze: boolean };
  /** 对局记录那一行打头的（「围棋 9 路 · 」，五子棋不写）。 */
  recordHead(meta: Record<string, unknown>): string;
  /** 对局记录能导出棋谱。 */
  canExport: boolean;
  rules: Record<string, unknown>;
  engine: Record<string, unknown>;
  analysis: Record<string, unknown>;
  exporter: Record<string, unknown>;
  reviewText?: Record<string, unknown>;
  /** 启蒙：题库、判题（没有启蒙的是 null）。 */
  primer: { bank: Record<string, any>; Puzzle: any; hintOf: (...a: any[]) => any; demoOf: (...a: any[]) => any } | null;
  journey: { rules: Record<string, unknown>; level: Record<string, unknown>; her: Record<string, unknown> } | null;
  /** 规则花样（docs/shared-layer-plan.md §5，象棋的在 web/games/xiangqi/variants.js）：新局笺细则里的开关、游历的卡、对局记录都引用它。没有的棋不写。 */
  variants?: { id: string; name: string; for: string[]; sheet?: { pref: string; id: string; on: string; off: string }; engines: string[] }[];
  [more: string]: unknown;
}

export const GAMES: GameEntry[];
export const GAME: Record<string, GameEntry>;
export const KINDS: string[];
export function gameEntry(k: string | null | undefined): GameEntry;
export function registerGame(g: GameEntry): GameEntry;
