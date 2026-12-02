// 象棋（docs/xiangqi.md，X1、X2）的一局：开局、每一步、她判你的那一步、提和、将死和终局（记成绩、交给棋缘和「跟着你」、她说终局那句）。
// 规则和分析在 web/ 和 src/xiangqi.ts，这里管接线。从 index.ts 的 activate() 里拆出来：各块都要的在 ctx（src/ctx.ts），
// 「跟着你」、一盘下完以后两个 host 整个传进来，别的从 deps 进来。

import type { PluginReactionLine } from "cirra-plugins-kit/api";

import type { BondGame } from "./bond.js";
import type { GuideFacts } from "./ledger.js";
import { openingLead } from "./lines.js";

import { dropStale, dropTalk, noteYourMove } from "./talk-pace.js";
import * as after from "./aftermath.js";

import { FINALE, endLine, finaleOf, type Face } from "./finale.js";
import { PrimerStore } from "./primer.js";

import type { PrimerGame } from "./primer-banks.js";

import { aidedBy } from "./plies.js";

import {
  ILLEGAL_LINES,
  handicapText,
  startXq,
  xqMove,
  xqResultText,
  type XqLive,
  xqPly,
  xqPositionAt,
  hcOfferOf,
  xqYourMoves,
  xqYourTurns,
  xqRulerPlies,
} from "./xiangqi.js";
import { XQ_MOMENT, judgeXq, xqMustDone } from "./xiangqi-moments.js";

import { openingName as xqOpeningName } from "../web/xiangqi-book.js";

import { majorsOf, xqAskText, xqMomentText, xqRound, xqStateText, type XqView } from "./xiangqi-talk-text.js";
import { BLACK as XQ_BLACK, RED as XQ_RED } from "../web/xiangqi-rules.js";

import { addXqGame, xqNotesLines } from "./style-notes.js";

import { roundSummary } from "./bond-q3.js";

import type { PluginTalkRequest } from "./talk-host.js";
import { LEVEL_NAME, HANDICAP_STYLE, JIEQI_STYLE } from "./talk-text.js";

import { XQ_FASTEST, XQ_STREAK, type AdaptGame } from "./consts.js";
import type { FromPage } from "./protocol.js";
import { type GameEnd, summary, tally, endKind } from "./stats.js";

import { graduateTalk } from "./ask-text.js";

import type { Ctx, SpeakExtra } from "./ctx.js";
import type { XqPly } from "../web/xiangqi-analysis.js";
import type { Handicap as XqHandicap } from "./xiangqi.js";
import { GUIDE_HOW } from "./ask-text.js";
import type { RecordMeta } from "./records.js";
import type { Settled } from "./state.js";
import type { bondPlay } from "./bond-play.js";
import type { bondQ3 } from "./bond-q3.js";
import type { AdaptHost } from "./adapt-host.js";
import type { AftermathHost } from "./aftermath-host.js";
import type { BondOpening } from "./bond-opening.js";
export interface XiangqiDeps extends Ctx {
  /** 「跟着你」（src/adapt-host.ts）。 */
  adapt: AdaptHost;
  /** 一盘下完以后（src/aftermath-host.ts）。 */
  after: AftermathHost;
  primer: PrimerStore;
  primerGameEnd(game: PrimerGame, recordId?: string): string;
  savePrimer(): unknown;
  q2: ReturnType<typeof bondPlay>;
  q3: ReturnType<typeof bondQ3>;
  plans: Partial<Record<AdaptGame, { rung: string; probe: boolean; first: boolean; guide: string | null }>>;
  recording(): boolean;
  beginRecord(meta: Omit<RecordMeta, "turns" | "result" | "startedAt">): void;
  betNow(): string | null;
  bondOpening: BondOpening;
  bondSettle(g: BondGame, guide?: GuideFacts): Settled;
  openWith(line: { id: string; values?: Record<string, string | number>; ask: boolean }, req: Omit<PluginTalkRequest, "onText">, onEnd?: (text: string | null) => void, lead?: string): void;
  endWith(line: { id: string; values: Record<string, string | number> }, face: Face, req: Omit<PluginTalkRequest, "onText">, extra?: SpeakExtra): void;
  /** 存成绩（stats.json）。 */
  save(): void;
  savePrefs(): void;
  sendLeft(): unknown;
  sendStats(): unknown;
}

export function createXiangqiHost(d: XiangqiDeps) {
  const { cirra, post, now, rng, S, records, talk, access, sayLine, speak, pushContext, primer, primerGameEnd, savePrimer, q2, q3, plans, recording, beginRecord, betNow, bondOpening, bondSettle, openWith, endWith, save, savePrefs, sendLeft, sendStats } = d;
  const { adaptCheck, levelEnd, noteRun, sendPlan, shiftEnd, takePin } = d.adapt;
  const { keyEnding, moodFor, noteAfter, writeStyle } = d.after;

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
  const xqNotes = () => xqNotesLines(S.style);

  function startXiangqi(m: Extract<FromPage, { type: "game-start" }>) {
    S.live = null;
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
      S.xqLive = x;
      S.viewingLive = true;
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
    S.xqLive = x;
    S.viewingLive = true;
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
    S.openedAway = b.away;
    // 老玩家（选过难度的）：第一次开对弈时她问一句要不要换「跟着你」（和五子棋同一句，问一次）；揭棋没有「跟着你」，留到下一盘平时的象棋
    const offer = !b.away && !adaptive && !m.strong && !x.jieqi && m.mode === "play" && S.prefs.level !== "adaptive" && !S.prefs.adaptOffered;
    if (offer) {
      S.prefs.adaptOffered = true;
      savePrefs();
      post({ type: "prefs", prefs: S.prefs, talkLevel: talk.level() });
    }
    // 「最强」（Pikafish，X4）：不让子时她先提醒一句「要不要让你一个车？」，上沿一个「她让单车」，点了才改
    const strongOffer = !!m.strong && x.handicap === "none" && !b.away;
    if (strongOffer) post({ type: "xq-hc-offer", handicap: "rook", giver: "her", dir: "down" });
    // 情绪延续：上一局的事（让子、指点、启蒙、试探局第一盘、隔太久不提）
    // 让子她提议（连赢、连输 3 局；点了才改，docs/xiangqi.md §1.4）；揭棋没有让子，不提（连着的留到下一盘平时的象棋）
    const hcOffer = !m.primer && !afterPrimer && !b.away && !offer && !adaptive && !m.strong && !x.jieqi ? hcOfferOf(S.stats.xiangqi?.hcRun ?? null, { mode: m.mode, level: m.level, handicap: x.handicap, giver: x.giver }) : null;
    if (hcOffer) {
      S.stats.xiangqi!.hcRun = null;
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
            : `开了一局${x.jieqi ? "揭棋" : "象棋"}（${m.strong ? "最强：她每步用本机的 Pikafish 引擎下，远强过人" : LEVEL_NAME[adaptive ? "adaptive" : m.level]}${hc}），${m.by === "chat" ? "是主人在聊天里叫的" : "主人开的"}。${strongOffer ? "她已经问过主人要不要让一个车。" : ""}${afterPrimer ? "主人刚学完启蒙，这是学完以后的第一盘对弈：她先看看主人怎么下。" : ""}${mood?.event ?? ""}`,
        style: (n.length ? "一两句开局斗嘴。可以提一句他的棋风，也可以不提；" : "一两句开局斗嘴；") + "别说具体的着法。" + (hc && !adaptive ? HANDICAP_STYLE : "") + (x.jieqi ? JIEQI_STYLE : "") + (mood?.style ?? "") + b.style,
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
    const x = S.xqLive;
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
    const x = S.xqLive;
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
    const x = S.xqLive;
    if (!x || x.over || x.mode !== "guide" || x.intercepts >= XQ_MOMENT.intercepts) return;
    const ply = xqPly(x, m);
    if (!ply) return;
    x.intercepts++;
    x.hypo = ply;
    sayLine("confirm");
  }

  function xqAsk(m: Extract<FromPage, { type: "ask" }>) {
    const x = S.xqLive;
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
    const x = S.xqLive;
    const id = ILLEGAL_LINES[m.key];
    if (!x || x.over || !id || x.illegalSaid.has(id)) return;
    x.illegalSaid.add(id);
    sayLine(id);
  }

  /** 五子棋、围棋你求和：她不接说一句（接了的那句在终局：draw-agreed）。 */
  function drawAsked(m: Extract<FromPage, { type: "draw" }>) {
    const on = m.game === "go" ? S.goLive : S.live;
    if (!on || on.over || m.answer !== "no") return;
    sayLine("draw-no");
  }

  function xqDraw(m: Extract<FromPage, { type: "xq-draw" }>) {
    const x = S.xqLive;
    if (!x || x.over) return;
    if (m.phase === "ask") sayLine(m.answer === "yes" ? "xq-draw-yes" : m.answer === "early" ? "xq-draw-early" : "xq-draw-no");
    else if (m.phase === "offer") sayLine("xq-draw-offer");
    else if (m.phase === "decline") sayLine("xq-draw-on");
  }

  function endXiangqi(m0: GameEnd) {
    const x = S.xqLive;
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
    const m: GameEnd = { ...m0, ...(x.adapt?.probe ? { probe: true as const } : {}), ...(x.jieqi ? { jieqi: true as const } : {}) };
    x.over = true;
    dropTalk(x);
    S.stats = tally(S.stats, m);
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
        event: `一局${x.jieqi ? "揭棋" : "象棋"}完了：${m.timeout ? "快棋里主人超时了，她赢了" : res}，一共 ${m.moves} 步（${Math.ceil(m.moves / 2)} 回合）${x.blunders ? `；主人这局大错 ${x.blunders} 次` : ""}${x.goods ? `、好棋 ${x.goods} 次` : ""}。${primerEnd ?? grad?.event ?? sw?.event ?? ke?.event ?? ""}${pn?.event ?? ""}${q.event}`,
        style: q.style + (pn?.style ?? "") + (x.jieqi ? JIEQI_STYLE : "") + (primerEnd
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
    const xs = S.stats.xiangqi;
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
    talk.round({ summary: roundSummary(summary(m, S.stats), extras), ...(records.current ? { recordId: records.current.id } : {}) });
    cirra.diary.count("棋枰");
    sendPlan("xiangqi");
    // 棋风笔记（揭棋不记：暗子按位置走，不是平时的下法）
    if (x.jieqi) return void sendLeft();
    S.style = addXqGame(S.style, {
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

  return { xqYou, xqView, xqNotes, startXiangqi, xqMoveMsg, xqPlyMsg, xqConfirm, xqAsk, xqIllegal, drawAsked, xqDraw, endXiangqi };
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
