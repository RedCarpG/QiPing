// @ts-check
// 象棋游历里她怎么下（docs/board-games/journey-design.md §4.5，R3）：一关的引擎参数（梯子上的一级 web/rungs.js 的 XIANGQI，或者关主状态）+ 卡。
// 关主五种：较真、捉弄、急性子（照五子棋那三种的意思）+ R3 的护短、学你（镜中）。记仇是 R4。
// 每种 = 引擎参数 + 说话的 style + 一组台词（src/lines.ts 的 journey-boss-*）+ 带的规则。
// 不碰 DOM；页面切片跑（think.js），模拟、单测同步跑（now 用假的钟）。

import { Search } from "../xiangqi-engine.js";
import { JieqiSearch, jieqiView } from "../jieqi.js";
import { XIANGQI } from "../rungs.js";
import { DELTA, pickLike, xiangqiFeatures } from "../mimic.js";
import { fromOf, toOf } from "../xiangqi-rules.js";

/**
 * 关主（§4.5）。engine：rung 梯子上的一级；persona 换掉那一级的参数（急性子）；steady 不放水；trap 捉弄；guard 护短；mimic 学你。
 * rules：带的规则（二选一，种子定）；clockMs：你每步的限时（暂停时停表）；after / stage：几趟以后、到哪个阶段才有。
 */
export const XQ_BOSSES = [
  {
    id: "serious",
    name: "较真",
    engine: { rung: "X12", steady: true },
    rules: [],
    clockMs: 0,
    after: 0,
    stage: 0,
    plain: "认真下，不学你，不放水。话最少。",
    style: "关主「较真」：话最少，一句，不笑。主人走错只说一句；赢了也只一句。",
  },
  {
    id: "tease",
    name: "捉弄",
    engine: { rung: "X10", trap: true },
    rules: [["xFace", "xTwo"]],
    clockMs: 0,
    after: 0,
    stage: 0,
    plain: "差不多好的几步里挑陷阱：你最顺手的那一应会亏子。",
    style: "关主「捉弄」：说话带笑，逗他；他踩进陷阱时笑他一句，别说教。",
  },
  {
    id: "hasty",
    name: "急性子",
    engine: { rung: "X11", persona: { budgetMs: 300, margin: 10, pref: { kingOpp: 1.4, emptyCannon: 1.3, kingOwn: 0.8 } } },
    rules: [],
    clockMs: 40_000,
    after: 1,
    stage: 0,
    plain: "下得快、爱攻将；你每步 40 秒（暂停时停表）。",
    style: "关主「急性子」：急，短句，催他快点。",
  },
  {
    id: "guard",
    name: "护短",
    engine: { rung: "X12", guard: true },
    rules: [],
    clockMs: 0,
    after: 0,
    stage: 2,
    plain: "认真下；你要走大错时她拦你一次（「确定吗？」）。",
    style: "关主「护短」：话里嫌他，手上拦他。拦他时不软。",
  },
  {
    id: "mirror",
    name: "学你",
    engine: { rung: "X12", mimic: true },
    rules: [],
    clockMs: 0,
    after: 0,
    stage: 3,
    plain: "每一步都在差不多好的几步里挑最像你的：这是你的下法。",
    style: "关主「学你（镜中）」：「这是你的下法。……你自己破给我看。」淡一点，像照镜子。",
  },
];
export const xqBossById = (id) => XQ_BOSSES.find((b) => b.id === id) ?? null;

/** 梯子上的一级（X0–X14）；越界的夹到两头。 */
export function xqRungAt(k) {
  return XIANGQI[Math.max(0, Math.min(XIANGQI.length - 1, k))];
}
export const xqRungIndex = (id) => Math.max(0, XIANGQI.findIndex((r) => r.id === id));

/** 催子（卡 id 还是 xThink；以前叫「长考」）：她每步最多想多久。 */
export const THINK_MS = 500;
/** 捉弄：陷阱要让她多赚这么多分才算。 */
export const TRAP_GAIN = 250;
/** 护短：你这一步比最好的差这么多分（或者走完她 5 步内杀你）就拦。 */
export const GUARD_LOSS = 200;

/**
 * 她这一步的搜索（还没跑）。g：xq-level.js 的 XqLevelGame（轮到她）。opts：rng、now、budgetMs、rootMargin。
 * 暗哨翻出来以后、先走两步时从现在的局面起算（Game 的着法重放不出这两样）；别的时候把整局交过去（长将长捉照算）。
 */
export function makeXqSearch(g, engine, rules, opts = {}) {
  // 奇遇的揭棋（R5）：揭棋的引擎，只拿公开的局面（暗子只知道站在哪、还没露面的有哪些）
  if (g.jq) {
    const view = { ...jieqiView(g.game, g.jq), legal: g.herMoves0() };
    let ms = opts.budgetMs ?? engine.budgetMs;
    if (rules.think) ms = Math.min(ms ?? 1500, THINK_MS);
    return new JieqiSearch(view, engine.jq ?? "normal", { rng: opts.rng, now: opts.now, ...(ms != null ? { budgetMs: ms } : {}), ...(opts.maxDepth ? { maxDepth: opts.maxDepth } : {}) });
  }
  const rung = XIANGQI.find((r) => r.id === engine.rung) ?? XIANGQI[12];
  const plain = g.revealed === null && !g.twoLeft;
  const input = plain ? g.game : { fen: g.pos.fen(), legalMoves: () => g.herMoves0() };
  const persona = engine.persona ?? rung.persona ?? null;
  let budgetMs = opts.budgetMs ?? engine.budgetMs;
  if (rules.think) budgetMs = Math.min(budgetMs ?? persona?.budgetMs ?? 1500, THINK_MS);
  const s = new Search(input, rung.level ?? "normal", {
    persona,
    rng: opts.rng,
    now: opts.now,
    xr: g.xr,
    book: false,
    ...(budgetMs != null ? { budgetMs } : {}),
    ...(opts.maxDepth ? { maxDepth: opts.maxDepth } : {}),
    ...(opts.rootMargin != null ? { rootMargin: opts.rootMargin } : engine.mimic ? { rootMargin: DELTA.xiangqi } : engine.trap ? { rootMargin: 60 } : {}),
  });
  if (engine.steady) s.pickMargin = 0;
  return s;
}

/** 学你：搜完以后在差不多好的几步里挑最像你的（profile：插件推来的「你的样子」；没有就照搜的）。 */
export function mimicMove(g, best, profile) {
  if (!best || best.move < 0) return { move: best?.move ?? -1, mimic: false };
  const pos = g.pos;
  const nth = g.herMoves;
  return pickLike({
    cands: (best.scores ?? []).map((e) => ({ move: e.move, score: e.score })),
    engine: best.move,
    delta: DELTA.xiangqi,
    profile,
    featsOf: (mv) => xiangqiFeatures(pos, mv, nth),
    decisive: (top) => Math.abs(top) >= 1500,
  });
}

/**
 * 捉弄（§4.5）：在她差不多好的几步里（best.scores，和最好的差 60 分以内，前 4 个），挑一个「陷阱着」——
 * 你最顺手的那一应（只看两层时排第一的）走完以后，她再看三层能多赚 TRAP_GAIN 分以上。找不到回 null（照搜的）。
 */
export function xqTrap(g, best, opts = {}) {
  if (!best?.scores?.length) return null;
  const top = best.scores.slice().sort((a, b) => b.score - a.score);
  const base = top[0].score;
  const pos = g.pos.copy();
  for (const c of top.slice(0, 4)) {
    if (base - c.score > 60) break;
    pos.make(c.move);
    const yours = new Search({ fen: pos.fen() }, "hard", { xr: g.xr, book: false, maxDepth: 2, budgetMs: 1e9, now: opts.now, rng: () => 0.5 }).run();
    if (yours?.move >= 0 && pos.legalMoves().includes(yours.move)) {
      pos.make(yours.move);
      const hers = new Search({ fen: pos.fen() }, "hard", { xr: g.xr, book: false, maxDepth: 3, budgetMs: 1e9, now: opts.now, rng: () => 0.5 }).run();
      pos.unmake(yours.move);
      if (hers && hers.score - c.score >= TRAP_GAIN) {
        pos.unmake(c.move);
        return { move: c.move, trap: yours.move };
      }
    }
    pos.unmake(c.move);
  }
  return null;
}

/**
 * 护短：你要走 m（还没走）——它比最好的差多少。回 Search（页面切片跑），跑完用 guardVerdict 看拦不拦。
 * 根上把你这一步算准（exact），和最好的那一步比。
 */
export function guardSearch(g, m, opts = {}) {
  const input = g.revealed === null ? g.game : { fen: g.pos.fen(), legalMoves: () => g.game.legalMoves() };
  return new Search(input, "hard", { xr: g.xr, book: false, exact: [m], rootMargin: GUARD_LOSS + 50, rng: () => 0, budgetMs: opts.budgetMs ?? 600, ...(opts.now ? { now: opts.now } : {}), ...(opts.maxDepth ? { maxDepth: opts.maxDepth } : {}) });
}

/** 搜完了拦不拦：你这一步的分比最好的低 GUARD_LOSS 以上（含被杀）。回 null 或者 { loss, best }。 */
export function guardVerdict(best, m) {
  if (!best || best.move < 0 || best.move === m) return null;
  const mine = best.scores?.find((e) => e.move === m);
  const top = best.score;
  const loss = mine ? top - mine.score : GUARD_LOSS + 1;
  return loss >= GUARD_LOSS ? { loss, best: best.move } : null;
}

/** 着法的起止（页面画用）。 */
export const ends = (m) => [fromOf(m), toOf(m)];
