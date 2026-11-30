// 围棋（docs/go.md，G1）的一局：开局（让子、贴目）、每一手、她的分析报来、悔棋、点目和终局（记成绩、交给棋缘和「跟着你」、她说终局那句）、问她。
// 规则和分析在 web/，这里管接线。从 index.ts 的 activate() 里拆出来：各块都要的在 ctx（src/ctx.ts），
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

import { foldTurn, freshGoMoments, goMoment } from "./go-moments.js";
import { goStateText, marginShort, type GoView } from "./go-talk-text.js";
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
} from "./go-guide.js";
import { tactics, type GoPly } from "../web/go-analysis.js";
import { BLACK as GO_BLACK, Game as GoGame, WHITE as GO_WHITE, coordName } from "../web/go-rules.js";

import { goHcOfferOf, goHcRunNext } from "./go-handicap.js";

import { roundSummary } from "./bond-q3.js";

import type { PluginTalkRequest } from "./talk-host.js";
import { LEVEL_NAME, ADAPT_STYLE, HANDICAP_STYLE, LETTING, adaptLine } from "./talk-text.js";

import type { AdaptGame } from "./consts.js";
import type { FromPage } from "./protocol.js";
import { goResultText, type GameEnd, summary, tally, endKind, goStreakName } from "./stats.js";

import { goYourMoves, type AdaptLive } from "./live.js";
import { graduateTalk } from "./ask-text.js";

import type { Ctx, SpeakExtra } from "./ctx.js";
import type { RecordMeta } from "./records.js";
import type { Settled } from "./state.js";
import type { bondPlay } from "./bond-play.js";
import type { bondQ3 } from "./bond-q3.js";
import type { AdaptHost } from "./adapt-host.js";
import type { AftermathHost } from "./aftermath-host.js";
import type { BondOpening } from "./bond-opening.js";
export interface GoDeps extends Ctx {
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
  sendLeft(): unknown;
  sendStats(): unknown;
  notes(): string[];
}

export function createGoHost(d: GoDeps) {
  const { cirra, post, now, rng, S, records, talk, sayLine, speak, pushContext, primer, primerGameEnd, savePrimer, q2, q3, plans, recording, beginRecord, betNow, bondOpening, bondSettle, openWith, endWith, save, sendLeft, sendStats, notes } = d;
  const { adaptCheck, levelEnd, noteRun, sendPlan, shiftEnd, takePin } = d.adapt;
  const { keyEnding, moodFor, noteAfter } = d.after;

  function startGo(m: Extract<FromPage, { type: "game-start" }>) {
    S.live = null;
    S.xqLive = null;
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
      S.goLive = {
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
      S.viewingLive = true;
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
    S.goLive = {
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
    S.viewingLive = true;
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
    S.openedAway = b.away;
    // 让子她提议（连赢、连输 3 局；点了才改，docs/go.md §1.5）：「棋逢对手」、指点、启蒙那一盘不提
    const giver = m.herColor === "black" ? "you" : "her";
    const gs = S.stats.go?.[String(size) as "9"];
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
    const g = S.goLive;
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
    const g = S.goLive;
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
    const g = S.goLive;
    if (!g || g.over || g.mode !== "guide" || g.intercepts >= (GO_INTERCEPTS[g.view.size] ?? 5)) return;
    if (m.turn !== g.view.moves.length + 1) return;
    g.intercepts++;
    g.hypo = m.cell;
    sayLine("confirm");
  }

  function goUndo(m: Extract<FromPage, { type: "undo" }>) {
    const g = S.goLive;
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
    const g = S.goLive;
    if (!g || g.over) return;
    if (m.phase === "dispute") sayLine("go-dispute");
    else if (m.phase === "resume") g.moments.passSaid = false;
  }

  function endGo(m0: GameEnd) {
    const g = S.goLive;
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
    S.stats = tally(S.stats, m);
    // 让子她提议：同一路数、同一难度、同一种让子连着的结果（「棋逢对手」、指点、启蒙那一盘、试探局不算）
    const gst = S.stats.go?.[String(g.view.size) as "9"];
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
    if (g.mode === "play" && m.level !== "easy" && !m.probe) cirra.games.record({ name: goStreakName(size), value: S.stats.go?.[String(size) as "9"]?.bestStreak ?? 0, better: "higher", unit: "局" });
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
    talk.round({ summary: roundSummary(summary(m, S.stats), extras), ...(records.current ? { recordId: records.current.id } : {}) });
    cirra.diary.count("棋枰");
    if (size === 9) sendPlan("go");
    sendLeft();
  }

  /** 下围棋时你在侧边栏说的、快捷问题（提示、为什么、这步怎么样）：有分析就照分析的事实回，只说档。 */
  function goAsk(m: Extract<FromPage, { type: "ask" }>) {
    const g = S.goLive;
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

  return { startGo, goMove, goPlyMsg, goConfirm, goUndo, goScore, endGo, goAsk };
}
