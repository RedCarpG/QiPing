// 后台和页面之间的消息，两个方向都在这里。
// 后台 → 页面（cirra.windows.post）：消息名都列在 TO_PAGE 里，每种消息的字段写在 ToPageFields 里；post() 收的是 ToPage（按 type 的判别联合），
//   名字拼错、没登记、字段名或类型不对，typecheck 就报。test/protocol.test.ts 查每个名字后台发、页面接。
//   加一种消息：名字加进 TO_PAGE（按块放）、字段写进 ToPageFields，页面那边接上。
// 页面 → 后台：FromPage 和 parse()，页面发来的都照外来的数据逐字段查一遍，查不过回 null。

import { PACK_LIMITS } from "./saves-io.js";
import type { PluginGameStart } from "cirra-plugins-kit/api";
import type { BoardGame } from "./bond.js";
import { STAKES, type Stake } from "./wager.js";
import { parsePrimerMsg, type PrimerMsg } from "./primer-msg.js";
import { parsePuzzleMsg, type PuzzleMsg } from "./puzzle.js";
import { parseJourneyMsg, type JourneyMsg } from "./journey.js";
import { findRung } from "../web/rungs.js";
import { parseHelp, parsePly, type Ply } from "./plies.js";
import { cleanSnap, type SealGame } from "./seals.js";
import type { ContestFacts, HandFacts } from "./contest.js";
import { MAX_POINTS, POINT_KINDS, type PointKind } from "./review.js";
import { GO_POINT_KINDS, type GoPointKind } from "../web/go-review.js";
import { HANDICAPS as XQ_HANDICAPS, XQ_MAX_TURNS, XQ_REASONS, type Handicap as XqHandicap, type Reason as XqReason } from "./xiangqi.js";
import { XQ_POINT_KINDS, type XqPointKind } from "../web/xiangqi-review.js";
import { Position as XqPosition } from "../web/xiangqi-rules.js";
import { isJieqiFen } from "../web/jieqi.js";
import { PIKA_STEPS, type PikaConfig } from "./pikafish.js";
import { RAPFI_MS_RANGE, type RapfiConfig } from "./rapfi.js";
import { isTalkLevel, type PluginTalkLevel } from "./talk-host.js";
import type { Mode } from "./talk-text.js";
import { ASK_MAX, GO_SIZES, type AskPreset, type GameId, type Level, GO_MAX_TURNS, GO_MAX_HANDICAP, type AdaptGame, int, isLevel, isMode, isGame } from "./consts.js";
import { cleanPrefs, type Prefs } from "./prefs.js";
import type { PluginTalkLeft } from "cirra-plugins-kit/api";
import type { HandOutHow } from "./hand-out.js";
import type { IndexRow, PageRecord } from "./records.js";
import type { Seals } from "./seals.js";
import type { Stats } from "./stats.js";
import type { accessView } from "./access.js";
import type { SkyMsg } from "./sky.js";
import type { PikaState } from "./pikafish.js";
import type { RapfiState } from "./rapfi.js";
import type { Raw as XqRaw } from "../web/xiangqi-analysis.js";
import type { GmRaw } from "./gomocup.js";
import type { BondData, bondView } from "./bond.js";
import type { ledgerView } from "./ledger.js";
import type { openingsView } from "./openings-name.js";
import type { pinView } from "./pin.js";
import type { Profile } from "../web/mimic.js";
import type { WagerView } from "./bond-play.js";
import type { InviteView, OfferView } from "./bond-q3.js";
import type { albumList, pageView } from "./album.js";
import type { PrimerGame } from "./primer-banks.js";
import type { primerView } from "./primer.js";
import type { LifePuzzle, WinPuzzle, XqPuzzle, puzzleView } from "./puzzle.js";
import type { JourneyPageView } from "./journey-play.js";

export const TO_PAGE = [
  // 开局、对局
  "start",
  "prefs",
  "record",
  "record-id",
  "records",
  "open-record",
  "seals",
  "stats",
  "access",
  "slow",
  "sky",
  // 她说话
  "her",
  "review-her",
  "chat",
  "left",
  "key-move",
  "notes-cleared",
  // 水平、定品、让子
  "adapt",
  "rung-switch",
  "shift-offer",
  "pin-up",
  "graduated",
  "xq-hc-offer",
  "go-hc-offer",
  // 局后深算
  "deep-review",
  "deep-stop",
  // 外部引擎
  "xq-engine",
  "xq-pika",
  "gm-engine",
  "gm-rapfi",
  // 导出、存档
  "xq-exported",
  "go-exported",
  "saves-exported",
  "saves-imported",
  "saves-applied",
  // 棋缘
  "bond",
  "bond-unlocks",
  "mimic",
  "temper",
  "opening-named",
  "opening-rename",
  "wager",
  "series",
  "invite",
  "album",
  "album-added",
  "album-exported",
  "album-inscribing",
  "album-opened",
  "album-page",
  // 启蒙、残局、游历
  "primer",
  "puzzle",
  "puzzle-progress",
  "journey",
  "journey-error",
] as const;

export type ToPageType = (typeof TO_PAGE)[number];

/** 交出去的文件（src/hand-out.ts）：存成了 files、how、where；没存成 files 是 null。 */
type Exported = { id: string; files: string[]; how: HandOutHow; where?: string } | { id: string; files: null };
/** 引擎算回来的一个局面：raw 是 null 时页面自己算。 */
type EngineAnswer<R> = { id: string; raw: R | null; engine: string | null };
/** 给页面的一局记录。 */
type PageRecordMsg = { id: string; record: PageRecord | null };

/**
 * 她说的一句（侧边栏）：先 thinking，再一段段 delta，最后 done（text 是整句；null 没说成）。
 * you：你点的「认了」那一行，写成你说的。lead：开局的官话，写在她那句前面。
 */
type HerMsg = { id: string; kind: string; turn: number; lead?: string } & (
  | { thinking: true }
  | { delta: string }
  | {
      done: true;
      text: string | null;
      /** 谁说的：model 模型、line / say 台词（主线 pet.react 的 via）、you 你点的。 */
      via?: "model" | "line" | "say" | "you";
      you?: true;
      /** 退回台词的原因（主线 PluginTalkResult 的 reason）。 */
      reason?: string;
      /** 过时撤掉的：已经出的半句也收掉。 */
      dropped?: true;
      /** 「看那一手」。 */
      see?: { recordId: string; turn: number };
    }
);

/**
 * 复盘里她讲的一句（src/review-host.ts、game-host.ts、contest-host.ts）：同上 thinking → delta → done。
 * ask：你问的那句（讲解没有）；contest、hand：争一手、亲手下的。done 时 text 是 null 看 reason（gone、bad、old、full、rate、day、cancelled、error……）。
 */
type ReviewHerMsg = { id: string; turn: number; sid?: string; ask?: string; contest?: true; hand?: true } & ReviewHerPhase;
/** 复盘里她那一句走到哪了（ReviewHerMsg 去掉哪一句的那几样）。 */
export type ReviewHerPhase =
  | { thinking: true }
  | { delta: string }
  | { done: true; text: string; via: "model"; cached?: true }
  | { done: true; text: null; reason: string; plain?: string; line?: string };

/** 每种消息的字段（type 以外的）。加一种消息：名字加进 TO_PAGE，这里写上它的字段。 */
interface ToPageFields {
  // 开局、对局
  /** 主线叫开一局（games.onStart）：谁开的、聊天里说了哪种棋。 */
  start: { by: PluginGameStart["by"]; game?: GameId };
  prefs: { prefs: Prefs; talkLevel: PluginTalkLevel };
  record: PageRecordMsg;
  /** 这一局的记录 id（不记的局是 undefined）。 */
  "record-id": { id: string | undefined };
  records: { offset: number; rows: IndexRow[]; total: number };
  /** 对话记录里点了「看这局」。 */
  "open-record": PageRecordMsg;
  seals: { seals: ReturnType<Seals["forPage"]> };
  stats: { stats: Stats };
  access: { access: ReturnType<typeof accessView> };
  /** 问得太快：你问的那句还回去，line 是她说的「慢一点」。 */
  slow: { id: string; text: string; line: string };
  sky: Omit<SkyMsg, "type">;
  // 她说话
  her: HerMsg;
  "review-her": ReviewHerMsg;
  /** 桌宠输入框里问到棋的那一问一答。 */
  chat: { question: string; answer: string; turn: number };
  left: { left: PluginTalkLeft; available: boolean };
  /** 局后深算挑出的关键一手（null：没有）。 */
  "key-move": { recordId: string; turn: number | null };
  "notes-cleared": object;
  // 水平、定品、让子
  adapt: { game: AdaptGame; rung: string; probe: boolean; guide: string | null };
  "rung-switch": { game: AdaptGame; rung: string };
  "shift-offer": { game: AdaptGame; dir: "up" | "down"; level: Level };
  "pin-up": { game: BoardGame };
  graduated: { game: BoardGame };
  /** 她提议改让子：dir 是让得少一点（less）还是多一点（more）。 */
  "xq-hc-offer": { handicap: XqHandicap; giver: "her" | "you"; dir: "less" | "more" };
  "go-hc-offer": { handicap: number; giver: "her" | "you"; dir: "less" | "more"; size: number };
  // 局后深算
  "deep-review": { game: AdaptGame; token: string; moves: number[]; startFen?: string; turns: number[] };
  "deep-stop": object;
  // 外部引擎
  "xq-engine": { state: PikaState; config: PikaConfig; programs: boolean; found?: string[] };
  "xq-pika": EngineAnswer<XqRaw>;
  "gm-engine": { state: RapfiState; config: RapfiConfig; programs: boolean; found?: string[] };
  "gm-rapfi": EngineAnswer<GmRaw>;
  // 导出、存档
  "xq-exported": Exported;
  "go-exported": Exported;
  "saves-exported": { error: string } | { name: string; files: number; how: HandOutHow; where?: string };
  "saves-imported": { error: string } | { files: number; at: number; when: "now" | "restart" };
  "saves-applied": { files: number; backup: string };
  // 棋缘
  bond: { bond: ReturnType<typeof bondView>; items: ReturnType<typeof ledgerView>; openings: ReturnType<typeof openingsView>; pins: ReturnType<typeof pinView> };
  "bond-unlocks": { ids: string[] };
  mimic: { game: BoardGame; profile: Profile | null; rate: number };
  /** 性子（web/temper.js）：on 照新局页那一行；temperament 沉稳到跳脱（本地版固定 0.5）；base 上一局带来的底色（还没接，null）。 */
  temper: { on: boolean; temperament: number; base: { k: string; w: number } | null };
  "opening-named": { name: string; game: BoardGame };
  /** 改开局名：error 是 null 改成了。 */
  "opening-rename": { key: string; error: string | null };
  wager: { wager: WagerView };
  series: { series: BondData["series"] };
  invite: { invite: InviteView };
  album: { list: ReturnType<typeof albumList>; counts: Record<BoardGame, number>; offer: OfferView | null };
  "album-added": { recordId: string } & ({ id: string } | { error: string; full?: OfferView });
  "album-exported": { id: string | null; files: string[]; how: HandOutHow; where?: string } | { id: string | null; files: null };
  "album-inscribing": { id: string };
  "album-opened": { id: string; ok: false } | { id: string; ok: boolean; how: "view" | "review"; turn: number };
  "album-page": { page: ReturnType<typeof pageView> | null };
  // 启蒙、残局、游历
  primer: { game: PrimerGame; view: ReturnType<typeof primerView>; needAsk: boolean };
  puzzle: { view: ReturnType<typeof puzzleView> & { puzzle: WinPuzzle | XqPuzzle | LifePuzzle | null; brk: boolean } };
  "puzzle-progress": { view: ReturnType<typeof puzzleView> };
  journey: { game: BoardGame; view: JourneyPageView };
  "journey-error": { game: BoardGame; why: string };
}

/** 发给页面的一条消息：每种 type 一个成员，字段照 ToPageFields（判别联合，按 type 收窄）。 */
export type ToPage = { [K in ToPageType]: { type: K } & ToPageFields[K] }[ToPageType];
/** 某一种发给页面的消息。 */
export type ToPageOf<K extends ToPageType> = Extract<ToPage, { type: K }>;

// ── 页面 → 后台：FromPage、parse() ──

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
      /** 复盘里「从这里接着下」：从这几手接着下（指导，不算成绩、不进对局记录）。象棋是 ICCS 着法的整数。 */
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
      /** 揭棋（R5）：开局 FEN（扣着的子带真身份）、士象自由、暗着吃、马不蹩腿、过河兵。 */
      jieqi?: { fen: string; free: boolean; dark: boolean; legless: boolean; pawn: boolean };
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
      /** 指点局中途退出了指点（mode 还是 guide）：不算出师。 */
      guideOff?: true;
      /** 「跟着你」（五子棋、象棋；level 写成 normal）；probe 是插件自己补的（试探局，§4.7：成绩不算最快、连胜，棋缘按让着你）。 */
      adaptive?: true;
      probe?: true;
      /** 象棋：这局是揭棋（插件照自己记的这一局补，不信页面）：不算让子提议的连着几局。 */
      jieqi?: true;
      /** 棋缘 Q2：她这局照你的习惯挑了几手（学你）；限时里你超时了（算认输）。 */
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
  /** 指点局中途退出指点（页面的「退出指点」）：这一盘接着下，她照平常那一档；终局还按指点局记，带 guideOff。 */
  | { type: "guide-off"; game: GameId }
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

/** 游历的消息（都叫 journey-…，交给 src/journey-play.ts）。 */
export const isJourneyMsg = (m: FromPage): m is JourneyMsg => m.type.startsWith("journey-");

/** 页面给的揭棋开局：FEN 摆得出来、有暗子。 */
function parseJieqi(raw: unknown): { fen: string; free: boolean; dark: boolean; legless: boolean; pawn: boolean } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.fen !== "string" || r.fen.length > 200 || !isJieqiFen(r.fen)) return null;
  try {
    new XqPosition(r.fen);
  } catch {
    return null;
  }
  return { fen: r.fen, free: r.free === true, dark: r.dark === true, legless: r.legless === true, pawn: r.pawn === true };
}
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
        ...(m.guideOff === true && m.mode === "guide" ? { guideOff: true as const } : {}),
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
    case "guide-off":
      return isGame(m.game) ? { type: "guide-off", game: m.game } : null;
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
