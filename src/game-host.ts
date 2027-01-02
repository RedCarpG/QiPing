// 三种棋共用的后台流水线：开局（startWith）、终局（endGameWith）、复盘里叫她讲（reviewSay、reviewAsk）。
// 终局：记成绩、交给棋缘和「跟着你」、她说终局那句、对局记录、成绩榜、小结、棋风笔记。
// 先后在这里只写一遍：步骤的先后就是行为（棋缘先算，出师那一局终局那句要说；水平分先更新，突变那句在这一局的 ending 里说；
// 先叫 ending 再 round，主线的 round() 会收掉这一局的对话）。各棋只给「这一步塞什么」：
// 终局 GameAdapter、开局 StartAdapter、复盘 ReviewAdapter。
// test/game-host.test.ts 把三种棋开局、终局、复盘时碰到宿主的每一样按先后记着，改这里先看它。

import type { PluginGameRecord, PluginReactionLine } from "cirra-plugins-kit/api";

import type { BondGame, BoardGame } from "./bond.js";
import type { GuideFacts } from "./ledger.js";
import type { PastGameLite } from "./openings-name.js";
import { dropTalk, type TalkPace } from "./talk-pace.js";
import * as after from "./aftermath.js";
import { FINALE, endLine, finaleOf, type Face, type FinaleInput } from "./finale.js";
import type { PrimerGame } from "./primer-banks.js";
import { roundSummary } from "./bond-q3.js";
import type { PluginTalkRequest } from "./talk-host.js";
import type { Mode } from "./talk-text.js";
import type { AdaptGame, Level } from "./consts.js";
import type { YourMove } from "./level.js";
import type { RecordMeta } from "./records.js";
import { type GameEnd, summary, tally, endKind } from "./stats.js";
import type { AdaptLive } from "./live.js";
import type { StyleData } from "./style-notes.js";
import { graduateTalk } from "./ask-text.js";
import type { Ctx, SpeakExtra } from "./ctx.js";
import type { Settled } from "./state.js";
import type { bondPlay, Q2End } from "./bond-play.js";
import type { bondQ3 } from "./bond-q3.js";
import type { AdaptHost } from "./adapt-host.js";
import type { FromPage } from "./protocol.js";
import type { GameRecord } from "./records.js";
import type { PrimerStore } from "./primer.js";
import type { ReviewTalk } from "./review-host.js";
import { extra } from "./style-parts.js";

/** 三种棋下着时后台记的那一局（Live、GoLive、XqLive）终局要用的公共部分。 */
export interface EndLive extends TalkPace {
  over: boolean;
  branch?: boolean;
  blunders: number;
  goods: number;
  adapt?: unknown;
}

/** 「跟着你」这一局怎么算（adapt-host.ts 的 levelEnd 那几样）。 */
export interface LevelInput {
  o: { adapt?: AdaptLive; mine: YourMove[]; level: Level; mode: Mode; result: "you" | "her" | "draw"; turns: number; handicap?: boolean };
  counted: boolean;
  deep?: { moves: number[]; startFen?: string; turns: number[]; state: string; keyPlies: after.KeyPly[] };
}

/** 终局那句的事实和口气已经定下来的几样（style 照它们拼）。 */
export interface EndSays {
  q: Q2End;
  pn: { event: string; style: string; fallback: PluginReactionLine } | null;
  grad: { event: string; style: string } | null;
  sw: { event: string; style: string; fallback: string } | null;
  ke: ReturnType<typeof keyEndingOf> | null;
  primerEnd: string | null;
}

/** 一种棋的终局钩子：流水线每一步问它要这一步的字段。X 是这种棋下着时后台记的那一局。 */
export interface GameAdapter<X extends EndLive> {
  id: AdaptGame & BoardGame & after.GameKind;
  /** 记谱单位：五子棋、围棋「手」，象棋「步」。 */
  unit: "手" | "步";
  /**
   * 几步在各棋里的先后不一样，照原样留着（改了会换掉碰到宿主的先后）：
   * statsFirst 先记成绩、再撤她没说完的那句；runFirst 一开头就数连着下了几盘；primerLate 启蒙那一盘在定品之后才结。
   */
  order?: { statsFirst?: boolean; runFirst?: boolean; primerLate?: boolean };
  /** 复盘里换一手下完了：那一句台词带的值。 */
  branchValues(m: GameEnd): Record<string, string | number>;
  /** 页面报的终局补上后台才知道的（试探局、揭棋）。 */
  tag(x: X, m: GameEnd): GameEnd;
  /** 记完成绩以后、存之前（围棋的让子提议数连着几局）。 */
  afterTally?(x: X, m: GameEnd): void;
  /** 对弈还是指点（围棋看后台记的那一局，五子棋、象棋看页面报的）。 */
  mode(x: X, m: GameEnd): Mode;
  /** 关键一手那句按对弈还是指点挑口气：看后台记的那一局。 */
  viewMode(x: X): Mode;
  /** 交给棋缘的这一局；指点局的「她教你」。 */
  bond(x: X, m: GameEnd): { game: BondGame; guide?: GuideFacts };
  /** 这一局的简本（学你、棋谱本）。 */
  lite(x: X): PastGameLite;
  /** 让子局。 */
  handicap(x: X): boolean;
  /** 启蒙那一盘、复盘里换一手这类（不起名、不赌、不收）；五子棋没有这一项。 */
  special?(x: X): boolean;
  /** 启蒙最后一课那一盘：下完就算学完，终局那句就是课末那句。 */
  primer(x: X, m: GameEnd): boolean;
  /** 「跟着你」怎么算这一局；不算的回 null。 */
  level(x: X, m: GameEnd, s: Settled): LevelInput | null;
  /** 这一局能不能定品。 */
  pins(x: X): boolean;
  finale(x: X, m: GameEnd, o: { graduated: boolean; primer: boolean }): FinaleInput;
  keyPlies(x: X): readonly (after.KeyPly | undefined)[];
  keyWords(x: X): after.KeyWords;
  /** 终局那句：台词的值、第几手（回合）、局面、事实开头（「一局……完了：……，一共 n 手」）、口气。 */
  ending(x: X, m: GameEnd): { values: Record<string, string | number>; turn: number; state: string; head: string };
  style(x: X, s: EndSays): string;
  /** 记不记「一局完了」（情绪延续、桌面那句看它）。 */
  noteAfter?(x: X): boolean;
  /** 她最难受的那一刻（翻盘）。 */
  lowest(x: X): number | null;
  recordEnd(m: GameEnd): Pick<RecordMeta, "margin" | "dead" | "herResigned" | "reason">;
  /** 报给主线成绩榜的几条（先报的在前）。 */
  bests(x: X, m: GameEnd): PluginGameRecord[];
  scores(x: X): (number | null)[];
  /** 下完推不推「跟着你」挑的下一级。 */
  plan(x: X): boolean;
  /** 棋风笔记记一局；不记回 null。 */
  styleNote(x: X, m: GameEnd): ((s: StyleData) => StyleData) | null;
}

export type StartMsg = Extract<FromPage, { type: "game-start" }>;

/** 开局时定下的几样（各棋的开局钩子都拿到）。 */
export interface StartFlags {
  /** 这一局跟着你的水平下。 */
  adaptive: boolean;
  /** 「跟着你」的试探局第一局：开局说「先看看你怎么下」。 */
  first: boolean;
  /** 学完启蒙以后第一盘试探局：不改水平分，只换开局那句（只说一次）。 */
  afterPrimer: boolean;
  /** 跟着你的那一局从哪一级起。 */
  adapt?: AdaptLive;
}

/** 开局那一句：台词（退路）、叫模型的请求、说完以后、开局那句前面垫的一句。 */
export interface Opening {
  line: { id: string; values?: Record<string, string | number>; ask: boolean };
  req: Omit<PluginTalkRequest, "onText">;
  onEnd?: (text: string | null) => void;
  lead?: string;
}

/** 一种棋的开局钩子。X 是这种棋下着时后台记的那一局。 */
export interface StartAdapter<X> {
  id: AdaptGame & BoardGame;
  /** 开局前叫醒外部引擎（五子棋 Rapfi、象棋 Pikafish）。 */
  wake?(): void;
  /** 这一局开不了（揭棋还没到），什么都不做。 */
  refuse?(m: StartMsg): boolean;
  /** 复盘里换一手、亲手下：前面那几手照规则摆好、记成下着的那一局，回开局说的那句台词；摆不通回 null（什么都不做）。 */
  branch(m: StartMsg & { from: number[] }): string | null;
  /** 这一局跟不跟着你的水平。 */
  adaptive(m: StartMsg): boolean;
  /** 有启蒙的棋（学完以后第一盘试探局换开局那句）。 */
  primer?: PrimerGame;
  /** 开出这一局、记成这种棋下着的那一局。 */
  live(m: StartMsg, f: StartFlags): X;
  /** 对局记录开头那几样。 */
  record(x: X, m: StartMsg, f: StartFlags): Omit<RecordMeta, "turns" | "result" | "startedAt">;
  /** 开局那一句：棋缘、情绪延续、各种提议照各棋自己的先后在这里定（moodFor、提议都会存文件，先后就是行为）。 */
  opening(x: X, m: StartMsg, f: StartFlags): Opening;
}

/** 复盘里叫她讲的那几条消息（三种棋共有的几样）。 */
export interface ReviewSayMsg {
  id: string;
  turn: number;
  kind: string;
}
export interface ReviewAskMsg {
  id: string;
  turn: number;
  text: string;
  kind: string | null;
}

/** 复盘里她这一句：第几手（回合）、局面、事实、口气、叫不了模型时那句的底子。 */
export interface ReviewLine {
  turn: number;
  state: string;
  event: string;
  style: string;
  plain: string;
}

/** 一种棋的复盘钩子。V 是记录摆成的复盘用的样子。 */
export interface ReviewAdapter<V, S extends ReviewSayMsg, A extends ReviewAskMsg> {
  /** 记录里的一局摆成复盘用的样子；不是这种棋回 null（当成记录没了）。 */
  view(r: GameRecord, m: S | A): V | null;
  /** 一句最多几个字。 */
  chars: number;
  /** 总评、讲某一手（象棋还有将死那一下）；对不上回 null。sum：说的是总评（存成 summary，不挂在哪一手上）。 */
  say(v: V, r: GameRecord, m: S): (ReviewLine & { sum: boolean }) | null;
  /** 复盘里问她。 */
  ask(v: V, r: GameRecord, m: A): ReviewLine;
}

/** 关键一手（A）：ending 多带的事实、口气、叫不了模型时那句；侧边栏「看那一手」跳到哪。 */
function keyEndingOf(key: after.KeyMove | null, words: after.KeyWords, recordId: string | undefined, mode?: string) {
  if (!key) return null;
  return {
    event: after.keyFacts(key, words),
    // 对弈里只点出是第几手，不讲为什么
    style: extra("key", mode === "play" ? after.KEY_STYLE_PLAY : after.KEY_STYLE),
    fallback: after.keyLine(key, words.unit) as PluginReactionLine,
    ...(recordId ? { see: { recordId, turn: key.turn } } : {}),
  };
}

export interface GameHostDeps extends Ctx {
  aft: after.AftermathStore;
  adapt: Pick<AdaptHost, "levelEnd" | "shiftEnd" | "takePin" | "sendPlan" | "noteRun" | "dropDeep">;
  /** 「跟着你」推给页面的那一级（各棋）。 */
  plans: Partial<Record<AdaptGame, { rung: string; probe: boolean; first: boolean; guide: string | null }>>;
  primer: PrimerStore;
  savePrimer(): unknown;
  beginRecord(meta: Omit<RecordMeta, "turns" | "result" | "startedAt">): void;
  /** 开局只说一句：叫 opening，挑好的那句台词当退路。 */
  openWith(line: Opening["line"], req: Opening["req"], onEnd?: Opening["onEnd"], lead?: string): void;
  /** 在封着的那种棋上开了新局：封着的那盘作废。 */
  dropSeal(game: BoardGame): void;
  /** 撤掉复盘里还没出字的那句。 */
  stopReview(): void;
  /** 复盘里叫她讲一句（src/review-host.ts）。 */
  reviewTalk: ReviewTalk;
  q2: ReturnType<typeof bondPlay>;
  q3: ReturnType<typeof bondQ3>;
  /** 赌注那一句（没押是 null）。 */
  betNow(): string | null;
  bondSettle(g: BondGame, guide?: GuideFacts): Settled;
  /** 终局那句：有模型叫模型、没有说台词，带着神色。 */
  endWith(line: { id: string; values: Record<string, string | number> }, face: Face, req: Omit<PluginTalkRequest, "onText">, extra?: SpeakExtra): void;
  primerGameEnd(game: PrimerGame, recordId?: string): string;
  /** 存成绩（stats.json）。 */
  save(): void;
  sendStats(): unknown;
  sendLeft(): unknown;
  writeStyleFile(value: unknown, space: number): void;
}

export function createGameHost(d: GameHostDeps) {
  const { cirra, now, post, S, records, talk, sayLine, pushContext, aft, q2, q3, betNow, bondSettle, endWith, primerGameEnd, save, sendStats, sendLeft, writeStyleFile } = d;
  const { plans, primer, savePrimer, beginRecord, openWith, dropSeal, stopReview } = d;
  const { levelEnd, shiftEnd, takePin, sendPlan, noteRun, dropDeep } = d.adapt;

  /**
   * 开一局：收掉上一局（三种棋的都收），换一手的只说一句台词；别的照下面的先后走一遍。
   * 各棋只给开出来的那一局、记录开头和开局那一句。
   */
  function startWith<X>(a: StartAdapter<X>, m: StartMsg) {
    if (!m.from) {
      S.gameStart = now();
      S.openedAway = null;
      S.activeStart = m;
      S.activeSnap = null;
      // 在封着的那种棋上开了新局（页面确认过一次）：封着的那盘作废（记录里还是「没下完」）
      if (!S.replaying) dropSeal(m.game);
    }
    dropTalk(S.live);
    dropTalk(S.goLive);
    S.goLive = null;
    S.xqLive = null;
    stopReview();
    // 上一局的局后深算还没算完：放弃（浅的那份留着）
    dropDeep();
    a.wake?.();
    S.live = null;
    if (a.refuse?.(m)) return;
    if (m.from) {
      // 换一手：不开记录、不叫开局那一句（省着今天的句数），说一句台词就开始
      const line = a.branch(m as StartMsg & { from: number[] });
      if (line === null) return;
      S.viewingLive = true;
      pushContext();
      sayLine(line, { turn: m.from.length + 1 });
      sendLeft();
      return;
    }
    // 「跟着你」：这局照插件推给页面的那一级（页面说它用的是哪一级）
    const adaptive = a.adaptive(m);
    if (adaptive && !plans[a.id]) sendPlan(a.id);
    const plan = plans[a.id];
    const first = adaptive && !!plan?.first;
    const adapt: AdaptLive | undefined = adaptive
      ? { probe: !!plan?.probe, segments: [{ rung: m.rung ?? plan!.rung, from: 1 }], done: [], switches: 0, pending: null, raised: false }
      : undefined;
    // 学完启蒙以后第一盘试探局（docs/primer.md §5.4）：记下说过了
    const pp = a.primer ? primer.data[a.primer] : undefined;
    const afterPrimer = first && !!pp?.doneAt && !pp.probeTold;
    if (afterPrimer) {
      pp!.probeTold = true;
      savePrimer();
    }
    const f: StartFlags = { adaptive, first, afterPrimer, ...(adapt ? { adapt } : {}) };
    const x = a.live(m, f);
    S.viewingLive = true;
    beginRecord(a.record(x, m, f));
    post({ type: "record-id", id: records.current?.id });
    pushContext();
    const o = a.opening(x, m, f);
    openWith(o.line, o.req, o.onEnd, o.lead);
    sendLeft();
  }

  /** 复盘里她讲总评、讲某一手：讲过的不再叫模型；只有模型说的才存（台词那句下次还会再叫）。 */
  function reviewSay<V, Sm extends ReviewSayMsg, Am extends ReviewAskMsg>(a: ReviewAdapter<V, Sm, Am>, m: Sm) {
    const r = records.load(m.id);
    const v = r ? a.view(r, m) : null;
    if (!r || !v) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: null, reason: "gone" });
    const cached = m.kind === "sum" ? r.review?.summary : r.review?.points[String(m.turn)];
    if (cached) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: cached, via: "model", cached: true });
    const t = a.say(v, r, m);
    if (!t) return post({ type: "review-her", id: m.id, turn: m.turn, done: true, text: null, reason: "bad" });
    d.reviewTalk(
      {
        kind: "review",
        turn: t.turn,
        state: t.state,
        event: t.event,
        style: t.style,
        maxChars: a.chars,
        fallback: { kind: "review-plain", values: { why: t.plain.slice(0, 30) } },
      },
      { id: m.id, turn: t.sum ? 0 : m.turn },
      t.plain,
      (text) => records.saveReview(m.id, t.sum ? { summary: text } : { point: [m.turn, text] }),
    );
  }

  /** 复盘里问她。 */
  function reviewAsk<V, Sm extends ReviewSayMsg, Am extends ReviewAskMsg>(a: ReviewAdapter<V, Sm, Am>, m: Am) {
    const r = records.load(m.id);
    const v = r ? a.view(r, m) : null;
    if (!r || !v) return post({ type: "review-her", id: m.id, turn: m.turn, ask: m.text, done: true, text: null, reason: "gone" });
    const t = a.ask(v, r, m);
    d.reviewTalk(
      {
        kind: "review",
        turn: t.turn,
        state: t.state,
        event: t.event,
        question: m.text,
        style: t.style,
        maxChars: a.chars,
        fallback: { kind: "ask-plain", values: { why: t.plain.slice(0, 20) } },
      },
      { id: m.id, turn: m.turn, ask: m.text },
      t.plain,
    );
  }

  /** 一局完了记下（情绪延续、桌面那句看它）。 */
  function noteAfter(g: Parameters<typeof after.noteGame>[1]) {
    after.noteGame(aft.data, g);
    aft.save();
  }

  function writeStyle() {
    writeStyleFile(S.style, 1);
  }

  /**
   * 一局真下完了（x 是这种棋下着的那一局，还没收过）：复盘里换一手的只说一句台词；别的照下面的先后走一遍。
   * 哪一局该收、收过了不再收，由各棋叫它之前看。
   */
  function endGameWith<X extends EndLive>(a: GameAdapter<X>, x: X, m0: GameEnd) {
    if (x.branch) {
      // 换一手下完了：不算成绩、不进记录、不交代给她；说一句台词
      x.over = true;
      dropTalk(x);
      talk.setContext(null);
      sayLine(endKind(m0), a.branchValues(m0));
      sendLeft();
      return;
    }
    const m = a.tag(x, m0);
    const order = a.order ?? {};
    const stats = () => {
      S.stats = tally(S.stats, m);
      a.afterTally?.(x, m);
      save();
      sendStats();
    };
    if (order.statsFirst) stats();
    x.over = true;
    dropTalk(x);
    if (order.runFirst) noteRun();
    if (!order.statsFirst) stats();
    // 下完了：问她时交给模型的是「已经结束、谁赢、怎么结束的」，不是下着时的局面
    {
      const end = a.ending(x, m);
      const head = end.head;
      x.ended = { line: head.slice(0, 80), full: `${head}\n${end.state}`.slice(0, 3000) };
    }
    pushContext();
    const mode = a.mode(x, m);
    const rec = records.current ? { recordId: records.current.id } : {};
    // 棋缘先算（出师那一局终局那句要说）
    const b = a.bond(x, m);
    const settled = bondSettle(b.game, b.guide);
    const grad = settled.graduated ? graduateTalk(a.id) : null;
    const bet = betNow();
    const special = a.special?.(x);
    const q = q2.end({
      game: a.id,
      mode,
      result: m.result,
      counted: settled.counted,
      undos: m.undos,
      lite: a.lite(x),
      handicap: a.handicap(x),
      mimic: m.mimic ?? 0,
      ...(special !== undefined ? { special } : {}),
      ...rec,
    });
    // 只有围棋、象棋有启蒙那一盘（五子棋的 primer() 回 false）
    const primerEnd = () => (a.primer(x, m) ? primerGameEnd(a.id as PrimerGame, records.current?.id) : null);
    const early = order.primerLate ? null : primerEnd();
    // 水平分先更新（突变那句要在这一局的 ending 里说）
    if (!order.runFirst) noteRun();
    const lv = a.level(x, m, settled);
    const shift = lv ? levelEnd(a.id, lv.o, lv.counted, lv.deep) : null;
    const sw = shift ? shiftEnd(a.id, shift, { adaptive: !!x.adapt, level: m.level, mode }) : null;
    // 定品（src/pin.ts）：这一局升了品，终局那句带上
    const pn = a.pins(x) ? takePin() : null;
    const pe = order.primerLate ? primerEnd() : early;
    // 她的表情、动作（finale.ts 的表）：险胜、翻盘换那两句台词
    const fin = finaleOf(a.finale(x, m, { graduated: settled.graduated, primer: !!pe }));
    const endId = m.timeout ? "blitz-timeout" : endLine(endKind(m), fin);
    // 关键一手：启蒙那一盘、出师、水平突变、定品那一局 ending 说那件事，不点评
    const key = after.pickKey(a.keyPlies(x));
    const ke = pe || grad || sw || pn ? null : keyEndingOf(key, a.keyWords(x), records.current?.id, a.viewMode(x));
    const e = a.ending(x, m);
    endWith({ id: endId, values: e.values }, FINALE[fin],
      {
        kind: "ending",
        turn: e.turn,
        state: e.state,
        event: `${e.head}${x.blunders ? `；主人这局大错 ${x.blunders} 次` : ""}${x.goods ? `、好棋 ${x.goods} 次` : ""}。${pe ?? grad?.event ?? sw?.event ?? ke?.event ?? ""}${pn?.event ?? ""}${q.event}`,
        style: a.style(x, { q, pn, grad, sw, ke, primerEnd: pe }),
        filler: false,
        maxChars: ke || pn ? 80 : 60,
        emotion: FINALE[fin].emotion,
        ...(grad ? { fallback: { kind: "guide-graduate" } as PluginReactionLine } : pn ? { fallback: pn.fallback } : sw ? { fallback: { kind: sw.fallback } as PluginReactionLine } : ke ? { fallback: ke.fallback } : {}),
      },
      { ...(ke?.see ? { see: ke.see } : {}), ...(q.onEnd ? { onEnd: q.onEnd } : {}) },
    );
    if (a.noteAfter?.(x) ?? true)
      noteAfter({
        game: a.id,
        finale: fin,
        mode,
        result: m.result,
        at: now(),
        resigned: m.resigned,
        moves: m.moves,
        ...rec,
        key: key ? { turn: key.turn, kind: key.kind, unit: a.unit } : null,
        lowest: a.lowest(x),
      });
    records.end(m.result, m.resigned, { ...a.recordEnd(m), ...(m.timeout ? { timeout: true as const } : {}) });
    // 先叫 ending、再 round：主线的 round() 会收掉这一局的对话（ending 那句主线等它说完）
    for (const r of a.bests(x, m)) cirra.games.record(r);
    // Q3：棋谱本提议、写进长期记忆；小结带棋缘的事（「主人第 31 手翻盘，她记下了」）
    const extras = q3.afterGame({
      game: a.id,
      mode,
      level: m.probe ? "easy" : m.level,
      result: m.result,
      counted: settled.counted,
      out: settled.out ?? null,
      kept: settled.kept ?? [],
      scores: a.scores(x),
      goods: x.goods,
      blunders: x.blunders,
      yourMoves: m.yourMoves,
      bet,
      lite: a.lite(x),
      ...(special !== undefined ? { primerDone: !!pe, special } : {}),
      ...rec,
    });
    talk.round({ summary: roundSummary(summary(m, S.stats), extras), ...rec });
    cirra.diary.count("棋枰");
    if (a.plan(x)) sendPlan(a.id);
    const note = a.styleNote(x, m);
    if (note) {
      S.style = note(S.style);
      writeStyle();
    }
    sendLeft();
  }

  return { startWith, endGameWith, reviewSay, reviewAsk, keyEnding: keyEndingOf, noteAfter, writeStyle };
}

export type GameHost = ReturnType<typeof createGameHost>;
