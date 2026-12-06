// 一局下着时后台记的状态（Live、GoLive）和「跟着你」数你下了几手算数的（countedUpTo、yourMovesOf、goYourMoves）。

import type { GuideFacts } from "./ledger.js";

import type { TalkMark } from "./talk-pace.js";

import { CONFIGS, GOMOKU_CONFIG, type KindConfig, type LevelKind, type Segment, type YourMove } from "./level.js";

import type { MomentState } from "./moments.js";
import { aidedBy } from "./plies.js";

import type { GoMomentState } from "./go-moments.js";
import type { GoView } from "./go-talk-text.js";
import { goObservation, type GoTalkState } from "./go-guide.js";
import type { GoPly, GoRaw } from "../web/go-analysis.js";

import type { XqAdapt } from "./xiangqi.js";

import type { Missed } from "./style-notes.js";

import type { GameView } from "./talk-text.js";

import type { AdaptGame } from "./consts.js";

// ── 接起来 ─────────────────────────────

export interface Live {
  view: GameView;
  herColor: "black" | "white";
  moments: MomentState;
  missed: Missed[];
  blunders: number;
  goods: number;
  /** 指导里拦了几次。 */
  intercepts: number;
  /** 指导：被拦下以后收回、改下的那一手没问题的次数；照提示挡掉了她的必胜；没用帮助下出了好棋（§3.9）。 */
  guideFacts: GuideFacts;
  /** 最新的那一句，可能还没冒出来（src/talk-pace.ts：新的顶掉、过时撤掉）。 */
  pending: TalkMark | null;
  /** 你最近几手的时间（判下得快，src/talk-pace.ts）。 */
  yours?: number[];
  /** 终局以后的局面（src/talk-pace.ts）。 */
  ended?: import("./talk-pace.js").EndedCtx;
  over: boolean;
  undoSaid: boolean;
  /** 复盘里「从这里接着下」接着下的（指导，不算成绩、不进对局记录、不交代给她）。 */
  branch: boolean;
  /** 争一手「亲手下」的那一盘（branch 的一种）：她一路不说话。 */
  hand?: boolean;
  /** 「跟着你」（docs/adaptive-level.md §4.7）：她用过的几段、试探局的检查点做过哪几个、换了几次、等页面换的那一级、往上换过没有。 */
  adapt?: AdaptLive;
}

export type AdaptLive = XqAdapt & { segments: Segment[] };

/** 有「跟着你」的棋（围棋只有 9 路，水平分存在 go9）。 */
export const ADAPT_GAMES: AdaptGame[] = ["gomoku", "xiangqi", "go"];
export const ADAPT_CONFIG: Record<AdaptGame, KindConfig> = { gomoku: GOMOKU_CONFIG, xiangqi: CONFIGS.xiangqi!, go: CONFIGS.go9! };
/** 水平分存在 level.json 的哪一种（围棋按路数分开，只有 9 路有梯子）。 */
export const levelKind = (k: AdaptGame): LevelKind => (k === "go" ? "go9" : k);

/**
 * 试探局的检查点「你的第 cp 手」到了没有：五子棋数你的子；象棋数你出了开局库以后的步（§4.7）。
 * 到了回这几手在 mine 里到哪（slice 的终点），没到回 −1。
 */
export function countedUpTo(mine: YourMove[], cp: number, kind: AdaptGame): number {
  if (kind !== "xiangqi") return mine.length >= cp ? cp : -1;
  let n = 0;
  for (let k = 0; k < mine.length; k++) {
    if (mine[k].book) continue;
    if (++n === cp) return k + 1;
  }
  return -1;
}

/** 这一局你下的每一手（按先后）：水平分要的下之前局势分、差多少、是不是只有一步。没算完的手停在那儿。 */
export function yourMovesOf(view: GameView): YourMove[] {
  const out: YourMove[] = [];
  const mine = view.you === "black" ? 0 : 1;
  for (let k = mine; k < view.moves.length; k += 2) {
    const p = view.plies[k];
    if (!p) break;
    out.push({ before: p.before, diff: p.diff, ...(p.only ? { only: true } : {}) });
  }
  return out;
}

/**
 * 围棋这一局你下的每一手（水平分要的，§3.6）：下之前的局势分、损失、停一手、有没有战术错；指点局用了帮助的手不算（diff 写 null）。
 * 按顺序，没算完的手停在那儿。
 */
export function goYourMoves(g: { view: GoView; plies: (GoPly | null)[]; help: string[][]; mode: "play" | "guide" }): YourMove[] {
  const out: YourMove[] = [];
  const first = (g.view.handicap ? "white" : "black") === g.view.you ? 0 : 1;
  for (let k = first; k < g.view.moves.length; k += 2) {
    const p = g.plies[k];
    if (!p) break;
    const o = goObservation(p);
    const aided = g.mode === "guide" && aidedBy(g.help[k]);
    out.push({ before: o.before, diff: aided ? null : o.diff, ...(o.only ? { only: true } : {}), ...(o.tactical ? { tac: true } : {}) });
  }
  return out;
}

/** 正在下的一盘围棋（G1：规则、台词、记录；分析是 G2）。 */
export interface GoLive {
  view: GoView;
  mode: "play" | "guide";
  /** 启蒙第八课那一盘。 */
  primer: boolean;
  herColor: "black" | "white";
  /** 每一手（从 0 起）之前用了哪些帮助（指点局）。 */
  help: string[][];
  /** 每一手的分析（从 0 起；页面报了两个 raw 才有）。 */
  raws: (GoRaw | null)[];
  plies: (GoPly | null)[];
  talk: GoTalkState;
  /** 指点局：拦了几次、记「她教你」要的事实。 */
  intercepts: number;
  guideFacts: GuideFacts;
  blunders: number;
  goods: number;
  /** 指点局里刚被拦下的那一手（「为什么？」讲它）。 */
  hypo?: number | null;
  /** 每一手提了几子、谁提的（悔棋以后重算提子数）。 */
  caps: { by: "you" | "her"; n: number }[];
  moments: GoMomentState;
  pending: TalkMark | null;
  /** 你最近几手的时间（判下得快，src/talk-pace.ts）。 */
  yours?: number[];
  /** 走完马上说过台词（吃子）的那一手：这一手的关键时刻不再说（src/talk-pace.ts）。 */
  lineAt?: number;
  /** 终局以后的局面（src/talk-pace.ts）。 */
  ended?: import("./talk-pace.js").EndedCtx;
  over: boolean;
  undoSaid: boolean;
  /** 「棋逢对手」（9 路）：她用过的几段、试探局的检查点。 */
  adapt?: AdaptLive;
  /** 复盘里「从这里接着下」的那一盘（G4）：指点，不算成绩、不进记录、不交代给她。 */
  branch?: boolean;
}

/**
 * opts.spawn：起程序（Pikafish）用的；不给用 node:child_process 的。给 null 是这里起不了别的程序（单独运行的网页版，docs/standalone.md §14）：
 * 设置里不出 Pikafish 那几项（xq-engine 那条带 programs: false），象棋一直用自带引擎。
 */
