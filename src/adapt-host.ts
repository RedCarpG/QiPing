// 「跟着你」（docs/adaptive-level.md §3、§4）：水平分、换档、局后深算、水平突变她说的、定品（src/pin.ts）。
// src/level.ts 管算，这里管接线：开局前推计划、局中查要不要换档、局后记分和深算、升品时她说一句。
// 从 index.ts 的 activate() 里拆出来：各块都要的在 ctx（src/ctx.ts），别的从 deps 进来。

import type { PluginReactionLine } from "cirra-plugins-kit/api";

import { record as recordMemory } from "./ledger.js";

import { dropTalk } from "./talk-pace.js";
import * as after from "./aftermath.js";

import { PINS, debugStep, pinEvent, pinOf, pinTalk, settlePin } from "./pin.js";
import {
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
  type PastGame,
  type YourMove,
} from "./level.js";

import { foldTurn } from "./go-moments.js";
import { goStateText } from "./go-talk-text.js";

import { type XqLive, xqMoveFlags, xqYourMoves } from "./xiangqi.js";

import { xqRound, xqStateText, type XqView } from "./xiangqi-talk-text.js";

import { stateText, type Mode, shiftTalk } from "./talk-text.js";

import { GAMES, type Level, type AdaptGame } from "./consts.js";
import type { FromPage } from "./protocol.js";

import {
  goYourMoves,
  levelKind,
  ADAPT_CONFIG,
  countedUpTo,
  type AdaptLive,
  ADAPT_GAMES,
  yourMovesOf,
} from "./live.js";

import type { Ctx } from "./ctx.js";
import type { KeyMove, KeyPly } from "./aftermath.js";
export interface AdaptDeps extends Ctx {
  levels: LevelStore;
  /** 这一局开局时定的计划（哪一档、是不是试探局、指点）。 */
  plans: Partial<Record<AdaptGame, { rung: string; probe: boolean; first: boolean; guide: string | null }>>;
  /** 这一局记不记（不是重放、不是试着走的那一枝）。 */
  recording(): boolean;
  notes(): string[];
  xqNotes(): string[];
  xqView(x: XqLive): XqView;
  /** 深算完了的关键一手（src/aftermath-host.ts）。 */
  deepKey(recordId: string, plies: KeyPly[], unit: "手" | "步"): KeyMove | null;
}

export function createAdaptHost(d: AdaptDeps) {
  const { cirra, post, now, S, records, access, ledger, saveLedger, sendBond, sayLine, speak, levels, plans, recording, notes, xqNotes, xqView, deepKey } = d;
  const run = { first: 0, last: 0, games: 0 };
  /** 关窗、主线叫停：等着的深算不要了（页面那边自己停）。 */
  const forgetDeep = () => {
    deepPending = null;
  };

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
    if (S.xqLive && !S.xqLive.over && S.xqLive.adapt) return { kind: "xiangqi", a: S.xqLive.adapt, mine: xqYourMoves(S.xqLive), turns: S.xqLive.game.moves.length };
    if (S.live && !S.live.over && S.live.adapt) return { kind: "gomoku", a: S.live.adapt, mine: yourMovesOf(S.live.view), turns: S.live.view.moves.length };
    if (S.goLive && !S.goLive.over && S.goLive.adapt) return { kind: "go", a: S.goLive.adapt, mine: goYourMoves(S.goLive), turns: S.goLive.view.moves.length };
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
      const gl = S.goLive!;
      gl.view.adapt = { probe: true, raised: true };
      dropTalk(gl);
      const v = gl.view;
      speak({ kind: "moment", weight: "must", turn: foldTurn(v.moves.length, v.size), state: goStateText(v, { notes: notes() }), event, style, maxChars: 30, fallback }, { moment: true });
      return;
    }
    if (g.kind === "xiangqi") {
      const x = S.xqLive!;
      dropTalk(x);
      const v = xqView(x);
      speak({ kind: "moment", weight: "must", turn: xqRound(v, v.moves.length), state: xqStateText(v, { notes: xqNotes() }), event, style, maxChars: 30, fallback }, { moment: true });
      return;
    }
    const lv = S.live!;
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
    if (!S.prefs.debug.on) return;
    const step = debugStep(m.game, S.debugPin[m.game] ?? pinOf(levels.data, m.game), m.dir);
    if (!step) return;
    S.debugPin = { ...S.debugPin, [m.game]: step.rank };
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
    if ((S.live && !S.live.over) || (S.xqLive && !S.xqLive.over) || S.goLive) return;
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
    if (!run.games || S.gameStart - run.last > SLUMP.runGap) {
      run.first = S.gameStart;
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
      awaySaid: S.openedAway !== null,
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

  return { sendPlan, adaptCheck, rungUsed, dropDeep, forgetDeep, levelEnd, debugPinStep, takePin, deepResult, noteRun, shiftEnd };
}

export type AdaptHost = ReturnType<typeof createAdaptHost>;
