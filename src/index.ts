// 棋枰（docs/minigames.md G6、docs/minigames-ai.md §3、docs/go.md、docs/xiangqi.md）：普通小窗里和她下五子棋、围棋、象棋，
// 她用本机的算法下（web/gomoku-ai.js、web/go-engine.js、web/xiangqi-engine.js，不调模型）。围棋这一版（G1）只有规则、自带引擎、
// 点目、台词和对局记录，分析和她说话是 G2；象棋（X1、X2）有规则、自带引擎、记谱、分析、关键时刻、她说话、指导（xiangqi*.ts）。
// 这一半在 sidecar 里：开一局告诉页面；页面每一手报落子和算法的分析（web/gomoku-analysis.js 算的数），这里
//   · 判断「值得说」（moments.ts）、拼给模型的文字（talk-text.ts），叫主线让她说一句（talk-host.ts，接口 1.25；没有就说台词）；
//   · 把局面推给主线（桌宠输入框里问到棋时她看得到），桌面上问到棋的问答记进这一局；
//   · 对局记录（records.ts）、棋风笔记（style-notes.ts）、成绩和胜负（stats.json）、一局完了交代给她（games.round）。
// 小窗页面只拿到她说的字和记录；页面发来的都照外来的数据查一遍。
// 这个文件很大：先 Grep "── " 拿分区目录和行号（分区注释都是「// ── 名字 ──」），再分段读。

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { PACK_LIMITS, applyPendingImport, checkPack, packName, packSaves, stageImport, type ApplyResult } from "./saves-io.js";
import { basename } from "node:path";
import { asideIfBad, writeJsonAtomic } from "./json-file.js";
import { cpus } from "node:os";
import { dirname as pathDirname, join as pathJoin } from "node:path";
import type { CirraHost, CirraPlugin, PluginGameStart, PluginReactionLine } from "cirra-plugins-kit/api";
import { handOut, type HandedOut, type SaveAs } from "./hand-out.js";
import { reportAlbum, reportDeed, reportSettled, stageWatcher, type DeedHost } from "./deeds.js";
import { DEBUG_OFF, accessOf, accessView, cleanDebug, type DebugPrefs, cleanSeenNew, seedSeenNew } from "./access.js";
import { BondStore, STAGES, addGame as bondGame, addPrimer, addPuzzleBond, addContest, addReview, addTeach, bondView, markTold, openingNews, stageAt, type BoardGame, type BondGame, type GameOutcome } from "./bond.js";
import {
  LedgerStore,
  type GuideFacts,
  eventsOf,
  guideEvents,
  ledgerView,
  markRecalled,
  pickRecall,
  recallText,
  record as recordMemory,
  remove as forgetMemory,
  settle,
  type LedgerItem,
} from "./ledger.js";
import { LINE_KINDS, openingLead, pickLine, tierLine } from "./lines.js";
import { playTalk, withVoice } from "./voice.js";
import { begin as beginTalk, dropStale, dropTalk, finish as finishTalk, noteYourMove, planMoment, type TalkMark } from "./talk-pace.js";
import * as after from "./aftermath.js";
import { bondPlay } from "./bond-play.js";
import { openingsView } from "./openings-name.js";
import { STAKES, STAKE_TEXT, type Stake } from "./wager.js";
import { readSky, watchSky } from "./sky.js";
import { afterPoem, emptyPoemLog, poemOpening } from "./poem.js";
import { FINALE, PRIMER_APPLAUD_MS, endLine, finaleOf, type Face } from "./finale.js";
import {
  PrimerStore,
  answerAsk as primerAnswer,
  cleanTrace,
  examDone as primerExamDone,
  lessonDone as primerLessonDone,
  needAsk as primerNeedAsk,
  openLesson as primerOpenLesson,
  primerView,
  resetPrimer,
  stepDone as primerStepDone,
  verifyStep,
  type StepRow,
} from "./primer.js";
import { askedTalk, lessonEndTalk, primerState, stuckTalk, type PrimerFacts } from "./primer-text.js";
import { GAME_TEXT as PRIMER_GAME_TEXT, LAST_LESSON, bankOf, type PrimerGame } from "./primer-banks.js";
import { parsePrimerMsg, type PrimerMsg } from "./primer-msg.js";
import { PuzzleStore, parsePuzzleMsg, pickPuzzle, puzzleView, recordPuzzle, type PuzzleMsg } from "./puzzle.js";
import { JourneyStore, parseJourneyMsg, type JourneyMsg } from "./journey.js";
import { createJourneyHost } from "./journey-play.js";
import { findGrudge } from "./go-grudge.js";
import { PINS, debugStep, pinEvent, pinOf, pinTalk, pinView, settlePin } from "./pin.js";
import {
  CONFIGS,
  GOMOKU_CONFIG,
  LevelStore,
  PROBE,
  afterProbe,
  SLUMP,
  checkpoint,
  detectShift,
  freshState,
  markShift,
  slumpReasons,
  tierWords,
  type Shift,
  countedIndices,
  deepMoves,
  type DeepMove,
  type GameObservation,
  type KindState,
  guideRung,
  observe,
  planGame,
  seedFrom,
  startProbe,
  type KindConfig,
  type LevelKind,
  type PastGame,
  type Segment,
  type YourMove,
} from "./level.js";
import { findRung } from "../web/rungs.js";
import { THRESHOLDS, freshMoments, judge, mustDone, type Moment, type MomentState } from "./moments.js";
import { aidedBy, parseHelp, parsePly, type Ply } from "./plies.js";
import { Records, type GameRecord } from "./records.js";
import { Seals, cleanSnap, type SealEntry, type SealGame } from "./seals.js";
import { CONTEST_CHARS, CONTEST_MAX, contestEvent, contestText, handEvent, handText, heldWhy, type ContestFacts, type HandFacts } from "./contest.js";
import { MAX_POINTS, POINT_KINDS, REVIEW_CHARS, pointFits, pointPlain, pointText, reviewAskText, summaryText, type PointKind } from "./review.js";
import { foldTurn, freshGoMoments, goMoment, type GoMomentState } from "./go-moments.js";
import { goContextLine, goStateText, marginShort, marginText, type GoView } from "./go-talk-text.js";
import {
  GO_INTERCEPTS,
  cleanGoRaw,
  freshGoTalk,
  goAnalysisLines,
  goGameAt,
  goKeyPlies,
  goKeyWords,
  goMomentText,
  goObservation,
  goPlyOf,
  guideFactsOf,
  judgeGo,
  plyText,
  type GoTalkState,
} from "./go-guide.js";
import { tactics, type GoPly, type GoRaw } from "../web/go-analysis.js";
import { BLACK as GO_BLACK, Game as GoGame, WHITE as GO_WHITE, coordName } from "../web/go-rules.js";
import { GO_POINT_KINDS, goFacts, goTurningPoints, type GoFact, type GoPointKind } from "../web/go-review.js";
import { exportName as goExportName, toSgf } from "../web/go-export.js";
import { GO_REVIEW_CHARS, goPointFits, goPointPlain, goPointText, goReviewAskText, goReviewState, goSummaryText, type GoReviewMeta } from "./go-review.js";
import { goHcOfferOf, goHcRunNext, type GoHcRun } from "./go-handicap.js";
import {
  ILLEGAL_LINES,
  HANDICAPS as XQ_HANDICAPS,
  XQ_MAX_TURNS,
  XQ_REASONS,
  handicapText,
  startXq,
  xqMove,
  xqResultText,
  xqUndo,
  type Handicap as XqHandicap,
  type Reason as XqReason,
  type XqLive,
  xqPly,
  xqPositionAt,
  xqMoveFlags,
  hcOfferOf,
  hcRunNext,
  parseRaw as xqParseRaw,
  xqYourMoves,
  xqYourTurns,
  xqRulerPlies,
  type XqAdapt,
  type HcRun,
} from "./xiangqi.js";
import { XQ_MOMENT, judgeXq, xqMustDone } from "./xiangqi-moments.js";
import { XQ_REVIEW_CHARS, xqMateText, xqPointFits, xqPointPlain, xqPointText, xqReviewAskText, xqSummaryText } from "./xiangqi-review.js";
import { XQ_POINT_KINDS, mateReplay, xqTurningPoints, type XqPointKind } from "../web/xiangqi-review.js";
import { exportName as xqExportName, toPgn as xqPgn, toText as xqText } from "../web/xiangqi-export.js";
import { buildPly as xqBuildPly } from "../web/xiangqi-analysis.js";
import { openingName as xqOpeningName } from "../web/xiangqi-book.js";
import { toChinese as xqChinese } from "../web/xiangqi-notation.js";
import { Position as XqPosition, START_FEN as XQ_START_FEN } from "../web/xiangqi-rules.js";
import { isJieqiFen } from "../web/jieqi.js";
import { majorsOf, xqAskText, xqContextFull, xqContextLine, xqMomentText, xqRound, xqStateText, type XqView } from "./xiangqi-talk-text.js";
import { BLACK as XQ_BLACK, RED as XQ_RED } from "../web/xiangqi-rules.js";
import type { XqPly } from "../web/xiangqi-analysis.js";
import { PIKA_STEPS, PikaManager, cleanPikaConfig, findPikafish, type PikaConfig, type SpawnFn, type Timers } from "./pikafish.js";
import { RAPFI_MS_RANGE, RapfiManager, cleanRapfiConfig, findRapfi, type RapfiConfig } from "./rapfi.js";
import { addGame, addXqGame, loadStyle, missedOf, notesLines, sideOf, xqNotesLines, type Missed, type StyleData } from "./style-notes.js";
import { cleanVolume } from "../web/volume.js";
import { AlbumStore } from "./album.js";
import { bondQ3, roundSummary } from "./bond-q3.js";
import { isInviteFreq, type InviteFreq } from "./invite.js";
import { isTalkLevel, talkHost, type PluginTalkKind, type PluginTalkLevel, type PluginTalkRequest, type TalkHost } from "./talk-host.js";
import {
  LABEL_TEXT,
  LEVEL_NAME,
  coord,
  contextFull,
  contextLine,
  grade,
  leaning,
  missedReason,
  moveLine,
  stateText,
  type GameView,
  type Mode,
  ADAPT_STYLE,
  HANDICAP_STYLE,
  LETTING,
  adaptLine,
  helpText,
  shiftTalk,
} from "./talk-text.js";

export const WINDOW = "board";
/** 她的台词登记在这个通知来源下（plugin.json 的 contributes.sources）。 */
export const SOURCE = "board-games";
export const LEVELS = ["easy", "normal", "hard"] as const;
export type Level = (typeof LEVELS)[number];
export { LEVEL_NAME };
export const MODES = ["play", "guide"] as const;
/** 现在有的棋。 */
export const GAMES = { gomoku: "五子棋", go: "围棋", xiangqi: "象棋" } as const;
export const GO_SIZES = [9, 13, 19] as const;
/** 每种路数最多让几子（和 web/go-rules.js 的 MAX_HANDICAP 一样）。 */
export const GO_MAX_HANDICAP: Record<number, number> = { 9: 4, 13: 5, 19: 9 };
/** 围棋一局最多记这么多手（19 路正常 200–300 手，留足打劫、悔棋）。 */
const GO_MAX_TURNS = 1200;
export type GameId = keyof typeof GAMES;
/** 成绩的名字（「扩展 ▸ 小游戏」那一行写着）：只算对弈的认真、全力两档。 */
export const RECORD_STREAK = "最长连胜";
export const RECORD_FASTEST = "最快赢她";
/** 象棋的成绩（最多 12 字）。 */
export const XQ_STREAK = "象棋最长连胜";
export const XQ_FASTEST = "最快将死她";
/** 侧边栏里你打的字最多这么长。 */
export const ASK_MAX = 200;

export type AskPreset = "this-move" | "losing" | "hint" | "why";

/** 页面发来的。 */
export type FromPage =
  | { type: "ready" }
  | {
      type: "game-start";
      game: GameId;
      level: Level;
      mode: Mode;
      /** 象棋是 red / black。 */
      herColor: "black" | "white" | "red";
      by: PluginGameStart["by"] | "page";
      /** 复盘里「从这里换一手」：从这几手接着下（指导，不算成绩、不进对局记录）。象棋是 ICCS 着法的整数。 */
      from?: number[];
      /** 争一手「亲手下」（src/contest.ts）：换一手的一种，她全力罚你，一路不说话，比完了页面报 contest（hand）。 */
      hand?: true;
      /** 象棋换一手：让子局那一局的开局 FEN。 */
      fen?: string;
      /** 围棋：路数、让子（0 是分先）、贴目。 */
      size?: number;
      handicap?: number;
      komi?: number;
      /** 象棋：让子（none 不让）、谁让谁。 */
      xqHandicap?: XqHandicap;
      giver?: "her" | "you";
      /** 揭棋（R5）：开局 FEN（扣着的子带真身份）、士象自由、暗着吃。 */
      jieqi?: { fen: string; free: boolean; dark: boolean };
      /** 「跟着你」（五子棋、象棋，docs/adaptive-level.md §4）：level 写成 normal，这里是 true；rung 是页面开局用的那一级。 */
      adaptive?: true;
      rung?: string;
      /** 启蒙最后一课那一盘（象棋第十课：指点、她让双马；围棋第八课：9 路指点、她让 4 子；docs/primer.md §3.1、§4.1）。 */
      primer?: true;
      /** 象棋「最强」（docs/xiangqi.md §2.5，X4）：level 写 hard，她每步用本机的 Pikafish 下；不进梯子、不算水平分。 */
      strong?: true;
    }
  /** 「跟着你」的试探局：她在第 turn 手起换成 rung 那一级了（页面照插件的 rung-switch 在局面平静时换的）。 */
  | { type: "rung-used"; rung: string; turn: number }
  /** 「让她重新看你的水平」（设置里问两次）。 */
  | { type: "level-reset" }
  /** 调试页「升品 / 降品」（src/pin.ts 的 debugStep）：只在调试开着时认，不改存档。 */
  | { type: "debug-pin"; dir: "up" | "down"; game: BoardGame }
  /** help：指导里你这一手下之前用了哪些帮助（plies.ts 的 HELP_KINDS）。 */
  | { type: "move"; turn: number; cell: number; by: "you" | "her"; help?: string[] }
  /** 围棋的一手：cell −1 是停一手；captured 这一手提了几子；ko 这一手是不是提劫。 */
  | { type: "go-move"; turn: number; cell: number; by: "you" | "her"; captured: number; ko: boolean; help?: string[] }
  /** 围棋 G2：页面算好的一手的两个 raw（下之前、下了以后），插件自己摆局面、算战术（docs/go.md §3）。 */
  | { type: "go-ply"; turn: number; before: unknown; after: unknown }
  /** 围棋指点局里拦了你一手（页面判的战术错）。 */
  | { type: "go-confirm"; turn: number; cell: number }
  /** 围棋点目：start 双方停了一手、她判完死子；dispute 你改了死活、和她判的不一样；resume 接着下。 */
  | { type: "go-score"; phase: "start" | "dispute" | "resume" }
  /** 象棋的一步：move 是 ICCS 着法的整数（from | to << 7），插件照规则自己走一遍、算记谱。 */
  | { type: "xq-move"; turn: number; move: number; by: "you" | "her"; help?: string[] }
  /** 象棋：第 turn 步走之前、走了以后两个局面引擎算出来的数（raw，xiangqi-analysis.js），插件按自己的局面重拼分析。 */
  | { type: "xq-ply"; turn: number; before: unknown; after: unknown; engine?: "pikafish" }
  /** 象棋指导：你要走的这一步被拦了（还没落子）；带着它前后的 raw，「为什么？」讲它。 */
  | { type: "xq-confirm"; turn: number; move: number; before: unknown; after: unknown }
  /** 象棋：你点了一步走不了的（key 是原因，xiangqi-rules.js 的 WHY）。 */
  | { type: "xq-illegal"; key: string }
  /** 象棋求和：ask 你求和（answer 她怎么答）；offer 她提和；accept / decline 你答她。 */
  | { type: "xq-draw"; phase: "ask" | "offer" | "accept" | "decline"; answer?: "yes" | "no" | "early" }
  /** 五子棋、围棋你求和（新局那张小笺上）：answer 她怎么答（页面照形势判，web/draw.js）；接了随后来 game-end（agreed）。 */
  | { type: "draw"; game: "gomoku" | "go"; answer: "yes" | "no" }
  /** 局后深算算完了（web/deep-review.js）：token 是插件叫它算时给的；每一手 { turn, before, diff }。 */
  | { type: "deep-result"; game: AdaptGame; token: string; items: { turn: number; before: number | null; diff: number | null }[] }
  | { type: "ply"; ply: Ply }
  | { type: "undo"; left: number | null; turn: number }
  | {
      type: "game-end";
      game: GameId;
      level: Level;
      mode: Mode;
      result: "you" | "her" | "draw";
      resigned: boolean;
      moves: number;
      yourMoves: number;
      undos: number;
      herColor: "black" | "white" | "red";
      /** 象棋：怎么完的、让子、谁让谁。 */
      reason?: XqReason;
      xqHandicap?: XqHandicap;
      giver?: "her" | "you";
      /** 象棋「最强」（Pikafish，X4）：单独记一栏，不算水平分、连胜。 */
      strong?: true;
      /** 你这局一共想了多久（毫秒，页面量的；棋缘判「乱点」）。 */
      thinkMs?: number;
      /** 五子棋、围棋：你求和、她接了（象棋用 reason: "agreed"）。 */
      agreed?: true;
      /** 「跟着你」（五子棋、象棋；level 写成 normal）；probe 是插件自己补的（试探局，§4.7：成绩不算最快、连胜，棋缘按让着你）。 */
      adaptive?: true;
      probe?: true;
      /** 棋缘 Q2：她这局照你的习惯挑了几手（学你）；快棋里你超时了（算认输）。 */
      mimic?: number;
      timeout?: true;
      /** 围棋：她认输、路数、让子、数子的结果（黑 − 白，目）、判死的子。 */
      herResigned?: boolean;
      size?: number;
      handicap?: number;
      margin?: number | null;
      dead?: number[];
    }
  | { type: "ask"; text: string; preset?: AskPreset; ply?: Ply }
  | { type: "confirm"; cell: number }
  | { type: "prefs"; prefs: Partial<Prefs> }
  | { type: "talk-level"; level: PluginTalkLevel }
  | { type: "view"; live: boolean }
  /** 封盘（docs/board-games-ui.md U2）：切到别的棋时这一局留着（snap 是页面摆回来用的）；切回来；下着的这一局隔一手报一次样子（关窗时封起来）。 */
  | { type: "seal"; game: SealGame; snap: Record<string, unknown> | null }
  | { type: "unseal"; game: SealGame }
  | { type: "snap"; game: SealGame; snap: Record<string, unknown> }
  | { type: "records"; offset: number }
  | { type: "record"; id: string }
  | { type: "clear-records" }
  | { type: "clear-notes" }
  /** 复盘：讲第 turn 手那个转折点（turn 0 是总评）。plies 是要用到的几手的分析（那一手、她下一手；总评是各个转折点和最后一手）。 */
  | { type: "review-say"; id: string; turn: number; kind: PointKind | "sum"; plies: Ply[]; points: { turn: number; kind: PointKind }[] }
  /** 复盘里你问这一手（输入框）。 */
  | { type: "review-ask"; id: string; turn: number; text: string; kind: PointKind | null; plies: Ply[] }
  | ({ type: "contest"; id: string } & ContestFacts)
  /** 争一手「亲手下」比完了（页面 handVerdict 判的）。 */
  | ({ type: "contest-hand"; id: string } & HandFacts)
  /** 离开了那一步：还没出字的那句不要了。 */
  | { type: "review-stop" }
  /**
   * 象棋复盘（X3）：讲第 turn 步那个转折点（0 总评；mate 杀法回放，turn 是一共几步 + 1）。raws：要用到的那几步走之前、走了以后的 raw
   * （插件按记录摆局面重拼分析）；转折点插件自己按记录挑。
   */
  | { type: "xq-review-say"; id: string; turn: number; kind: XqPointKind | "sum" | "mate"; raws: Record<number, [unknown, unknown]> }
  | { type: "xq-review-ask"; id: string; turn: number; text: string; kind: XqPointKind | null; raws: Record<number, [unknown, unknown]> }
  /**
   * 围棋复盘（G4）：讲第 turn 手那个转折点（0 总评）。raws：要用到的那几手下之前、下了以后的 raw（带 pv；插件按记录摆局面重拼分析、
   * 自己算战术）；转折点插件自己按记录挑。
   */
  | { type: "go-review-say"; id: string; turn: number; kind: GoPointKind | "sum"; raws: Record<number, [unknown, unknown]> }
  | { type: "go-review-ask"; id: string; turn: number; text: string; kind: GoPointKind | null; raws: Record<number, [unknown, unknown]> }
  /** 围棋导出棋谱：SGF 存进数据文件夹 exports\。 */
  | { type: "go-export"; id: string }
  /** 象棋导出棋谱：中文记谱、PGN 存进数据文件夹 exports\。 */
  | { type: "xq-export"; id: string }
  /** 象棋引擎（X4，src/pikafish.ts）：算一个局面（页面的分析、复盘、「最强」落子）、取消、改设置、找一下、再检查一遍、先关掉（全屏）。 */
  | { type: "xq-pika"; id: string; fen: string; moves: number[]; ms?: number; purpose: "analyze" | "move" }
  | { type: "xq-pika-stop" }
  | { type: "xq-engine-set"; config: Partial<PikaConfig> }
  | { type: "xq-engine-find" }
  | { type: "xq-engine-check" }
  | { type: "xq-pika-off" }
  /** 五子棋引擎（src/rapfi.ts，docs/board-games/rapfi.md）：算一个局面（复盘、争一手）、取消、改设置、找一下、再检查一遍、先关掉（全屏）。 */
  | { type: "gm-rapfi"; id: string; moves: number[]; renju: boolean; ms?: number }
  | { type: "gm-rapfi-stop" }
  | { type: "gm-engine-set"; config: Partial<RapfiConfig> }
  | { type: "gm-engine-find" }
  | { type: "gm-engine-check" }
  | { type: "gm-rapfi-off" }
  /** 棋缘（docs/board-games/bond.md）：要「她和你」页、删一条她记下的事、清掉棋缘、这局真复盘过了（停过几个转折点、开着有操作几秒）。 */
  | { type: "bond" }
  | { type: "bond-forget"; id: string }
  | { type: "clear-bond" }
  | { type: "bond-review"; id: string; points: number; seconds: number }
  /** 棋缘 Q2：定这一盘的赌注（null 不赌）、赖账、「愿赌服输」认了、开局名改名、删名。 */
  | { type: "wager-set"; stake: Stake | null }
  | { type: "wager-welch" }
  | { type: "wager-said" }
  | { type: "wager-swap" }
  | { type: "wager-skip" }
  | { type: "wager-grip" }
  | { type: "wager-line"; line: string }
  | { type: "wager-nick"; name: string }
  | { type: "wager-ink"; text: string }
  | { type: "opening-rename"; key: string; name: string }
  | { type: "opening-forget"; key: string }
  /**
   * 棋缘 Q3（docs/board-games/bond.md §3.4、§3.7）：棋谱本收下（她提议的、你在「以前的」里点的；满了换掉 replace）、不用、看一页、看这局 / 复盘、
   * 导出（一页 / 整本）、拿掉、让她写一句题记、清掉棋谱本；长期记忆里拿掉写过的。
   */
  | { type: "album-add"; recordId: string; replace?: string }
  | { type: "album-decline" }
  | { type: "album-page"; id: string }
  | { type: "album-open"; id: string; how: "view" | "review" }
  | { type: "album-export"; id: string | null }
  | { type: "saves-export" }
  | { type: "saves-import"; text: string }
  | { type: "album-remove"; id: string }
  | { type: "album-inscribe"; id: string }
  | { type: "clear-album" }
  /** 启蒙（docs/primer.md §7、§10.2）：她问「会下吗」（asking）、你答的（ask）、回到课表、开一课、做完一道（带着你做的那几下，插件再核一次）、
   * 第 3 次错、一课学完、考完、清掉进度、侧边栏里问的。 */
  | PrimerMsg
  | PuzzleMsg
  /** 游历（docs/board-games/journey-design.md §4，R2）：src/journey.ts。 */
  | JourneyMsg;

const int = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : null);
const isLevel = (v: unknown): v is Level => typeof v === "string" && (LEVELS as readonly string[]).includes(v);
/** 页面给的揭棋开局：FEN 摆得出来、有暗子。 */
function parseJieqi(raw: unknown): { fen: string; free: boolean; dark: boolean } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.fen !== "string" || r.fen.length > 200 || !isJieqiFen(r.fen)) return null;
  try {
    new XqPosition(r.fen);
  } catch {
    return null;
  }
  return { fen: r.fen, free: r.free === true, dark: r.dark === true };
}
const isMode = (v: unknown): v is Mode => typeof v === "string" && (MODES as readonly string[]).includes(v);
const isGame = (v: unknown): v is GameId => typeof v === "string" && Object.hasOwn(GAMES, v);
const isColor = (v: unknown): v is "black" | "white" => v === "black" || v === "white";
const isCell = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 225;
const isRecordId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 64;
/** 页面发来的几手分析（最多 8 手）。 */
const plyList = (v: unknown): Ply[] =>
  Array.isArray(v)
    ? v
        .slice(0, 8)
        .map(parsePly)
        .filter((p): p is Ply => !!p)
    : [];
/** 你打的字：去掉控制字符，最多 200 字。 */
export const cleanText = (v: unknown) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .trim()
        .slice(0, ASK_MAX)
    : "";

/** 围棋一局完了多的那几样（照外来的数据查）。 */
function goEndExtra(m: Record<string, unknown>) {
  const size = (GO_SIZES as readonly number[]).includes(m.size as number) ? (m.size as number) : 9;
  const hc = int(m.handicap, GO_MAX_HANDICAP[size]) ?? 0;
  const margin = typeof m.margin === "number" && Number.isFinite(m.margin) && Math.abs(m.margin) <= 400 ? Math.round(m.margin * 2) / 2 : null;
  const dead = Array.isArray(m.dead) ? [...new Set(m.dead.filter((c): c is number => Number.isInteger(c) && (c as number) >= 0 && (c as number) < size * size))].slice(0, 361) : [];
  return { herResigned: m.herResigned === true, size, handicap: hc >= 2 ? hc : 0, margin, dead };
}

/** 象棋一局完了多的那几样。 */
function xqEndExtra(m: Record<string, unknown>) {
  const reason: XqReason = (XQ_REASONS as readonly unknown[]).includes(m.reason) ? (m.reason as XqReason) : m.resigned === true || m.herResigned === true ? "resign" : "agreed";
  const xqHandicap = (XQ_HANDICAPS as readonly unknown[]).includes(m.handicap) ? (m.handicap as XqHandicap) : "none";
  const strong = m.strong === true && m.level === "hard" && m.mode !== "guide" ? { strong: true as const } : {};
  return { reason, herResigned: m.herResigned === true, xqHandicap, giver: m.giver === "you" ? ("you" as const) : ("her" as const), ...strong };
}

/** 聊天里对上的标签 → 开哪种棋（「下棋」这类不分的回 undefined，照上次的）。 */
export function gameOfTag(tag: unknown): GameId | undefined {
  if (tag === "围棋" || tag === "手谈") return "go";
  if (tag === "象棋" || tag === "中国象棋") return "xiangqi";
  if (tag === "五子棋") return "gomoku";
  return undefined;
}

/** 页面是插件自己的，但还是照外来的数据查一遍。 */
export function parse(raw: unknown): FromPage | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.type === "string" && m.type.startsWith("journey-")) return parseJourneyMsg(m);
  switch (m.type) {
    case "deep-result": {
      if ((m.game !== "gomoku" && m.game !== "xiangqi") || typeof m.token !== "string" || m.token.length > 20 || !Array.isArray(m.items) || m.items.length > 400) return null;
      const n = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : null);
      const items: { turn: number; before: number | null; diff: number | null }[] = [];
      for (const it of m.items as Record<string, unknown>[]) {
        const turn = int(it?.turn, XQ_MAX_TURNS);
        if (!turn) return null;
        items.push({ turn, before: n(it.before, -100, 100), diff: n(it.diff, 0, 5000) });
      }
      return { type: "deep-result", game: m.game, token: m.token, items };
    }
    case "rung-used": {
      const turn = int(m.turn, XQ_MAX_TURNS);
      return typeof m.rung === "string" && (findRung("gomoku", m.rung) || findRung("xiangqi", m.rung) || findRung("go", m.rung)) && turn ? { type: "rung-used", rung: m.rung, turn } : null;
    }
    case "debug-pin":
      return (m.dir === "up" || m.dir === "down") && (m.game === "gomoku" || m.game === "go" || m.game === "xiangqi") ? { type: "debug-pin", dir: m.dir, game: m.game } : null;
    case "level-reset":
    case "ready":
    case "clear-records":
    case "clear-notes":
    case "review-stop":
    case "bond":
    case "clear-bond":
      return { type: m.type };
    case "bond-forget":
      return typeof m.id === "string" && /^m\d{1,9}$/.test(m.id) ? { type: "bond-forget", id: m.id } : null;
    case "album-add":
      return isRecordId(m.recordId) ? { type: "album-add", recordId: m.recordId, ...(isRecordId(m.replace) ? { replace: m.replace } : {}) } : null;
    case "album-page":
    case "album-remove":
    case "album-inscribe":
      return isRecordId(m.id) ? { type: m.type, id: m.id } : null;
    case "album-open":
      return isRecordId(m.id) ? { type: "album-open", id: m.id, how: m.how === "review" ? "review" : "view" } : null;
    case "album-export":
      return m.id === null || m.id === undefined ? { type: "album-export", id: null } : isRecordId(m.id) ? { type: "album-export", id: m.id } : null;
    case "album-decline":
    case "clear-album":
      return { type: m.type };
    case "saves-export":
      return { type: "saves-export" };
    case "saves-import":
      // 页面读进来的整个文件（docs/standalone.md §16）：大小在 saves-io.ts 里再查
      return typeof m.text === "string" && m.text.length <= PACK_LIMITS.bytes ? { type: "saves-import", text: m.text } : null;
    case "wager-set":
      return m.stake === null || (STAKES as unknown[]).includes(m.stake) ? { type: "wager-set", stake: (m.stake as Stake | null) ?? null } : null;
    case "wager-welch":
    case "wager-said":
    case "wager-swap":
    case "wager-skip":
    case "wager-grip":
      return { type: m.type };
    case "wager-line":
      return typeof m.line === "string" && m.line.length <= 40 ? { type: "wager-line", line: m.line } : null;
    case "wager-nick":
      return typeof m.name === "string" && m.name.length <= 40 ? { type: "wager-nick", name: cleanText(m.name).slice(0, 12) } : null;
    case "wager-ink":
      return typeof m.text === "string" && m.text.length <= 200 ? { type: "wager-ink", text: cleanText(m.text).slice(0, 40) } : null;
    case "opening-rename":
      return typeof m.key === "string" && m.key.length <= 200 && typeof m.name === "string" ? { type: "opening-rename", key: m.key, name: cleanText(m.name).slice(0, 12) } : null;
    case "opening-forget":
      return typeof m.key === "string" && m.key.length <= 200 ? { type: "opening-forget", key: m.key } : null;
    case "primer-asking":
    case "primer-list":
    case "primer-reset":
    case "primer-ask":
    case "primer-open":
    case "primer-step":
    case "primer-stuck":
    case "primer-done":
    case "primer-exam":
    case "primer-q":
      return parsePrimerMsg(m, cleanText);
    case "puzzle-want":
    case "puzzle-done":
    case "puzzle-checked":
    case "puzzle-bad":
    case "puzzle-stuck":
      return parsePuzzleMsg(m);
    case "xq-review-say":
    case "xq-review-ask": {
      const turn = int(m.turn, XQ_MAX_TURNS + 1);
      if (!isRecordId(m.id) || turn === null) return null;
      const raws: Record<number, [unknown, unknown]> = {};
      if (m.raws && typeof m.raws === "object")
        for (const [k, v] of Object.entries(m.raws as Record<string, unknown>).slice(0, 12)) {
          const t = int(Number(k), XQ_MAX_TURNS);
          if (t && Array.isArray(v) && v.length === 2) raws[t] = [v[0], v[1]];
        }
      if (m.type === "xq-review-ask") {
        const text = cleanText(m.text);
        if (!text) return null;
        const kind = (XQ_POINT_KINDS as unknown[]).includes(m.kind) ? (m.kind as XqPointKind) : null;
        return { type: "xq-review-ask", id: m.id, turn, text, kind, raws };
      }
      const kind = m.kind === "sum" || m.kind === "mate" || (XQ_POINT_KINDS as unknown[]).includes(m.kind) ? (m.kind as XqPointKind | "sum" | "mate") : null;
      return kind ? { type: "xq-review-say", id: m.id, turn, kind, raws } : null;
    }
    case "xq-export":
      return isRecordId(m.id) ? { type: "xq-export", id: m.id } : null;
    case "xq-pika": {
      if (typeof m.id !== "string" || !/^[\w-]{1,24}$/.test(m.id) || typeof m.fen !== "string" || m.fen.length > 120) return null;
      if (!Array.isArray(m.moves) || m.moves.length > XQ_MAX_TURNS || !m.moves.every((x) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1 << 14)) return null;
      const ms = typeof m.ms === "number" && Number.isFinite(m.ms) ? Math.max(100, Math.min(5000, Math.round(m.ms))) : undefined;
      return { type: "xq-pika", id: m.id, fen: m.fen, moves: [...(m.moves as number[])], ...(ms ? { ms } : {}), purpose: m.purpose === "move" ? "move" : "analyze" };
    }
    case "xq-pika-stop":
    case "xq-engine-find":
    case "xq-engine-check":
    case "xq-pika-off":
    case "gm-rapfi-stop":
    case "gm-engine-find":
    case "gm-engine-check":
    case "gm-rapfi-off":
      return { type: m.type };
    case "gm-rapfi": {
      if (typeof m.id !== "string" || !/^[\w-]{1,24}$/.test(m.id)) return null;
      if (!Array.isArray(m.moves) || m.moves.length >= 225 || !m.moves.every((x) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 225)) return null;
      const ms = typeof m.ms === "number" && Number.isFinite(m.ms) ? Math.max(RAPFI_MS_RANGE[0], Math.min(RAPFI_MS_RANGE[1], Math.round(m.ms))) : undefined;
      return { type: "gm-rapfi", id: m.id, moves: [...(m.moves as number[])], renju: m.renju === true, ...(ms ? { ms } : {}) };
    }
    case "gm-engine-set": {
      if (!m.config || typeof m.config !== "object") return null;
      const c = m.config as Record<string, unknown>;
      const out: Partial<RapfiConfig> = {};
      if (typeof c.on === "boolean") out.on = c.on;
      if (typeof c.path === "string") out.path = c.path.trim().replace(/^"(.*)"$/, "$1").slice(0, 400);
      return { type: "gm-engine-set", config: out };
    }
    case "xq-engine-set": {
      if (!m.config || typeof m.config !== "object") return null;
      const c = m.config as Record<string, unknown>;
      const out: Partial<PikaConfig> = {};
      if (typeof c.on === "boolean") out.on = c.on;
      if (typeof c.path === "string") out.path = c.path.trim().replace(/^"(.*)"$/, "$1").slice(0, 400);
      if (typeof c.evalFile === "string") out.evalFile = c.evalFile.trim().replace(/^"(.*)"$/, "$1").slice(0, 400);
      if ((PIKA_STEPS as readonly unknown[]).includes(c.ms)) out.ms = c.ms as number;
      return { type: "xq-engine-set", config: out };
    }
    case "go-review-say":
    case "go-review-ask": {
      const turn = int(m.turn, GO_MAX_TURNS + 1);
      if (!isRecordId(m.id) || turn === null) return null;
      const raws: Record<number, [unknown, unknown]> = {};
      if (m.raws && typeof m.raws === "object")
        for (const [k, v] of Object.entries(m.raws as Record<string, unknown>).slice(0, 12)) {
          const t = int(Number(k), GO_MAX_TURNS);
          if (t && Array.isArray(v) && v.length === 2) raws[t] = [v[0], v[1]];
        }
      if (m.type === "go-review-ask") {
        const text = cleanText(m.text);
        if (!text) return null;
        const kind = (GO_POINT_KINDS as unknown[]).includes(m.kind) ? (m.kind as GoPointKind) : null;
        return { type: "go-review-ask", id: m.id, turn, text, kind, raws };
      }
      const kind = m.kind === "sum" || (GO_POINT_KINDS as unknown[]).includes(m.kind) ? (m.kind as GoPointKind | "sum") : null;
      return kind ? { type: "go-review-say", id: m.id, turn, kind, raws } : null;
    }
    case "go-export":
      return isRecordId(m.id) ? { type: "go-export", id: m.id } : null;
    case "bond-review": {
      if (!isRecordId(m.id)) return null;
      return { type: "bond-review", id: m.id, points: int(m.points, 225) ?? 0, seconds: int(m.seconds, 86_400) ?? 0 };
    }
    case "game-start": {
      // 「跟着你」（五子棋、象棋、围棋 9 路）：level 换成 normal 带个 adaptive（围棋 13、19 路没有梯子，按认真）；指导不是「跟着你」
      if (m.level === "adaptive") {
        if (m.game !== "gomoku" && m.game !== "xiangqi" && !(m.game === "go" && m.size === 9)) return parse({ ...m, level: "normal" });
        const inner = parse({ ...m, level: "normal" });
        if (!inner || inner.type !== "game-start" || inner.mode !== "play" || inner.from) return inner;
        return { ...inner, adaptive: true, ...(typeof m.rung === "string" && findRung(m.game, m.rung) ? { rung: m.rung } : {}) };
      }
      if (m.game === "xiangqi") {
        // 象棋：对弈、指导（X2）；让子照规则查
        if (!isLevel(m.level) || (m.herColor !== "red" && m.herColor !== "black")) return null;
        const xqHandicap = (XQ_HANDICAPS as readonly unknown[]).includes(m.handicap) ? (m.handicap as XqHandicap) : "none";
        const by = m.by === "you" || m.by === "chat" || m.by === "break" ? m.by : "page";
        if (m.from !== undefined) {
          // 复盘里换一手（X3）：着法照规则在插件那边再走一遍；换一手一律是指点
          if (!Array.isArray(m.from) || m.from.length > XQ_MAX_TURNS || !m.from.every((x) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1 << 14)) return null;
          const fen = typeof m.fen === "string" && m.fen.length <= 120 ? m.fen : undefined;
          return {
            type: "game-start",
            game: "xiangqi",
            level: m.level,
            mode: "guide",
            herColor: m.herColor,
            by,
            xqHandicap,
            giver: m.giver === "you" ? "you" : "her",
            from: [...(m.from as number[])],
            ...(fen ? { fen } : {}),
            ...(m.hand === true ? { hand: true as const } : {}),
          };
        }
        const mode = isMode(m.mode) ? m.mode : "play";
        // 启蒙第十课那一盘：只认「指点、她让双马」
        const primer = m.primer === true && mode === "guide" && xqHandicap === "knights" && m.giver !== "you" ? ({ primer: true } as const) : {};
        // 「最强」只在对弈、全力那一档上（页面写 hard + strong）
        const strong = m.strong === true && mode === "play" && m.level === "hard" ? ({ strong: true } as const) : {};
        // 揭棋（R5）：对弈、不让子；FEN 要能摆、真有暗子
        const jq = parseJieqi(m.jieqi);
        if (m.jieqi !== undefined && (!jq || mode !== "play" || xqHandicap !== "none" || m.strong)) return null;
        return { type: "game-start", game: "xiangqi", level: m.level, mode, herColor: m.herColor, by, xqHandicap, giver: m.giver === "you" ? "you" : "her", ...primer, ...strong, ...(jq ? { jieqi: jq } : {}) };
      }
      if (!isGame(m.game) || !isLevel(m.level) || !isColor(m.herColor)) return null;
      const by = m.by === "you" || m.by === "chat" || m.by === "break" ? m.by : "page";
      if (m.game === "go") {
        // 围棋：对弈、指点（G2）；路数、让子照规则查
        const size = (GO_SIZES as readonly number[]).includes(m.size as number) ? (m.size as number) : null;
        if (!size) return null;
        const hc = int(m.handicap, GO_MAX_HANDICAP[size]) ?? 0;
        const handicap = hc >= 2 ? hc : 0;
        if (m.from !== undefined) {
          // 复盘里换一手（G4）：着法照规则在插件那边再走一遍；换一手一律是指点
          const n = size * size;
          if (!Array.isArray(m.from) || m.from.length > GO_MAX_TURNS || !m.from.every((x) => typeof x === "number" && Number.isInteger(x) && x >= -1 && x < n)) return null;
          return { type: "game-start", game: "go", level: m.level, mode: "guide", herColor: m.herColor, by, size, handicap, komi: handicap ? 0.5 : 7.5, from: [...(m.from as number[])] };
        }
        const mode = m.mode === "guide" ? "guide" : "play";
        // 启蒙第八课那一盘：9 路指点、她让 4 子（她执白）
        const primer = m.primer === true && mode === "guide" && size === 9 && handicap === 4 && m.herColor === "white" ? ({ primer: true } as const) : {};
        return { type: "game-start", game: "go", level: m.level, mode, herColor: m.herColor, by, size, handicap, komi: handicap ? 0.5 : 7.5, ...primer };
      }
      const out: FromPage = { type: "game-start", game: m.game, level: m.level, mode: isMode(m.mode) ? m.mode : "play", herColor: m.herColor, by };
      if (m.from !== undefined) {
        // 换一手：摆好的那几手得是不重复的格子；换一手一律是指导
        if (!Array.isArray(m.from) || m.from.length > 224 || !m.from.every(isCell) || new Set(m.from).size !== m.from.length) return null;
        return { ...out, mode: "guide", from: [...(m.from as number[])], ...(m.hand === true ? { hand: true as const } : {}) };
      }
      return out;
    }
    case "review-say": {
      const turn = int(m.turn, 225);
      const kind = m.kind === "sum" || POINT_KINDS.includes(m.kind as PointKind) ? (m.kind as PointKind | "sum") : null;
      if (!isRecordId(m.id) || turn === null || !kind) return null;
      const points = Array.isArray(m.points)
        ? m.points
            .slice(0, MAX_POINTS)
            .map((p) => ({ turn: int((p as { turn?: unknown })?.turn, 225), kind: (p as { kind?: unknown })?.kind }))
            .filter((p): p is { turn: number; kind: PointKind } => !!p.turn && POINT_KINDS.includes(p.kind as PointKind))
        : [];
      return { type: "review-say", id: m.id, turn, kind, plies: plyList(m.plies), points };
    }
    case "review-ask": {
      const turn = int(m.turn, 225);
      const text = cleanText(m.text);
      if (!isRecordId(m.id) || turn === null || !text) return null;
      const kind = POINT_KINDS.includes(m.kind as PointKind) ? (m.kind as PointKind) : null;
      return { type: "review-ask", id: m.id, turn, text, kind, plies: plyList(m.plies) };
    }
    case "contest": {
      // 争一手（src/contest.ts）：页面深算完了的结果
      const turn = int(m.turn, XQ_MAX_TURNS);
      if (m.hand === true) {
        // 第二步「亲手下」比完了
        if (!isRecordId(m.id) || !turn || (m.game !== "gomoku" && m.game !== "xiangqi") || typeof m.overturned !== "boolean") return null;
        const reason = (["won", "lost", "close", "far", "unsure"] as const).find((x) => x === m.reason) ?? (m.overturned ? "close" : "far");
        return { type: "contest-hand", id: m.id, game: m.game, turn, ok: m.overturned, reason, gap: int(m.gap, 10000), plies: int(m.plies, 20) ?? 0 };
      }
      if (!isRecordId(m.id) || !turn || (m.game !== "gomoku" && m.game !== "xiangqi") || typeof m.overturned !== "boolean") return null;
      const reason = ["fine", "lost", "bad", "unsure"].includes(m.reason as string) ? (m.reason as ContestFacts["reason"]) : m.overturned ? "fine" : "bad";
      const line = Array.isArray(m.line) ? m.line.filter((x): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1 << 14).slice(0, 8) : [];
      return { type: "contest", id: m.id, game: m.game, turn, overturned: m.overturned, reason, loss: int(m.loss, 5000), shallow: int(m.shallow, 5000), line };
    }
    case "go-move": {
      const turn = int(m.turn, GO_MAX_TURNS);
      const cell = typeof m.cell === "number" && Number.isInteger(m.cell) && m.cell >= -1 && m.cell < 361 ? m.cell : null;
      if (!turn || cell === null || (m.by !== "you" && m.by !== "her")) return null;
      const help = parseHelp(m.help);
      return { type: "go-move", turn, cell, by: m.by, captured: int(m.captured, 361) ?? 0, ko: m.ko === true, ...(help.length ? { help } : {}) };
    }
    case "go-ply": {
      const turn = int(m.turn, GO_MAX_TURNS);
      if (!turn || !m.before || typeof m.before !== "object") return null;
      return { type: "go-ply", turn, before: m.before, after: m.after && typeof m.after === "object" ? m.after : null };
    }
    case "go-confirm": {
      const turn = int(m.turn, GO_MAX_TURNS);
      const cell = typeof m.cell === "number" && Number.isInteger(m.cell) && m.cell >= 0 && m.cell < 361 ? m.cell : null;
      return turn && cell !== null ? { type: "go-confirm", turn, cell } : null;
    }
    case "go-score":
      return m.phase === "start" || m.phase === "dispute" || m.phase === "resume" ? { type: "go-score", phase: m.phase } : null;
    case "xq-move": {
      const turn = int(m.turn, XQ_MAX_TURNS);
      const mv = typeof m.move === "number" && Number.isInteger(m.move) ? m.move : -1;
      if (!turn || mv < 0 || (mv & 127) >= 90 || mv >> 7 >= 90 || (m.by !== "you" && m.by !== "her")) return null;
      const help = parseHelp(m.help);
      return { type: "xq-move", turn, move: mv, by: m.by, ...(help.length ? { help } : {}) };
    }
    case "xq-ply": {
      const turn = int(m.turn, XQ_MAX_TURNS);
      if (!turn || !m.before || typeof m.before !== "object") return null;
      return { type: "xq-ply", turn, before: m.before, after: m.after && typeof m.after === "object" ? m.after : null, ...(m.engine === "pikafish" ? { engine: "pikafish" as const } : {}) };
    }
    case "xq-confirm": {
      const turn = int(m.turn, XQ_MAX_TURNS);
      const mv = typeof m.move === "number" && Number.isInteger(m.move) ? m.move : -1;
      if (!turn || mv < 0 || (mv & 127) >= 90 || mv >> 7 >= 90 || !m.before || typeof m.before !== "object") return null;
      return { type: "xq-confirm", turn, move: mv, before: m.before, after: m.after && typeof m.after === "object" ? m.after : null };
    }
    case "xq-illegal":
      return typeof m.key === "string" && /^[a-zA-Z]{1,24}$/.test(m.key) ? { type: "xq-illegal", key: m.key } : null;
    case "draw":
      return (m.game === "gomoku" || m.game === "go") && (m.answer === "yes" || m.answer === "no") ? { type: "draw", game: m.game, answer: m.answer } : null;
    case "xq-draw": {
      if (m.phase !== "ask" && m.phase !== "offer" && m.phase !== "accept" && m.phase !== "decline") return null;
      const answer = m.answer === "yes" || m.answer === "no" || m.answer === "early" ? m.answer : undefined;
      if (m.phase === "ask" && !answer) return null;
      return { type: "xq-draw", phase: m.phase, ...(answer ? { answer } : {}) };
    }
    case "move": {
      const turn = int(m.turn, 225);
      if (!turn || !isCell(m.cell) || (m.by !== "you" && m.by !== "her")) return null;
      const help = m.by === "you" ? parseHelp(m.help) : [];
      return { type: "move", turn, cell: m.cell, by: m.by, ...(help.length ? { help } : {}) };
    }
    case "ply": {
      const ply = parsePly(m.ply);
      return ply ? { type: "ply", ply } : null;
    }
    case "undo": {
      const turn = int(m.turn, GO_MAX_TURNS);
      if (turn === null) return null;
      return { type: "undo", left: m.left === null ? null : int(m.left, 99), turn };
    }
    case "game-end": {
      if (m.level === "adaptive") {
        const inner = parse({ ...m, level: "normal" });
        return inner && inner.type === "game-end" && (m.game === "gomoku" || m.game === "xiangqi" || (m.game === "go" && inner.size === 9)) && inner.mode === "play" ? { ...inner, adaptive: true } : inner;
      }
      const xq = m.game === "xiangqi";
      if (!isGame(m.game) || !isLevel(m.level) || !(xq ? m.herColor === "red" || m.herColor === "black" : isColor(m.herColor))) return null;
      if (m.result !== "you" && m.result !== "her" && m.result !== "draw") return null;
      const max = m.game === "go" ? GO_MAX_TURNS : xq ? XQ_MAX_TURNS : 225;
      const moves = int(m.moves, max);
      const yourMoves = int(m.yourMoves, max);
      const undos = int(m.undos, 999);
      if (moves === null || yourMoves === null || undos === null) return null;
      return {
        type: "game-end",
        game: m.game,
        level: m.level,
        mode: isMode(m.mode) ? m.mode : "play",
        result: m.result,
        resigned: m.resigned === true,
        moves,
        yourMoves,
        undos,
        herColor: m.herColor as "black" | "white" | "red",
        ...(typeof m.thinkMs === "number" && Number.isFinite(m.thinkMs) && m.thinkMs >= 0 ? { thinkMs: Math.min(Math.round(m.thinkMs), 86_400_000) } : {}),
        ...(int(m.mimic, 999) ? { mimic: int(m.mimic, 999)! } : {}),
        ...(m.timeout === true && m.result === "her" ? { timeout: true as const } : {}),
        ...(m.agreed === true && m.result === "draw" && !xq ? { agreed: true as const } : {}),
        ...(m.game === "go" ? goEndExtra(m) : {}),
        ...(xq ? xqEndExtra(m) : {}),
      };
    }
    case "ask": {
      const text = cleanText(m.text);
      const preset = m.preset === "this-move" || m.preset === "losing" || m.preset === "hint" || m.preset === "why" ? m.preset : undefined;
      if (!text && !preset) return null;
      const ply = m.ply === undefined ? undefined : (parsePly(m.ply) ?? undefined);
      return { type: "ask", text, ...(preset ? { preset } : {}), ...(ply ? { ply } : {}) };
    }
    case "confirm":
      return isCell(m.cell) ? { type: "confirm", cell: m.cell } : null;
    case "prefs":
      return m.prefs && typeof m.prefs === "object" ? { type: "prefs", prefs: cleanPrefs(m.prefs as Record<string, unknown>) } : null;
    case "talk-level":
      return isTalkLevel(m.level) ? { type: "talk-level", level: m.level } : null;
    case "view":
      return { type: "view", live: m.live !== false };
    case "seal":
      return isGame(m.game) ? { type: "seal", game: m.game, snap: cleanSnap(m.snap) } : null;
    case "unseal":
      return isGame(m.game) ? { type: "unseal", game: m.game } : null;
    case "snap": {
      const snap = cleanSnap(m.snap);
      return isGame(m.game) && snap ? { type: "snap", game: m.game, snap } : null;
    }
    case "records":
      return { type: "records", offset: int(m.offset, 1000) ?? 0 };
    case "record":
      return typeof m.id === "string" && m.id.length <= 64 ? { type: "record", id: m.id } : null;
    default:
      return null;
  }
}

// ── 胜负 ─────────────────────────────

/** 攒着的胜负（插件的数据文件夹里 stats.json）。 */
export interface Stats {
  /** 对弈每档：你赢、她赢、和（五子棋多一栏「跟着你」）。 */
  levels: Record<Level | "adaptive", { you: number; her: number; draw: number }>;
  /** 指导局另记一栏（不算成绩）。 */
  guide: { you: number; her: number; draw: number };
  /** 对弈认真、全力两档的连胜（你的）。 */
  streak: number;
  bestStreak: number;
  /** 围棋每种路数另记一份（「围棋 9 路最长连胜」）。 */
  go?: Partial<Record<"9" | "13" | "19", GoStats>>;
  /** 象棋另记一份（「象棋最长连胜」「最快将死她」）；让子局也算进去。 */
  xiangqi?: XqStats;
}

export interface XqStats extends Omit<GoStats, "levels"> {
  /** 象棋多一栏「跟着你」。 */
  levels: Record<Level | "adaptive", { you: number; her: number; draw: number }>;
  /** 你最快几步将死她（你走的步数；没悔棋、不让子的才算）。 */
  fastestMate: number | null;
  /** 同一难度、同一种让子连着的结果（她提议改让子，docs/xiangqi.md §1.4；X3）。 */
  hcRun?: HcRun | null;
  /** 「最强」（Pikafish，X4）另记一栏：不算进全力以赴、不算连胜、最快将死。 */
  strong?: { you: number; her: number; draw: number };
}

export interface GoStats {
  /** 9 路多一栏「棋逢对手」（有了才写）。 */
  levels: Record<Level, { you: number; her: number; draw: number }> & { adaptive?: { you: number; her: number; draw: number } };
  streak: number;
  bestStreak: number;
  /** 同一难度、同一种让子连着的结果（她提议改让子，docs/go.md §1.5；G4）。 */
  hcRun?: GoHcRun | null;
}

const zero = () => ({ you: 0, her: 0, draw: 0 });
export function emptyStats(): Stats {
  return { levels: { easy: zero(), normal: zero(), hard: zero(), adaptive: zero() }, guide: zero(), streak: 0, bestStreak: 0 };
}
const emptyGo = (): GoStats => ({ levels: { easy: zero(), normal: zero(), hard: zero() }, streak: 0, bestStreak: 0 });
const emptyXq = (): XqStats => ({ levels: { easy: zero(), normal: zero(), hard: zero(), adaptive: zero() }, streak: 0, bestStreak: 0, fastestMate: null });
/** 成绩的名字（最多 12 字）：「围棋 9 路最长连胜」。 */
export const goStreakName = (size: number) => `围棋 ${size} 路最长连胜`;

export function loadStats(file: string): Stats {
  const stats = emptyStats();
  const wdl = (s: { you?: unknown; her?: unknown; draw?: unknown } | undefined) => ({
    you: int(s?.you, 1e6) ?? 0,
    her: int(s?.her, 1e6) ?? 0,
    draw: int(s?.draw, 1e6) ?? 0,
  });
  try {
    if (!existsSync(file)) return stats;
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<Stats>;
    for (const l of [...LEVELS, "adaptive" as const]) if (raw.levels?.[l]) stats.levels[l] = wdl(raw.levels[l]);
    if (raw.guide) stats.guide = wdl(raw.guide);
    stats.streak = int(raw.streak, 1e6) ?? 0;
    stats.bestStreak = int(raw.bestStreak, 1e6) ?? 0;
    for (const n of GO_SIZES) {
      const g = raw.go?.[String(n) as "9"];
      if (!g) continue;
      const out = emptyGo();
      for (const l of LEVELS) if (g.levels?.[l]) out.levels[l] = wdl(g.levels[l]);
      if (g.levels?.adaptive) out.levels.adaptive = wdl(g.levels.adaptive);
      out.streak = int(g.streak, 1e6) ?? 0;
      out.bestStreak = int(g.bestStreak, 1e6) ?? 0;
      const r = g.hcRun;
      if (r && typeof r.key === "string" && r.key.length <= 60 && (r.who === "you" || r.who === "her")) out.hcRun = { key: r.key, who: r.who, n: int(r.n, 1e6) ?? 0 };
      (stats.go ??= {})[String(n) as "9"] = out;
    }
    if (raw.xiangqi) {
      const x = raw.xiangqi;
      const out = emptyXq();
      for (const l of [...LEVELS, "adaptive" as const]) if (x.levels?.[l]) out.levels[l] = wdl(x.levels[l]);
      out.streak = int(x.streak, 1e6) ?? 0;
      out.bestStreak = int(x.bestStreak, 1e6) ?? 0;
      out.fastestMate = int(x.fastestMate, XQ_MAX_TURNS) || null;
      if (x.strong) out.strong = wdl(x.strong);
      const r = x.hcRun;
      if (r && typeof r.key === "string" && r.key.length <= 60 && (r.who === "you" || r.who === "her")) out.hcRun = { key: r.key, who: r.who, n: int(r.n, 1e6) ?? 0 };
      stats.xiangqi = out;
    }
  } catch {
    // 坏了就从头算
  }
  return stats;
}

type GameEnd = Extract<FromPage, { type: "game-end" }>;

/** 一局完了改胜负：指导局另记，不算连胜；围棋按路数另记。 */
export function tally(stats: Stats, end: GameEnd): Stats {
  if (end.game === "xiangqi" && end.mode === "guide") {
    stats.guide[end.result]++;
    return stats;
  }
  if (end.game === "xiangqi") {
    const x = (stats.xiangqi ??= emptyXq());
    // 「最强」（Pikafish）单独一栏，别的都不动（连胜、最快将死、让子提议）
    if (end.strong) {
      (x.strong ??= zero())[end.result]++;
      return stats;
    }
    // 「跟着你」单独一栏；连胜照认真算，试探局不算（和五子棋一样）
    x.levels[end.adaptive ? "adaptive" : end.level][end.result]++;
    if (end.level !== "easy" && !end.probe) {
      if (end.result === "you") x.streak++;
      else if (end.result === "her") x.streak = 0;
      x.bestStreak = Math.max(x.bestStreak, x.streak);
    }
    if (end.result === "you" && end.reason === "mate" && !end.undos && end.xqHandicap === "none" && end.level !== "easy" && !end.probe)
      x.fastestMate = x.fastestMate ? Math.min(x.fastestMate, end.yourMoves) : end.yourMoves;
    // 让子她提议：同一难度、同一种让子连着的结果（「棋逢对手」不算：她自己会调力气）
    if (!end.adaptive)
      x.hcRun = hcRunNext(x.hcRun ?? null, { mode: end.mode, level: end.level, handicap: (end.xqHandicap ?? "none") as XqHandicap, giver: end.giver ?? "her", result: end.result, probe: end.probe });
    return stats;
  }
  if (end.game === "go") {
    const key = String(end.size ?? 9) as "9";
    const g = ((stats.go ??= {})[key] ??= emptyGo());
    // 「棋逢对手」（9 路）单独一栏，连胜照认真算；试探局不算连胜
    if (end.adaptive) (g.levels.adaptive ??= zero())[end.result]++;
    else g.levels[end.level][end.result]++;
    if (end.level !== "easy" && !end.probe) {
      if (end.result === "you") g.streak++;
      else if (end.result === "her") g.streak = 0;
      g.bestStreak = Math.max(g.bestStreak, g.streak);
    }
    return stats;
  }
  if (end.mode === "guide") {
    stats.guide[end.result]++;
    return stats;
  }
  // 「跟着你」单独一栏；连胜照认真、全力那样算（她在认真跟你下，§4.5），试探局不算（她还在看你）
  stats.levels[end.adaptive ? "adaptive" : end.level][end.result]++;
  if (end.level !== "easy" && !end.probe) {
    if (end.result === "you") stats.streak++;
    else if (end.result === "her") stats.streak = 0;
    stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
  }
  return stats;
}

/** 围棋一局的结果（「她胜 2¾ 子（5.5 目）」「主人认输」）。 */
export function goResultText(end: GameEnd): string {
  if (end.resigned) return "主人认输，她赢了";
  if (end.herResigned) return "她认输，主人赢了";
  if (end.agreed) return "主人求和，她答应了，和棋";
  if (end.result === "draw") return "数子和棋";
  const m = typeof end.margin === "number" ? marginText(end.margin) : "";
  return `数子${end.result === "her" ? "她" : "主人"}胜 ${m}`;
}

/** 一局的小结（最多 80 字）：她下一句聊天时知道。 */
export function summary(end: GameEnd, stats: Stats): string {
  if (end.game === "xiangqi") {
    const you = end.herColor === "red" ? "执黑" : "执红";
    const hc = end.xqHandicap && end.xqHandicap !== "none" ? `，${handicapText(end.xqHandicap, end.giver ?? "her")}` : "";
    const x = stats.xiangqi;
    const res = xqResultText({ result: end.result, reason: end.reason ?? "agreed", resigned: end.resigned, herResigned: !!end.herResigned });
    const guide = end.mode === "guide";
    const tail = [end.undos ? `悔棋 ${end.undos} 次` : "", !guide && end.level !== "easy" && x && x.streak >= 2 ? `主人 ${x.streak} 连胜` : ""].filter(Boolean).join("，");
    return `象棋（${guide ? "指点" : end.strong ? "最强 · Pikafish" : LEVEL_NAME[end.adaptive ? "adaptive" : end.level]}${hc}）：主人${you}，${end.moves} 步，${res}${tail ? `（${tail}）` : ""}`.slice(0, 80);
  }
  if (end.game === "go") {
    const you = end.herColor === "black" ? "执白" : "执黑";
    const hc = end.handicap ? `，${end.herColor === "black" ? "主人让她" : "她让主人"} ${end.handicap} 子` : "";
    const g = stats.go?.[String(end.size ?? 9) as "9"];
    const tail = [end.undos ? `悔棋 ${end.undos} 次` : "", end.level !== "easy" && g && g.streak >= 2 ? `主人 ${g.streak} 连胜` : ""].filter(Boolean).join("，");
    return `围棋 ${end.size ?? 9} 路（${LEVEL_NAME[end.adaptive ? "adaptive" : end.level]}${hc}）：主人${you}，${end.moves} 手，${goResultText(end)}${tail ? `（${tail}）` : ""}`.slice(0, 80);
  }
  const you = end.herColor === "black" ? "执白" : "执黑";
  const head = end.mode === "guide" ? `${GAMES[end.game]}（指点）：主人${you}` : `${GAMES[end.game]}（${LEVEL_NAME[end.adaptive ? "adaptive" : end.level]}）：主人${you}`;
  const body =
    end.result === "you"
      ? `下到第 ${end.moves} 手连五，赢了你`
      : end.result === "draw"
        ? end.agreed
          ? `第 ${end.moves} 手主人求和，她答应了，和棋`
          : `下满了，和棋`
        : end.resigned
          ? `第 ${end.moves} 手认输，你赢了`
          : `第 ${end.moves} 手被你连五，你赢了`;
  const tail = [end.undos ? `悔棋 ${end.undos} 次` : "", end.mode === "play" && end.level !== "easy" && !end.probe && stats.streak >= 2 ? `主人 ${stats.streak} 连胜` : ""]
    .filter(Boolean)
    .join("，");
  return `${head}，${body}${tail ? `（${tail}）` : ""}`.slice(0, 80);
}

/** 结束时她说哪一种。 */
export function endKind(end: GameEnd): string {
  if (end.game === "xiangqi") {
    if (end.result === "draw") return "xq-draw";
    if (end.resigned) return "resign";
    if (end.herResigned) return "xq-her-resign";
    if (end.result === "her") return "xq-she-won";
    return end.level === "hard" ? "xq-you-won-hard" : "xq-you-won";
  }
  // 你求和、她接了（五子棋、围棋）
  if (end.agreed) return "draw-agreed";
  if (end.game === "go") {
    if (end.result === "draw") return "draw";
    if (end.resigned) return "resign";
    if (end.herResigned) return "go-her-resign";
    return end.result === "her" ? "go-she-won" : "go-you-won";
  }
  if (end.result === "draw") return "draw";
  if (end.result === "her") return end.resigned ? "resign" : "she-won";
  return end.level === "hard" && end.mode === "play" && !end.adaptive ? "you-won-hard" : "you-won";
}

// ── 页面的偏好（收没收起、哪一页、玩法、难度、棋风笔记进不进长期记忆）──────

export interface Prefs {
  collapsed: boolean;
  tab: "game" | "review" | "bond" | "ai" | "settings" | "primer";
  /** 玩法：对弈、指点、启蒙（象棋、围棋）、残局（五子棋，R1）；别的棋选着别人的那一样按对弈。 */
  mode: Mode | "primer" | "puzzle" | "journey" | "jieqi";
  /** 揭棋的细则「士象自由」（R5，新局笺）。 */
  jqFree?: boolean;
  /** 难度；「跟着你」只有五子棋有（象棋、围棋选着它时按认真）。新装的默认「跟着你」，老玩家不改（§4.6）。 */
  level: Level | "adaptive";
  /**
   * 难度按棋种记（docs/board-games-ui.md §6 第 8 条，U1）：页面换棋签时把 level 存进这里、换成那种棋的那一份；
   * level 一直是现在这种棋的。没记过的那种棋照 level。
   */
  levels?: Partial<Record<GameId, Level | "adaptive">>;
  /** 新局笺的细则展开着（U2；三种棋一份）。 */
  sheetMore?: boolean;
  /** 看过的花样：不在这里、又能用的是刚解锁的——新局笺的细则自动展开一次、按钮带小点；页面看过了写回来（src/access.ts 的 SHEET_VARIANTS）。 */
  seenNew?: string[];
  /** 棋缘页手卷上看过的那一段：比它高的那一段第一次看时落款、盖印；没有就当看过现在这一段（老玩家不补播）。 */
  bondSeen?: number;
  /** 哪天开过第一盘（本机日期 YYYY-MM-DD）：每天第一盘新局笺收起时盘中浮一个书法「请」字。 */
  openDay?: string;
  /** 小窗的字号（docs/board-games-ui.md「字号和窗口」）：小 · 中 · 大（默认大）。 */
  textSize?: "s" | "m" | "l";
  /** 字号迁移过（存着「中」的改成「大」，一次）；页面写 2。 */
  textV?: number;
  /** 动效（web/motion.js）：正常 · 少 · 关；没有就跟系统的「减少动态效果」（开了是关）。 */
  motion?: "normal" | "less" | "off";
  /** 声音（web/sound.js）：开（true）· 关；没有就是关。 */
  sound?: boolean;
  /** 音量 0–100（web/volume.js）；以前存的小 · 中 · 大读进来换成对应的数；没有就是 VOLUME_DEFAULT（以前的「小」）。 */
  volume?: number;
  /** 窗外（环境声，web/ambient.js）：开 · 关（false）；没有就是开。声音关着时不响。 */
  ambient?: boolean;
  /** 曲（背景音乐，web/music.js）：开（true）· 关；没有就是关。声音关着时不响。 */
  music?: boolean;
  /** 光影（web/feel-lighting.js）：跟着时间和天气 · 只跟主题（一直晴天白天）· 关；没有就是跟着时间和天气。 */
  lighting?: "live" | "theme" | "off";
  /** 老玩家：开局时她问过一句「要不要换个下法」（adapt-offer）；看过设置里那一点了（adaptSeen）。 */
  adaptOffered: boolean;
  adaptSeen: boolean;
  /** 她约你下棋（§3.8）：常约 / 偶尔（默认）/ 不约。「老对手」以后才有用。 */
  invite: InviteFreq;
  /** 主线没有话多话少时（接口 1.24），存在这里。 */
  talkLevel: PluginTalkLevel;
  /** 下什么（聊天里叫的、「扩展 ▸ 小游戏」点的开这一种）。 */
  game: GameId;
  /** 围棋：路数、让几子、谁让谁（her 她让你 / you 你让她）、落子（自动 / 一直两步 / 一直一步）、19 路的默认让子已经给过了。 */
  goSize: number;
  goHandicap: number;
  goGiver: "her" | "you";
  goPlace: "auto" | "two" | "one";
  go19Set: boolean;
  /** 围棋复盘里形势图开着（G4；下次复盘照样）。 */
  goOwn?: boolean;
  /**
   * 执子（新局页）：按棋种记，random 随机（默认）· first 执先走的那一方 · second 执后走的那一方（web/kinds.js 的 sideOf）。
   * 没记过的：五子棋、围棋随机；象棋看 xqSide（存着「执黑」的是挑过的，照旧；「执红」分不清是不是默认，当随机）。
   */
  sides?: Partial<Record<GameId, Side>>;
  /** 象棋：你执红 / 执黑（只读来换成 sides）、让子、谁让谁、坐标写法（纵线 / 字母）。 */
  xqSide: "red" | "black";
  xqHandicap: XqHandicap;
  xqGiver: "her" | "you";
  xqCoords: "files" | "letters";
  /** 象棋侧边栏的形势条（X2；对弈里也显示，能关）。 */
  xqBar: boolean;
  /** 象棋难度「最强」（X4，装了 Pikafish 才有）：level 是 hard，这里是 true。 */
  xqStrong: boolean;
  /** 「局后她提一句」：关了小窗过一会儿她在桌面上提一句刚才那盘（src/aftermath.ts）。 */
  afterTalk: boolean;
  /** 棋缘解锁的玩法（docs/board-games/bond.md §3.5；她提过才在设置里出现）：镜子局、快棋、三局两胜、连珠禁手（五子棋）。 */
  mirror: boolean;
  blitz: boolean;
  series: boolean;
  renju: boolean;
  /** 调试模式（设置最底下「调试（Debug）」；docs/board-games/debug-mode.md「调试模式」）：按棋缘解锁的都能用、把棋缘当作某一段；不改存档。 */
  debug: DebugPrefs;
}

/** 新局页的执子：随机 · 执先走的 · 执后走的。 */
export const SIDES = ["random", "first", "second"] as const;
export type Side = (typeof SIDES)[number];

export const defaultPrefs = (): Prefs => ({
  collapsed: false,
  tab: "game",
  mode: "play",
  level: "adaptive",
  adaptOffered: false,
  adaptSeen: false,
  invite: "sometimes",
  talkLevel: "normal",
  game: "gomoku",
  goSize: 9,
  goHandicap: 0,
  goGiver: "her",
  goPlace: "auto",
  go19Set: false,
  xqSide: "red",
  xqHandicap: "none",
  xqGiver: "her",
  xqCoords: "files",
  xqBar: true,
  xqStrong: false,
  afterTalk: true,
  mirror: false,
  blitz: false,
  series: false,
  renju: false,
  debug: { ...DEBUG_OFF },
});

function cleanPrefs(raw: Record<string, unknown>): Partial<Prefs> {
  const out: Partial<Prefs> = {};
  if (typeof raw.collapsed === "boolean") out.collapsed = raw.collapsed;
  if (raw.tab === "game" || raw.tab === "review" || raw.tab === "bond" || raw.tab === "ai" || raw.tab === "settings" || raw.tab === "primer") out.tab = raw.tab;
  if (isMode(raw.mode) || raw.mode === "primer" || raw.mode === "puzzle" || raw.mode === "journey" || raw.mode === "jieqi") out.mode = raw.mode;
  if (typeof raw.jqFree === "boolean") out.jqFree = raw.jqFree;
  if (isLevel(raw.level) || raw.level === "adaptive") out.level = raw.level;
  if (typeof raw.sheetMore === "boolean") out.sheetMore = raw.sheetMore;
  const seen = int(raw.bondSeen, 4);
  if (seen !== null) out.bondSeen = seen;
  if (typeof raw.openDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.openDay)) out.openDay = raw.openDay;
  const seenNew = cleanSeenNew(raw.seenNew);
  if (seenNew) out.seenNew = seenNew;
  if (raw.textSize === "s" || raw.textSize === "m" || raw.textSize === "l") out.textSize = raw.textSize;
  if (raw.textV === 2) out.textV = 2;
  if (raw.motion === "normal" || raw.motion === "less" || raw.motion === "off") out.motion = raw.motion;
  if (typeof raw.sound === "boolean") out.sound = raw.sound;
  const volume = cleanVolume(raw.volume);
  if (volume !== null) out.volume = volume;
  if (typeof raw.ambient === "boolean") out.ambient = raw.ambient;
  if (typeof raw.music === "boolean") out.music = raw.music;
  if (raw.lighting === "live" || raw.lighting === "theme" || raw.lighting === "off") out.lighting = raw.lighting;
  if (raw.levels && typeof raw.levels === "object" && !Array.isArray(raw.levels)) {
    const lv: Partial<Record<GameId, Level | "adaptive">> = {};
    for (const [k, v] of Object.entries(raw.levels as Record<string, unknown>)) if (isGame(k) && (isLevel(v) || v === "adaptive")) lv[k] = v;
    out.levels = lv;
  }
  if (typeof raw.adaptOffered === "boolean") out.adaptOffered = raw.adaptOffered;
  if (typeof raw.adaptSeen === "boolean") out.adaptSeen = raw.adaptSeen;
  if (isInviteFreq(raw.invite)) out.invite = raw.invite;
  if (isTalkLevel(raw.talkLevel)) out.talkLevel = raw.talkLevel;
  if (isGame(raw.game)) out.game = raw.game;
  if ((GO_SIZES as readonly number[]).includes(raw.goSize as number)) out.goSize = raw.goSize as number;
  const hc = int(raw.goHandicap, 9);
  if (hc !== null) out.goHandicap = hc >= 2 ? hc : 0;
  if (raw.goGiver === "her" || raw.goGiver === "you") out.goGiver = raw.goGiver;
  if (raw.goPlace === "auto" || raw.goPlace === "two" || raw.goPlace === "one") out.goPlace = raw.goPlace;
  if (typeof raw.go19Set === "boolean") out.go19Set = raw.go19Set;
  if (typeof raw.goOwn === "boolean") out.goOwn = raw.goOwn;
  if (raw.xqSide === "red" || raw.xqSide === "black") out.xqSide = raw.xqSide;
  if (raw.sides && typeof raw.sides === "object" && !Array.isArray(raw.sides)) {
    const sd: Partial<Record<GameId, Side>> = {};
    for (const [k, v] of Object.entries(raw.sides as Record<string, unknown>)) if (isGame(k) && (SIDES as readonly unknown[]).includes(v)) sd[k] = v as Side;
    out.sides = sd;
  }
  if ((XQ_HANDICAPS as readonly unknown[]).includes(raw.xqHandicap)) out.xqHandicap = raw.xqHandicap as XqHandicap;
  if (raw.xqGiver === "her" || raw.xqGiver === "you") out.xqGiver = raw.xqGiver;
  if (raw.xqCoords === "files" || raw.xqCoords === "letters") out.xqCoords = raw.xqCoords;
  if (typeof raw.xqBar === "boolean") out.xqBar = raw.xqBar;
  if (typeof raw.xqStrong === "boolean") out.xqStrong = raw.xqStrong;
  if (typeof raw.afterTalk === "boolean") out.afterTalk = raw.afterTalk;
  for (const k of ["mirror", "blitz", "series", "renju"] as const) if (typeof raw[k] === "boolean") out[k] = raw[k] as boolean;
  if (raw.debug !== undefined) out.debug = cleanDebug(raw.debug);
  return out;
}

export function loadPrefs(file: string): Prefs {
  try {
    if (!existsSync(file)) return defaultPrefs();
    // 有 prefs.json 的是老玩家：没存难度的照以前的默认（认真），不改成「跟着你」（§4.6、§11 第 8 条）
    return { ...defaultPrefs(), level: "normal", ...cleanPrefs(JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>) };
  } catch {
    return defaultPrefs();
  }
}

// ── 每一句的「这一刻」和「怎么说」──────

/** 关键时刻的 event 和 style（§3.1、§3.3）。 */
export function momentText(m: Moment, view: GameView, ply: Ply): { event: string; style: string } {
  const reply = view.plies[ply.turn];
  const replyText =
    reply && reply.by === "her" ? `她下一手 ${coord(reply.cell)} ${LABEL_TEXT[reply.label]}${reply.score <= -100 || reply.note === "win" ? "必胜" : ""}` : "";
  switch (m.id) {
    case "you-blunder": {
      const why = missedReason(ply);
      const best = ply.best[0];
      const head = `局势突变——主人第 ${ply.turn} 手 ${coord(ply.cell)} 大错（差 ${ply.diff ?? 0} 分${why ? `，${why}` : ""}）`;
      return {
        event: `${head}${replyText ? `，${replyText}` : best ? `，该下 ${coord(best.cell)}` : ""}。`,
        // 对弈里不讲为什么；指点局点出是什么错
        style: `一两句。可以得意，也可以心疼他；${why && view.mode === "guide" ? `点出是${why}，` : ""}别报一串坐标（最多提一个）。`,
      };
    }
    case "her-losing":
      return {
        event: ply.score >= 100 ? "她快输了：算法看出主人必胜。" : `她快输了：局势对主人很有利（${ply.score > 0 ? "+" : ""}${ply.score}）。`,
        style: "一两句，有点慌、不服气；别报坐标。",
      };
    case "her-winning":
      return {
        event: ply.score <= -100 || ply.note === "win" ? "她快赢了：算法已经找到必胜的下法。" : `她快赢了：局势对她很有利（−${-ply.score}）。`,
        style: "一两句，得意一下，别说太满；最多提一个坐标。",
      };
    case "you-good":
      return {
        event: `主人第 ${ply.turn} 手 ${coord(ply.cell)} 是好棋：${LABEL_TEXT[ply.label]}（局势 ${ply.before} → ${ply.score}）。`,
        style:
          view.mode === "guide"
            ? "一句，是他自己找到的（没用提示），可以夸，口气像老师看到学生开窍了；最多提一个坐标。"
            : "一句，夸他，或者假装不在意；最多提一个坐标。",
      };
    case "you-followed":
      return {
        event: `主人第 ${ply.turn} 手 ${coord(ply.cell)} ${LABEL_TEXT[ply.label]}：${helpText(view.help, ply.turn) || "这是指点局，主人用了提示"}，下对了（局势 ${ply.before} → ${ply.score}）。`,
        style: "一句，老师的口气（挡得对、就是这里），别惊讶、别夸张；最多提一个坐标。",
      };
    case "swing": {
      const prev = view.plies[ply.turn - 3];
      return {
        event: `这一个来回局势变了：${prev?.score ?? 0} → ${ply.score}，${leaning(ply.score)}。`,
        style: view.mode === "guide" ? "一句，说说局势变了；别报坐标。" : "一句短反应（紧张或者得意），别解释；别报坐标。",
      };
    }
  }
}

/** 你问的：event、style、问得到问不到模型时的那一句（算法拼的，ask-plain / hint-plain 台词的 {why}）。 */
export { LETTING };

export function askText(
  preset: AskPreset | undefined,
  text: string,
  view: GameView,
  opts: { hypo?: Ply } = {},
): { kind: PluginTalkKind; question: string; event: string; style: string; plain: string; recommend: boolean; maxChars: number } {
  const last = [...view.plies].reverse().find((p) => p);
  const lastYou = [...view.plies].reverse().find((p) => p?.by === "you");
  const strict = view.mode === "play" && view.level !== "easy";
  const wantsWhere = /下哪|走哪|该下|怎么下|提示|下在哪/.test(text);
  if (preset === "hint") {
    const next = last?.next ?? [];
    const top = next[0];
    return {
      kind: "hint",
      question: text || "提示",
      event: top
        ? `主人要提示：推荐 ${next.map((s) => `${coord(s.cell)}（${LABEL_TEXT[s.label]}）`).join("、")}。棋盘上已经标出来了。`
        : "主人要提示，算法还没算完这一手。",
      style: "说为什么，提一个坐标就够。",
      plain: top ? `${coord(top.cell)} 这里能${LABEL_TEXT[top.label].replace(/^挡/, "挡住")}` : "我还在看……",
      recommend: true,
      maxChars: 80,
    };
  }
  if (preset === "why" && opts.hypo) {
    const h = opts.hypo;
    const best = h.best.slice(0, 2).map((s) => coord(s.cell));
    return {
      kind: "asked",
      question: text || "为什么这步不好",
      event: `主人想下第 ${h.turn} 手 ${coord(h.cell)}，还没落子：${moveLine(h)}${best.length ? `；该下 ${best.join(" 或 ")}（棋盘上标了 1、2）` : ""}。`,
      style: "说为什么这步不好、该下哪，最多两个坐标。",
      plain: `差 ${h.diff ?? 0} 分，${missedReason(h) || "不太好"}`,
      recommend: true,
      maxChars: 100,
    };
  }
  if (!preset && view.mode === "play" && LETTING.test(text)) {
    // 「你是不是让我了」：照实答（§4.4）。跟着你：按主人最近的水平下的，没有故意让；让着你那一档确实在让
    const fact =
      view.level === "adaptive"
        ? (adaptLine(view) ?? "")
        : view.level === "easy"
          ? "这盘是主人选的「手下留情」：她确实让着主人下。"
          : `这盘是主人选的「${LEVEL_NAME[view.level]}」：她没有让。`;
    return {
      kind: "asked",
      question: text,
      event: `主人问她是不是让着他。照实说：${fact}`,
      style: `一两句，照实说，口气是你自己的（比如「……我要是让你，你看得出来。」）。${view.level === "adaptive" ? ADAPT_STYLE : "别报数。"}`,
      plain: view.level === "easy" ? "嗯，这盘是让着你的" : "没让，我认真下的",
      recommend: !strict,
      maxChars: 60,
    };
  }
  if (preset === "this-move" || /这步|这手/.test(text)) {
    if (!lastYou)
      return {
        kind: "asked",
        question: text || "这步怎么样",
        event: "主人还没下子。",
        style: "一两句，口语。",
        plain: "你还没下呢",
        recommend: !strict,
        maxChars: 60,
      };
    const g = grade(lastYou.diff ?? 0);
    return {
      kind: "asked",
      question: text || "这步怎么样",
      event: `主人问他第 ${lastYou.turn} 手 ${coord(lastYou.cell)} 怎么样。${moveLine(lastYou)}。`,
      style: g === "好" ? "一两句，说好在哪；最多提一个坐标。" : "一两句，照分析说问题在哪；最多提一个坐标。",
      plain: `差 ${lastYou.diff ?? 0} 分，${g === "大错" ? "问题挺大" : g === "缓手" ? "有点缓" : "问题不大"}`,
      recommend: !strict,
      maxChars: 60,
    };
  }
  if (preset === "losing" || /输|赢|局势/.test(text)) {
    const s = last?.score ?? 0;
    return {
      kind: "asked",
      question: text || "我是不是要输了",
      event: `主人问局势：${leaning(s)}（${s > 0 ? "+" : s < 0 ? "−" : ""}${Math.abs(s)}）。`,
      style: "一两句，照局势说，别说分析里没有的胜负。",
      plain: leaning(s).replace(/^局势/, ""),
      recommend: !strict,
      maxChars: 60,
    };
  }
  if (wantsWhere && strict) {
    return {
      kind: "asked",
      question: text,
      event: "主人在对弈里问下哪：对弈里不给提示，算法也不给推荐点。",
      style: "对弈里不给提示，逗他一句；别说任何坐标。",
      plain: "对弈可不给提示哦",
      recommend: false,
      maxChars: 50,
    };
  }
  return {
    kind: "asked",
    question: text,
    event: last ? `主人在下棋时说的话。现在：${leaning(last.score)}。` : "主人在下棋时说的话。",
    style: "一两句，口语；照【游戏给的】回答，不知道的别编。",
    plain: last ? leaning(last.score).replace(/^局势/, "") : "我在想",
    recommend: !strict,
    maxChars: 80,
  };
}

// ── 接起来 ─────────────────────────────

interface Live {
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
  /** 还没说完的那一句（src/talk-pace.ts：新的顶掉、过时撤掉）。 */
  pending: TalkMark | null;
  /** 你最近几手的时间（判下得快，src/talk-pace.ts）。 */
  yours?: number[];
  over: boolean;
  undoSaid: boolean;
  /** 复盘里「从这里换一手」接着下的（指导，不算成绩、不进对局记录、不交代给她）。 */
  branch: boolean;
  /** 争一手「亲手下」的那一盘（branch 的一种）：她一路不说话。 */
  hand?: boolean;
  /** 「跟着你」（docs/adaptive-level.md §4.7）：她用过的几段、试探局的检查点做过哪几个、换了几次、等页面换的那一级、往上换过没有。 */
  adapt?: AdaptLive;
}

type AdaptLive = XqAdapt & { segments: Segment[] };

/** 有「跟着你」的棋（围棋只有 9 路，水平分存在 go9）。 */
export type AdaptGame = "gomoku" | "xiangqi" | "go";
export const ADAPT_GAMES: AdaptGame[] = ["gomoku", "xiangqi", "go"];
const ADAPT_CONFIG: Record<AdaptGame, KindConfig> = { gomoku: GOMOKU_CONFIG, xiangqi: CONFIGS.xiangqi!, go: CONFIGS.go9! };
/** 水平分存在 level.json 的哪一种（围棋按路数分开，只有 9 路有梯子）。 */
const levelKind = (k: AdaptGame): LevelKind => (k === "go" ? "go9" : k);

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
interface GoLive {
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
  over: boolean;
  undoSaid: boolean;
  /** 「棋逢对手」（9 路）：她用过的几段、试探局的检查点。 */
  adapt?: AdaptLive;
  /** 复盘里「从这里换一手」的那一盘（G4）：指点，不算成绩、不进记录、不交代给她。 */
  branch?: boolean;
}

/**
 * opts.spawn：起程序（Pikafish）用的；不给用 node:child_process 的。给 null 是这里起不了别的程序（单独运行的网页版，docs/standalone.md §14）：
 * 设置里不出 Pikafish 那几项（xq-engine 那条带 programs: false），象棋一直用自带引擎。
 */
export function activate(
  cirra: CirraHost,
  opts: {
    rng?: () => number;
    now?: () => number;
    spawn?: SpawnFn | null;
    timers?: Timers;
    /**
     * 存档、棋谱（象棋、围棋）、棋谱本导出时顺手交给你的（单独运行：浏览器下载）；不给就只写进数据文件夹的 exports/
     * （docs/standalone.md §16、§18）。
     */
    saveFile?: (name: string, text: string) => void;
    /** 同上，桌面版：弹「另存为」写到你选的地方（给了就不用 saveFile；exports/ 照旧写，docs/standalone.md §19、src/hand-out.ts）。 */
    saveAs?: SaveAs;
    /**
     * 能不能开调试模式（默认能）。给 false（单独运行、地址没带 ?debug，docs/standalone.md §21）：设置里不出调试开关，
     * 存档里开着的也当关着，页面发来的调试设置不认。
     */
    debug?: boolean;
    /** 导入以后马上重开（单独运行：重开页面）；不给就等下次插件起来（Cirra 里重开一次）。 */
    reload?: () => void;
    /** 写进导出的包里（只是看的）。 */
    version?: string;
  } = {},
) {
  const rng = opts.rng ?? Math.random;
  const now = opts.now ?? Date.now;
  // 存档导入（docs/standalone.md §16）：上次放进来等着换的，先换掉（这时各处的存档还没读）
  let importedNow: Extract<ApplyResult, { done: true }> | null = null;
  try {
    const r = applyPendingImport(cirra.data.dir, now());
    if (r.done) importedNow = r;
    else if ("bad" in r) cirra.problems.report("saves-import", `导入的存档没换上：${r.bad}`, "现在的存档没动");
  } catch (e) {
    cirra.log.warn("导入的存档没换上", e);
    cirra.problems.report("saves-import", `导入的存档没换完：${e instanceof Error ? e.message : String(e)}`, "原来的备份在数据文件夹的 backups 里");
  }
  const file = cirra.data.path("stats.json");
  const prefsFile = cirra.data.path("prefs.json");
  const styleFile = cirra.data.path("style.json");
  /**
   * 胜负、设置、棋风笔记、象棋引擎的设置这四个老文件：读不出来的先改名放到一边、⚠ 一行，再用默认的
   * （以前是静默用默认的，下一次存就把读不出来的那份盖掉了）。存的时候先写临时文件再改名；存不了 ⚠ 一行，存成了去掉。
   */
  const oldFile = (key: string, path: string, what: string) => {
    const aside = asideIfBad(path, now);
    if (aside) cirra.problems.report(key, `${what}（${basename(path)}）读不出来，从头开始记`, `原来的放在 ${basename(aside)}`);
    let failed = false;
    return (value: unknown, space: number) => {
      try {
        writeJsonAtomic(path, value, space);
        if (failed) cirra.problems.clear(key);
        failed = false;
      } catch (e) {
        failed = true;
        cirra.log.warn(`${what}没存上`, e);
        cirra.problems.report(key, `${what}存不了：${e instanceof Error ? e.message : String(e)}`, "看看数据文件夹能不能写");
      }
    };
  };
  const writeStats = oldFile("stats", file, "胜负");
  const writePrefs = oldFile("prefs", prefsFile, "设置");
  const writeStyleFile = oldFile("style", styleFile, "棋风笔记");
  let stats = loadStats(file);
  let prefs = loadPrefs(prefsFile);
  const debuggable = opts.debug !== false;
  if (!debuggable) prefs.debug = { ...DEBUG_OFF };
  let style: StyleData = loadStyle(styleFile);
  const records = new Records(cirra.data.path("records"), { rng, now, onError: (e) => cirra.log.warn("对局记录没写上", e) });
  // 封盘（docs/board-games-ui.md U2）：seals.json 存页面摆回来用的样子、记录 id、开局那一条；parked 是这次 Cirra 开着时插件这边放下的那一局（Live 原样）
  const seals = new Seals(cirra.data.path("seals.json"), { report: (text, hint) => cirra.problems.report("seals", text, hint), clear: () => cirra.problems.clear("seals"), now });
  const parked: Partial<Record<SealGame, { live: Live | GoLive | XqLive; recordId: string | null; start: Extract<FromPage, { type: "game-start" }> | null }>> = {};
  /** 现在下着的这一局的开局那一条（重建用）、页面最近报的样子（关窗时封起来用）。 */
  let activeStart: Extract<FromPage, { type: "game-start" }> | null = null;
  let activeSnap: { game: SealGame; snap: Record<string, unknown> } | null = null;
  /** Cirra 重开以后重建封着的那一局：照开局那一条再开一次、把下过的几手摆回去；这时她不说话、记录不重写。 */
  let replaying: { recordId: string | null } | null = null;
  // 棋缘（docs/board-games/bond.md §3.6）：读不出来的放到一边、⚠ 一行；存不了也 ⚠
  const problem = (key: string) => ({
    report: (text: string, hint?: string) => cirra.problems.report(key, text, hint),
    clear: () => cirra.problems.clear(key),
  });
  // 棋缘到了新阶段：报给她（接口 1.37，src/deeds.ts；老 Cirra 没有就不报）
  let stageDeeds: () => void = () => {};
  const bond = new BondStore(cirra.data.path("bond.json"), { ...problem("bond"), now, warn: (t) => cirra.log.warn(t), saved: () => stageDeeds() });
  // 调试模式（src/access.ts）：能不能用某样只问 access()；开着时拿住棋缘（不涨、不升段）、不报事迹、对局记录标「调试」
  // 没有模型（宿主没给 games.talk，单独运行）：棋缘藏起来（docs/standalone.md §15）。Cirra 里（接口 1.31 起一直给）照旧
  const access = () => accessOf(bond.data, prefs.debug, { noModel: !talk.available });
  bond.hold(prefs.debug.on);
  // 旧存档没有 seenNew：已经开了的花样算看过（只有以后新解锁的才自动展开细则、带小点）；有 prefs.json 的顺手存上
  if (!prefs.seenNew) {
    prefs.seenNew = seedSeenNew(bond.data);
    if (existsSync(prefsFile)) savePrefs();
  }
  /** 报事迹走这个：调试模式开着时没有 deeds（什么都不报）。 */
  const deedHost: DeedHost = {
    get deeds() {
      return prefs.debug.on ? undefined : cirra.deeds;
    },
    log: cirra.log,
  };
  stageDeeds = stageWatcher(deedHost, () => bond.data);
  const ledger = new LedgerStore(cirra.data.path("ledger.json"), { ...problem("ledger"), now });
  // 「跟着你」的水平分（docs/adaptive-level.md §3.7）：读不出来的放一边、⚠ 一行、从对局记录重新补算
  const levels = new LevelStore(cirra.data.path("level.json"), { ...problem("level"), now });
  // 启蒙的进度（docs/primer.md §7.1）：读不出来的放一边、⚠ 一行
  const primer = new PrimerStore(cirra.data.path("primer.json"), { ...problem("primer"), now });
  // 五子棋「残局」（R1，src/puzzle.ts）：做到第几档、做过哪几道
  const puzzles = new PuzzleStore(cirra.data.path("puzzles.json"), { ...problem("puzzles"), now });
  // 游历（R2，src/journey.ts）：正在走的一趟、最近 50 趟、局外的
  const journeyStore = new JourneyStore(cirra.data.path("journey.json"), { ...problem("journey"), now });
  // 象棋的游历（R3）：一种棋一份（§4.1「同时每种棋最多一趟在走」）
  const journeyXqStore = new JourneyStore(cirra.data.path("journey-xiangqi.json"), { ...problem("journey"), now });
  // 围棋的游历（R4）
  const journeyGoStore = new JourneyStore(cirra.data.path("journey-go.json"), { ...problem("journey"), now });
  // 一盘下完以后（src/aftermath.ts）：最近一局、连着谁赢、回到桌面那句今天说了几次
  const aft = new after.AftermathStore(cirra.data.path("aftermath.json"), { ...problem("aftermath"), now });
  /** 正在学的那一课：核过的每一道、第 3 次错叫过模型没有（一课最多一次）。 */
  let primerRun: { game: PrimerGame; lesson: string; rows: Map<string, StepRow>; stuckSaid: boolean } | null = null;
  /** 每种棋下一局「跟着你」用哪一级、是不是试探局、指导里她落子用哪一级（插件定，开局前推给页面）。 */
  const plans: Partial<Record<AdaptGame, { rung: string; probe: boolean; first: boolean; guide: string | null }>> = {};
  const talk: TalkHost = talkHost(cirra, {
    level: () => prefs.talkLevel,
    setLevel: (l) => {
      prefs.talkLevel = l;
      savePrefs();
    },
    say: (line) => pickLine(line.kind, line.values, rng)?.say,
    warn: (what, e) => cirra.log.warn(what, e),
  });
  let ready = false;
  /** 光影：小窗开着时在听天气（src/sky.ts），关了叫它停。 */
  let stopSky: (() => void) | null = null;
  /** 页面还没准备好时来的「开一局」（tag：聊天里对上的那个标签，接口 1.27）。 */
  let pending: { by: PluginGameStart["by"]; game?: GameId } | null = null;
  let live: Live | null = null;
  let goLive: GoLive | null = null;
  /** 正在下的一盘象棋（X1：规则、台词、记录）。 */
  let xqLive: XqLive | null = null;
  /** 页面在看以前的局、复盘（这时不给主线局面）。 */
  let viewingLive = true;
  let seq = 0;
  /**
   * 你在侧边栏问的、点的（提示、为什么、这步怎么样、打的一句）还没回完的那一句（不然前一句还在念，新问的一句要排在它后面）：再问一句就停掉它（主线停掉那次生成，不再念），小窗里已经出的字留着。
   */
  let asking: { cancel(): void; superseded: boolean } | null = null;
  /** 今天已经说过「今天说太多啦」（本机日期）。 */
  let tiredOn = "";
  // 水平突变的下滑由头（docs/adaptive-level.md §6.1）：这一局什么时候开的、开局说没说「好久没下了」；这一阵连着下了几盘（隔不到 10 分钟算连着，几种棋一起算）
  let gameStart = 0;
  let openedAway: number | null = null;
  const run = { first: 0, last: 0, games: 0 };
  /** 复盘里还在等的那一句（换了一步、问了新的，没出字的撤掉）。 */
  let reviewPending: { cancel(): void; started: boolean } | null = null;
  /** 这一局记不记进对局记录（换一手接着下的不记）。 */
  const recording = () => !replaying && !live?.branch && !xqLive?.branch && !goLive?.branch;
  /** 开一局的对局记录；重建封着的那一局时接着原来那一份。 */
  const beginRecord = (meta: Parameters<Records["begin"]>[0]) => {
    if (replaying && records.resume(replaying.recordId)) return;
    records.begin({ ...meta, ...(prefs.debug.on ? { debug: true as const } : {}) });
  };

  cirra.notifications.addSource({
    id: SOURCE,
    label: "棋枰",
    lines: LINE_KINDS,
    defaultLevel: "speak",
    // 下棋的话过了就没意义：忙的时候不攒
    whenBusy: "drop",
  });

  const post = (data: unknown) => cirra.windows.post(WINDOW, data);
  // 象棋引擎（X4，src/pikafish.ts）：你自己装的 Pikafish；设置存在 engine.json，用到时才起
  const engineFile = cirra.data.path("engine.json");
  let engineFound: string[] | null = null;
  const isFile = (p: string) => {
    try {
      return statSync(p).isFile();
    } catch {
      return false;
    }
  };
  const pika = new PikaManager({
    spawn:
      opts.spawn === null
        ? () => {
            throw new Error("这里起不了别的程序");
          }
        : (opts.spawn ?? ((exe, args, o) => spawn(exe, args, o))),
    ...(opts.timers ? { timers: opts.timers } : {}),
    platform: process.platform,
    isFile,
    dirname: pathDirname,
    cpus: cpus().length,
    log: (t) => cirra.log.warn(t),
    // 小窗开着才报（关着时开局会再报一次）
    onState: () => ready && sendEngine(),
  });
  activePika = pika;
  const programs = opts.spawn !== null;
  const sendEngine = () => post({ type: "xq-engine", state: pika.state, config: pika.config, programs, ...(engineFound ? { found: engineFound } : {}) });
  const writeEngine = oldFile("engine", engineFile, "象棋引擎的设置");
  const saveEngine = () => writeEngine(pika.config, 2);
  {
    let raw: unknown = null;
    try {
      if (existsSync(engineFile)) raw = JSON.parse(readFileSync(engineFile, "utf8"));
    } catch {
      raw = null;
    }
    void pika.configure(cleanPikaConfig(raw), false);
  }
  /** 改引擎设置（页面的「象棋引擎」那一块）：存下来、马上检查一遍。 */
  function engineSet(c: Partial<PikaConfig>) {
    void pika.configure({ ...pika.config, ...c }, true);
    saveEngine();
    sendEngine();
  }
  function engineFind() {
    engineFound = findPikafish({ platform: process.platform, env: process.env, isFile, join: pathJoin });
    if (engineFound.length && !pika.config.path) return engineSet({ path: engineFound[0], on: true });
    sendEngine();
  }
  // 五子棋引擎（src/rapfi.ts）：你自己装的 Rapfi，只做分析（复盘、争一手）；设置存在 gomoku-engine.json，用到时才起
  const gmEngineFile = cirra.data.path("gomoku-engine.json");
  let gmFound: string[] | null = null;
  const rapfi = new RapfiManager({
    spawn:
      opts.spawn === null
        ? () => {
            throw new Error("这里起不了别的程序");
          }
        : (opts.spawn ?? ((exe, args, o) => spawn(exe, args, o))),
    ...(opts.timers ? { timers: opts.timers } : {}),
    platform: process.platform,
    isFile,
    dirname: pathDirname,
    cpus: cpus().length,
    log: (t) => cirra.log.warn(t),
    onState: () => ready && sendGmEngine(),
  });
  activeRapfi = rapfi;
  const sendGmEngine = () => post({ type: "gm-engine", state: rapfi.state, config: rapfi.config, programs, ...(gmFound ? { found: gmFound } : {}) });
  const writeGmEngine = oldFile("gomoku-engine", gmEngineFile, "五子棋引擎的设置");
  {
    let raw: unknown = null;
    try {
      if (existsSync(gmEngineFile)) raw = JSON.parse(readFileSync(gmEngineFile, "utf8"));
    } catch {
      raw = null;
    }
    void rapfi.configure(cleanRapfiConfig(raw), false);
  }
  /** 改五子棋引擎设置（「对手」页的「五子棋引擎」那一块）：存下来、马上检查一遍。 */
  function gmEngineSet(c: Partial<RapfiConfig>) {
    void rapfi.configure({ ...rapfi.config, ...c }, true);
    writeGmEngine(rapfi.config, 2);
    sendGmEngine();
  }
  function gmEngineFind() {
    gmFound = findRapfi({ platform: process.platform, env: process.env, list: (d) => readdirSync(d), isFile, join: pathJoin });
    if (gmFound.length && !rapfi.config.path) return gmEngineSet({ path: gmFound[0]!, on: true });
    sendGmEngine();
  }
  function rapfiAsk(m: Extract<FromPage, { type: "gm-rapfi" }>) {
    void rapfi
      .analyze({ moves: m.moves, renju: m.renju, ...(m.ms ? { ms: m.ms } : {}) })
      .then((r) => post({ type: "gm-rapfi", id: m.id, raw: r?.raw ?? null, engine: r?.engine ?? null }))
      .catch(() => post({ type: "gm-rapfi", id: m.id, raw: null, engine: null }));
  }
  function pikaAsk(m: Extract<FromPage, { type: "xq-pika" }>) {
    void pika
      .analyze({ startFen: m.fen, moves: m.moves, ...(m.ms ? { ms: m.ms } : {}), purpose: m.purpose })
      .then((r) => post({ type: "xq-pika", id: m.id, raw: r?.raw ?? null, engine: r?.engine ?? null }))
      .catch(() => post({ type: "xq-pika", id: m.id, raw: null, engine: null }));
  }
  const sendStats = () => post({ type: "stats", stats });
  /** 「她和你」页：一句话、她记下的事、最近解锁的（不写数）。 */
  /** 能不能用某样（src/access.ts）：页面照这个开关花样、游历入口，挂「调试」印；页面不自己算。 */
  const sendAccess = () => post({ type: "access", access: accessView(access(), prefs.debug, debuggable) });
  /** 调试页「升品 / 降品」临时指定的品（只在内存里；关掉调试就清）。 */
  let debugPin: Partial<Record<BoardGame, number>> = {};
  const sendBond = () => {
    post({ type: "bond", bond: bondView(bond.data), items: ledgerView(ledger.data, (at) => stageAt(bond.data, at)), openings: openingsView(bond.data.openings), pins: pinView(levels.data, prefs.debug.on ? debugPin : {}) });
    sendAccess();
  };
  const sendLeft = () => post({ type: "left", left: talk.left(), available: talk.available });
  // 棋缘 Q2（src/bond-play.ts）：学你、开局起名、赌注、解锁的玩法和话题
  const q2 = bondPlay({
    bond,
    access,
    ledger,
    records,
    prefs: () => prefs,
    post,
    sayLine: (id, values) => sayLine(id, values),
    youSaid: (text) => {
      if (recording()) records.addTalk({ turn: turnNow(), who: "you", via: "sidebar", text });
      post({ type: "her", id: `l${++seq}`, kind: "you-said", text, via: "you", done: true, turn: turnNow(), you: true });
    },
    last: () => {
      const l = aft.data.last;
      return l && l.mode === "play" ? { result: l.result, close: l.finale === "she-won-close" } : null;
    },
    now,
    log: (t) => cirra.log.warn(t),
    // 赌「题字」：本子里已经有这一页就写上（还没收的，收的时候从赌注记录里带上）
    ink: (rec, ink) => {
      if (album.has(rec)) album.setInk(rec, ink);
    },
  });
  q2.onBond = () => sendBond();
  // 棋缘 Q3（src/bond-q3.ts）：棋谱本、写进她的长期记忆、小结带棋缘的事、邀约
  const album = new AlbumStore(cirra.data.path("album.json"), cirra.data.path("album"), { ...problem("album"), now, onError: (e) => cirra.log.warn("棋谱本没写上", e) });
  const q3 = bondQ3({
    bond,
    access,
    ledger,
    records,
    album,
    prefs: () => prefs,
    post,
    talk: (req) =>
      talk.talk(req).done.then(
        (r) => (r.status === "said" ? r.text : null),
        () => null,
      ),
    sayLine: (id, values) => sayLine(id, values),
    last: () => aft.data.last,
    path: (name) => cirra.data.path(name),
    handOut: (files, done) => handOut(files, opts, done),
    onBond: () => sendBond(),
    // 收进棋谱本：报一件小事（接口 1.37，src/deeds.ts；老 Cirra 不报）
    onAlbumAdded: (p) => reportAlbum(deedHost, p),
    now,
    log: (t) => cirra.log.warn(t),
  });
  /** 这一盘赌了什么（终局结算之前看）。 */
  const betNow = () => (bond.data.wager.cur ? STAKE_TEXT[bond.data.wager.cur.stake].what : null);
  /** 下过几盘象棋（第一次选象棋时要不要问「会下吗」）。 */
  const xqPlayed = () => {
    const x = stats.xiangqi;
    return !!x && Object.values(x.levels).some((v) => v.you + v.her + v.draw > 0);
  };
  /** 下过几盘围棋。 */
  const goPlayed = () => Object.values(stats.go ?? {}).some((g) => g && Object.values(g.levels).some((v) => v.you + v.her + v.draw > 0));
  /** 启蒙的进度、要不要问「会下吗」：不给 game 就两种都发。 */
  const sendPrimer = (game?: PrimerGame) => {
    for (const g of game ? [game] : (["xiangqi", "go"] as const)) {
      const played = (g === "go" ? goPlayed() : xqPlayed()) || records.list(0, 200).rows.some((r) => r.game === g);
      post({ type: "primer", game: g, view: primerView(primer.data, g), needAsk: primerNeedAsk(primer.data, g, played) });
    }
  };
  const save = () => writeStats(stats, 2);
  function savePrefs() {
    writePrefs(prefs, 2);
  }
  const turnNow = () => live?.view.moves.length ?? goLive?.view.moves.length ?? xqLive?.game.moves.length ?? 0;

  /** 说一句台词（pet.react），回她实际说的；记进对局记录、写进侧边栏。face：换掉台词自己的表情、时刻（终局照 finale.ts 的表）。 */
  const sayLine = (id: string, values?: Record<string, string | number>, kind = id, record = true, face?: Face, lead?: string): string | null => {
    if (replaying) return null;
    // 常用的几种按棋缘换档（lines.ts 的 tierLine）；记进对局记录的 kind 不变
    id = tierLine(id, after.toneOf(access().stage));
    const line = pickLine(id, values, rng);
    if (!line) return null;
    const said = talk.react({ line: { kind: line.kind, values: values ?? {} }, say: line.say, emotion: face?.emotion ?? line.emotion, moment: face ? face.moment : line.moment });
    if (said.said === null) return null;
    if (record && recording()) records.addTalk({ turn: turnNow(), who: "her", via: said.via === "model" ? "model" : said.via, kind, text: said.said });
    post({ type: "her", id: `l${++seq}`, kind, text: said.said, via: said.via, done: true, turn: turnNow(), ...(lead ? { lead } : {}) });
    return said.said;
  };

  const pushContext = () => {
    if (xqLive) {
      if (xqLive.over || !viewingLive) return talk.setContext(null);
      const v = xqView(xqLive);
      return talk.setContext({ line: xqContextLine(v), full: xqContextFull(v), turn: xqRound(v, v.moves.length) });
    }
    if (goLive) {
      if (goLive.over || !viewingLive) return talk.setContext(null);
      const v = goLive.view;
      return talk.setContext({ line: goContextLine(v), full: goStateText(v), turn: foldTurn(v.moves.length, v.size) });
    }
    if (!live || live.over || !viewingLive) return talk.setContext(null);
    talk.setContext({ line: contextLine(live.view), full: contextFull(live.view), turn: live.view.moves.length });
  };

  /**
   * 叫她说一句（主线管叫不叫模型）。onEnd 拿到她实际说的（没说是 null）。
   * 开局、关键时刻（extra.moment）照 src/talk-pace.ts 管时机：同时只留最新的一句；关键时刻说的那一手（extra.at，默认现在）
   * 已经过去了不说，你下得快时不要紧的不说、要紧的直接说台词；先垫的那句用这个时刻自己的台词（不垫主线通用的「嗯……」）。
   */
  function speak(
    req: Omit<PluginTalkRequest, "onText">,
    extra: { moment?: boolean; at?: number; question?: { text: string; via: "sidebar" }; onEnd?: (text: string | null) => void; see?: { recordId: string; turn: number }; lead?: string } = {},
  ) {
    if (replaying) return;
    const id = `t${++seq}`;
    // 围棋、象棋报给主线的是折算手数、回合数（节奏），小窗、对局记录里写真的手数、步数
    const turn = goLive || xqLive ? turnNow() : (req.turn ?? turnNow());
    const game = live;
    const xq = xqLive;
    const holder: { pending: TalkMark | null; yours?: number[]; lineAt?: number } | null = live ?? xqLive ?? goLive;
    const paced = !!holder && (extra.moment || req.kind === "opening");
    const weight = req.kind === "moment" && req.weight === "must" ? "must" : "normal";
    // 这一手走完已经说过一句（将军、被将、吃子）：关键时刻不再说（一个时刻只说一句）；要紧的那句当作说过了
    if (paced && extra.moment && holder!.lineAt === (extra.at ?? turn)) {
      extra.onEnd?.(null);
      return;
    }
    if (paced && extra.moment) {
      const plan = planMoment(holder!, { weight, turn: extra.at ?? turn }, turnNow());
      if (plan === "skip") return;
      if (plan === "line") {
        // 你下得快：要紧的这句不等模型，马上说台词（sayLine 自己按棋缘换档、记进对局记录）
        const fb = req.fallback;
        if (fb && "kind" in fb) sayLine(fb.kind, fb.values);
        else if (fb) talk.react({ say: fb.say, ...(req.emotion ? { emotion: req.emotion } : {}) });
        return;
      }
    }
    // 「跟着你」：别说难度、档、让你，别报数（§4.4）
    const adaptOn = xqLive ? xqLive.mode === "play" && !!xqLive.adapt : goLive ? goLive.mode === "play" && !!goLive.adapt : live?.view.mode === "play" && live.view.level === "adaptive";
    if (adaptOn && !(req.style ?? "").includes(ADAPT_STYLE)) req = { ...req, style: (req.style ?? "") + ADAPT_STYLE };
    // 对弈里（不是指点局）她自己开口的只说短反应（src/voice.ts 的 playTalk）
    const modeNow = xqLive ? xqLive.mode : goLive ? goLive.mode : live?.view.mode;
    if (modeNow === "play") req = playTalk(req);
    // 她的口气（src/voice.ts）：每句带上，开局、关键时刻收短，退回的台词按棋缘换档
    req = withVoice(req, access().stage);
    // 关键时刻不垫（一个时刻只说一句：原来先垫这个时刻的台词、模型那句跟在后面，说两句）；叫不了模型时说 fallback 那句
    if (req.kind === "moment" && req.filler === undefined) req = { ...req, filler: false };
    const mark: TalkMark = { cancel: () => h.cancel(), turn: extra.at ?? turn, kind: req.kind === "opening" ? "opening" : "moment", weight };
    // 开局的官话：小窗先写它，三个点跳着，她的话接在后面
    const lead = extra.lead ? { lead: extra.lead } : {};
    post({ type: "her", id, kind: req.kind, thinking: true, turn, ...lead });
    // 先撤掉还没说完的旧的那句（同时只留最新的一句；主线那边旧的在排、在生成都会停，不冒气泡）
    if (paced) dropTalk(holder);
    // 再问一句：还没回完的上一问停掉（同时只等最新的一问）
    if (extra.question && asking) {
      asking.superseded = true;
      asking.cancel();
      asking = null;
    }
    const h = talk.talk({
      ...req,
      onText: (delta) => {
        post({ type: "her", id, kind: req.kind, delta, turn });
      },
    });
    if (paced) beginTalk(holder!, mark);
    const ask = extra.question ? { cancel: () => h.cancel(), superseded: false } : null;
    if (ask) asking = ask;
    void h.done.then(
      (r) => {
        finishTalk(holder, mark);
        if (ask && asking === ask) asking = null;
        if (r.status === "fallback" && r.reason === "rate" && extra.question) {
          post({ type: "slow", id, text: extra.question.text, line: pickLine("ask-slow", {}, rng)?.say ?? "慢一点" });
          return;
        }
        const rec = xq ? xq === xqLive : game === live && !game?.branch && (!!game || !!goLive);
        if (extra.question && rec) records.addTalk({ turn, who: "you", via: "sidebar", text: extra.question.text });
        const text = r.status === "said" ? r.text : r.status === "fallback" ? (r.text ?? null) : null;
        const via = r.status === "said" ? "model" : "line";
        if (text && rec) records.addTalk({ turn, who: "her", via, kind: req.kind, text });
        // 撤掉的（过时了）：小窗里已经出的半句也收掉（dropped）
        // 被你的下一问顶掉的：已经出的字留在小窗里（不 dropped）；过时撤掉的照旧收掉
        post({ type: "her", id, kind: req.kind, text, via, done: true, turn, ...(r.status === "fallback" ? { reason: r.reason } : {}), ...(r.status === "cancelled" && !ask?.superseded ? { dropped: true } : {}), ...(extra.see && text ? { see: extra.see } : {}), ...lead });
        if (r.status === "fallback" && r.reason === "day") tired();
        sendLeft();
        extra.onEnd?.(text);
      },
      () => post({ type: "her", id, kind: req.kind, text: null, done: true, turn }),
    );
    return h;
  }

  /**
   * 开局只说一句（原来先说台词、再叫 opening，每局开头她都说两句）：
   * 要你答的、得原话说的（问换不换「跟着你」、让不让子，赌输了「欠一句」，ask）只说那句台词、不叫模型；
   * 别的叫 opening，那句台词当退路（棋缘要提的事、引诗的退路优先），叫不了模型、被限住时说它。
   */
  function openWith(line: { id: string; values?: Record<string, string | number>; ask: boolean }, req: Omit<PluginTalkRequest, "onText">, onEnd?: (text: string | null) => void, lead?: string) {
    // 没有 games.talk（旧主线、单独运行）：直接说台词（同时记进对局记录、写进小窗）
    if (line.ask || !talk.available) {
      sayLine(line.id, line.values, line.id, true, undefined, lead);
      return;
    }
    speak({ ...req, fallback: req.fallback ?? { kind: line.id, values: line.values ?? {} } }, { ...(onEnd ? { onEnd } : {}), ...(lead ? { lead } : {}) });
  }

  /**
   * 终局也只说一句（原来先说输赢那句台词、再叫 ending「接着刚才那句说」）：
   * 她的表情、动作（finale.ts 的表）马上做（不说话），叫 ending，输赢那句台词当退路；
   * 出师、升品、水平突变、关键一手有自己的退路时用那句（输赢盘面上写着；关键一手那句带「看那一手」）。
   * 没有 games.talk 又没有别的要说：直接说输赢那句。
   */
  function endWith(line: { id: string; values: Record<string, string | number> }, face: Face, req: Omit<PluginTalkRequest, "onText">, extra: Parameters<typeof speak>[1] = {}) {
    if (replaying) return;
    if (!talk.available && !req.fallback) {
      sayLine(line.id, line.values, undefined, true, face);
      return;
    }
    talk.react({ emotion: face.emotion, ...(face.moment ? { moment: face.moment } : {}) });
    speak({ ...req, fallback: req.fallback ?? { kind: line.id, values: line.values } }, extra);
  }

  function tired() {
    // 「今天说累了」说的是主线每天的上限：没有模型（单独运行）时没有这回事，不说（docs/standalone.md §13）
    if (!talk.available) return;
    const day = new Date(now()).toDateString();
    if (tiredOn === day) return;
    tiredOn = day;
    // 一局完了（复盘里）用完的：不记进那一局
    sayLine("talk-tired", undefined, "talk-tired", !!live && !live.over);
  }

  const notes = () => notesLines(style);

  function onPly(ply: Ply) {
    if (!live || live.over) return;
    const view = live.view;
    if (ply.turn > view.moves.length || view.moves[ply.turn - 1] !== ply.cell) return; // 悔过棋、过时的
    view.plies[ply.turn - 1] = ply;
    if (recording()) records.scoreMove(ply.turn, ply.score, ply.diff, !!ply.only);
    pushContext();
    adaptCheck();
    // 指导（§3.9）：你最近一手（这一手是你的就是这一手）用没用帮助
    const guide = view.mode === "guide";
    const yourTurn = ply.by === "you" ? ply.turn : ply.turn - 1;
    const aided = guide && aidedBy(view.help?.[yourTurn - 1]);
    if (guide && ply.by === "you") {
      const help = view.help?.[ply.turn - 1] ?? [];
      // 被拦下以后收回、改下的这一手没问题
      if (help.includes("retracted") && (ply.diff ?? 0) < THRESHOLDS.blunder) live.guideFacts.fixed++;
      // 用了帮助，挡掉了她的必胜
      if (aided && ply.before <= -100 && ply.score > -100) live.guideFacts.hint = true;
    }
    // 亲手下：她在罚你，一路不说话
    if (live.hand) return;
    const m = judge(ply, view.plies, live.moments, { guide, aided });
    if (!m) return;
    if (m.id === "you-blunder") {
      live.blunders++;
      const miss = missedOf(view.plies[ply.turn - 2], ply);
      if (miss) live.missed.push(miss);
    }
    if (m.id === "you-good") {
      live.goods++;
      if (guide) live.guideFacts.ownGood = true;
    }
    // 前一句还没说完：speak 里按 talk-pace 定（新的顶掉旧的；要紧的不让不要紧的顶掉）
    const { event, style: how } = momentText(m, view, ply);
    const turn = ply.turn;
    const moments = live.moments;
    speak(
      {
        kind: "moment",
        weight: m.weight,
        turn,
        state: stateText(view, { at: turn, notes: notes() }),
        event,
        style: how,
        maxChars: 60,
        ...(m.line ? { fallback: { kind: m.line } as PluginReactionLine } : {}),
      },
      { moment: true, onEnd: () => m.weight === "must" && mustDone(moments, turn) },
    );
  }

  // ── 「跟着你」（docs/adaptive-level.md §3、§4；五子棋、象棋）────────────

  /** 对局记录里的这种棋（补算用，§3.4）。象棋按规则摆一遍，补上每一步是不是开局库里的、是不是只有一步能走。 */
  function pastGames(kind: AdaptGame): (PastGame & { moves: (PastGame["moves"][number] & { book?: boolean })[] })[] {
    const out: (PastGame & { moves: (PastGame["moves"][number] & { book?: boolean })[] })[] = [];
    for (const row of records.list(0, 1000).rows) {
      if ((row.game ?? "gomoku") !== kind) continue;
      const r = records.load(row.id);
      if (!r || !r.meta.result) continue;
      // 调试模式里下的不算水平分（docs/board-games/debug-mode.md「调试模式」）
      if (r.meta.debug) continue;
      // 围棋只算 9 路（13、19 路另一种，没有梯子）
      if (kind === "go" && (r.meta.size ?? 9) !== 9) continue;
      const flags = kind === "xiangqi" ? xqMoveFlags(r.meta.fen, r.moves.map((m) => m.cell)) : null;
      out.push({
        at: r.meta.startedAt,
        game: kind,
        mode: r.meta.mode,
        level: r.meta.level,
        you: r.meta.you,
        result: r.meta.result,
        // Pikafish 算的那几步：补算水平分不用它的损失
        moves: flags ? r.moves.slice(0, flags.length).map((m, k) => ({ ...m, ...(m.pf ? { diff: null } : {}), ...(flags[k].book ? { book: true } : {}), ...(flags[k].only ? { only: true as const } : {}) })) : r.moves,
        ...(r.meta.rungs ? { rungs: r.meta.rungs } : {}),
        ...((r.meta.xqHandicap && r.meta.xqHandicap !== "none") || (kind === "go" && r.meta.handicap) ? { handicap: true } : {}),
        id: r.id,
      });
    }
    return out;
  }

  /** 这种棋的水平分：第一次用时从对局记录补算；没记录或者补算以后还没把握就进试探局（§3.4）。 */
  function levelState(kind: AdaptGame) {
    const d = levels.data;
    const lk = levelKind(kind);
    if (!d.seeded.includes(lk) || !d.kinds[lk]) {
      let st = seedFrom(freshState(now(), ADAPT_CONFIG[kind].prior), pastGames(kind), ADAPT_CONFIG[kind]);
      if (st.sigma > PROBE.doneSigma) st = startProbe(st);
      d.kinds[lk] = st;
      d.seeded = [...d.seeded.filter((k) => k !== lk), lk];
      levels.save();
    }
    return d.kinds[lk]!;
  }

  /** 算好下一局用哪一级，推给页面（页面开局时照这个下）；不给 kind 就两种都推。 */
  function sendPlan(kind?: AdaptGame) {
    for (const k of kind ? [kind] : ADAPT_GAMES) {
      const cfg = ADAPT_CONFIG[k];
      const st = levelState(k);
      const p = planGame(st, cfg);
      const plan = { rung: p.rung.id, probe: p.probe, first: p.probe && (st.probe?.games ?? 0) === 0, guide: guideRung(st, cfg)?.id ?? null };
      plans[k] = plan;
      post({ type: "adapt", game: k, rung: plan.rung, probe: plan.probe, guide: plan.guide });
    }
  }

  /** 正在下的「跟着你」那一局：哪种棋、它的 adapt、你的着法、一共几手。 */
  function adaptLive(): { kind: AdaptGame; a: AdaptLive; mine: YourMove[]; turns: number } | null {
    if (xqLive && !xqLive.over && xqLive.adapt) return { kind: "xiangqi", a: xqLive.adapt, mine: xqYourMoves(xqLive), turns: xqLive.game.moves.length };
    if (live && !live.over && live.adapt) return { kind: "gomoku", a: live.adapt, mine: yourMovesOf(live.view), turns: live.view.moves.length };
    if (goLive && !goLive.over && goLive.adapt) return { kind: "go", a: goLive.adapt, mine: goYourMoves(goLive), turns: goLive.view.moves.length };
    return null;
  }

  /**
   * 试探局的检查点（§4.7）：你下到第 8、16 手（象棋数出了开局库以后的步）、这几手都分析完了，就算一次；
   * 要换就让页面在局面平静时换。
   */
  function adaptCheck() {
    const g = adaptLive();
    if (!g?.a.probe) return;
    const { kind, a, mine, turns } = g;
    const cfg = ADAPT_CONFIG[kind];
    // 页面 6 手内没找到平静的时候：这次不换了
    if (a.pending && turns - a.pending.at > PROBE.delay + 1) a.pending = null;
    cfg.probe.checkpoints.forEach((cp, index) => {
      if (a.done.includes(index)) return;
      const upto = countedUpTo(mine, cp, kind);
      if (upto < 0) return;
      a.done.push(index);
      if (a.pending) return;
      const cur = a.segments[a.segments.length - 1].rung;
      const to = checkpoint(levelState(kind), mine.slice(0, upto), cur, { index, switches: a.switches }, cfg);
      if (!to) return;
      const ladder = cfg.ladder;
      a.pending = { rung: to.id, up: ladder.indexOf(to) > ladder.findIndex((r) => r.id === cur), at: turns };
      post({ type: "rung-switch", game: kind, rung: to.id });
    });
  }

  /** 页面换好了一级：记一段；往上换时她说一句（一局最多一句），往下不说（§4.7）。 */
  function rungUsed(m: Extract<FromPage, { type: "rung-used" }>) {
    const g = adaptLive();
    const a = g?.a;
    if (!g || !a?.pending || a.pending.rung !== m.rung) return;
    const up = a.pending.up;
    a.pending = null;
    a.segments.push({ rung: m.rung, from: Math.max(1, Math.min(m.turn, g.turns + 1)) });
    a.switches++;
    if (recording()) records.setMeta({ rungs: a.segments.map((x) => ({ ...x })) });
    if (!up || a.raised) return;
    a.raised = true;
    const event = "她刚才在试探主人，现在按主人的样子认真下了。";
    const style = "一句，口气是你自己的（比如「嗯……那我不客气了。」「原来你会下啊。」）。";
    const fallback = { kind: "adapt-probe-up" } as PluginReactionLine;
    if (g.kind === "go") {
      const gl = goLive!;
      gl.view.adapt = { probe: true, raised: true };
      dropTalk(gl);
      const v = gl.view;
      speak({ kind: "moment", weight: "must", turn: foldTurn(v.moves.length, v.size), state: goStateText(v, { notes: notes() }), event, style, maxChars: 30, fallback }, { moment: true });
      return;
    }
    if (g.kind === "xiangqi") {
      const x = xqLive!;
      dropTalk(x);
      const v = xqView(x);
      speak({ kind: "moment", weight: "must", turn: xqRound(v, v.moves.length), state: xqStateText(v, { notes: xqNotes() }), event, style, maxChars: 30, fallback }, { moment: true });
      return;
    }
    const lv = live!;
    lv.view.adapt = { probe: true, raised: true };
    dropTalk(lv);
    speak({ kind: "moment", weight: "must", turn: lv.view.moves.length, state: stateText(lv.view, { notes: notes() }), event, style, maxChars: 30, fallback }, { moment: true });
  }

  /**
   * 局后深算（web/deep-review.js）：一局完了先用对局里的浅分析更新水平分（和以前一样），同时叫页面把你算数的那几手深算一遍；
   * 深算回来以后，用这局之前的水平分和深算的着法重新算这一局（换掉浅的那份，不是再加一次），再判突变。
   * 开新局、关小窗、清了水平分时放弃（浅的那份留着；下次打开不接着算）。
   */
  interface DeepPending {
    kind: AdaptGame;
    token: string;
    /** 这局之前的水平分、浅的那份更新完的（深算回来时还是它才换：中间被清掉、又下了一局都不换）。 */
    pre: KindState;
    post: KindState;
    obs: GameObservation;
    /** 你的手（浅的）和每一手是这局的第几手。 */
    mine: YourMove[];
    turns: number[];
    /** 要深算的那几手（mine 的下标）。 */
    indices: number[];
    adaptive: boolean;
    level: Level;
    mode: Mode;
    /** 突变那句的局面（终局时拼好的）。 */
    state: string;
    turn: number;
    /** 局后反应（src/aftermath.ts）：这局每一手的局势（对局里的浅分析）、记录 id、「手」「步」——深算回来按深算重挑关键一手。 */
    keyPlies: after.KeyPly[];
    recordId: string | null;
    unit: "手" | "步";
  }
  let deepPending: DeepPending | null = null;
  let deepSeq = 0;

  /** 一局的观测喂进去以后：「棋逢对手」记下用的那一级、试探局数一局。 */
  function settleObs(st: KindState, kind: AdaptGame, obs: GameObservation, adaptive: boolean): KindState {
    let next = observe(st, obs, ADAPT_CONFIG[kind]);
    if (adaptive) {
      next = { ...next, rung: obs.segments[obs.segments.length - 1].rung };
      if (obs.probe) next = afterProbe(next);
    }
    return next;
  }

  /** 放弃没算完的深算（开新局、关小窗）：浅的那份留着。 */
  function dropDeep() {
    if (!deepPending) return;
    cirra.log.info?.(`局后深算没算完（${GAMES[deepPending.kind]}），水平分用对局里的浅分析`);
    deepPending = null;
    post({ type: "deep-stop" });
  }

  /**
   * 一局完了更新水平分（§3.3）：只看棋缘算了的局；手动选的三档也算，对手是梯子上那一级。
   * 指导局：五子棋整局跳过（用了什么帮助没报）；象棋只用质量（σ_q × 1.5），用了帮助的步不算（xqYourMoves）。让子局只用质量。
   * deep：这局的着法（叫页面局后深算用）；给了、而且算数的手够多时，突变等深算回来再判（这里回 null）。
   */
  function levelEnd(
    kind: AdaptGame,
    o: { adapt?: AdaptLive; mine: YourMove[]; level: Level; mode: Mode; result: "you" | "her" | "draw"; turns: number; handicap?: boolean },
    counted: boolean,
    deep?: { moves: number[]; startFen?: string; turns: number[]; state: string; keyPlies: after.KeyPly[] },
  ): Shift | null {
    pinWords = null;
    if (!counted) return null;
    if (o.mode !== "play" && kind === "gomoku") return null;
    dropDeep();
    const cfg = ADAPT_CONFIG[kind];
    const st = levelState(kind);
    const segments = o.adapt?.segments ?? [{ rung: cfg.levels[o.level], from: 1 }];
    const guide = o.mode === "guide";
    const obs: GameObservation = {
      at: now(),
      moves: o.mine,
      s: guide || o.handicap ? null : o.result === "you" ? 1 : o.result === "draw" ? 0.5 : 0,
      segments,
      turns: o.turns,
      ...(guide ? { guide: true } : {}),
      ...(o.handicap ? { handicap: true } : {}),
      probe: !!o.adapt?.probe,
      ...(records.current ? { rec: records.current.id } : {}),
    };
    let next = settleObs(st, kind, obs, !!o.adapt);
    const indices = deep && cfg.deep ? countedIndices(o.mine, cfg).filter((i) => i < deep.turns.length) : [];
    if (deep && indices.length >= cfg.minPlies) {
      levels.data.kinds[levelKind(kind)] = next;
      levels.save();
      const token = `d${++deepSeq}`;
      deepPending = {
        kind,
        token,
        pre: st,
        post: next,
        obs,
        mine: o.mine,
        turns: deep.turns,
        indices,
        adaptive: !!o.adapt,
        level: o.level,
        mode: o.mode,
        state: deep.state,
        turn: o.turns,
        keyPlies: deep.keyPlies,
        recordId: records.current?.id ?? null,
        unit: kind === "xiangqi" ? "步" : "手",
      };
      post({ type: "deep-review", game: kind, token, moves: deep.moves, ...(deep.startFen ? { startFen: deep.startFen } : {}), turns: indices.map((i) => deep.turns[i]) });
      cirra.log.info?.(`棋逢对手：${GAMES[kind]} μ ${Math.round(next.mu)} σ ${Math.round(next.sigma)}（浅的，局后深算 ${indices.length} 手）`);
      return null;
    }
    // 水平突变（§6.1，L3）：指点、试探、让子局不判（detectShift 只看这局本身参与判断的）；判了 σ 放到 150，挑级照常（不额外挪）
    const shift = detectShift(next, cfg, now());
    if (shift) next = markShift(next, shift.dir, now(), cfg);
    levels.data.kinds[levelKind(kind)] = next;
    pinWords = pinSettle(kind, records.current?.id);
    levels.save();
    cirra.log.info?.(
      `棋逢对手：${GAMES[kind]} μ ${Math.round(next.mu)} σ ${Math.round(next.sigma)}（${next.n} 局${next.probe ? `，试探局 ${next.probe.games}` : ""}）${shift ? `；突变：${shift.dir === "up" ? "飞跃" : "下滑"}（${Math.round(shift.from)} → ${Math.round(shift.to)}）` : ""}`,
    );
    return shift;
  }

  /**
   * 定品（src/pin.ts，docs/board-games/gufeng-refs.md §2）：水平分更新完、存盘之前叫。升了品（或头一回定品）就记一条
   * 旧事「师」、棋缘页的小印跟着换、叫页面响一声短句（声音开着才响），回终局那句要带上的事实和口气；没变回 null。
   * 要等局后深算的那一局（五子棋）这里不判，深算回来再判（deepResult）：只升不降，不拿浅的那份先升。
   */
  let pinWords: ReturnType<typeof pinTalk> | null = null;
  function pinSettle(kind: AdaptGame, rec?: string | null) {
    const n = settlePin(levels.data, levelKind(kind), now());
    if (!n) return null;
    recordMemory(ledger.data, [pinEvent(n)], { at: now(), game: n.game, ...(rec ? { rec } : {}) });
    saveLedger();
    sendBond();
    post({ type: "pin-up", game: n.game });
    cirra.log.info?.(`定品：${GAMES[kind]}「${PINS[n.rank].name}」${n.from === null ? "（头一回）" : `（原来「${PINS[n.from].name}」）`}`);
    return pinTalk(n);
  }
  /**
   * 调试页「升品 / 降品」：照真的升品来一遍——她说那一句（台词，不叫模型、不进对局记录）、叫页面响一声、棋缘页的印换掉；
   * 降品只把印退一品，不说不响（真的不会降）。只在调试开着时认；不写 level.json、不记旧事，关掉调试印就回去。
   */
  function debugPinStep(m: Extract<FromPage, { type: "debug-pin" }>) {
    if (!prefs.debug.on) return;
    const step = debugStep(m.game, debugPin[m.game] ?? pinOf(levels.data, m.game), m.dir);
    if (!step) return;
    debugPin = { ...debugPin, [m.game]: step.rank };
    sendBond();
    if (!step.news) return;
    const t = pinTalk(step.news);
    post({ type: "pin-up", game: m.game });
    sayLine(t.fallback.kind, t.fallback.values, t.fallback.kind, false);
  }
  /** 这一局升没升品（levelEnd 以后拿一次）。 */
  function takePin() {
    const p = pinWords;
    pinWords = null;
    return p;
  }

  /**
   * 页面深算完了（§局后深算）：用这局之前的水平分和深算的着法重新算这一局（只换一次：token 对得上、水平分还是浅的那份更新完的样子），
   * 再判突变；判出来了她补一句（「她把刚才那盘又看了一遍」），旧事、换档的小按钮照终局那时一样。
   */
  function deepResult(m: Extract<FromPage, { type: "deep-result" }>) {
    const p = deepPending;
    if (!p || p.token !== m.token || p.kind !== m.game) return;
    deepPending = null;
    // 局后反应：你深算过的那几手换成深算的局势（下之前、下之前 − 差多少），她的手照旧，重挑关键一手（不再说 ending）
    if (p.recordId) {
      const deep = new Map(m.items.map((it) => [it.turn, it]));
      const plies = p.keyPlies.map((k) => {
        const d = k.by === "you" ? deep.get(k.turn) : undefined;
        return d && d.before !== null && d.diff !== null ? { ...k, before: d.before, score: d.before - d.diff } : k;
      });
      deepKey(p.recordId, plies, p.unit);
    }
    if (levels.data.kinds[levelKind(p.kind)] !== p.post) return;
    if ((live && !live.over) || (xqLive && !xqLive.over) || goLive) return;
    const cfg = ADAPT_CONFIG[p.kind];
    const byTurn = new Map(p.indices.map((i) => [p.turns[i], i]));
    const items: DeepMove[] = [];
    for (const it of m.items) {
      const index = byTurn.get(it.turn);
      if (index !== undefined) items.push({ index, before: it.before, diff: it.diff });
    }
    let next = settleObs(p.pre, p.kind, { ...p.obs, moves: deepMoves(p.mine, items), deep: true }, p.adaptive);
    const shift = detectShift(next, cfg, now());
    if (shift) next = markShift(next, shift.dir, now(), cfg);
    levels.data.kinds[levelKind(p.kind)] = next;
    const pn = pinSettle(p.kind, p.recordId);
    levels.save();
    cirra.log.info?.(
      `棋逢对手（局后深算 ${items.length} 手）：${GAMES[p.kind]} μ ${Math.round(p.post.mu)} → ${Math.round(next.mu)} σ ${Math.round(next.sigma)}${shift ? `；突变：${shift.dir === "up" ? "飞跃" : "下滑"}（${Math.round(shift.from)} → ${Math.round(shift.to)}）` : ""}`,
    );
    sendPlan(p.kind);
    if (!shift && !pn) return;
    const words = shift ? shiftEnd(p.kind, shift, { adaptive: p.adaptive, level: p.level, mode: p.mode }) : null;
    speak({
      kind: "moment",
      weight: "must",
      turn: p.kind === "xiangqi" ? Math.ceil(p.turn / 2) : p.turn,
      state: p.state,
      event: `这一局已经下完了，她刚把这盘又从头看了一遍。${words?.event ?? ""}${pn?.event ?? ""}`,
      style: `${words?.style ?? "一句。"}${pn?.style ?? ""}${p.kind === "xiangqi" ? "别报记谱。" : ""}`,
      filler: false,
      maxChars: pn ? 80 : 60,
      fallback: pn ? pn.fallback : ({ kind: words!.fallback } as PluginReactionLine),
    });
  }

  /** 这一阵连着下了几盘（一局完了记一次，几种棋一起算；换一手不算）。 */
  function noteRun() {
    if (!run.games || gameStart - run.last > SLUMP.runGap) {
      run.first = gameStart;
      run.games = 0;
    }
    run.games++;
    run.last = now();
  }

  /**
   * 判出了水平突变（§6.2–§6.5）：这一局 ending 换成突变那句的事实和口气；飞跃记一件旧事（初识、熟识记恩，棋友起记仇；
   * 和这局的「第一次赢她」不重复记），下滑不记；手动选档的给页面一个「换成……」的小按钮（这局完了才有，下一局开始就收）。
   */
  function shiftEnd(kind: AdaptGame, shift: Shift, o: { adaptive: boolean; level: Level; mode: Mode }) {
    const cfg = ADAPT_CONFIG[kind];
    const stage = access().stage;
    const ORDER: Level[] = ["easy", "normal", "hard"];
    const at = ORDER.indexOf(o.level);
    const offer = o.adaptive ? null : (ORDER[at + (shift.dir === "up" ? 1 : -1)] ?? null);
    const t = new Date(now());
    const away = shift.prevAt !== null ? Math.floor((shift.ats[0] - shift.prevAt) / 86_400_000) : null;
    const words = shiftTalk({
      dir: shift.dir,
      before: tierWords(shift.from, cfg),
      after: tierWords(shift.to, cfg),
      stage,
      manual: o.adaptive ? null : { level: o.level, offer },
      reasons:
        shift.dir === "down"
          ? slumpReasons({ hour: t.getHours(), minute: t.getMinutes(), runGames: run.games, runMinutes: Math.round((now() - run.first) / 60_000), awayDays: away })
          : [],
      awaySaid: openedAway !== null,
    });
    if (shift.dir === "up") {
      const rec = records.current?.id;
      const firstWin = !!rec && ledger.data.items.some((i) => i.rec === rec && i.key.startsWith("first-win"));
      if (!firstWin) {
        const ev = stage <= 1 ? { kind: "en" as const, key: "shift-up", text: "你那阵子突然下得好多了" } : { kind: "chou" as const, key: "shift-up", text: "你突然变强，她到现在不服" };
        recordMemory(ledger.data, [ev], { at: now(), game: kind, ...(rec ? { rec } : {}) });
        saveLedger();
        sendBond();
      }
    }
    if (offer) post({ type: "shift-offer", game: kind, dir: shift.dir, level: offer });
    return words;
  }

  function startGame(m: Extract<FromPage, { type: "game-start" }>) {
    if (!m.from) {
      gameStart = now();
      openedAway = null;
      activeStart = m;
      activeSnap = null;
      // 在封着的那种棋上开了新局（页面确认过一次）：封着的那盘作废（记录里还是「没下完」）
      if (!replaying) dropSeal(m.game);
    }
    dropTalk(live);
    dropTalk(goLive);
    goLive = null;
    xqLive = null;
    stopReview();
    // 上一局的局后深算还没算完：放弃（浅的那份留着）
    dropDeep();
    if (m.game === "go") return startGo(m);
    // 五子棋：填了 Rapfi 还没检查过的，趁开局检查一遍（复盘时就能用）
    if (m.game !== "xiangqi") rapfi.wake();
    if (m.game === "xiangqi") {
      pika.wake();
      return startXiangqi(m);
    }
    const herColor = m.herColor === "black" ? "black" : "white";
    const you = herColor === "black" ? "white" : "black";
    // 「跟着你」：这局照插件推给页面的那一级（页面说它用的是哪一级）；试探局第一局开局说「先看看你怎么下」
    const adaptive = !!m.adaptive && m.mode === "play" && !m.from;
    if (adaptive && !plans.gomoku) sendPlan("gomoku");
    const plan = plans.gomoku;
    const first = adaptive && !!plan?.first;
    const adapt: AdaptLive | undefined = adaptive
      ? { probe: !!plan?.probe, segments: [{ rung: m.rung ?? plan!.rung, from: 1 }], done: [], switches: 0, pending: null, raised: false }
      : undefined;
    live = {
      view: {
        mode: m.mode,
        level: adaptive ? "adaptive" : m.level,
        you,
        moves: m.from ? [...m.from] : [],
        plies: [],
        help: [],
        ...(adapt ? { adapt: { probe: adapt.probe } } : {}),
      },
      herColor,
      moments: freshMoments(),
      missed: [],
      blunders: 0,
      goods: 0,
      intercepts: 0,
      guideFacts: { fixed: 0, hint: false, ownGood: false },
      pending: null,
      over: false,
      undoSaid: false,
      branch: !!m.from,
      ...(m.hand ? { hand: true } : {}),
      ...(adapt ? { adapt } : {}),
    };
    viewingLive = true;
    if (m.from) {
      // 换一手：不开记录、不叫开局那一句（省着今天的句数），说一句台词就开始
      pushContext();
      // 亲手下：她开口一句就不再说话（结果比完了页面报 contest）
      sayLine(m.hand ? "contest-hand-open" : "try-open", { turn: m.from.length + 1 });
      sendLeft();
      return;
    }
    beginRecord({ mode: m.mode, level: live.view.level, you, ...(adapt ? { rungs: adapt.segments.map((x) => ({ ...x })), ...(adapt.probe ? { probe: true as const } : {}) } : {}) });
    post({ type: "record-id", id: records.current?.id });
    pushContext();
    // 开局只说一句（openWith）：叫 opening（带棋风笔记、棋缘），挑好的那句台词当退路；问换不换「跟着你」、「欠一句」的只说那句台词
    // 隔了两周以上：开局那句台词换成「好久没下了」
    const b = bondOpening("gomoku", { mode: m.mode, handicap: false });
    openedAway = b.away;
    // 老玩家（选过难度的）：第一次开对弈时她问一句要不要换「跟着你」，设置里那一档点一下（§4.6）
    const offer = !b.away && !adaptive && m.mode === "play" && prefs.level !== "adaptive" && !prefs.adaptOffered;
    if (offer) {
      prefs.adaptOffered = true;
      savePrefs();
      post({ type: "prefs", prefs, talkLevel: talk.level() });
    }
    // 情绪延续：上一局的事（隔太久、指点、头一回跟着你下、问换难度那一局不提）
    const mood = !b.away && !offer && !first && m.mode === "play" ? moodFor("gomoku") : null;
    const lineId = b.away
      ? "bond-long-time"
      : offer
        ? "adapt-offer"
        : m.mode === "guide"
          ? "open-guide"
          : first
            ? "adapt-first"
            : mood
              ? mood.line
              : m.by === "chat"
              ? "open-chat"
              : adaptive
                ? "open-normal"
                : `open-${m.level}`;
    const n = notes();
    openWith(
      { id: b.line ?? lineId, values: b.away ? { days: b.away } : b.lineValues, ask: offer || b.verbatim },
      {
        kind: "opening",
        turn: 0,
        state: [stateText(live.view, { notes: n }), ...b.state].join("\n"),
        event:
          m.mode === "guide"
            ? `开了一局指点：${GUIDE_HOW.gomoku(!!plans.gomoku?.guide)}`
            : `开了一局对弈（${LEVEL_NAME[live.view.level]}），${m.by === "chat" ? "是主人在聊天里叫的" : "主人开的"}。${first ? "这是她头一回跟着主人的水平下：先看看主人怎么下。" : ""}${mood?.event ?? ""}`,
        style: (n.length ? "一两句开局斗嘴。可以提一句他的棋风，也可以不提。" : "一两句开局斗嘴。") + (mood?.style ?? "") + b.style,
        filler: false,
        maxChars: 60,
        ...(b.fallback ? { fallback: b.fallback } : {}),
      },
      b.onEnd,
      openingLead("gomoku", m.herColor === "black", rng),
    );
    sendLeft();
  }

  // ── 封盘（docs/board-games-ui.md §2、U2）：每种棋各留一局，切走时放下、切回来接着；关了窗、Cirra 重开都还在 ──────

  const activeOf = (g: SealGame): Live | GoLive | XqLive | null => (g === "go" ? goLive : g === "xiangqi" ? xqLive : live);
  /** 那一局又成了现在这一局（别的棋这时都已经封了或者下完了：只留它一个，「悔棋」这些按哪局走才不会认错）。 */
  function setActive(g: SealGame, l: Live | GoLive | XqLive | null) {
    live = g === "gomoku" ? (l as Live | null) : null;
    goLive = g === "go" ? (l as GoLive | null) : null;
    xqLive = g === "xiangqi" ? (l as XqLive | null) : null;
  }

  /** 页面切走了：这一局放下（她那句没说出来的撤掉，记录写好放下，存一份页面的样子）。 */
  function parkActive(game: SealGame, snap: Record<string, unknown> | null) {
    const l = activeOf(game);
    if (!l || l.over || l.branch) return;
    dropTalk(l);
    const recordId = records.park();
    const start = activeStart && activeStart.game === game ? activeStart : null;
    parked[game] = { live: l, recordId, start };
    if (game === "gomoku") live = null;
    else if (game === "go") goLive = null;
    else xqLive = null;
    const s = snap ?? (activeSnap?.game === game ? activeSnap.snap : null);
    if (s) seals.set(game, { snap: s, recordId, start: start as unknown as Record<string, unknown> | null, at: now() });
    activeSnap = null;
    activeStart = null;
    pushContext();
  }

  /** 页面切回来了：放下的那一局接着（这次 Cirra 开着时放下的原样拿回来；Cirra 重开过的照开局那一条重建）。她提一句。 */
  function unpark(game: SealGame) {
    const p = parked[game];
    const e = seals.get(game);
    if (p) {
      setActive(game, p.live);
      records.resume(p.recordId);
      activeStart = p.start;
      delete parked[game];
    } else if (!e || !rebuild(game, e)) return;
    seals.delete(game);
    viewingLive = true;
    pushContext();
    sayLine("seal-back", { game: GAMES[game] });
  }

  /** 封着的那盘不要了（在那种棋上开了新局）。 */
  function dropSeal(game: SealGame) {
    delete parked[game];
    seals.delete(game);
  }

  /** Cirra 重开以后：照开局那一条再开一次（她不说话、记录接着原来那一份），把下过的几手摆回去。 */
  function rebuild(game: SealGame, e: SealEntry): boolean {
    const m = e.start as unknown as Extract<FromPage, { type: "game-start" }> | null;
    if (!m || m.type !== "game-start" || m.game !== game) return false;
    const moves = Array.isArray(e.snap.moves) ? (e.snap.moves as unknown[]).filter((x): x is number => Number.isInteger(x)) : [];
    replaying = { recordId: e.recordId };
    try {
      setActive(game, null);
      startGame(m);
      if (game === "gomoku" && live) {
        for (const c of moves) live.view.moves.push(c);
        live.view.help = moves.map(() => []);
      } else if (game === "go" && goLive) {
        const g = goLive;
        const v = g.view;
        const board = new GoGame({ size: v.size, handicap: v.handicap, komi: v.komi });
        for (const c of moves) {
          const mover = board.turn;
          const other = mover === GO_BLACK ? GO_WHITE : GO_BLACK;
          const before = board.cells.filter((x: number) => x === other).length;
          if (!board.play(c)) break;
          const n = before - board.cells.filter((x: number) => x === other).length;
          const by = (mover === GO_BLACK ? "black" : "white") === v.you ? "you" : "her";
          v.moves.push(c);
          g.caps.push({ by, n });
          g.help.push([]);
          v.caps[by === "you" ? 0 : 1] += n;
        }
      } else if (game === "xiangqi" && xqLive) {
        const x = xqLive;
        for (const mv of moves) if (!xqMove(x, x.game.moves.length + 1, mv, x.game.turn === xqYou(x) ? "you" : "her")) break;
      }
    } finally {
      replaying = null;
    }
    activeStart = m;
    return !!activeOf(game);
  }

  // ── 棋缘（docs/board-games/bond.md §3）：五子棋先接，围棋、象棋以后用同一套 ──────

  const saveBond = () => bond.save();
  const saveLedger = () => ledger.save();

  /**
   * 开局时棋缘多给她的：交情一句（state）；到了新的一段（style 里说这个变化，叫不了模型说 bond-stage-<n>）；
   * 没有新的一段时，「认得」起每局 1/3 的机会提一件她记下的事（bond-recall）。都是她真开了口才算提过。
   */
  /** 调试模式：「当作」的那一段她开局说过了没有（只在内存里；换一段她再说一次，不写 told）。 */
  let debugTold: number | null = null;
  /** 引过的诗（src/poem.ts）：最近引过的、今天引了几回，只在内存里（照 lines.ts 的台词去重）。 */
  let poemLog = emptyPoemLog();

  function bondOpening(game: BoardGame, c: { mode: string; handicap: boolean; special?: boolean } = { mode: "play", handicap: false }) {
    const d = bond.data;
    const a = access();
    // 棋缘藏着（没有模型）：到了新的一段、新得、每月、评语、提旧事、约你都不说（不退回台词）；没说的那一段留着，接上模型再说
    const real = a.hidden ? { ...openingNews(d, now()), stage: null } : openingNews(d, now());
    // 调试：照「当作」的那一段说「到了这一段」那句（换了一段说一次）；存档里没说的那一段不提（提了也记不上）
    const news = a.debug ? { ...real, stage: a.stage >= 1 && a.stage !== debugTold ? a.stage : null } : real;
    const st = STAGES[a.stage];
    const state = [`和主人下棋的交情：${st.name}（${st.line}）`];
    let style = "";
    let fallback: PluginReactionLine | undefined;
    let onEnd: ((text: string | null) => void) | undefined;
    if (news.awayDays) state.push(`上一盘是 ${news.awayDays} 天前`);
    // Q2：赌注、镜子局、三局两胜、学你、起过名的开局（docs/board-games/bond.md §3.3）
    const q = q2.opening(game, { ...c, away: !!news.awayDays, ...(records.current ? { rec: records.current.id } : {}) });
    state.push(...q.state);
    const topic = news.stage === null && !a.hidden && a.can("recall") ? q2.topic(game) : null;
    if (news.stage !== null) {
      const to = news.stage;
      style = `这是你们关系的一个变化：${STAGES[to].line}用一句话带过，不要说「解锁」「升级」「阶段」。`;
      fallback = { kind: `bond-stage-${to}` };
      onEnd = (text) => {
        if (!text) return;
        if (a.debug) {
          debugTold = to;
          return;
        }
        markTold(d, to, now());
        saveBond();
        sendBond();
      };
    } else if (topic) {
      // 新得的一样、每月第一盘、评语：一局只多提一样，有它就不提旧事
      state.push(topic.state);
      style = topic.style;
      fallback = topic.fallback;
      onEnd = topic.onEnd;
    } else if (a.can("recall")) {
      const pick = pickRecall(ledger.data, game, rng);
      saveLedger();
      if (pick) {
        const t = recallText(pick, game);
        state.push(t.state);
        style = "那件旧事可以提，也可以不提；提就一句带过，别念日期。";
        fallback = { kind: "bond-recall", values: { date: t.date, what: t.what } };
        onEnd = (text) => {
          if (!text) return;
          markRecalled(ledger.data, pick.id, now());
          saveLedger();
        };
      }
    }
    // Q3 邀约的退路（§3.8，还没有 games.invite）：你自己开的这一局，满足条件的话开局那句换成邀约那句（一天最多一次）
    let line = q.line;
    let lineValues: Record<string, string | number> | undefined = q.lineValues;
    const inv = a.hidden ? null : q3.openingInvite(game, { away: !!news.awayDays, busy: !!q.line || !!c.special || news.stage !== null });
    if (inv) {
      line = inv.line;
      lineValues = inv.values;
      state.push(inv.state);
    }
    // 她引一句诗（§9.3，src/poem.ts）：这一局没有别的要提（新的一段、旧事、赌注那些、邀约、好久没下）时偶尔给一句候选
    if (!fallback && !line && !news.awayDays && !c.special) {
      const sky = readSky(cirra);
      const p = poemOpening({ at: now(), sky: sky.weather, lat: sky.place?.lat ?? null, log: poemLog, rng });
      if (p) {
        state.push(p.state);
        style += p.style;
        // 不当退路（开局只说一句）：叫不了模型时说开局那句台词（认真、指点、让子……比一句诗要紧）
        onEnd = (text) => {
          poemLog = afterPoem(poemLog, p.poem, text, now());
        };
      }
    }
    // 开局只说一句：「好久没下了」那句台词成了退路，叫模型时让她先提这个
    const away = news.awayDays ? "好久没下了，先提一句这个。" : "";
    // verbatim：那句台词得原话说出口（赌输了「欠一句」，主人挑的那句）：开局只说它，不叫模型
    return { away: news.awayDays, state, style: away + q.style + style, fallback, onEnd, line, lineValues, verbatim: line === "wager-owe-say" };
  }

  /** 棋谱导出回给页面的那一条（r 是 null：没存成）。 */
  function exported(type: "xq-exported" | "go-exported", id: string, r: HandedOut | null) {
    return r ? { type, id, files: r.files, how: r.how, ...(r.where ? { where: r.where } : {}) } : { type, id, files: null };
  }

  // ── 存档导出、导入（src/saves-io.ts，docs/standalone.md §16） ──
  function savesExport() {
    try {
      const pack = packSaves(cirra.data.dir, { version: opts.version ?? "", now: now() });
      const name = packName(now());
      const text = JSON.stringify(pack);
      mkdirSync(cirra.data.path("exports"), { recursive: true });
      writeFileSync(cirra.data.path(`exports/${name}`), text);
      const count = Object.keys(pack.files).length;
      handOut([[name, text]], opts, (r, err) => {
        if (!r) return post({ type: "saves-exported", error: `没存成：${err ?? "看看选的位置能不能写"}` });
        post({ type: "saves-exported", name: r.files[0] ?? name, files: count, how: r.how, ...(r.where ? { where: r.where } : {}) });
      });
    } catch (e) {
      cirra.log.warn("存档没导出", e);
      post({ type: "saves-exported", error: "没存成：看看数据文件夹能不能写" });
    }
  }
  function savesImport(text: string) {
    const c = checkPack(text);
    if (!c.ok) return post({ type: "saves-imported", error: c.why });
    try {
      stageImport(cirra.data.dir, c.pack);
    } catch (e) {
      cirra.log.warn("导入的存档没放进去", e);
      return post({ type: "saves-imported", error: "没放进去：看看数据文件夹能不能写" });
    }
    post({ type: "saves-imported", files: Object.keys(c.pack.files).length, at: c.pack.at, when: opts.reload ? "now" : "restart" });
    // 单独运行：马上重开（存回去以后），重开时换上
    opts.reload?.();
  }

  /** 一局完了：默契、她记下的事（只看算了的局；不算的什么都不改）。 */
  function bondEnd(game: Live, m: GameEnd): Settled {
    const g: BondGame = {
      game: "gomoku",
      mode: m.mode,
      // 「跟着你」当「认真」（§4.5，level 已经是 normal）；试探局按「让着你」（§4.7）
      level: m.probe ? "easy" : m.level,
      result: m.result,
      resigned: m.resigned,
      turns: m.moves,
      yourMoves: m.yourMoves,
      ...(m.thinkMs !== undefined ? { thinkMs: m.thinkMs } : {}),
      blunders: game.blunders,
      goods: game.goods,
      intercepts: game.intercepts,
      undos: m.undos,
      scores: Array.from({ length: game.view.moves.length }, (_, k) => game.view.plies[k]?.score ?? null),
      moves: [...game.view.moves],
      ...(records.current ? { recordId: records.current.id } : {}),
      at: now(),
    };
    return bondSettle(g, game.guideFacts);
  }

  let keptNow: LedgerItem[] = [];
  /** 一局（哪种棋都行）交给棋缘：默契、她记下的事（只看算了的局；不算的什么都不改）。 */
  function bondSettle(g: BondGame, guide?: GuideFacts): Settled {
    const out = bondGame(bond.data, g);
    reportSettled(deedHost, g.game, out);
    if (out.counted) {
      settle(ledger.data, gameStart || g.at);
      // 指导局（§3.9）不记仇、不记「她笑你」，只记教和学的事；真记下的「她教你」每件 +1 默契（一局最多 2）
      const events = [...eventsOf(g, out), ...(g.mode === "guide" && guide ? guideEvents(g.game, guide, ledger.data) : [])];
      const kept = recordMemory(ledger.data, events, { at: g.at, game: g.game, ...(g.recordId ? { rec: g.recordId } : {}) });
      if (g.mode === "guide") addTeach(bond.data, g, kept.filter((i) => i.kind === "shi").length);
      saveLedger();
      keptNow = kept;
    } else keptNow = [];
    saveBond();
    sendBond();
    if (out.graduated) post({ type: "graduated", game: g.game });
    return { counted: out.counted, graduated: !!out.graduated, out, kept: keptNow };
  }

  // ── 一盘下完以后（src/aftermath.ts）：关键一手、情绪延续、回到桌面后她提一句 ──────

  /** 关键一手（A）：ending 多带的事实、口气、叫不了模型时那句；侧边栏「看那一手」跳到哪。 */
  function keyEnding(key: after.KeyMove | null, words: after.KeyWords, recordId: string | undefined, mode?: string) {
    if (!key) return null;
    return {
      event: after.keyFacts(key, words),
      // 对弈里只点出是第几手，不讲为什么
      style: mode === "play" ? after.KEY_STYLE_PLAY : after.KEY_STYLE,
      fallback: after.keyLine(key, words.unit) as PluginReactionLine,
      ...(recordId ? { see: { recordId, turn: key.turn } } : {}),
    };
  }

  /** 一局完了记下（情绪延续、桌面那句看它）。 */
  function noteAfter(g: Parameters<typeof after.noteGame>[1]) {
    after.noteGame(aft.data, g);
    aft.save();
  }

  /**
   * 开局的情绪（B）：上一局输给你、被翻盘、连赢你、你连输；隔了 6 小时以上不提，一局只提一次。
   * 用了就换掉开局那句台词（mood-<由头>-<口气档>），opening 的 event、style 多一段。
   */
  function moodFor(game: after.GameKind) {
    const mood = after.moodOf(aft.data, now(), access().stage, game);
    if (!mood) return null;
    aft.data.moodTold = aft.data.last!.at;
    aft.save();
    return mood;
  }

  /**
   * 局后深算交来的每一手（deepResult 调它）：
   * 按深算再挑一次关键一手；和对局时挑的不一样就只更新「看那一手」的位置（ending 已经说过，不再说）和桌面那句提的那一手。
   */
  function deepKey(recordId: string, plies: after.KeyPly[], unit: "手" | "步") {
    const key = after.pickKey(plies, "deep");
    const last = aft.data.last;
    if (last?.recordId === recordId) {
      last.key = key ? { turn: key.turn, kind: key.kind, unit } : null;
      aft.save();
    }
    post({ type: "key-move", recordId, turn: key?.turn ?? null });
    return key;
  }

  const desk = after.deskTimer({
    store: aft,
    now,
    rng,
    // 「回到桌面」那句是桌宠在桌面上说的：没有模型（单独运行，没有桌面）时不说；Cirra 里（接口 1.31 起都有 talk）照旧
    on: () => prefs.afterTalk && talk.available,
    open: () => ready,
    status: () => {
      try {
        return cirra.status.get();
      } catch {
        return null;
      }
    },
    say: (line) => {
      const l = pickLine(line.kind, line.values, rng);
      const face = line.face ?? (l ? { emotion: l.emotion ?? "neutral", moment: l.moment } : undefined);
      return talk.react({ line: { kind: line.kind, values: line.values }, say: l?.say, emotion: face?.emotion, moment: face?.moment }).said !== null;
    },
    log: (why) => cirra.log.info(`局后那句没说：${why}`),
  });

  function endGame(m0: GameEnd) {
    const game = live;
    const m: GameEnd = game?.adapt?.probe ? { ...m0, probe: true } : m0;
    if (game?.branch) {
      // 换一手下完了：不算成绩、不进记录、不交代给她；说一句台词
      if (game.over) return;
      game.over = true;
      dropTalk(game);
      talk.setContext(null);
      sayLine(endKind(m), { moves: m.moves });
      sendLeft();
      return;
    }
    stats = tally(stats, m);
    save();
    sendStats();
    if (game) {
      game.over = true;
      dropTalk(game);
    }
    talk.setContext(null);
    // 棋缘先算（出师那一局终局那句要说）
    const settled = game ? bondEnd(game, m) : null;
    const bet = betNow();
    const q = game
      ? q2.end({ game: "gomoku", mode: m.mode, result: m.result, counted: !!settled?.counted, undos: m.undos, lite: { you: game.view.you, moves: [...game.view.moves] }, handicap: false, mimic: m.mimic ?? 0, ...(records.current ? { recordId: records.current.id } : {}) })
      : null;
    // 水平分先更新（突变那句要在这一局的 ending 里说，§6.2）
    let sw: ReturnType<typeof shiftEnd> | null = null;
    if (game) {
      noteRun();
      const mine = yourMovesOf(game.view);
      const first = game.view.you === "black" ? 1 : 2;
      const shift = levelEnd(
        "gomoku",
        { adapt: game.adapt, mine, level: m.level, mode: m.mode, result: m.result, turns: m.moves },
        !!settled?.counted,
        {
          moves: [...game.view.moves],
          turns: mine.map((_, i) => first + 2 * i),
          state: stateText(game.view, { result: m.result, resigned: m.resigned, notes: notes() }),
          keyPlies: after.gomokuKeyPlies(game.view.plies),
        },
      );
      if (shift) sw = shiftEnd("gomoku", shift, { adaptive: !!game.adapt, level: m.level, mode: m.mode });
    }
    // 定品（src/pin.ts）：这一局升了品，终局那句带上
    const pn = takePin();
    // 她的表情、动作（finale.ts 的表）：险胜、翻盘换那两句台词
    const fin = finaleOf({
      result: m.result,
      resigned: m.resigned,
      hard: m.level === "hard" && m.mode === "play" && !m.adaptive,
      scores: game?.view.plies.map((p) => p?.score) ?? [],
      graduated: !!settled?.graduated,
    });
    const endId = m.timeout ? "blitz-timeout" : endLine(endKind(m), fin);
    if (!game) sayLine(endId, { moves: m.moves }, undefined, true, FINALE[fin]);
    if (game) {
      const result = m.timeout ? "快棋里主人超时了，她赢了" : m.resigned ? "主人认输，她赢了" : m.result === "you" ? "主人连五赢了" : m.result === "her" ? "她连五赢了" : m.agreed ? "主人求和，她答应了，和棋" : "下满了，和棋";
      const grad = settled?.graduated ? graduateTalk("gomoku") : null;
      // 关键一手：出师、水平突变那一局 ending 说那件事，不点评
      const key = after.pickKey(after.gomokuKeyPlies(game.view.plies));
      const ke = grad || sw || pn ? null : keyEnding(key, after.gomokuWords(game.view), records.current?.id, game.view.mode);
      endWith({ id: endId, values: { moves: m.moves } }, FINALE[fin],
        {
          kind: "ending",
          turn: m.moves,
          state: stateText(game.view, { result: m.result, resigned: m.resigned, notes: notes() }),
          event: `一局完了：${result}，一共 ${m.moves} 手${game.blunders ? `；主人这局大错 ${game.blunders} 次` : ""}${game.goods ? `、好棋 ${game.goods} 次` : ""}。${grad?.event ?? sw?.event ?? ke?.event ?? ""}${pn?.event ?? ""}${q?.event ?? ""}`,
          style: (grad?.style ?? sw?.style ?? `一两句。${ke?.style ?? ""}`) + (pn?.style ?? "") + (q?.style ?? ""),
          filler: false,
          maxChars: ke || pn ? 80 : 60,
          emotion: FINALE[fin].emotion,
          ...(grad ? { fallback: { kind: "guide-graduate" } as PluginReactionLine } : pn ? { fallback: pn.fallback } : sw ? { fallback: { kind: sw.fallback } as PluginReactionLine } : ke ? { fallback: ke.fallback } : {}),
        },
        { ...(ke?.see ? { see: ke.see } : {}), ...(q?.onEnd ? { onEnd: q.onEnd } : {}) },
      );
      noteAfter({
        game: "gomoku",
        finale: fin,
        mode: m.mode,
        result: m.result,
        at: now(),
        resigned: m.resigned,
        moves: m.moves,
        ...(records.current ? { recordId: records.current.id } : {}),
        key: key ? { turn: key.turn, kind: key.kind, unit: "手" } : null,
        lowest: after.lowest(game.view.plies.map((p) => p?.score)),
      });
    }
    records.end(m.result, m.resigned, m.agreed ? { reason: "agreed" } : {});
    // 先叫 ending、再 round：主线的 round() 会收掉这一局的对话（ending 那句主线等它说完）
    if (m.mode === "play" && m.level !== "easy" && !m.probe) {
      cirra.games.record({ name: RECORD_STREAK, value: stats.bestStreak, better: "higher", unit: "局" });
      // 最快赢她：没悔棋、自己连五赢的才算（你下了几手）
      if (m.result === "you" && m.undos === 0) cirra.games.record({ name: RECORD_FASTEST, value: m.yourMoves, better: "lower", unit: "手" });
    }
    // Q3：棋谱本提议、写进长期记忆；小结带棋缘的事（「主人第 31 手翻盘，她记下了」）
    const extras = game
      ? q3.afterGame({
          game: "gomoku",
          mode: m.mode,
          level: m.probe ? "easy" : m.level,
          result: m.result,
          counted: !!settled?.counted,
          out: settled?.out ?? null,
          kept: settled?.kept ?? [],
          scores: Array.from({ length: game.view.moves.length }, (_, k) => game.view.plies[k]?.score ?? null),
          goods: game.goods,
          blunders: game.blunders,
          yourMoves: m.yourMoves,
          bet,
          lite: { you: game.view.you, moves: [...game.view.moves] },
          ...(records.current ? { recordId: records.current.id } : {}),
        })
      : [];
    talk.round({ summary: roundSummary(summary(m, stats), extras), ...(records.current ? { recordId: records.current.id } : {}) });
    cirra.diary.count("棋枰");
    if (game) sendPlan("gomoku");
    if (game) {
      const yours = game.view.moves.filter((_, k) => (k % 2 === 0) === (game.view.you === "black")).slice(0, 3);
      style = addGame(style, {
        at: now(),
        mode: m.mode,
        level: game.view.level,
        you: game.view.you,
        result: m.result,
        turns: m.moves,
        undos: m.undos,
        blunders: game.blunders,
        goods: game.goods,
        missed: game.missed,
        ...(sideOf(yours) ? { side: sideOf(yours) } : {}),
      });
      writeStyle();
    }
    sendLeft();
  }

  function writeStyle() {
    writeStyleFile(style, 1);
  }

  // ── 象棋（docs/xiangqi.md，X1、X2）─────────────────────────────

  const xqYou = (x: XqLive) => (x.herColor === XQ_RED ? XQ_BLACK : XQ_RED);
  function xqView(x: XqLive): XqView {
    return {
      mode: x.mode,
      level: x.adapt ? "adaptive" : x.level,
      ...(x.adapt ? { adapt: { probe: x.adapt.probe, raised: x.adapt.raised } } : {}),
      you: xqYou(x),
      startFen: x.game.startFen,
      moves: x.game.moves,
      texts: x.texts,
      plies: x.plies,
      handicap: x.handicap,
      giver: x.giver,
      help: x.help,
    };
  }
  const xqNotes = () => xqNotesLines(style);

  function startXiangqi(m: Extract<FromPage, { type: "game-start" }>) {
    live = null;
    const her = m.herColor === "red" ? "red" : "black";
    // 揭棋：到了「老对手」、她提过才有（调试模式都开；src/access.ts）
    if (m.jieqi && !access().can("jieqi")) return;
    const x = startXq({ herColor: her, level: m.level, handicap: m.xqHandicap ?? "none", giver: m.giver ?? "her", mode: m.mode, ...(m.jieqi ? { jieqi: m.jieqi } : {}) });
    if (m.from) {
      // 复盘里换一手（X3）：前面那几步照规则摆好（走不通的不认）；不开记录、不叫开局那一句，说一句台词就开始
      if ((m.fen && m.fen !== x.game.startFen) || !m.from.every((mv) => xqMove(x, x.game.moves.length + 1, mv, x.game.turn === xqYou(x) ? "you" : "her"))) return;
      x.branch = true;
      if (m.hand) x.hand = true;
      x.plies = [];
      xqLive = x;
      viewingLive = true;
      pushContext();
      sayLine(m.hand ? "contest-hand-open" : "xq-try-open", { turn: m.from.length + 1 });
      sendLeft();
      return;
    }
    // 「跟着你」：这局照插件推给页面的那一级（页面说它用的是哪一级）；试探局第一局开局说「先看看你怎么下」
    const adaptive = !!m.adaptive && m.mode === "play";
    if (adaptive && !plans.xiangqi) sendPlan("xiangqi");
    const plan = plans.xiangqi;
    const first = adaptive && !!plan?.first;
    if (adaptive) x.adapt = { probe: !!plan?.probe, segments: [{ rung: m.rung ?? plan!.rung, from: 1 }], done: [], switches: 0, pending: null, raised: false };
    if (m.primer) x.primer = true;
    if (m.strong) x.strong = true;
    // 学完启蒙以后第一盘「棋逢对手」的试探局：不改水平分，只换开局那句（docs/primer.md §5.4、§13 第 5 条）
    const pp = primer.data.xiangqi;
    const afterPrimer = first && !!pp?.doneAt && !pp.probeTold;
    if (afterPrimer) {
      pp!.probeTold = true;
      savePrimer();
    }
    xqLive = x;
    viewingLive = true;
    beginRecord({
      game: "xiangqi",
      mode: m.mode,
      level: adaptive ? "adaptive" : m.level,
      you: her === "red" ? "black" : "red",
      ...(x.handicap !== "none" ? { fen: x.game.startFen, xqHandicap: x.handicap, giver: x.giver } : {}),
      ...(x.jieqi ? { fen: x.game.startFen, jieqi: { ...x.jieqi } } : {}),
      ...(x.adapt ? { rungs: x.adapt.segments.map((s) => ({ ...s })), ...(x.adapt.probe ? { probe: true as const } : {}) } : {}),
      ...(x.strong ? { strong: true as const } : {}),
    });
    post({ type: "record-id", id: records.current?.id });
    pushContext();
    // 开局只说一句（openWith，同五子棋）：叫 opening（带棋风笔记、棋缘），挑好的那句台词当退路
    const b = bondOpening("xiangqi", { mode: m.mode, handicap: x.handicap !== "none", special: !!m.primer });
    openedAway = b.away;
    // 老玩家（选过难度的）：第一次开对弈时她问一句要不要换「跟着你」（和五子棋同一句，问一次）
    const offer = !b.away && !adaptive && !m.strong && m.mode === "play" && prefs.level !== "adaptive" && !prefs.adaptOffered;
    if (offer) {
      prefs.adaptOffered = true;
      savePrefs();
      post({ type: "prefs", prefs, talkLevel: talk.level() });
    }
    // 「最强」（Pikafish，X4）：不让子时她先提醒一句「要不要让你一个车？」，上沿一个「她让单车」，点了才改
    const strongOffer = !!m.strong && x.handicap === "none" && !b.away;
    if (strongOffer) post({ type: "xq-hc-offer", handicap: "rook", giver: "her", dir: "down" });
    // 情绪延续：上一局的事（让子、指点、启蒙、试探局第一盘、隔太久不提）
    // 让子她提议（连赢、连输 3 局；点了才改，docs/xiangqi.md §1.4）
    const hcOffer = !m.primer && !afterPrimer && !b.away && !offer && !adaptive && !m.strong ? hcOfferOf(stats.xiangqi?.hcRun ?? null, { mode: m.mode, level: m.level, handicap: x.handicap, giver: x.giver }) : null;
    if (hcOffer) {
      stats.xiangqi!.hcRun = null;
      save();
      post({ type: "xq-hc-offer", handicap: hcOffer.handicap, giver: hcOffer.giver, dir: hcOffer.dir });
    }
    const mood = !m.primer && !afterPrimer && !b.away && !offer && !hcOffer && !strongOffer && !first && m.mode === "play" && x.handicap === "none" ? moodFor("xiangqi") : null;
    const lineId = m.primer
      ? "primer-game"
      : afterPrimer
        ? "primer-probe"
        : b.away
      ? "bond-long-time"
      : offer
        ? "adapt-offer"
        : strongOffer
          ? "xq-open-strong"
        : mood
          ? mood.line
          : m.by === "chat"
          ? "xq-open-chat"
          : x.handicap !== "none"
            ? x.giver === "her"
              ? "xq-open-hc-her"
              : "xq-open-hc-you"
            : m.mode === "guide"
              ? "open-guide"
              : first
                ? "adapt-first"
                : adaptive
                  ? "xq-open-normal"
                  : `xq-open-${m.level}`;
    const bLine = !m.primer && !afterPrimer && b.line ? b.line : null;
    const open = hcOffer
      ? { id: hcOffer.line, values: { what: hcOffer.what }, ask: true }
      : {
          id: bLine ?? lineId,
          values: b.away ? { days: b.away } : b.lineValues ? b.lineValues : { what: x.handicap !== "none" ? (HANDICAP_WHAT[x.handicap] ?? "") : "" },
          // 问换不换「跟着你」、「最强」问让不让车、「欠一句」：只说那句
          ask: offer || strongOffer || (!!bLine && b.verbatim),
        };
    const n = xqNotes();
    const hc = x.handicap !== "none" ? `，${handicapText(x.handicap, x.giver)}` : "";
    openWith(
      open,
      {
        kind: "opening",
        turn: 0,
        state: [xqStateText(xqView(x), { notes: n }), ...b.state].join("\n"),
        event: m.primer
          ? `这是启蒙第十课：主人刚学完前面几课（或者考过了），和她下一盘指点局${hc}，下完就算学完启蒙；她用「手下留情」那档下，主人要走坏棋时她会拦一下。`
          : m.mode === "guide"
            ? `开了一局象棋指点${hc}：${GUIDE_HOW.xiangqi(!!plans.xiangqi?.guide)}`
            : `开了一局象棋（${m.strong ? "最强：她每步用本机的 Pikafish 引擎下，远强过人" : LEVEL_NAME[adaptive ? "adaptive" : m.level]}${hc}），${m.by === "chat" ? "是主人在聊天里叫的" : "主人开的"}。${strongOffer ? "她已经问过主人要不要让一个车。" : ""}${afterPrimer ? "主人刚学完启蒙，这是学完以后的第一盘对弈：她先看看主人怎么下。" : ""}${mood?.event ?? ""}`,
        style: (n.length ? "一两句开局斗嘴。可以提一句他的棋风，也可以不提；" : "一两句开局斗嘴；") + "别说具体的着法。" + (hc && !adaptive ? HANDICAP_STYLE : "") + (mood?.style ?? "") + b.style,
        filler: false,
        maxChars: 60,
        ...(b.fallback ? { fallback: b.fallback } : {}),
      },
      b.onEnd,
      openingLead("xiangqi", x.game.turn === x.herColor, rng),
    );
    sendLeft();
  }

  function xqMoveMsg(m: Extract<FromPage, { type: "xq-move" }>) {
    const x = xqLive;
    if (!x || x.over) return;
    const r = xqMove(x, m.turn, m.move, m.by, m.help);
    if (!r) return;
    const used = x.help[x.help.length - 1] ?? [];
    if (recording()) records.addMove({ cell: m.move, by: m.by, score: null, diff: null, ...(used.length ? { help: [...used] } : {}) });
    // 她的一句还没说完、说的那一步已经过去了：撤掉（src/talk-pace.ts）
    if (m.by === "you") noteYourMove(x, now());
    dropStale(x, x.game.moves.length);
    x.hypo = null;
    pushContext();
    if (r.line && sayLine(r.line.id, r.line.values) !== null) x.lineAt = x.game.moves.length;
    // 揭棋不拿来学你（暗子按位置走，不是你平时的下法）
    if (!x.branch && !x.jieqi) q2.onMoves("xiangqi", { you: xqYou(x) === XQ_RED ? "red" : "black", moves: x.game.moves, ...(x.handicap !== "none" ? { fen: x.game.startFen } : {}) });
  }

  /** 页面报的一步的分析：按自己的局面重拼、记分、判关键时刻，值得说就叫她。 */
  function xqPlyMsg(m: Extract<FromPage, { type: "xq-ply" }>) {
    const x = xqLive;
    if (!x || x.over) return;
    if (x.plies[m.turn - 1]) return; // 报过了
    const ply = xqPly(x, m);
    if (!ply) return;
    // Pikafish 的尺子：她说话、拦、复盘照用；水平分、突变、关键一手不用（xqYourMoves、xqRulerPlies），记录里也标上（补算不用）
    if (m.engine === "pikafish") (x.pf ??= new Set()).add(ply.turn);
    else x.pf?.delete(ply.turn);
    if (recording()) records.scoreMove(ply.turn, ply.score, ply.loss, false, m.engine === "pikafish");
    adaptCheck();
    if (ply.by === "you" && ply.grade === "blunder") {
      x.blunders++;
      x.slips.push(slipOf(ply, x.plies[ply.turn]));
    }
    // 指导：被拦下以后收回、改走的这一步没问题
    if (ply.by === "you" && x.mode === "guide" && x.help[ply.turn - 1]?.includes("retracted") && ply.grade === "ok") x.fixed++;
    pushContext();
    // 亲手下：她在罚你，一路不说话
    if (x.hand) return;
    const v = xqView(x);
    // 你最近一步（这一步是你的就是这一步）用没用帮助
    const yourTurnAt = ply.by === "you" ? ply.turn : ply.turn - 1;
    const mo = judgeXq(
      ply,
      x.plies,
      {
        caps: x.caps,
        book: !!x.book[ply.turn - 1],
        round: xqRound(v, ply.turn),
        majors: majorsOf(xqPositionAt(x, ply.turn)),
        guide: x.mode === "guide",
        aided: aidedBy(x.help[yourTurnAt - 1]),
      },
      x.moments,
    );
    if (!mo) return;
    if (mo.id === "you-good") {
      x.goods++;
      if (x.mode === "guide") x.ownGood = true;
    }
    const { event, style: how } = xqMomentText(mo, v, ply);
    const moments = x.moments;
    const turn = ply.turn;
    speak(
      {
        kind: "moment",
        weight: mo.weight,
        turn: xqRound(v, turn),
        state: xqStateText(v, { at: turn, recommend: x.mode === "guide", notes: xqNotes() }),
        event,
        style: how,
        maxChars: 60,
        ...(mo.line ? { fallback: { kind: mo.line, values: mo.values ?? {} } as PluginReactionLine } : {}),
      },
      { moment: true, at: turn, onEnd: () => mo.weight === "must" && xqMustDone(moments, turn) },
    );
  }

  /** 指导里拦了你一步（页面判的）：记下那一步（「为什么？」讲它），说一句台词。 */
  function xqConfirm(m: Extract<FromPage, { type: "xq-confirm" }>) {
    const x = xqLive;
    if (!x || x.over || x.mode !== "guide" || x.intercepts >= XQ_MOMENT.intercepts) return;
    const ply = xqPly(x, m);
    if (!ply) return;
    x.intercepts++;
    x.hypo = ply;
    sayLine("confirm");
  }

  function xqAsk(m: Extract<FromPage, { type: "ask" }>) {
    const x = xqLive;
    if (!x) return;
    const v = xqView(x);
    const a = xqAskText(m.preset, m.text, v, m.preset === "why" ? x.hypo : null);
    const plainLine = a.kind === "hint" ? "hint-plain" : "ask-plain";
    speak(
      {
        kind: a.kind,
        turn: xqRound(v, v.moves.length),
        state: xqStateText(v, { recommend: a.recommend, notes: xqNotes() }),
        event: a.event,
        question: a.question,
        style: a.style,
        maxChars: a.maxChars,
        fallback: { kind: plainLine, values: { why: a.plain.slice(0, 20) } },
      },
      { question: { text: a.question, via: "sidebar" } },
    );
  }

  function xqIllegal(m: Extract<FromPage, { type: "xq-illegal" }>) {
    const x = xqLive;
    const id = ILLEGAL_LINES[m.key];
    if (!x || x.over || !id || x.illegalSaid.has(id)) return;
    x.illegalSaid.add(id);
    sayLine(id);
  }

  /** 五子棋、围棋你求和：她不接说一句（接了的那句在终局：draw-agreed）。 */
  function drawAsked(m: Extract<FromPage, { type: "draw" }>) {
    const on = m.game === "go" ? goLive : live;
    if (!on || on.over || m.answer !== "no") return;
    sayLine("draw-no");
  }

  function xqDraw(m: Extract<FromPage, { type: "xq-draw" }>) {
    const x = xqLive;
    if (!x || x.over) return;
    if (m.phase === "ask") sayLine(m.answer === "yes" ? "xq-draw-yes" : m.answer === "early" ? "xq-draw-early" : "xq-draw-no");
    else if (m.phase === "offer") sayLine("xq-draw-offer");
    else if (m.phase === "decline") sayLine("xq-draw-on");
  }

  function endXiangqi(m0: GameEnd) {
    const x = xqLive;
    if (!x || x.over) return;
    if (x.branch) {
      // 换一手下完了：不算成绩、不进记录、不交代给她；说一句台词
      x.over = true;
      dropTalk(x);
      talk.setContext(null);
      sayLine(endKind(m0), { moves: m0.moves, rounds: Math.ceil(m0.moves / 2) });
      sendLeft();
      return;
    }
    const m: GameEnd = x.adapt?.probe ? { ...m0, probe: true } : m0;
    x.over = true;
    dropTalk(x);
    stats = tally(stats, m);
    save();
    sendStats();
    talk.setContext(null);
    const v = xqView(x);
    // 棋缘先算（出师那一局终局那句要说）
    const settled = bondSettle(
      {
        game: "xiangqi",
        mode: m.mode,
        // 「跟着你」当「认真」（level 已经是 normal）；试探局按「让着你」（§4.5、§4.7）
        level: m.probe ? "easy" : m.level,
        result: m.result,
        resigned: m.resigned,
        turns: m.moves,
        yourMoves: m.yourMoves,
        ...(m.thinkMs !== undefined ? { thinkMs: m.thinkMs } : {}),
        blunders: x.blunders,
        goods: x.goods,
        intercepts: x.intercepts,
        undos: m.undos,
        scores: Array.from({ length: x.game.moves.length }, (_, k) => x.plies[k]?.score ?? null),
        moves: [...x.game.moves],
        ...(records.current ? { recordId: records.current.id } : {}),
        at: now(),
      },
      x.mode === "guide" ? { fixed: x.fixed, hint: x.hintMate, ownGood: x.ownGood } : undefined,
    );
    const grad = settled.graduated ? graduateTalk("xiangqi") : null;
    const bet = betNow();
    const q = q2.end({
      game: "xiangqi",
      mode: m.mode,
      result: m.result,
      counted: settled.counted,
      undos: m.undos,
      lite: { you: xqYou(x) === XQ_RED ? "red" : "black", moves: [...x.game.moves], ...(x.handicap !== "none" || x.jieqi ? { fen: x.game.startFen } : {}) },
      handicap: x.handicap !== "none",
      mimic: m.mimic ?? 0,
      special: !!x.primer,
      ...(records.current ? { recordId: records.current.id } : {}),
    });
    // 启蒙第十课那一盘：下完就算学完（将死、认输、和都算），终局这一句就是课末那一句（不说两次）
    const primerEnd = x.primer && m.mode === "guide" ? primerGameEnd("xiangqi", records.current?.id) : null;
    // 水平分先更新（突变那句要在这一局的 ending 里说，§6.2）
    noteRun();
    const res = xqResultText({ result: m.result, reason: m.reason ?? "agreed", resigned: m.resigned, herResigned: !!m.herResigned });
    const shift = levelEnd(
      "xiangqi",
      { adapt: x.adapt, mine: xqYourMoves(x), level: m.level, mode: m.mode, result: m.result, turns: m.moves, handicap: x.handicap !== "none" },
      // 「最强」（Pikafish）不算水平分：对手不在梯子上
      settled.counted && !x.strong && !x.jieqi,
      { moves: [...x.game.moves], startFen: x.game.startFen, turns: xqYourTurns(x), state: xqStateText(v, { result: { text: res }, notes: xqNotes() }), keyPlies: after.xqKeyPlies(xqRulerPlies(x)) },
    );
    const sw = shift ? shiftEnd("xiangqi", shift, { adaptive: !!x.adapt, level: m.level, mode: m.mode }) : null;
    // 定品（src/pin.ts）：这一局升了品，终局那句带上
    const pn = takePin();
    const fin = finaleOf({
      result: m.result,
      resigned: m.resigned,
      herResigned: !!m.herResigned,
      // 和 endKind 一样：象棋「全力以赴」看 level（「棋逢对手」的 level 已经是 normal）
      hard: m.level === "hard",
      scores: x.plies.map((p) => p?.score),
      graduated: settled.graduated,
      primer: !!primerEnd,
    });
    const endId = m.timeout ? "blitz-timeout" : endLine(endKind(m), fin);
    // 关键一手：启蒙那一盘、出师、水平突变那一局 ending 说那件事，不点评；点评时只说那一步的记谱
    const key = after.pickKey(after.xqKeyPlies(xqRulerPlies(x)));
    const ke = primerEnd || grad || sw || pn ? null : keyEnding(key, after.xqWords(v), records.current?.id, x.mode);
    endWith({ id: endId, values: { moves: m.moves, rounds: Math.ceil(m.moves / 2) } }, FINALE[fin],
      {
        kind: "ending",
        turn: xqRound(v, m.moves),
        state: xqStateText(v, { result: { text: res }, notes: xqNotes() }),
        event: `一局象棋完了：${m.timeout ? "快棋里主人超时了，她赢了" : res}，一共 ${m.moves} 步（${Math.ceil(m.moves / 2)} 回合）${x.blunders ? `；主人这局大错 ${x.blunders} 次` : ""}${x.goods ? `、好棋 ${x.goods} 次` : ""}。${primerEnd ?? grad?.event ?? sw?.event ?? ke?.event ?? ""}${pn?.event ?? ""}${q.event}`,
        style: q.style + (pn?.style ?? "") + (primerEnd
          ? "一两句，像师姐看完学生下完第一盘。输赢都不要紧；提议他以后先下指点局，她看着。别报记谱，别夸张。"
          : grad
            ? `${grad.style}别报记谱。`
            : sw
              ? `${sw.style}别报记谱。`
              : ke
                ? `一两句；除了那一步别报记谱。${ke.style}`
                : "一两句；别报记谱。"),
        filler: false,
        maxChars: ke || pn ? 80 : 60,
        emotion: FINALE[fin].emotion,
        ...(grad ? { fallback: { kind: "guide-graduate" } as PluginReactionLine } : pn ? { fallback: pn.fallback } : sw ? { fallback: { kind: sw.fallback } as PluginReactionLine } : ke ? { fallback: ke.fallback } : {}),
      },
      { ...(ke?.see ? { see: ke.see } : {}), ...(q.onEnd ? { onEnd: q.onEnd } : {}) },
    );
    if (!x.primer)
      noteAfter({
        game: "xiangqi",
        finale: fin,
        mode: m.mode,
        result: m.result,
        at: now(),
        resigned: m.resigned,
        moves: m.moves,
        ...(records.current ? { recordId: records.current.id } : {}),
        key: key ? { turn: key.turn, kind: key.kind, unit: "步" } : null,
        lowest: after.lowest(x.plies.map((p) => p?.score)),
      });
    records.end(m.result, m.resigned, { ...(m.reason ? { reason: m.reason } : {}), ...(m.herResigned ? { herResigned: true } : {}) });
    const xs = stats.xiangqi;
    if (m.mode === "play" && !m.probe) {
      if (m.level !== "easy") cirra.games.record({ name: XQ_STREAK, value: xs?.bestStreak ?? 0, better: "higher", unit: "局" });
      if (xs?.fastestMate && m.result === "you" && m.reason === "mate") cirra.games.record({ name: XQ_FASTEST, value: xs.fastestMate, better: "lower", unit: "步" });
    }
    const extras = q3.afterGame({
      game: "xiangqi",
      mode: m.mode,
      level: m.probe ? "easy" : m.level,
      result: m.result,
      counted: settled.counted,
      out: settled.out ?? null,
      kept: settled.kept ?? [],
      scores: Array.from({ length: x.game.moves.length }, (_, k) => x.plies[k]?.score ?? null),
      goods: x.goods,
      blunders: x.blunders,
      yourMoves: m.yourMoves,
      bet,
      lite: { you: xqYou(x) === XQ_RED ? "red" : "black", moves: [...x.game.moves], ...(x.handicap !== "none" || x.jieqi ? { fen: x.game.startFen } : {}) },
      primerDone: !!primerEnd,
      special: !!x.primer,
      ...(records.current ? { recordId: records.current.id } : {}),
    });
    talk.round({ summary: roundSummary(summary(m, stats), extras), ...(records.current ? { recordId: records.current.id } : {}) });
    cirra.diary.count("棋枰");
    sendPlan("xiangqi");
    // 棋风笔记（揭棋不记：暗子按位置走，不是平时的下法）
    if (x.jieqi) return void sendLeft();
    style = addXqGame(style, {
      at: now(),
      mode: m.mode,
      level: m.level,
      you: xqYou(x) === XQ_RED ? "red" : "black",
      result: m.result,
      reason: m.reason ?? "agreed",
      rounds: Math.ceil(m.moves / 2),
      blunders: x.blunders,
      slips: x.slips.slice(0, 10),
      ...(xqOpening(x) ? { opening: xqOpening(x)! } : {}),
      ...(x.handicap === "none" && xqOpeningName(x.game.moves) ? { name: xqOpeningName(x.game.moves)! } : {}),
      handicap: x.handicap,
    });
    writeStyle();
    sendLeft();
  }

  // ── 围棋（docs/go.md，G1）─────────────────────────────

  function startGo(m: Extract<FromPage, { type: "game-start" }>) {
    live = null;
    xqLive = null;
    const size = m.size ?? 9;
    const handicap = m.handicap ?? 0;
    const you = m.herColor === "black" ? "white" : "black";
    const mode = m.mode === "guide" ? "guide" : "play";
    if (m.from) {
      // 复盘里换一手（G4）：前面那几手照规则摆好（走不通的不认）；不开记录、不叫开局那一句，说一句台词就开始
      const g0 = new GoGame({ size, handicap, komi: m.komi ?? (handicap ? 0.5 : 7.5) });
      const caps: { by: "you" | "her"; n: number }[] = [];
      const youC = you === "black" ? GO_BLACK : GO_WHITE;
      for (const c of m.from) {
        const by = g0.turn === youC ? "you" : "her";
        if (!g0.play(c)) return;
        caps.push({ by, n: g0.moves.at(-1)!.captured.length });
      }
      const view: GoView = { size, handicap, komi: g0.komi, level: "easy", you, moves: [...m.from], caps: [0, 0], mode: "guide" };
      for (const c of caps) view.caps[c.by === "you" ? 0 : 1] += c.n;
      goLive = {
        view,
        mode: "guide",
        primer: false,
        herColor: m.herColor === "black" ? "black" : "white",
        help: m.from.map(() => []),
        raws: [],
        plies: [],
        talk: freshGoTalk(),
        intercepts: 0,
        guideFacts: { fixed: 0, hint: false, ownGood: false },
        blunders: 0,
        goods: 0,
        caps,
        moments: freshGoMoments(),
        pending: null,
        over: false,
        undoSaid: false,
        branch: true,
      };
      viewingLive = true;
      pushContext();
      sayLine("try-open", { turn: m.from.length + 1 });
      sendLeft();
      return;
    }
    // 「棋逢对手」（9 路，docs/adaptive-level.md）：这局照插件推给页面的那一级；试探局第一局开局说「先看看你怎么下」
    const adaptive = !!m.adaptive && mode === "play" && size === 9;
    if (adaptive && !plans.go) sendPlan("go");
    const plan = plans.go;
    const first = adaptive && !!plan?.first;
    // 指点局（对弈里的开关）：难度照页面挑的那一档（「棋逢对手」的指点局页面写的是 easy，parse 里 adaptive 已换成 normal）
    const level = mode === "guide" ? m.level : adaptive ? "adaptive" : m.level;
    const adapt: AdaptLive | undefined = adaptive
      ? { probe: !!plan?.probe, segments: [{ rung: m.rung ?? plan!.rung, from: 1 }], done: [], switches: 0, pending: null, raised: false }
      : undefined;
    // 学完启蒙以后第一盘「棋逢对手」的试探局：不改水平分，只换开局那句（docs/primer.md §5.4）
    const pp = primer.data.go;
    const afterPrimer = first && !!pp?.doneAt && !pp.probeTold;
    if (afterPrimer) {
      pp!.probeTold = true;
      savePrimer();
    }
    const view: GoView = { size, handicap, komi: m.komi ?? (handicap ? 0.5 : 7.5), level, you, moves: [], caps: [0, 0], mode, ...(adapt ? { adapt: { probe: adapt.probe } } : {}), ...(mode === "guide" && size === 9 && !m.primer && plans.go?.guide ? { guideStrong: true } : {}) };
    goLive = {
      view,
      mode,
      primer: !!m.primer,
      herColor: m.herColor === "black" ? "black" : "white",
      help: [],
      raws: [],
      plies: [],
      talk: freshGoTalk(),
      intercepts: 0,
      guideFacts: { fixed: 0, hint: false, ownGood: false },
      blunders: 0,
      goods: 0,
      caps: [],
      moments: freshGoMoments(),
      pending: null,
      over: false,
      undoSaid: false,
      ...(adapt ? { adapt } : {}),
    };
    viewingLive = true;
    beginRecord({
      game: "go",
      size,
      handicap,
      komi: view.komi,
      mode,
      level,
      you,
      ...(adapt ? { rungs: adapt.segments.map((x) => ({ ...x })), ...(adapt.probe ? { probe: true as const } : {}) } : {}),
    });
    post({ type: "record-id", id: records.current?.id });
    pushContext();
    // 开局只说一句（openWith，同五子棋）：叫 opening（带棋风笔记），挑好的那句台词当退路
    // 情绪延续（让子局、指点局不提）
    const mood = handicap || mode === "guide" || first ? null : moodFor("go");
    // 棋缘（Q2 起围棋开局也带）：交情、旧事、赌注、学你……
    const b = bondOpening("go", { mode, handicap: !!handicap, special: !!m.primer });
    openedAway = b.away;
    // 让子她提议（连赢、连输 3 局；点了才改，docs/go.md §1.5）：「棋逢对手」、指点、启蒙那一盘不提
    const giver = m.herColor === "black" ? "you" : "her";
    const gs = stats.go?.[String(size) as "9"];
    const hcOffer = !m.primer && !afterPrimer && !b.away && !adaptive ? goHcOfferOf(gs?.hcRun ?? null, { mode, level, size, handicap, giver }) : null;
    if (hcOffer) {
      gs!.hcRun = null;
      save();
      post({ type: "go-hc-offer", handicap: hcOffer.handicap, giver: hcOffer.giver, dir: hcOffer.dir, size });
    }
    const lineId = m.primer
      ? "primer-game-go"
      : mode === "guide"
        ? "go-guide-open"
        : afterPrimer
          ? "primer-probe"
          : first
            ? "adapt-first"
            : mood
              ? mood.line
              : m.by === "chat"
                ? "go-open-chat"
                : handicap
                  ? m.herColor === "black"
                    ? "go-open-hc-you"
                    : "go-open-hc-her"
                  : `go-open-${adaptive ? "normal" : m.level}`;
    const special = m.primer || afterPrimer;
    const open = hcOffer
      ? { id: hcOffer.line, values: { stones: hcOffer.stones }, ask: true }
      : {
          id: special ? lineId : b.away ? "bond-long-time" : (b.line ?? lineId),
          values: b.away && !special ? { days: b.away } : (b.lineValues ?? { stones: handicap }),
          // 「欠一句」：只说那句
          ask: !special && !b.away && b.verbatim,
        };
    const n = notes();
    const hc = handicap ? `，${m.herColor === "black" ? "主人让她" : "她让主人"} ${handicap} 子` : "";
    openWith(open, {
      kind: "opening",
      turn: 0,
      state: [goStateText(view, { notes: n }), ...b.state].join("\n"),
      event: m.primer
        ? `开了一局围棋：启蒙第八课那一盘，9 路指点局，她让主人 4 子。主人刚学完前七课（气、提、禁、劫、眼、活、数），这是他第一盘真的棋。`
        : `开了一局围棋（${size} 路、${mode === "guide" ? "指点" : LEVEL_NAME[level]}${hc}），${m.by === "chat" ? "是主人在聊天里叫的" : "主人开的"}。${afterPrimer ? "主人刚学完启蒙，这是学完以后的第一盘对弈：她先看看主人怎么下。" : first ? "这是她头一回跟着主人的水平下：先看看主人怎么下。" : ""}${mood?.event ?? ""}`,
      style: m.primer ? "一两句，像师姐带学生下第一盘：输赢不要紧、下坏了她会拦。别说具体的下法和坐标。" : `一两句开局斗嘴，别说具体的下法和坐标。${hc && !adaptive ? HANDICAP_STYLE : ""}${mood?.style ?? ""}${b.style}`,
      filler: false,
      maxChars: 60,
      ...(b.fallback && !m.primer ? { fallback: b.fallback } : {}),
    }, b.onEnd, openingLead("go", handicap ? m.herColor === "white" : m.herColor === "black", rng));
    sendLeft();
  }

  function goMove(m: Extract<FromPage, { type: "go-move" }>) {
    const g = goLive;
    if (!g || g.over) return;
    const v = g.view;
    if (m.turn !== v.moves.length + 1 || m.cell >= v.size * v.size) return;
    v.moves.push(m.cell);
    g.caps.push({ by: m.by, n: m.captured });
    g.help[m.turn - 1] = m.by === "you" && g.mode === "guide" ? (m.help ?? []) : [];
    if (m.by === "you") v.caps[0] += m.captured;
    else v.caps[1] += m.captured;
    const used = g.help[m.turn - 1];
    if (recording()) records.addMove({ cell: m.cell, by: m.by, score: null, diff: null, ...(used.length ? { help: [...used] } : {}) });
    // 她的一句还没说完、说的那一手已经过去了：撤掉（src/talk-pace.ts）
    if (m.by === "you") noteYourMove(g, now());
    dropStale(g, v.moves.length);
    pushContext();
    const mo = goMoment(g.moments, { turn: m.turn, cell: m.cell, by: m.by, captured: m.captured, ko: m.ko, size: v.size });
    // 指点局里用了帮助才吃到的一块：不当惊喜（她吃你的照说）
    if (mo && !(mo.line === "go-capture-you" && g.mode === "guide" && aidedBy(used)) && sayLine(mo.line, mo.values) !== null) g.lineAt = m.turn;
    if (!g.branch) q2.onMoves("go", { you: v.you, moves: v.moves, size: v.size, ...(v.handicap ? { handicap: v.handicap } : {}) });
  }

  /** 页面报的一手的分析（G2）：插件自己摆局面、算战术，记分、判关键时刻，值得说就叫她。 */
  function goPlyMsg(m: Extract<FromPage, { type: "go-ply" }>) {
    const g = goLive;
    if (!g || g.over || g.plies[m.turn - 1]) return;
    const v = g.view;
    if (m.turn > v.moves.length) return;
    const before = cleanGoRaw(m.before, v.size);
    const after = cleanGoRaw(m.after, v.size);
    if (!before) return;
    g.raws[m.turn - 1] = before;
    if (after) g.raws[m.turn] = after;
    const ply = goPlyOf(v, m.turn, before, after);
    if (!ply) return;
    g.plies[m.turn - 1] = ply;
    // 给以后的围棋梯子（水平分）的观测：局势分、损失、战术错（docs/adaptive-level.md §3.6）
    if (recording()) {
      const o = goObservation(ply);
      records.scoreMove(ply.turn, ply.score, ply.by === "you" ? o.diff : null, o.only);
      if (o.tactical) records.noteMove(ply.turn, { tactical: o.tactical });
    }
    adaptCheck();
    const help = g.help[m.turn - 1] ?? [];
    if (ply.by === "you") {
      if (ply.grade === "blunder") g.blunders++;
      if (g.mode === "guide") guideFactsOf(g.guideFacts, ply, help);
    }
    const yourTurnAt = ply.by === "you" ? ply.turn : ply.turn - 1;
    const o = { guide: g.mode === "guide", aided: aidedBy(g.help[yourTurnAt - 1]) };
    const mo = judgeGo(ply, v.size, g.talk, o);
    if (!mo) return;
    if (mo.id === "good") g.goods++;
    const t = goMomentText(mo, ply, v, o);
    speak(
      {
        kind: "moment",
        weight: mo.weight,
        turn: foldTurn(ply.turn, v.size),
        state: goStateText(v, { notes: notes(), analysis: true, lines: goAnalysisLines(v, ply) }),
        event: t.event,
        style: t.style,
        maxChars: 60,
        fallback: { kind: mo.line } as PluginReactionLine,
      },
      { moment: true, at: ply.turn },
    );
  }

  /** 指点局里拦了你一手（页面判的战术错）：插件自己再算一遍，记下（「为什么？」讲它），说一句台词。 */
  function goConfirm(m: Extract<FromPage, { type: "go-confirm" }>) {
    const g = goLive;
    if (!g || g.over || g.mode !== "guide" || g.intercepts >= (GO_INTERCEPTS[g.view.size] ?? 5)) return;
    if (m.turn !== g.view.moves.length + 1) return;
    g.intercepts++;
    g.hypo = m.cell;
    sayLine("confirm");
  }

  function goUndo(m: Extract<FromPage, { type: "undo" }>) {
    const g = goLive;
    if (!g) return;
    if (!g.over) {
      const v = g.view;
      v.moves.length = Math.min(v.moves.length, m.turn);
      g.caps.length = Math.min(g.caps.length, m.turn);
      g.help.length = Math.min(g.help.length, m.turn);
      g.plies.length = Math.min(g.plies.length, m.turn);
      g.raws.length = Math.min(g.raws.length, m.turn + 1);
      v.caps = [0, 0];
      for (const c of g.caps) v.caps[c.by === "you" ? 0 : 1] += c.n;
      if (recording()) records.truncate(m.turn);
      dropTalk(g);
      pushContext();
    }
    if (m.left !== null && !g.undoSaid) {
      g.undoSaid = true;
      sayLine("undo", { left: m.left });
    }
  }

  function goScore(m: Extract<FromPage, { type: "go-score" }>) {
    const g = goLive;
    if (!g || g.over) return;
    if (m.phase === "dispute") sayLine("go-dispute");
    else if (m.phase === "resume") g.moments.passSaid = false;
  }

  function endGo(m0: GameEnd) {
    const g = goLive;
    if (!g || g.over) return;
    if (g.branch) {
      // 换一手下完了：不算成绩、不进记录、不交代给她；说一句台词
      g.over = true;
      dropTalk(g);
      talk.setContext(null);
      sayLine(endKind(m0), { margin: typeof m0.margin === "number" ? marginShort(m0.margin) : "", moves: m0.moves });
      sendLeft();
      return;
    }
    // 试探局（§4.7）：成绩不算连胜，棋缘按手下留情
    const m: GameEnd = g.adapt?.probe ? { ...m0, probe: true } : m0;
    g.over = true;
    dropTalk(g);
    noteRun();
    stats = tally(stats, m);
    // 让子她提议：同一路数、同一难度、同一种让子连着的结果（「棋逢对手」、指点、启蒙那一盘、试探局不算）
    const gst = stats.go?.[String(g.view.size) as "9"];
    if (gst)
      gst.hcRun = goHcRunNext(gst.hcRun ?? null, {
        mode: g.mode,
        level: g.view.level,
        size: g.view.size,
        handicap: g.view.handicap,
        giver: g.herColor === "black" ? "you" : "her",
        result: m.result,
        probe: m.probe,
        adaptive: !!g.adapt,
        primer: g.primer,
      });
    save();
    sendStats();
    talk.setContext(null);
    const size = g.view.size;
    // 棋缘（G2 接上，board-games/coaching.md §3.9）：指点局只记「她教你」、不记仇；出师、默契和五子棋、象棋同一套
    const settled = bondSettle(
      {
        game: "go",
        size,
        mode: g.mode,
        // 「棋逢对手」当「认真」（level 已经是 normal）；试探局按「手下留情」
        level: m.probe ? "easy" : m.level,
        result: m.result,
        resigned: m.resigned,
        turns: m.moves,
        yourMoves: m.yourMoves,
        ...(m.thinkMs !== undefined ? { thinkMs: m.thinkMs } : {}),
        blunders: g.blunders,
        goods: g.goods,
        intercepts: g.intercepts,
        undos: m.undos,
        scores: Array.from({ length: g.view.moves.length }, (_, k) => g.plies[k]?.score ?? null),
        moves: [...g.view.moves],
        ...(records.current ? { recordId: records.current.id } : {}),
        at: now(),
      },
      g.mode === "guide" ? g.guideFacts : undefined,
    );
    const grad = settled.graduated ? graduateTalk("go") : null;
    const bet = betNow();
    const q = q2.end({
      game: "go",
      mode: g.mode,
      result: m.result,
      counted: settled.counted,
      undos: m.undos,
      lite: { you: g.view.you, moves: [...g.view.moves], size, ...(g.view.handicap ? { handicap: g.view.handicap } : {}) },
      handicap: !!g.view.handicap,
      mimic: m.mimic ?? 0,
      special: g.primer,
      ...(records.current ? { recordId: records.current.id } : {}),
    });
    // 水平分（9 路，§3.6）：对弈、指点（用了帮助的手不算、不用胜负）都算；让子局只用质量。突变那句在这一局的 ending 里说
    let sw: ReturnType<typeof shiftEnd> | null = null;
    if (size === 9) {
      const shift = levelEnd(
        "go",
        { adapt: g.adapt, mine: goYourMoves(g), level: m.level, mode: g.mode, result: m.result, turns: m.moves, handicap: !!m.handicap },
        settled.counted,
      );
      if (shift) sw = shiftEnd("go", shift, { adaptive: !!g.adapt, level: m.level, mode: g.mode });
    }
    // 定品（src/pin.ts）：这一局升了品，终局那句带上（13、19 路没有梯子，不定）
    const pn = size === 9 ? takePin() : null;
    // 启蒙第八课那一盘：下完就算学完，终局这一句就是课末那一句（不说两次）
    const primerEnd = g.primer && g.mode === "guide" ? primerGameEnd("go", records.current?.id) : null;
    const fin = finaleOf({
      result: m.result,
      resigned: m.resigned,
      herResigned: !!m.herResigned,
      hard: m.level === "hard" && g.mode === "play",
      scores: size <= 9 ? g.plies.map((p) => p?.score) : [],
      margin: m.margin ?? null,
      graduated: settled.graduated,
      primer: !!primerEnd,
    });
    const endId = m.timeout ? "blitz-timeout" : endLine(endKind(m), fin);
    // 关键一手（局后反应）：9 路有分析才挑；出师、启蒙那一盘终局说那件事，不点评
    const key = after.pickKey(goKeyPlies(size, g.plies));
    const ke = grad || primerEnd || sw || pn ? null : keyEnding(key, goKeyWords(g.view, g.plies), records.current?.id, g.mode);
    endWith({ id: endId, values: { margin: typeof m.margin === "number" ? marginShort(m.margin) : "", moves: m.moves } }, FINALE[fin],
      {
        kind: "ending",
        turn: foldTurn(m.moves, size),
        state: goStateText(g.view, {
          result: m.result,
          margin: m.margin ?? null,
          resigned: m.resigned ? "you" : m.herResigned ? "her" : null,
          notes: notes(),
        }),
        event: `一局围棋完了：${m.timeout ? "快棋里主人超时了，她赢了" : goResultText(m)}，一共 ${m.moves} 手${g.blunders ? `；主人这局大错 ${g.blunders} 次` : ""}${g.goods ? `、好棋 ${g.goods} 次` : ""}。${primerEnd ?? grad?.event ?? sw?.event ?? ke?.event ?? ""}${pn?.event ?? ""}${q.event}`,
        style: q.style + (pn?.style ?? "") + (primerEnd
          ? "一两句，像师姐看完学生下完第一盘。输赢都不要紧；提议他以后先下指点局，她看着。别报坐标，别夸张。"
          : grad
            ? grad.style
            : sw
              ? `${sw.style}别说目数。`
              : `一两句。${ke?.style ?? ""}别说目数。`),
        filler: false,
        maxChars: ke || pn ? 80 : 60,
        emotion: FINALE[fin].emotion,
        ...(grad ? { fallback: { kind: "guide-graduate" } as PluginReactionLine } : pn ? { fallback: pn.fallback } : sw ? { fallback: { kind: sw.fallback } as PluginReactionLine } : ke ? { fallback: ke.fallback } : {}),
      },
      { ...(ke?.see ? { see: ke.see } : {}), ...(q.onEnd ? { onEnd: q.onEnd } : {}) },
    );
    noteAfter({
      game: "go",
      finale: fin,
      mode: g.mode,
      result: m.result,
      at: now(),
      resigned: m.resigned,
      moves: m.moves,
      ...(records.current ? { recordId: records.current.id } : {}),
      key: key ? { turn: key.turn, kind: key.kind, unit: "手" } : null,
      lowest: size <= 9 ? after.lowest(g.plies.map((p) => p?.score)) : null,
    });
    records.end(m.result, m.resigned, {
      ...(typeof m.margin === "number" ? { margin: m.margin } : {}),
      ...(m.dead?.length ? { dead: m.dead } : {}),
      ...(m.herResigned ? { herResigned: true } : {}),
      ...(m.agreed ? { reason: "agreed" } : {}),
    });
    if (g.mode === "play" && m.level !== "easy" && !m.probe) cirra.games.record({ name: goStreakName(size), value: stats.go?.[String(size) as "9"]?.bestStreak ?? 0, better: "higher", unit: "局" });
    const extras = q3.afterGame({
      game: "go",
      mode: g.mode,
      level: m.probe ? "easy" : m.level,
      result: m.result,
      counted: settled.counted,
      out: settled.out ?? null,
      kept: settled.kept ?? [],
      scores: Array.from({ length: g.view.moves.length }, (_, k) => g.plies[k]?.score ?? null),
      goods: g.goods,
      blunders: g.blunders,
      yourMoves: m.yourMoves,
      bet,
      lite: { you: g.view.you, moves: [...g.view.moves], size, ...(g.view.handicap ? { handicap: g.view.handicap } : {}) },
      primerDone: !!primerEnd,
      special: !!g.primer,
      ...(records.current ? { recordId: records.current.id } : {}),
    });
    talk.round({ summary: roundSummary(summary(m, stats), extras), ...(records.current ? { recordId: records.current.id } : {}) });
    cirra.diary.count("棋枰");
    if (size === 9) sendPlan("go");
    sendLeft();
  }

  /** 下围棋时你在侧边栏说的、快捷问题（提示、为什么、这步怎么样）：有分析就照分析的事实回，只说档。 */
  function goAsk(m: Extract<FromPage, { type: "ask" }>) {
    const g = goLive;
    if (!g) return;
    const v = g.view;
    const question = m.text;
    if (!question) return;
    const at = v.moves.length;
    const lastYou = [...g.plies].reverse().find((p) => p?.by === "you") ?? null;
    let event = "主人在下围棋时说的话。";
    let style = "一两句，口语；照【游戏给的】回答。自带引擎估得粗：别说目数，问到下哪里只说表里写了的推荐；表里没有局势就说自己也在想，别编。";
    let plain = "我还在想";
    let kind: "asked" | "hint" = "asked";
    const raw = g.raws[at];
    const tops = (raw?.top ?? []).filter((t, k) => t.cell >= 0 && (k === 0 || t.visits >= (raw!.top[0].visits || 1) * 0.4)).slice(0, 2);
    const names = tops.map((t) => coordName(t.cell, v.size));
    if (m.preset === "hint") {
      kind = "hint";
      event = names.length ? `主人要提示：推荐 ${names.join("、")}（棋盘上标了 1、2）。` : "主人要提示，算法还没算完这一步。";
      style = "说为什么下那里（连、逃、叫吃、补、围空），一两句，提一个坐标就够；别说目数。";
      plain = names.length ? `看 ${names[0]}` : "我还在看……";
    } else if (m.preset === "why" && g.hypo !== null && g.hypo !== undefined) {
      const before = goGameAt(v, at);
      const t = before && before.whyIllegal(g.hypo) === null ? tactics(before, g.hypo) : null;
      const errs = t ? plyText({ errors: t.errors, good: [], grade: "blunder" } as unknown as GoPly).replace(/^大错；?/, "") : "";
      event = `主人想下 ${coordName(g.hypo, v.size)}，她拦了一下。规则查出来的：${errs || "这手有战术上的错"}。${names.length ? `更好的：${names.join("、")}（标了 1、2）。` : ""}`;
      style = "一两句，像师姐讲：这手哪里不对（照事实说），该下哪；别说目数。";
      plain = errs ? errs.split("（")[0] : "这手有点问题";
    } else if (!m.preset && g.mode === "play" && LETTING.test(question)) {
      // 「你是不是让我了」：照实答（§4.4，和五子棋、象棋一样）
      const fact =
        v.level === "adaptive"
          ? (adaptLine({ mode: "play", level: "adaptive", adapt: v.adapt }) ?? "")
          : v.level === "easy"
            ? "这盘是主人选的「手下留情」：她确实让着主人下。"
            : `这盘是主人选的「${LEVEL_NAME[v.level]}」：她没有让。`;
      event = `主人问她是不是让着他。照实说：${fact}`;
      style = `一两句，照实说，口气是你自己的（比如「……我要是让你，你看得出来。」）。${v.level === "adaptive" ? ADAPT_STYLE : "别报数。"}`;
      plain = "没让";
    } else if (m.preset === "losing" || /输|赢|局势/.test(question)) {
      // 「我是不是要输了」（围棋也有这个快捷问句，和五子棋、象棋一样）：照【游戏给的】形势说
      event = "主人问局势：是不是要输了。";
      style = "一两句，照【游戏给的】形势说谁好、好多少（用话说，别报目数、胜率）；表里没有形势就说还早、自己也在看。";
      plain = "还早，看不出来";
    } else if (m.preset === "this-move" && lastYou) {
      event = `主人问自己第 ${lastYou.turn} 手（${coordName(lastYou.cell, v.size)}）怎么样：${plyText(lastYou)}。`;
      style = "一两句，照这一手的档说（大错、亏了、没问题），别说目数。";
      plain = plyText(lastYou).split("；")[0];
    }
    speak(
      {
        kind,
        turn: foldTurn(at, v.size),
        state: goStateText(v, { notes: notes(), analysis: g.plies.some(Boolean), lines: goAnalysisLines(v, [...g.plies].reverse().find((p) => p) ?? null) }),
        event,
        question,
        style,
        maxChars: 80,
        fallback: { kind: kind === "hint" ? "hint-plain" : "ask-plain", values: { why: plain.slice(0, 20) } },
      },
      { question: { text: question, via: "sidebar" } },
    );
  }

  function ask(m: Extract<FromPage, { type: "ask" }>) {
    if (xqLive) return xqAsk(m);
    if (goLive && !goLive.over) return goAsk(m);
    if (!live) return;
    const view = live.view;
    const a = askText(m.preset, m.text, view, { hypo: m.ply });
    // 「为什么？」：讲的是还没落的那一手，局面里先摆上它
    const stateView =
      m.ply && m.preset === "why" ? { ...view, moves: [...view.moves, m.ply.cell], plies: [...view.plies.slice(0, view.moves.length), m.ply] } : view;
    const plainLine = a.kind === "hint" ? "hint-plain" : "ask-plain";
    speak(
      {
        kind: a.kind,
        turn: view.moves.length,
        state: stateText(stateView, { recommend: a.recommend, notes: notes() }),
        event: a.event,
        question: a.question,
        style: a.style,
        maxChars: a.maxChars,
        fallback: { kind: plainLine, values: { why: a.plain.slice(0, 20) } },
      },
      { question: { text: a.question, via: "sidebar" } },
    );
  }

  // ── 复盘（§3.6）─────────────────────────────

  function stopReview() {
    if (reviewPending && !reviewPending.started) reviewPending.cancel();
    reviewPending = null;
  }

  /** 复盘那一局的样子：走子照记录（不照页面的），分析是页面算好、这里查过的那几手。 */
  function reviewView(r: GameRecord, plies: Ply[]): GameView {
    const moves = r.moves.map((x) => x.cell);
    // 复盘只有五子棋（围棋、象棋的复盘是以后的）：you 只会是 black / white
    const view: GameView = { mode: r.meta.mode, level: r.meta.level, you: r.meta.you === "black" ? "black" : "white", moves, plies: [] };
    for (const p of plies) {
      if (p.turn > moves.length || moves[p.turn - 1] !== p.cell) continue;
      const by = (p.turn % 2 === 1) === (r.meta.you === "black") ? "you" : "her";
      if (p.by === by) view.plies[p.turn - 1] = p;
    }
    return view;
  }

  /** 叫她讲一句（kind review，只在小窗里）；只有模型说的才存（台词那句下次还会再叫）。 */
  function reviewTalk(
    req: Omit<PluginTalkRequest, "onText">,
    at: { id: string; turn: number; ask?: string; contest?: boolean; hand?: boolean },
    plain: string,
    save?: (text: string) => void,
  ) {
    stopReview();
    const sid = `r${++seq}`;
    const out = (o: Record<string, unknown>) =>
      post({ type: "review-her", sid, id: at.id, turn: at.turn, ...(at.ask ? { ask: at.ask } : {}), ...(at.contest ? { contest: true } : {}), ...(at.hand ? { hand: true } : {}), ...o });
    const mark = { cancel: () => h.cancel(), started: false };
    out({ thinking: true });
    const h = talk.talk({
      ...withVoice(req, access().stage),
      onText: (delta) => {
        // 主线先给一段空的（「她在想」），那不算出了字（当成出了字的话，旧的那句就撤不掉了）
        if (delta) mark.started = true;
        out({ delta });
      },
    });
    reviewPending = mark;
    void h.done.then(
      (r) => {
        if (reviewPending === mark) reviewPending = null;
        if (r.status === "said") {
          save?.(r.text);
          out({ done: true, text: r.text, via: "model" });
        } else if (r.status === "fallback") {
          out({ done: true, text: null, reason: r.reason, plain, ...(r.reason === "rate" ? { line: pickLine("ask-slow", {}, rng)?.say ?? "慢一点" } : {}) });
          if (r.reason === "day") tired();
        } else out({ done: true, text: null, reason: "cancelled" });
        sendLeft();
      },
      () => out({ done: true, text: null, reason: "error", plain }),
    );
  }

  function reviewSay(m: Extract<FromPage, { type: "review-say" }>) {
    const r = records.load(m.id);
    if (!r) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: null, reason: "gone" });
    // 讲过的不再叫模型
    const cached = m.kind === "sum" ? r.review?.summary : r.review?.points[String(m.turn)];
    if (cached) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: cached, via: "model", cached: true });
    const view = reviewView(r, m.plies);
    if (m.kind === "sum") {
      const points = m.points
        .map((p) => ({ kind: p.kind, ply: view.plies[p.turn - 1] }))
        .filter((p): p is { kind: PointKind; ply: Ply } => !!p.ply && pointFits(p.kind, p.ply));
      const s = summaryText({ ...r.meta, you: view.you }, view.moves.length, points);
      return reviewTalk(
        {
          kind: "review",
          turn: view.moves.length,
          state: stateText(view, { ...(r.meta.result ? { result: r.meta.result } : {}), resigned: !!r.meta.resigned, notes: notes() }),
          event: s.event,
          style: s.style,
          maxChars: REVIEW_CHARS,
          fallback: { kind: "review-plain", values: { why: s.plain.slice(0, 30) } },
        },
        { id: m.id, turn: 0 },
        s.plain,
        (text) => records.saveReview(m.id, { summary: text }),
      );
    }
    const ply = view.plies[m.turn - 1];
    if (!ply || !pointFits(m.kind, ply)) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: null, reason: "bad" });
    const t = pointText(m.kind, ply, view);
    const plain = pointPlain(m.kind, ply);
    reviewTalk(
      {
        kind: "review",
        turn: m.turn,
        state: stateText(view, { at: m.turn }),
        event: t.event,
        style: t.style,
        maxChars: REVIEW_CHARS,
        fallback: { kind: "review-plain", values: { why: plain.slice(0, 30) } },
      },
      { id: m.id, turn: m.turn },
      plain,
      (text) => records.saveReview(m.id, { point: [m.turn, text] }),
    );
  }

  function reviewAsk(m: Extract<FromPage, { type: "review-ask" }>) {
    const r = records.load(m.id);
    if (!r) return post({ type: "review-her", id: m.id, turn: m.turn, ask: m.text, done: true, text: null, reason: "gone" });
    const view = reviewView(r, m.plies);
    const ply = m.turn ? view.plies[m.turn - 1] : undefined;
    const a = reviewAskText(ply, ply && m.kind && pointFits(m.kind, ply) ? m.kind : null);
    reviewTalk(
      {
        kind: "review",
        turn: m.turn,
        state: stateText(view, { at: m.turn }),
        event: a.event,
        question: m.text,
        style: a.style,
        maxChars: REVIEW_CHARS,
        fallback: { kind: "ask-plain", values: { why: a.plain.slice(0, 20) } },
      },
      { id: m.id, turn: m.turn, ask: m.text },
      a.plain,
    );
  }

  // ── 争一手（docs/board-games/gufeng-refs.md §4 第一步，src/contest.ts）──────
  // 只认这种棋最近下完的那一局（刚下完的这一局；棋录里的旧局页面不出签）、你下的那一手；一局最多 2 手（关了窗、重开插件就是新的一局了）。
  // 翻了案：旧事记一条「趣」、默契 +1（算进每天的上限）；没翻案什么都不扣。水平分不动。

  const contested = new Map<string, number[]>();

  function contestSay(m: Extract<FromPage, { type: "contest" }>) {
    const gone = (reason: string) => post({ type: "review-her", id: m.id, turn: m.turn, contest: true, done: true, text: null, reason });
    const r = records.load(m.id);
    const game = r?.meta.game ?? "gomoku";
    // 揭棋没有分析，不争
    if (!r || game !== m.game || r.meta.result === null || r.meta.jieqi) return gone("gone");
    const latest = records.list(0, 30).rows.find((x) => (x.game ?? "gomoku") === m.game);
    if (latest?.id !== m.id) return gone("old");
    if (r.moves[m.turn - 1]?.by !== "you") return gone("bad");
    const turns = contested.get(m.id) ?? [];
    const first = !turns.includes(m.turn);
    if (first && turns.length >= CONTEST_MAX) return gone("full");
    if (first) contested.set(m.id, [...turns, m.turn]);
    const g = { moves: r.moves.map((x) => x.cell), ...(typeof r.meta.fen === "string" ? { startFen: r.meta.fen } : {}) };
    const facts: ContestFacts = { ...m, shallow: m.shallow ?? r.moves[m.turn - 1]?.diff ?? null };
    if (first && m.overturned) {
      const at = now();
      if (recordMemory(ledger.data, [contestEvent(facts)], { at, game: m.game, rec: m.id }).length) saveLedger();
      if (addContest(bond.data, { at, game: m.game, recordId: m.id }).entry) saveBond();
      sendBond();
    }
    const t = contestText(facts, g);
    const said = m.overturned
      ? (pickLine("contest-won", { turn: String(m.turn) }, rng)?.say ?? "……是我看浅了。")
      : (pickLine("contest-held", { why: heldWhy(facts, g) }, rng)?.say ?? heldWhy(facts, g));
    const xv = m.game === "xiangqi" ? xqReviewView(r, {}) : null;
    const state = xv ? xqStateText(xv.v, { at: Math.min(m.turn, xv.v.moves.length) }) : stateText(reviewView(r, []), { at: m.turn });
    reviewTalk(
      {
        kind: "review",
        turn: m.turn,
        state,
        event: t.event,
        style: t.style,
        maxChars: CONTEST_CHARS,
        fallback: { say: said },
      },
      { id: m.id, turn: m.turn, contest: true },
      said,
    );
  }

  // ── 争一手第二步：亲手下（docs/board-games/gufeng-refs.md §4，src/contest.ts）──────
  // 页面比完了报过来：只认第一步争过、没翻案的那一手（contested 里有），一手只认一次。算你有理的和翻案一样：旧事「趣」、默契 +1；
  // 不算的什么都不扣。水平分不动。

  const handDone = new Map<string, number[]>();

  function handSay(m: Extract<FromPage, { type: "contest-hand" }>) {
    const gone = (reason: string) => post({ type: "review-her", id: m.id, turn: m.turn, contest: true, hand: true, done: true, text: null, reason });
    const r = records.load(m.id);
    const game = r?.meta.game ?? "gomoku";
    if (!r || game !== m.game || r.meta.result === null || r.meta.jieqi) return gone("gone");
    if (!(contested.get(m.id) ?? []).includes(m.turn)) return gone("bad");
    const done = handDone.get(m.id) ?? [];
    const first = !done.includes(m.turn);
    if (first) handDone.set(m.id, [...done, m.turn]);
    const g = { moves: r.moves.map((x) => x.cell), ...(typeof r.meta.fen === "string" ? { startFen: r.meta.fen } : {}) };
    const facts: HandFacts = { game: m.game, turn: m.turn, ok: m.ok, reason: m.reason, gap: m.gap, plies: m.plies };
    if (first && m.ok) {
      const at = now();
      if (recordMemory(ledger.data, [handEvent(facts)], { at, game: m.game, rec: m.id }).length) saveLedger();
      if (addContest(bond.data, { at, game: m.game, recordId: m.id }).entry) saveBond();
      sendBond();
    }
    const t = handText(facts, g);
    const said = m.ok ? (pickLine("contest-hand-won", { turn: String(m.turn) }, rng)?.say ?? "……行，这一手算你的。") : (pickLine("contest-hand-held", {}, rng)?.say ?? "下到这儿，还是我占着。");
    const xv = m.game === "xiangqi" ? xqReviewView(r, {}) : null;
    const state = xv ? xqStateText(xv.v, { at: Math.min(m.turn, xv.v.moves.length) }) : stateText(reviewView(r, []), { at: m.turn });
    reviewTalk(
      { kind: "review", turn: m.turn, state, event: t.event, style: t.style, maxChars: CONTEST_CHARS, fallback: { say: said } },
      { id: m.id, turn: m.turn, contest: true, hand: true },
      said,
    );
  }

  // ── 象棋复盘（docs/xiangqi.md §3.4，X3）─────────────────────────────

  /** 记录里的一局象棋摆成复盘用的样子：着法照规则走（走不通的停住）、记谱插件算；分析是页面报的 raw 按这里的局面重拼的那几步。 */
  function xqReviewView(r: GameRecord, raws: Record<number, [unknown, unknown]>): { v: XqView; scores: (number | null)[]; losses: (number | null)[] } | null {
    if (r.meta.game !== "xiangqi") return null;
    const fen = r.meta.fen ?? XQ_START_FEN;
    const you = r.meta.you === "black" ? XQ_BLACK : XQ_RED;
    const pos = new XqPosition(fen);
    const moves: number[] = [];
    const texts: string[] = [];
    for (const mv of r.moves) {
      if (!pos.legalMoves().includes(mv.cell)) break;
      texts.push(xqChinese(pos.cells, mv.cell));
      moves.push(mv.cell);
      pos.make(mv.cell);
    }
    const v: XqView = {
      mode: r.meta.mode,
      level: r.meta.level,
      you,
      startFen: fen,
      moves,
      texts,
      plies: [],
      handicap: (r.meta.xqHandicap as XqHandicap | undefined) ?? "none",
      giver: r.meta.giver ?? "her",
    };
    for (const [k, pair] of Object.entries(raws)) {
      const t = Number(k);
      if (t < 1 || t > moves.length) continue;
      const before = xqPositionOf(v, t - 1);
      const next = before.copy();
      next.make(moves[t - 1]);
      const b = xqParseRaw(pair[0], before);
      const over = !next.legalMoves().length;
      const a = over || pair[1] === null ? null : xqParseRaw(pair[1], next);
      if (!b || (!over && pair[1] !== null && !a)) continue;
      const ply = xqBuildPly({ pos: before, move: moves[t - 1], by: before.side === you ? "you" : "her", turn: t, before: b, after: a, you });
      // 记录里存的分（下棋时算的）：折线、转折点、讲解都对上它
      const st = r.moves[t - 1];
      if (typeof st.score === "number") ply.score = st.score;
      if (typeof st.diff === "number") ply.loss = st.diff;
      v.plies[t - 1] = ply;
    }
    return { v, scores: moves.map((_, k) => r.moves[k].score ?? null), losses: moves.map((_, k) => r.moves[k].diff ?? null) };
  }

  function xqPositionOf(v: XqView, k: number) {
    const p = new XqPosition(v.startFen);
    for (const mv of v.moves.slice(0, k)) p.make(mv);
    return p;
  }

  function xqReviewSay(m: Extract<FromPage, { type: "xq-review-say" }>) {
    const r = records.load(m.id);
    const rv = r ? xqReviewView(r, m.raws) : null;
    if (!r || !rv) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: null, reason: "gone" });
    const cached = m.kind === "sum" ? r.review?.summary : r.review?.points[String(m.turn)];
    if (cached) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: cached, via: "model", cached: true });
    const { v } = rv;
    const n = v.moves.length;
    const res = r.meta.result
      ? xqResultText({ result: r.meta.result, reason: (r.meta.reason as XqReason | undefined) ?? "agreed", resigned: !!r.meta.resigned, herResigned: !!r.meta.herResigned })
      : "没下完";
    if (m.kind === "mate") {
      const rep = mateReplay({ startFen: v.startFen, moves: v.moves, scores: rv.scores, you: v.you });
      if (!rep || m.turn !== n + 1) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: null, reason: "bad" });
      const t = xqMateText(v, rep);
      return reviewTalk(
        { kind: "review", turn: xqRound(v, n), state: xqStateText(v, { result: { text: res } }), event: t.event, style: t.style, maxChars: XQ_REVIEW_CHARS, fallback: { kind: "review-plain", values: { why: t.plain.slice(0, 30) } } },
        { id: m.id, turn: m.turn },
        t.plain,
        (text) => records.saveReview(m.id, { point: [m.turn, text] }),
      );
    }
    // 转折点插件按记录自己挑（和页面同一个函数），对得上才讲
    const points = xqTurningPoints({ startFen: v.startFen, moves: v.moves, scores: rv.scores, losses: rv.losses, you: v.you });
    const opening = v.startFen === XQ_START_FEN ? xqOpeningName(v.moves) : null;
    if (m.kind === "sum") {
      const list = points.map((p) => ({ kind: p.kind, ply: v.plies[p.turn - 1] })).filter((p): p is { kind: XqPointKind; ply: XqPly } => !!p.ply && xqPointFits(p.kind, p.ply));
      const s = xqSummaryText({ mode: r.meta.mode, level: r.meta.level, result: r.meta.result, resultText: res, opening }, v, list, xqNotes()[0] ?? "");
      return reviewTalk(
        {
          kind: "review",
          turn: xqRound(v, n),
          state: xqStateText(v, { result: { text: res }, notes: xqNotes() }),
          event: s.event,
          style: s.style,
          maxChars: XQ_REVIEW_CHARS,
          fallback: { kind: "review-plain", values: { why: s.plain.slice(0, 30) } },
        },
        { id: m.id, turn: 0 },
        s.plain,
        (text) => records.saveReview(m.id, { summary: text }),
      );
    }
    const pt = points.find((p) => p.turn === m.turn && p.kind === m.kind);
    const ply = v.plies[m.turn - 1];
    if (!pt || !ply || !xqPointFits(pt.kind, ply)) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: null, reason: "bad" });
    const t = xqPointText(pt.kind, ply, v);
    const plain = xqPointPlain(pt.kind, ply, v);
    reviewTalk(
      {
        kind: "review",
        turn: xqRound(v, m.turn),
        state: xqStateText(v, { at: m.turn }),
        event: t.event,
        style: t.style,
        maxChars: XQ_REVIEW_CHARS,
        fallback: { kind: "review-plain", values: { why: plain.slice(0, 30) } },
      },
      { id: m.id, turn: m.turn },
      plain,
      (text) => records.saveReview(m.id, { point: [m.turn, text] }),
    );
  }

  function xqReviewAsk(m: Extract<FromPage, { type: "xq-review-ask" }>) {
    const r = records.load(m.id);
    const rv = r ? xqReviewView(r, m.raws) : null;
    if (!r || !rv) return post({ type: "review-her", id: m.id, turn: m.turn, ask: m.text, done: true, text: null, reason: "gone" });
    const { v } = rv;
    const at = Math.min(m.turn, v.moves.length);
    const ply = at ? v.plies[at - 1] : undefined;
    const a = xqReviewAskText(ply, ply && m.kind && xqPointFits(m.kind, ply) ? m.kind : null, v);
    reviewTalk(
      {
        kind: "review",
        turn: xqRound(v, at),
        state: xqStateText(v, { at }),
        event: a.event,
        question: m.text,
        style: a.style,
        maxChars: XQ_REVIEW_CHARS,
        fallback: { kind: "ask-plain", values: { why: a.plain.slice(0, 20) } },
      },
      { id: m.id, turn: m.turn, ask: m.text },
      a.plain,
    );
  }

  /** 导出棋谱：中文记谱（.txt）、ICCS 格式的 PGN（.pgn）存进数据文件夹 exports\，回给页面文件名（页面那边能复制）。 */
  function xqExport(id: string) {
    const r = records.load(id);
    if (!r || r.meta.game !== "xiangqi") return post({ type: "xq-exported", id, files: null });
    try {
      const dir = cirra.data.path("exports");
      mkdirSync(dir, { recursive: true });
      const moves = r.moves.map((x) => x.cell);
      const meta = { ...r.meta, startedAt: r.meta.startedAt };
      const base = xqExportName(meta);
      const files: [string, string][] = [
        [`${base}.pgn`, xqPgn(meta, moves)],
        [`${base}.txt`, xqText(meta, moves)],
      ];
      for (const [name, text] of files) writeFileSync(cirra.data.path(`exports/${name}`), text, "utf8");
      // 单独运行：浏览器下载、桌面版另存为（写进 exports/ 的照旧写，§18、§19）
      handOut(files, opts, (r) => post(exported("xq-exported", id, r)));
    } catch (e) {
      cirra.log.warn(`导出棋谱没存成：${String(e)}`);
      post({ type: "xq-exported", id, files: null });
    }
  }

  // ── 围棋复盘（docs/go.md §3.4，G4）─────────────────────────────

  /**
   * 记录里的一局围棋摆成复盘用的样子：着法照规则走（走不通的停住）；每一手的事实（战术）插件自己算；分析是页面报的 raw
   * 按这里的局面重拼的那几手（战术也是插件自己算的）；局势分、损失用记录里存的（下棋时算的）。
   */
  function goReviewView(r: GameRecord, raws: Record<number, [unknown, unknown]>) {
    if (r.meta.game !== "go") return null;
    const size = r.meta.size === 13 || r.meta.size === 19 ? r.meta.size : 9;
    const handicap = r.meta.handicap ?? 0;
    const komi = typeof r.meta.komi === "number" ? r.meta.komi : handicap ? 0.5 : 7.5;
    const you = r.meta.you === "white" ? "white" : "black";
    const youC = you === "black" ? GO_BLACK : GO_WHITE;
    const facts = goFacts({ size, handicap, komi, moves: r.moves.map((x) => x.cell), you: youC });
    const moves = facts.map((f) => f.cell);
    const caps: [number, number] = [0, 0];
    for (const f of facts) caps[f.by === "you" ? 0 : 1] += f.captured;
    const v: GoView = { size, handicap, komi, level: r.meta.level, you, moves, caps, mode: r.meta.mode };
    const plies: (GoPly | null)[] = [];
    const pvs: (number[] | undefined)[] = [];
    for (const [k, pair] of Object.entries(raws)) {
      const t = Number(k);
      if (t < 1 || t > moves.length) continue;
      const before = cleanGoRaw(pair[0], size);
      const after = pair[1] === null ? null : cleanGoRaw(pair[1], size);
      if (!before) continue;
      const ply = goPlyOf(v, t, before, after);
      if (!ply) continue;
      // 记录里存的分（下棋时算的）：折线、转折点、讲解都对上它
      const st = r.moves[t - 1];
      if (typeof st.score === "number") ply.score = st.score;
      if (typeof st.diff === "number" && ply.by === "you") ply.loss = st.diff;
      plies[t - 1] = ply;
      pvs[t - 1] = before.pv;
    }
    const scores = moves.map((_, k) => r.moves[k].score ?? null);
    const losses = moves.map((_, k) => (facts[k].by === "you" ? (r.moves[k].diff ?? null) : null));
    const meta: GoReviewMeta = { mode: r.meta.mode, level: r.meta.level, result: r.meta.result, resigned: !!r.meta.resigned, herResigned: !!r.meta.herResigned };
    const points = goTurningPoints({ size, handicap, komi, moves, you: youC, scores, losses, facts });
    return { v, facts, plies, pvs, points, meta };
  }

  function goReviewSay(m: Extract<FromPage, { type: "go-review-say" }>) {
    const r = records.load(m.id);
    const rv = r ? goReviewView(r, m.raws) : null;
    if (!r || !rv) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: null, reason: "gone" });
    const cached = m.kind === "sum" ? r.review?.summary : r.review?.points[String(m.turn)];
    if (cached) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: cached, via: "model", cached: true });
    const { v, facts, points, meta } = rv;
    const n = v.moves.length;
    if (m.kind === "sum") {
      const list = points.map((p) => ({ kind: p.kind, fact: facts[p.turn - 1] })).filter((p) => goPointFits(p.kind, p.fact));
      const s = goSummaryText(meta, v, list, notes()[0] ?? "");
      return reviewTalk(
        {
          kind: "review",
          turn: foldTurn(n, v.size),
          state: goReviewState(v, meta, n, notes()),
          event: s.event,
          style: s.style,
          maxChars: GO_REVIEW_CHARS,
          fallback: { kind: "review-plain", values: { why: s.plain.slice(0, 30) } },
        },
        { id: m.id, turn: 0 },
        s.plain,
        (text) => records.saveReview(m.id, { summary: text }),
      );
    }
    // 转折点插件按记录自己挑（和页面同一个函数），对得上才讲
    const pt = points.find((p) => p.turn === m.turn && p.kind === m.kind);
    const f = facts[m.turn - 1];
    if (!pt || !f || !goPointFits(pt.kind, f)) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: null, reason: "bad" });
    const ply = rv.plies[m.turn - 1] ?? null;
    const t = goPointText(pt.kind, f, ply, v, rv.pvs[m.turn - 1]);
    const plain = goPointPlain(pt.kind, f, ply, v);
    reviewTalk(
      {
        kind: "review",
        turn: foldTurn(m.turn, v.size),
        state: goReviewState(v, meta, m.turn),
        event: t.event,
        style: t.style,
        maxChars: GO_REVIEW_CHARS,
        fallback: { kind: "review-plain", values: { why: plain.slice(0, 30) } },
      },
      { id: m.id, turn: m.turn },
      plain,
      (text) => records.saveReview(m.id, { point: [m.turn, text] }),
    );
  }

  function goReviewAsk(m: Extract<FromPage, { type: "go-review-ask" }>) {
    const r = records.load(m.id);
    const rv = r ? goReviewView(r, m.raws) : null;
    if (!r || !rv) return post({ type: "review-her", id: m.id, turn: m.turn, ask: m.text, done: true, text: null, reason: "gone" });
    const { v, facts, meta } = rv;
    const at = Math.min(m.turn, v.moves.length);
    const f: GoFact | undefined = at ? facts[at - 1] : undefined;
    const ply = at ? (rv.plies[at - 1] ?? null) : null;
    const a = goReviewAskText(f, ply, f && m.kind && goPointFits(m.kind, f) ? m.kind : null, v, at ? rv.pvs[at - 1] : undefined);
    reviewTalk(
      {
        kind: "review",
        turn: foldTurn(at, v.size),
        state: goReviewState(v, meta, at),
        event: a.event,
        question: m.text,
        style: a.style,
        maxChars: GO_REVIEW_CHARS,
        fallback: { kind: "ask-plain", values: { why: a.plain.slice(0, 20) } },
      },
      { id: m.id, turn: m.turn, ask: m.text },
      a.plain,
    );
  }

  /** 导出 SGF：存进数据文件夹 exports\（她讲过的复盘挂在那一手上），回给页面文件名（页面那边能复制）。 */
  function goExport(id: string) {
    const r = records.load(id);
    if (!r || r.meta.game !== "go") return post({ type: "go-exported", id, files: null });
    try {
      const dir = cirra.data.path("exports");
      mkdirSync(dir, { recursive: true });
      const comments: Record<number, string> = {};
      if (r.review?.summary) comments[0] = r.review.summary;
      for (const [t, text] of Object.entries(r.review?.points ?? {})) if (Number(t) > 0) comments[Number(t)] = text;
      const base = goExportName(r.meta);
      const sgf = toSgf(r.meta, r.moves.map((x) => x.cell), comments);
      writeFileSync(cirra.data.path(`exports/${base}.sgf`), sgf, "utf8");
      handOut([[`${base}.sgf`, sgf]], opts, (r) => post(exported("go-exported", id, r)));
    } catch (e) {
      cirra.log.warn(`导出棋谱没存成：${String(e)}`);
      post({ type: "go-exported", id, files: null });
    }
  }

  // ── 启蒙（docs/primer.md）─────────────────────────────

  const savePrimer = () => primer.save();
  /** 进启蒙：正下着的局（第十课那一盘没下完就回课表的）不要了，她的话也不记进哪一局。 */
  function leaveGames() {
    dropTalk(live);
    dropTalk(xqLive);
    dropTalk(goLive);
    live = null;
    goLive = null;
    xqLive = null;
    talk.setContext(null);
  }
  /** 启蒙里说台词：不记进对局记录（课不是一局）。 */
  const primerLine = (id: string, values?: Record<string, string | number>) => sayLine(id, values, id, false);
  const sumLevels = (l?: Record<string, { you: number; her: number; draw: number }>) => (l ? Object.values(l).reduce((a, v) => a + v.you + v.her + v.draw, 0) : 0);
  function playedCounts() {
    const go = Object.values(stats.go ?? {}).reduce((a, g) => a + sumLevels(g?.levels), 0);
    return { gomoku: sumLevels(stats.levels) + stats.guide.you + stats.guide.her + stats.guide.draw, go, xiangqi: sumLevels(stats.xiangqi?.levels) };
  }
  function primerFacts(game: PrimerGame, lesson: string): PrimerFacts {
    const p = primer.data[game];
    const before = p
      ? Object.entries(p.lessons)
          .filter(([id, l]) => l.state === "done" && id !== lesson)
          .map(([id, l]) => [id, l.at] as [string, number])
          .sort((a, b) => a[1] - b[1])
      : [];
    const run = primerRun?.game === game && primerRun.lesson === lesson ? primerRun : null;
    const rows = run ? bankOf(game).lessonPuzzles(lesson).flatMap((q) => (run.rows.has(q.id) ? [run.rows.get(q.id)!] : [])) : [];
    return { game, lesson, rows, before, played: playedCounts(), stage: STAGES[access().stage]?.name ?? "初识" };
  }

  /** 一课学完（核过每一道）：进度、默契（一天最多 3 课）、三件「师」、课末她那一句。viaGame：第十课那一盘的终局那句已经说了。 */
  function finishLesson(game: PrimerGame, lesson: string, o: { viaGame?: boolean; recordId?: string } = {}) {
    const run = primerRun?.game === game && primerRun.lesson === lesson ? primerRun : null;
    const { LESSONS, lessonTitle, lessonPuzzles } = bankOf(game);
    const list = lessonPuzzles(lesson).filter((q) => q.kind !== "game");
    if (!o.viaGame && (!run || list.some((q) => !run.rows.has(q.id)))) return false;
    const facts = primerFacts(game, lesson);
    const at = now();
    const out = primerLessonDone(primer.data, game, lesson, facts.rows, at);
    savePrimer();
    if (out.point) addPrimer(bond.data, { at, game, kind: "lesson" });
    if (out.graduated) {
      addPrimer(bond.data, { at, game, kind: "done" });
      reportDeed(deedHost, "primer-done", { game });
    }
    if (out.events.length) {
      recordMemory(ledger.data, out.events, { at, game, ...(o.recordId ? { rec: o.recordId } : {}) });
      saveLedger();
    }
    saveBond();
    sendBond();
    sendPrimer(game);
    if (run) primerRun = null;
    if (o.viaGame) return true;
    const t = lessonEndTalk(facts, { graduated: out.graduated });
    const k = LESSONS.findIndex((l) => l.id === lesson);
    speak({
      kind: "ending",
      state: primerState(facts),
      event: t.event,
      style: t.style,
      filler: false,
      maxChars: 60,
      ...(out.graduated ? { emotion: FINALE.primer.emotion } : {}),
      fallback: out.graduated ? { kind: "primer-done" } : { kind: "primer-lesson-done", values: { lesson: lessonTitle(k) } },
    }, out.graduated ? { onEnd: () => applaudLater() } : {});
    sendLeft();
    return true;
  }

  /**
   * 结业（不是下那一盘结的：考过结业题、学完最后一课）她拍拍手（applaud）：ending 那句说完再做。
   * 主线的 pet.react 两秒一次，ending 退回台词那一下刚用过，所以等 PRIMER_APPLAUD_MS 再叫；小窗关了也照做（动作在桌面上）。
   */
  function applaudLater() {
    const t = setTimeout(() => talk.react({ emotion: FINALE.primer.emotion, moment: FINALE.primer.moment }), PRIMER_APPLAUD_MS);
    (t as { unref?: () => void }).unref?.();
  }

  /** 第十课那一盘下完：这一课学过、结业（记进度、默契、旧事），回给终局那句的事实。 */
  function primerGameEnd(game: PrimerGame, recordId?: string): string {
    const before = !!primer.data[game]?.doneAt;
    primerRun = null;
    finishLesson(game, LAST_LESSON[game], { viaGame: true, ...(recordId ? { recordId } : {}) });
    // 结业以后侧边栏的「玩法」默认换成指点（docs/primer.md §5.3；你能改）
    if (prefs.mode === "primer") {
      prefs.mode = "guide";
      savePrefs();
      post({ type: "prefs", prefs, talkLevel: talk.level() });
    }
    const nth = game === "go" ? "第八课" : "第十课";
    return before
      ? `这是启蒙${nth}那一盘（主人之前已经考过了结业题），下完这一课也学过了。`
      : `这是启蒙${nth}那一盘，下完主人就学完了${PRIMER_GAME_TEXT[game]}的启蒙（结业）。`;
  }

  /**
   * 五子棋「残局」（docs/board-games/journey-design.md §4.2、plan-done.md §9 R1）：页面要一道就按难度挑一道（休息时只出 1–2 档）；做完照同一套判法重放核一次，
   * 记进度、调难度；第一次做完 +1 默契（§3.1「闯关」那一行，一天最多 3 道），跳过不算。
   */
  function onPuzzle(m: PuzzleMsg) {
    const sendPuzzle = (brk: boolean, avoid: string | null) => {
      const p = pickPuzzle(puzzles.data, { brk, avoid });
      post({ type: "puzzle", view: { ...puzzleView(puzzles.data), puzzle: p, brk } });
    };
    switch (m.type) {
      case "puzzle-want":
        leaveGames();
        sendPuzzle(m.brk, m.avoid);
        return;
      case "puzzle-done": {
        const at = now();
        const out = recordPuzzle(puzzles.data, m, at);
        if (!out.ok) {
          cirra.log.warn(`残局核不过：${m.id}（${out.why}）`);
          return;
        }
        puzzles.save();
        if (!out.skipped) {
          if (out.bond) {
            addPuzzleBond(bond.data, { at });
            saveBond();
            sendBond();
          }
          sayLine(out.own ? "puzzle-right" : "puzzle-done", undefined, out.own ? "puzzle-right" : "puzzle-done", false);
        }
        post({ type: "puzzle-progress", view: puzzleView(puzzles.data) });
        return;
      }
      case "puzzle-checked":
        // 页面里再证一次用了多久（看 200 ms 够不够）
        if (m.ms > 200) cirra.log.info(`残局再证用了 ${m.ms} ms（${m.nodes} 个节点）：${m.id}`);
        return;
      case "puzzle-bad":
        cirra.log.warn(`残局页面里证不过：${m.id ?? "?"}（${m.why}）`);
        return;
      case "puzzle-stuck":
        sayLine("puzzle-stuck", undefined, "puzzle-stuck", false);
        return;
    }
  }

  function onPrimer(m: PrimerMsg) {
    const game = m.game;
    const { LESSONS, lessonTitle, lessonPuzzles } = bankOf(game);
    switch (m.type) {
      case "primer-asking":
        primerLine(game === "go" ? "primer-ask-go" : "primer-ask-xq");
        return;
      case "primer-ask":
        primerAnswer(primer.data, game, m.answer);
        savePrimer();
        sendPrimer(game);
        if (m.answer === "teach") primerLine(game === "go" ? "primer-open-go" : "primer-open");
        return;
      case "primer-list": {
        leaveGames();
        primerRun = null;
        const cur = primer.data[game]?.current;
        const k = cur ? LESSONS.findIndex((l) => l.id === cur.lesson) : -1;
        if (k >= 0 && cur!.puzzle > 0) primerLine("primer-list", { lesson: lessonTitle(k) });
        sendPrimer(game);
        return;
      }
      case "primer-open":
        leaveGames();
        primerOpenLesson(primer.data, game, m.lesson, m.restart ? 0 : m.puzzle, now());
        savePrimer();
        // 这一课从头核：从中间接着学的，前面那几道上次核过了（进度里记着学到哪）
        primerRun = { game, lesson: m.lesson, rows: new Map(), stuckSaid: false };
        if (!m.restart && m.puzzle > 0)
          for (const q of lessonPuzzles(m.lesson).slice(0, m.puzzle)) primerRun.rows.set(q.id, { id: q.id, kind: q.kind, errors: 0, demo: false, own: true });
        sendPrimer(game);
        return;
      case "primer-step": {
        if (m.exam) return; // 考的那几道在 primer-exam 一起核
        const q = verifyStep(m.id, m.trace, m.skipped, game);
        if (!q || q.lesson !== m.lesson) return;
        if (!primerRun || primerRun.game !== game || primerRun.lesson !== m.lesson) primerRun = { game, lesson: m.lesson, rows: new Map(), stuckSaid: false };
        // 跳过、看过演示的不算自己做对；核不过的不记
        const own = m.own && !m.skipped && !m.demo;
        primerRun.rows.set(q.id, { id: q.id, kind: q.kind, errors: m.errors, demo: m.demo || m.skipped, own });
        primerStepDone(primer.data, game, m.lesson, q.id);
        savePrimer();
        const list = lessonPuzzles(m.lesson);
        const last = list[list.length - 1]?.id === q.id;
        if (!last && !m.skipped) primerLine(q.role === "try" && own && m.errors === 0 ? "primer-try-right" : "primer-right");
        return;
      }
      case "primer-stuck": {
        if (!primerRun || primerRun.game !== game || primerRun.lesson !== m.lesson || primerRun.stuckSaid) return;
        primerRun.stuckSaid = true;
        const facts = primerFacts(game, m.lesson);
        const t = stuckTalk(facts, m.id);
        // 接了模型：叫不了就不说（不带 fallback，照旧）；没有模型（单独运行）：说台词（docs/standalone.md §13）
        if (!talk.available) {
          primerLine(game === "go" ? "primer-stuck-go" : "primer-stuck");
          return;
        }
        speak({ kind: "moment", weight: "normal", state: primerState(facts), event: t.event, style: t.style, maxChars: 40, filler: false });
        return;
      }
      case "primer-done":
        finishLesson(game, m.lesson);
        return;
      case "primer-exam": {
        const results = m.results.map((r) => ({ id: r.id, ok: r.ok && !!verifyStep(r.id, r.trace, false, game) && !!cleanTrace(r.trace, game) }));
        const at = now();
        const out = primerExamDone(primer.data, game, m.scope, results, at);
        savePrimer();
        if (out.graduated) {
          addPrimer(bond.data, { at, game, kind: "done" });
          reportDeed(deedHost, "primer-done", { game });
          saveBond();
        }
        if (out.events.length) {
          recordMemory(ledger.data, out.events, { at, game });
          saveLedger();
        }
        sendBond();
        sendPrimer(game);
        const k = LESSONS.findIndex((l) => l.id === m.scope);
        // 结业题全过、就此结业：她拍拍手（finale.ts 的 primer 那一行）
        if (m.scope === "all") sayLine(out.passed ? "primer-exam-pass" : "primer-exam-miss", undefined, undefined, false, out.graduated ? FINALE.primer : undefined);
        else primerLine(out.passed ? "primer-skip-pass" : "primer-skip-miss", { lesson: k >= 0 ? lessonTitle(k) : "" });
        return;
      }
      case "primer-reset":
        resetPrimer(primer.data, game);
        primerRun = null;
        savePrimer();
        sendPrimer(game);
        return;
      case "primer-q": {
        const t = askedTalk(game, m.lesson);
        speak(
          { kind: "asked", question: m.text, state: t.state, event: "主人在启蒙里问了一句。", style: t.style, maxChars: 120, fallback: { kind: "ask-plain", values: { why: "这个以后会碰到，先把这一课做完。" } } },
          { question: { text: m.text, via: "sidebar" } },
        );
        return;
      }
    }
  }

  cirra.games.onStart((how) => {
    // 小窗已经开好了；页面准备好了就让它开一局（正下着的不打断，页面自己看）。
    // 聊天里「来一盘围棋」：主线 1.27 起带 tag，按它开哪一种；没有（旧主线、按名字找到的、「扩展 ▸ 小游戏」点的）开上次选的那种
    // 邀约里点了「来一盘」（主线 games.invite，接口 1.NEXT 以后）：payload 是插件约的时候给的「哪种棋:由头」
    const inv = how as { by: string; payload?: string };
    const fromInvite = inv.by === "invite" && typeof inv.payload === "string" ? inv.payload.split(":")[0] : null;
    const game = fromInvite && isGame(fromInvite) ? fromInvite : gameOfTag(how.tag);
    const msg = { by: how.by, ...(game ? { game } : {}) };
    if (ready) post({ type: "start", ...msg });
    else pending = msg;
  });

  cirra.games.onStop(() => {
    ready = false;
    stopSky?.();
    stopSky = null;
    pika.shutdown();
    rapfi.shutdown();
    pending = null;
    deepPending = null;
    dropTalk(live);
    stopReview();
    records.flush();
    talk.setContext(null);
  });

  cirra.windows.onClosed(WINDOW, () => {
    ready = false;
    stopSky?.();
    stopSky = null;
    // 关小窗时正下着的那一局：封起来（开窗时回到那盘）
    if (activeSnap) parkActive(activeSnap.game, activeSnap.snap);
    // 关小窗：Pikafish 一定结束（quit，2 秒不退就杀）
    pika.shutdown();
    rapfi.shutdown();
    deepPending = null;
    // 回到桌面后她提一句刚才那盘（过 3–10 分钟，src/aftermath.ts 的 DESK）
    desk.closed();
    stopReview();
    records.flush();
    talk.setContext(null);
  });

  talk.onChat((e) => {
    // 桌面上问到棋的那一问一答：记进这一局，侧边栏里也出现（标「在桌面上问的」）
    if (!(live && !live.over) && !(xqLive && !xqLive.over)) return;
    const question = cleanText(e.question);
    const answer = typeof e.answer === "string" ? e.answer.slice(0, 400) : "";
    if (!question || !answer) return;
    const turn = typeof e.turn === "number" ? e.turn : turnNow();
    if (recording()) {
      records.addTalk({ turn, at: e.at, who: "you", via: "pet", text: question });
      records.addTalk({ turn, at: e.at, who: "her", via: "pet", text: answer });
    }
    post({ type: "chat", question, answer, turn });
  });

  talk.onOpenRecord((id) => {
    const r = records.load(id);
    post({ type: "open-record", id, record: r ? recordForPage(r) : null });
  });

  // 游历（docs/board-games/journey-design.md §4，R2 五子棋、R3 象棋）：编排在 src/journey-play.ts，一种棋一个
  const journeyDeps = {
    cirra,
    post,
    now,
    seed: () => Math.floor(rng() * 0xffffffff) >>> 0,
    access,
    bond: () => bond.data,
    saveBond,
    sendBond,
    line: (id: string, values?: Record<string, string | number>) => sayLine(id, values, id, false),
    speak: (req: Parameters<typeof speak>[0], onEnd?: (text: string | null) => void) => {
      speak(req, onEnd ? { onEnd } : {});
      sendLeft();
    },
    round: (summary: string) => talk.round({ summary }),
    setContext: (line: string | null) => talk.setContext(line ? { line, full: line, turn: 0 } : null),
    leave: () => leaveGames(),
  };
  const journey = createJourneyHost({ ...journeyDeps, store: journeyStore, game: "gomoku" });
  const journeyXq = createJourneyHost({ ...journeyDeps, store: journeyXqStore, game: "xiangqi" });
  // 围棋的游历（R4）：关主「记仇」从旧事里找一盘「仇」（src/go-grudge.ts）
  const journeyGo = createJourneyHost({ ...journeyDeps, store: journeyGoStore, game: "go", grudge: () => findGrudge(ledger.data.items, (id) => records.load(id)) });
  /**
   * 调试模式开关、「当作」换了：拿住 / 放开棋缘，所有按棋缘开的东西重推一遍（关掉后一切回原样：存档没动过）。
   * 打开、关掉各记一行日志；换了「当作」那一段，下一局开局她照新的那段说一次。
   */
  function debugChanged(wasOn: boolean) {
    bond.hold(prefs.debug.on);
    debugTold = null;
    if (!prefs.debug.on) debugPin = {};
    if (wasOn !== prefs.debug.on) cirra.log.info(prefs.debug.on ? "棋枰：调试模式打开了（不改棋缘、水平分，不报事迹）" : "棋枰：调试模式关了");
    sendBond();
    journey.send();
    journeyXq.send();
    journeyGo.send();
    q2.sendAll();
    q3.sendAll();
  }
  const journeyOf = (m: JourneyMsg) => (m.game === "xiangqi" ? journeyXq : m.game === "go" ? journeyGo : journey);

  cirra.windows.onMessage(WINDOW, (raw) => {
    const m = parse(raw);
    if (!m) return;
    if (m.type.startsWith("journey-")) return journeyOf(m as JourneyMsg).onMessage(m as JourneyMsg);
    switch (m.type) {
      case "ready":
        ready = true;
        desk.opened();
        viewingLive = true;
        sendStats();
        sendBond();
        post({ type: "prefs", prefs, talkLevel: talk.level() });
        // 光影（src/sky.ts）：城市、天气报给页面；小窗开着时听天气变
        stopSky?.();
        stopSky = watchSky(cirra, post);
        // 封着的局（关了窗、Cirra 重开都还在）：页面摆回去
        post({ type: "seals", seals: seals.forPage() });
        journey.send();
        journeyXq.send();
        journeyGo.send();
        q2.sendAll();
        q3.sendAll();
        sendPlan();
        sendLeft();
        // 这次起来时换上了导入的存档：说一声（只说一次）
        if (importedNow) {
          post({ type: "saves-applied", files: importedNow.files, backup: importedNow.backup });
          importedNow = null;
        }
        // 启蒙的进度、第一次选象棋要不要问（「开一局」之前给，页面才知道先问）
        sendPrimer();
        // 象棋引擎：填过路径才报（没填的页面默认就是「没装」）；起不了程序的（网页版）也报，页面才知道不出 Pikafish 那几项
        if (pika.config.path || !programs) sendEngine();
        if (prefs.game === "xiangqi") pika.wake();
        // 五子棋引擎：同上
        if (rapfi.config.path || !programs) sendGmEngine();
        if (prefs.game === "gomoku") rapfi.wake();
        if (pending) {
          post({ type: "start", ...pending });
          pending = null;
        }
        return;
      case "game-start":
        primerRun = null;
        startGame(m);
        return;
      case "primer-asking":
      case "primer-ask":
      case "primer-list":
      case "primer-open":
      case "primer-step":
      case "primer-stuck":
      case "primer-done":
      case "primer-exam":
      case "primer-reset":
      case "primer-q":
        onPrimer(m);
        return;
      case "puzzle-want":
      case "puzzle-done":
      case "puzzle-checked":
      case "puzzle-bad":
      case "puzzle-stuck":
        onPuzzle(m);
        return;
      case "rung-used":
        rungUsed(m);
        return;
      case "deep-result":
        deepResult(m);
        return;
      case "debug-pin":
        debugPinStep(m);
        return;
      case "level-reset":
        // 「让她重新看你的水平」：五子棋、象棋的都清掉，下一局从对局记录重新补算（还没把握就再试探一次）
        dropDeep();
        levels.reset();
        sendPlan();
        return;
      case "go-move":
        goMove(m);
        return;
      case "go-ply":
        goPlyMsg(m);
        return;
      case "go-confirm":
        goConfirm(m);
        return;
      case "go-score":
        goScore(m);
        return;
      case "xq-move":
        xqMoveMsg(m);
        return;
      case "xq-illegal":
        xqIllegal(m);
        return;
      case "xq-ply":
        xqPlyMsg(m);
        return;
      case "xq-confirm":
        xqConfirm(m);
        return;
      case "xq-draw":
        xqDraw(m);
        return;
      case "draw":
        drawAsked(m);
        return;
      case "move": {
        if (!live || live.over) return;
        const v = live.view;
        if (m.turn !== v.moves.length + 1 || v.moves.includes(m.cell)) return;
        v.moves.push(m.cell);
        const help = v.mode === "guide" && m.by === "you" ? (m.help ?? []) : [];
        v.help = [...(v.help ?? []).slice(0, v.moves.length - 1), help];
        if (recording()) records.addMove({ cell: m.cell, by: m.by, score: null, diff: null, ...(help.length ? { help } : {}) });
        // 她的一句还没说完、说的那一手已经过去了：撤掉（src/talk-pace.ts）
        if (m.by === "you") noteYourMove(live, now());
        dropStale(live, v.moves.length);
        pushContext();
        if (!live.branch) q2.onMoves("gomoku", { you: v.you, moves: v.moves });
        return;
      }
      case "ply":
        onPly(m.ply);
        return;
      case "undo":
        if (xqLive) {
          if (!xqLive.over) {
            xqUndo(xqLive, m.turn);
            if (recording()) records.truncate(m.turn);
            dropTalk(xqLive);
            pushContext();
          }
          if (m.left !== null && !xqLive.undoSaid) {
            xqLive.undoSaid = true;
            sayLine("undo", { left: m.left });
          }
          return;
        }
        if (goLive) return goUndo(m);
        if (live && !live.over) {
          live.view.moves.length = Math.min(live.view.moves.length, m.turn);
          live.view.plies.length = Math.min(live.view.plies.length, m.turn);
          if (live.view.help) live.view.help.length = Math.min(live.view.help.length, m.turn);
          if (recording()) records.truncate(m.turn);
          dropTalk(live);
          pushContext();
        }
        // 限了次数的那两档说一次
        if (m.left !== null && live && !live.undoSaid) {
          live.undoSaid = true;
          sayLine("undo", { left: m.left });
        }
        return;
      case "seal":
        parkActive(m.game, m.snap);
        return;
      case "unseal":
        unpark(m.game);
        return;
      case "snap": {
        const l = activeOf(m.game);
        if (l && !l.over && !l.branch) activeSnap = { game: m.game, snap: m.snap };
        return;
      }
      case "game-end":
        // 一局真下完了：封着的这种棋的那一份不要了
        if (isGame(m.game)) seals.delete(m.game);
        activeSnap = null;
        if (m.game === "go") endGo(m);
        else if (m.game === "xiangqi") endXiangqi(m);
        else endGame(m);
        return;
      case "ask":
        ask(m);
        return;
      case "confirm":
        // 指导里拦一下：台词（马上，不叫模型），侧边栏记一行
        if (live && live.intercepts < THRESHOLDS.intercepts) {
          live.intercepts++;
          sayLine("confirm");
        }
        return;
      case "prefs": {
        const was = prefs.debug;
        prefs = { ...prefs, ...m.prefs };
        if (!debuggable) prefs.debug = { ...DEBUG_OFF };
        savePrefs();
        if (was.on !== prefs.debug.on || was.as !== prefs.debug.as) debugChanged(was.on);
        q2.prefsChanged();
        if (prefs.game === "xiangqi") pika.wake();
        if (prefs.game === "gomoku") rapfi.wake();
        return;
      }
      case "wager-set":
        q2.setWager(m.stake);
        return;
      case "wager-welch":
        q2.welchWager();
        return;
      case "wager-said":
        q2.owned();
        return;
      case "wager-swap":
        q2.swapOffer();
        return;
      case "wager-skip":
        q2.skipClaim();
        return;
      case "wager-grip":
        q2.flipGrip();
        return;
      case "wager-line":
        q2.pickWagerLine(m.line);
        return;
      case "wager-nick":
        q2.nameNick(m.name);
        return;
      case "wager-ink":
        q2.writeInk(m.text);
        return;
      case "opening-rename":
        q2.rename(m.key, m.name);
        return;
      case "opening-forget":
        q2.forget(m.key);
        return;
      case "talk-level":
        talk.setLevel(m.level);
        if (!talk.available) prefs.talkLevel = m.level;
        savePrefs();
        sendLeft();
        return;
      case "view":
        viewingLive = m.live;
        // 换一手没下完就回复盘了：那一盘不要了
        if (!m.live && live?.branch && !live.over) {
          live.over = true;
          dropTalk(live);
        }
        if (!m.live && xqLive?.branch && !xqLive.over) {
          xqLive.over = true;
          dropTalk(xqLive);
        }
        if (!m.live && goLive?.branch && !goLive.over) {
          goLive.over = true;
          dropTalk(goLive);
        }
        pushContext();
        return;
      case "xq-review-say":
        xqReviewSay(m);
        return;
      case "xq-review-ask":
        xqReviewAsk(m);
        return;
      case "xq-export":
        xqExport(m.id);
        return;
      case "xq-pika":
        pikaAsk(m);
        return;
      case "xq-pika-stop":
        pika.cancel();
        return;
      case "xq-pika-off":
        pika.shutdown();
        return;
      case "xq-engine-set":
        engineSet(m.config);
        return;
      case "xq-engine-find":
        engineFind();
        return;
      case "xq-engine-check":
        void pika.check();
        return;
      case "gm-rapfi":
        rapfiAsk(m);
        return;
      case "gm-rapfi-stop":
        rapfi.cancel();
        return;
      case "gm-rapfi-off":
        rapfi.shutdown();
        return;
      case "gm-engine-set":
        gmEngineSet(m.config);
        return;
      case "gm-engine-find":
        gmEngineFind();
        return;
      case "gm-engine-check":
        void rapfi.check();
        return;
      case "go-review-say":
        goReviewSay(m);
        return;
      case "go-review-ask":
        goReviewAsk(m);
        return;
      case "go-export":
        goExport(m.id);
        return;
      case "review-say":
        reviewSay(m);
        return;
      case "review-ask":
        reviewAsk(m);
        return;
      case "contest":
        contestSay(m);
        return;
      case "contest-hand":
        handSay(m);
        return;
      case "review-stop":
        stopReview();
        return;
      case "records":
        post({ type: "records", offset: m.offset, ...records.list(m.offset, 30) });
        return;
      case "record": {
        const r = records.load(m.id);
        post({ type: "record", id: m.id, record: r ? recordForPage(r) : null });
        return;
      }
      case "clear-records":
        records.clear();
        post({ type: "records", offset: 0, ...records.list(0, 30) });
        return;
      case "clear-notes":
        style = { v: 1, games: [] };
        writeStyle();
        post({ type: "notes-cleared" });
        return;
      case "bond":
        sendBond();
        return;
      case "bond-forget":
        if (forgetMemory(ledger.data, m.id)) saveLedger();
        sendBond();
        return;
      case "clear-bond":
        bond.reset();
        ledger.reset();
        sendBond();
        q2.reset();
        q3.reset();
        return;
      case "album-add":
        q3.albumAdd(m.recordId, m.replace);
        return;
      case "album-decline":
        q3.albumDecline();
        return;
      case "album-page":
        q3.albumPage(m.id);
        return;
      case "album-open":
        q3.albumOpen(m.id, m.how);
        return;
      case "album-export":
        q3.albumExport(m.id);
        return;
      case "saves-export":
        savesExport();
        return;
      case "saves-import":
        savesImport(m.text);
        return;
      case "album-remove":
        q3.albumRemove(m.id);
        return;
      case "album-inscribe":
        q3.albumInscribe(m.id);
        return;
      case "clear-album":
        q3.albumClear();
        return;
      case "bond-review": {
        // 真复盘过：只认对局记录里下完了的五子棋
        const r = records.load(m.id);
        if (!r || (r.meta.game ?? "gomoku") !== "gomoku" || r.meta.result === null) return;
        if (addReview(bond.data, { recordId: m.id, points: m.points, seconds: m.seconds, at: now(), game: "gomoku" }).added) {
          saveBond();
          sendBond();
        }
        return;
      }
    }
  });

  // 邀约（docs/board-games/bond.md §3.8）：主线有 games.invite（接口 1.NEXT，还没有）才在桌面上约；没有就只在你开局时提一句（bondOpening）
  q3.startInvites({
    games: cirra.games,
    status: () => {
      try {
        return cirra.status.get();
      } catch {
        return null;
      }
    },
    onStatus: (fn) => {
      try {
        return cirra.status.onChange(fn);
      } catch {
        return () => {};
      }
    },
    starts: () => records.list(0, 30).rows.map((r) => r.startedAt),
    lastGameAt: () => bond.data.lastGameAt,
    game: () => prefs.game,
    setInterval: (fn, ms) => (opts.timers ? opts.timers.set(fn, ms) : setInterval(fn, ms)),
    clearInterval: (h) => (opts.timers ? opts.timers.clear(h) : clearInterval(h as ReturnType<typeof setInterval>)),
  });
  activeQ3 = q3;
  // 关插件时：没写完的对局记录马上写、「局后她提一句」的钟停掉
  activeClose = () => {
    records.flush();
    desk.opened();
  };

  // 局后深算（另一个会话在做）合进来以前，测试和它从这里拿关键一手的接口
  return { deepKey, desk };
}

/** 一局交给棋缘的结果：算没算、这局出没出师；Q3 要的：棋缘的结算、这一局真记下的旧事。 */
interface Settled {
  counted: boolean;
  graduated: boolean;
  out?: GameOutcome;
  kept?: LedgerItem[];
}

/**
 * 指点局她怎么下（给模型的事实，三种棋查过：不是「让着主人」）：有水平分时她落子用比主人高 2 级的那一级（src/level.ts 的 guideRung），
 * 没有时五子棋用「认真」那档的分析在差不多好的几手里挑、象棋用「手下留情」那档；都不抢着赢（主人连着两步大错除外）。
 */
export const GUIDE_HOW = {
  gomoku: (rung: boolean) =>
    `${rung ? "她照主人的水平下得强一点" : "她用「认真」那档的分析，在差不多好的几手里挑着下"}，不抢着赢；主人要下坏棋时她会拦一下。`,
  xiangqi: (rung: boolean) => `${rung ? "她照主人的水平下得强一点" : "她用「手下留情」那档下"}，不抢着将死主人；主人要走坏棋时她会拦一下。`,
};

/** 出师那一局终局那句（§3.9）：她说「可以不用我看着了」，提议下次试试对弈。 */
export function graduateTalk(game: BoardGame): { event: string; style: string } {
  return {
    event: `这是主人连着第三盘${GAMES[game]}指点局一次没让她拦过、没下大错：可以出师了。`,
    style: `一两句：先接着刚才那句说完这局，再说一句「……可以不用我看着了」这个意思，提议他下次试试对弈${game === "go" ? "" : "（棋逢对手）"}；别夸张。`,
  };
}

/** 你大错的是哪一类（棋风笔记「常犯的错」，style-notes.ts 的 XQ_SLIPS）：看分析里的原因、她接下来那一步。 */
export function slipOf(ply: XqPly, reply: XqPly | undefined): string {
  if (ply.why === "allowMate") return "mate";
  if (ply.why === "missedMate") return "missed";
  if (ply.net <= -300) return "hang";
  const herNext = reply?.labels ?? ply.next[0]?.labels ?? [];
  if (herNext.includes("discover") || herNext.includes("fork")) return "tactic";
  if (herNext.includes("chase") || herNext.includes("capture")) return "chase";
  return "other";
}

/** 这局的开局（棋风笔记）：你执红的第一步、执黑应的第一步。让子局不记。 */
function xqOpening(x: XqLive): string | null {
  if (x.handicap !== "none") return null;
  const youRed = x.herColor === XQ_BLACK;
  const m = x.game.moves[youRed ? 0 : 1];
  if (m === undefined) return null;
  const pos = xqPositionAt(x, youRed ? 0 : 1);
  const role = pos.roleAt(m & 127);
  const to = m >> 7;
  const pre = youRed ? "" : "b-";
  if (role === 6 && to % 9 === 4) return youRed ? "center" : "b-cannon";
  if (role === 3) return `${pre}bishop`;
  if (role === 4) return `${pre}knight`;
  if (role === 7) return `${pre}pawn`;
  return "other";
}

/** 开局台词里的「{what}」：让的是什么。 */
const HANDICAP_WHAT: Partial<Record<XqHandicap, string>> = { first: "先", knight: "一匹马", knights: "两匹马", rook: "一个车", rookKnight: "一车一马" };

/** 给页面的一局记录（就是文件里的那份，字都截过）。 */
function recordForPage(r: GameRecord) {
  return { id: r.id, meta: r.meta, moves: r.moves, talk: r.talk, review: r.review ?? null };
}

/** 插件里那一个 Pikafish（关插件时结束进程）。 */
let activePika: PikaManager | null = null;
/** 插件里那一个 Rapfi（同上）。 */
let activeRapfi: RapfiManager | null = null;
/** 棋缘 Q3（关插件时停掉邀约的钟）。 */
let activeQ3: { stop(): void } | null = null;
/** 关插件时要收的尾（对局记录、局后那句的钟）。 */
let activeClose: (() => void) | null = null;

const plugin: CirraPlugin = {
  activate: (cirra) => {
    activate(cirra);
  },
  deactivate: () => {
    activePika?.shutdown();
    activePika = null;
    activeRapfi?.shutdown();
    activeRapfi = null;
    activeQ3?.stop();
    activeQ3 = null;
    activeClose?.();
    activeClose = null;
  },
};
export default plugin;
