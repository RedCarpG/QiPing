// @ts-check
// 游历的一趟（docs/board-games/journey-design.md §4.1、§4.6、§4.7）：状态机，纯数据（JSON 存得下），插件存（src/journey.ts，journey.json）、页面画、模拟跑。
// 一趟：地图（map.js）→ 选一格 → 下棋的格是一关（题或者一盘，level.js），茶歇、棋摊是二选一 → 过了一关三选一拿卡 → … → 关主。
// 底子（docs/board-games/journey-cards-redesign.md §2，run.v = 2）：
//   干粮：一趟带 3 份（「险途」2 档起只带 1 份）。输一关吃一份、这一关从头再来（题不换）；吃完了这一趟到头。茶歇能补一份（不超过 3 份）。
//   出发先挑一张：开一趟先三选一拿一张起手卡（种子定），再上地图。
//   卡分「初 / 精」（run.fine 记磨过的；有第三级「化」的卡磨两次就在里面记两次，gradeOf 读第几级）；茶歇里挑一样：补一份干粮、磨一张卡、去一张卡、讨一次悔棋
//   （run.undos，最多攒 1 次：哪一关用都行，用了的那一关完了就没了；没用掉的那一关里它和卡「悔一手」一样起作用）。
//   赌注：进一关前可以背一张诅咒（种子定、亮出来，只管这一关，level.wager），过了三选一变四选一、必有少见的；输了照常吃一份干粮。
// 路数（同一篇 §3、§11，先做五子棋；也只在 v2 的一趟里）：
//   手上同一路的卡凑齐 3 张成路（madeWays），多一条那一路的规则（rules.js 的 wall / edge / grace）；三选一、出发那一次按路数偏（cards.js 的 pickOffer）。
//   蓄势（run.charge）：带着「蓄势」每过一道题攒一颗（磨过守关过了也攒），最多 2 颗；走进一盘时记到这一关上（level.charge，输了重来还在），
//   那一盘过了清零。
// 正在走的旧一趟（run.v = 1）照旧规矩走完：输一关这一趟结束，除非还有「再来一次」（每趟一次，茶歇、卡能多给）；茶歇二选一；没有赌注、起手卡。
// 「放弃这一关」= 这一趟结束。关和关之间不计时；一关里你下棋的时间（页面报，暂停、关小窗不算）加起来是这一趟用了多久。
// 每个函数回一份新的 run（不改传进来的），不合规矩抛 JourneyError（插件回页面一句、不存）。不碰 DOM。

import { BLACK, WHITE } from "../gomoku-rules.js";
import { START_BAG, swapIn } from "./bag.js";
import { CHARGE_MAX, HAND_MAX, REVEAL_STEPS, STONE_CARDS, canHone, cardById, maxGrade, clashes, offPool, pickOffer, rng, salt, shuffled, stallOffer, wagerOffer, waysMade } from "./cards.js";
import { BOSSES, bossById, rungAt, rungIndex } from "./her.js";
import { GO_MINUTES, LAYERS, ODD_WEIGHT, PLAYS, makeMap, nodeById } from "./map.js";
import { ODD_SKIES, journeySkies, oddLayers, oddsOfSky } from "./weather.js";
import { fitsSmall } from "./level.js";
import { SMALL_LIMIT, SMALL_RUNG, rulesOf } from "./rules.js";
import { XQ_BOSSES, xqBossById, xqRungAt } from "./xq-her.js";
import { xqRulesOf } from "./xq-rules.js";
import { GO_BOSSES, goBossById, goRungAt } from "./go-her.js";
import { goRulesOf } from "./go-rules.js";

export class JourneyError extends Error {}
/** @type {(why: string) => never} */
const fail = (why) => {
  throw new JourneyError(why);
};

/** 「险途」几档（§4.6；叫「她认真了」）：0 是照平常来；每档一条明着的规矩。 */
export const SERIOUS = [
  { n: 0, text: "照平常来。" },
  { n: 1, text: "关主多带一条规则。" },
  { n: 2, text: "只带 1 份干粮。" },
  { n: 3, text: "题难一档，局里她强一级。" },
  { n: 4, text: "每层多一个诅咒的机会。" },
  { n: 5, text: "关主全力以赴，而且她先下。" },
];
export const SERIOUS_MAX = 5;
/** 干粮：一趟带几份，也是最多几份；「险途」2 档起带几份。 */
export const RATIONS = 3;
export const RATIONS_SERIOUS = 1;
/** 茶歇讨来的悔棋最多攒几次。 */
export const UNDOS_MAX = 1;
/** 是不是新规矩的一趟（干粮、起手卡、磨、赌注）。 */
export const isV2 = (run) => (run?.v ?? 1) >= 2;
/** 棋袋的一趟（五子棋，v3 起）：带着一袋棋子。 */
export const isBag = (run) => Array.isArray(run?.bag);
const isStone = (id) => !!cardById(id)?.stone;
/**
 * 棋袋的一趟：每次三选一里有一样棋子（种子定）——换掉一张卡：先挑不带路数的，再挑和手上的卡不同路的，都没有换最后一张；诅咒不换。
 * 一张卡都没有（卡池是空的）就不出。
 */
function withStone(cards, seed, node, held = []) {
  if (!cards.length || cards.some(isStone)) return cards;
  const st = shuffled(STONE_CARDS.slice(), rng(salt(seed, `stone:${node}`)))[0];
  const out = cards.slice();
  const free = (id) => cardById(id)?.kind !== "curse";
  const mine = new Set(held.map((id) => cardById(id)?.way).filter(Boolean));
  let k = out.findIndex((id) => free(id) && !cardById(id)?.way);
  if (k < 0) k = out.findIndex((id) => free(id) && !mine.has(cardById(id)?.way));
  if (k < 0) k = out.findLastIndex(free);
  if (k >= 0) out[k] = st;
  return out;
}

/** 赌注赢了给几张。 */
const WAGER_CARDS = 4;
/** 赌注说好的是四张、必有一张少见的：手上的卡一多，卡池剩的就不够，拿棋子补（棋子可以重复拿）；没有少见的先补少见的那样。 */
function payWager(cards, seed, node) {
  const out = cards.slice();
  const more = shuffled(STONE_CARDS.slice(), rng(salt(seed, `wager-stone:${node}`))).filter((id) => !out.includes(id));
  const rare = (/** @type {string} */ id) => !!cardById(id)?.rare;
  if (!out.some(rare)) {
    const k = more.findIndex(rare);
    if (k >= 0) {
      const id = more.splice(k, 1)[0];
      if (out.length < WAGER_CARDS) out.push(id);
      else out[Math.max(0, out.findIndex(isStone))] = id;
    }
  }
  while (out.length < WAGER_CARDS && more.length) out.push(/** @type {string} */ (more.shift()));
  return out;
}

/** 每种棋的关主表。 */
export const bossesFor = (game) => (game === "xiangqi" ? XQ_BOSSES : game === "go" ? GO_BOSSES : BOSSES);
/** 一趟的关主（找不到用较真）。 */
export const runBoss = (run) =>
  run.game === "xiangqi" ? (xqBossById(run.boss.id) ?? XQ_BOSSES[0]) : run.game === "go" ? (goBossById(run.boss.id) ?? GO_BOSSES[0]) : (bossById(run.boss.id) ?? BOSSES[0]);
/** 「险途」1 档起关主多带的那一条从哪几张里挑（双方规则、诅咒）。 */
const EXTRA = { gomoku: ["rocks", "small", "blind", "yourRenju"], xiangqi: ["xFace", "xTwo", "xRook"], go: ["gFast", "gSmall", "gCaps"] };
const gameOf = (g) => (g === "xiangqi" || g === "go" ? g : "gomoku");

/**
 * 天气管奇遇以后，合天气的层奇遇格的权重，按险途几档（0–5）给（以前哪层都是 map.js 的 ODD_WEIGHT 0.8）。
 * 险途低的一趟开头晴天多、雨雾少，遇得上的层少，权重就高一点；每档都调到「这一趟地图上有奇遇格」和以前差不多（约 56%）。
 * bench/odd-sky-sim.mjs 量的（二分找的数、取整），前后的数在 gufeng-refs.md §5「第二步」。
 */
export const ODD_WEIGHT_SKY = Object.freeze({ gomoku: Object.freeze([4, 2, 1.7, 1.3, 1.2, 1]), xiangqi: Object.freeze([3.9, 1.9, 1.7, 1.2, 1.2, 1]) });
/** 这一档险途、这种棋，合天气的层奇遇格的权重。 */
export const oddWeightOf = (game, serious) => ODD_WEIGHT_SKY[game]?.[Math.max(0, Math.min(5, serious))] ?? ODD_WEIGHT;

/** 这一格那一层的天（levelSpec 用：奇遇是哪一种、说明里写什么天）。 */
const skyAtLayer = (run, layer) => journeySkies(run.seed, run.game ?? "gomoku", run.map.layers.length, run.serious ?? 0)[layer] ?? null;

/** 这一格的奇遇：合天气的那几种里挑（种子定）；旧一趟的奇遇格不合天气的，照以前对半挑、不写 met。 */
function oddPick(run, layer, coin, all) {
  const fit = oddsOfSky(run.game ?? "gomoku", skyAtLayer(run, layer));
  if (!fit.length) return { variant: all[Math.floor(coin * all.length)], met: null };
  const variant = fit[Math.floor(coin * fit.length)];
  return { variant, met: ODD_SKIES[variant].met };
}

/**
 * 开一趟。o：game（gomoku · xiangqi · go，默认五子棋）、seed、serious（0–5）、pool（解锁了的卡）、bosses（解锁了的关主状态 id）、
 * odd（奇遇格解锁了没有；象棋的奇遇是揭棋小局，R5）、at（开始的时间）、
 * grudge（围棋：插件从「旧事」里找到的那一盘「仇」摆好的局面；有它关主才可能是「记仇」、卡「旧账」才会出现）。
 */
export function newRun(o) {
  const game = gameOf(o.game);
  const seed = o.seed >>> 0;
  const serious = Math.max(0, Math.min(SERIOUS_MAX, Math.floor(o.serious ?? 0)));
  // 天气管奇遇（gufeng-refs.md §5 第二步）：奇遇格只放在遇得上的那几层（weather.js 的 ODD_SKIES），权重调高补回来
  const oddAt = oddLayers(journeySkies(seed, game, LAYERS, serious), game);
  const map = makeMap(seed, { odd: game !== "go" && !!o.odd, ...(game === "go" ? { minutes: GO_MINUTES } : {}), oddAt, oddWeight: oddWeightOf(game, serious) });
  const r = rng(salt(seed, "boss"));
  const list = bossesFor(game);
  const grudge = game === "go" && o.grudge ? o.grudge : null;
  // 只有围棋的关主有 grudge（记仇），别的棋这一项总是空的
  const byId = (id) => list.find((b) => b.id === id && (!(/** @type {{ grudge?: unknown }} */ (b).grudge) || grudge)) ?? null;
  const bosses = (o.bosses?.length ? o.bosses : ["serious", "tease"]).filter((id) => byId(id));
  const boss = byId(bosses[Math.floor(r() * bosses.length)]) ?? list[0];
  // 关主带的规则：捉弄二选一（种子定）；「险途」1 档起多带一条（双方规则里挑一条，种子定、不和别的冲突）
  const rules = [];
  for (const group of boss.rules) rules.push(group[Math.floor(r() * group.length)]);
  let extra = null;
  if (serious >= 1) {
    extra = shuffled(EXTRA[game].filter((id) => !rules.includes(id)), r)[0] ?? null;
    if (extra) rules.push(extra);
  }
  // 旧账：要有一盘「仇」，关主已经是记仇了也不给
  // 一次性的小帮手、「再来一次」不在卡池里了（老存档的卡池里就算有也滤掉）
  const pool = (o.pool ?? []).filter((id) => !offPool(id) && (id !== "grudge" || (grudge && boss.id !== "grudge")));
  // 棋袋（五子棋）：带着一袋棋子出发
  const bag = game === "gomoku" ? START_BAG.slice() : null;
  // 出发先挑一张（种子定；不出诅咒；只在奇遇起作用的卡要地图上有奇遇格才出）。卡池空的话直接上地图
  const hasOdd = map.layers.some((l) => l.some((n) => n.type === "odd"));
  const first0 = pickOffer({ seed, node: "start", pool: pool.filter((id) => hasOdd || !oddOnly(id)), held: [], ways: true });
  const first = bag ? withStone(first0, seed, "start") : first0;
  return {
    v: bag ? 3 : 2,
    ...(bag ? { bag } : {}),
    game,
    seed,
    serious,
    pool,
    ...(grudge ? { grudge } : {}),
    startedAt: o.at ?? 0,
    playMs: 0,
    map,
    boss: { id: boss.id, rules, extra },
    at: null,
    path: [],
    phase: first.length ? "pick" : "map",
    cards: [],
    fine: [],
    retries: 0,
    rations: serious >= 2 ? RATIONS_SERIOUS : RATIONS,
    undos: 0,
    charge: 0,
    level: null,
    offer: first.length ? { kind: "pick", cards: first, start: true } : null,
    passed: [],
    bonus: false,
    usedPuzzles: [],
    usedUndo: false,
    lastBoard: null,
    end: null,
  };
}

/** 现在能走哪几格（地图上亮的）。 */
export function choices(run) {
  if (run.phase !== "map" || run.end) return [];
  if (run.at === null) return [run.map.layers[0][0].id];
  return nodeById(run.map, run.at)?.next ?? [];
}

const clone = (run) => JSON.parse(JSON.stringify(run));

/** 这一格是几层（0–5）。 */
const layerOf = (id) => Number(String(id).split("-")[0]);

/** 这种关里这张诅咒起不起作用（赌注不给白拿的）：题 / 一盘；象棋的揭棋只认揭棋的卡；奇遇本来就带的那条不算。 */
function curseFits(id, spec) {
  const a = cardById(id)?.applies ?? [];
  if (spec.odd === "jieqi") return a.includes("odd");
  if (spec.odd === "renju" && id === "yourRenju") return false;
  if (spec.odd === "blind" && id === "blind") return false;
  return a.includes(spec.type === "puzzle" ? "puzzle" : "game");
}

/**
 * 赌注：走到 id 这一格前能背的那一张诅咒（种子定，亮给你看）；没有回 null。下棋的格才有（关主那关没有：过了没有卡可拿），旧一趟没有。
 */
export function wagerFor(run, id) {
  if (!isV2(run) || !choices(run).includes(id)) return null;
  const node = nodeById(run.map, id);
  if (!node || !PLAYS.has(node.type) || node.type === "boss") return null;
  const spec = levelSpec(run, node, run.game === "xiangqi" ? {} : []);
  return wagerOffer({ seed: run.seed, node: id, pool: poolAhead(run, id), held: run.cards, fits: (c) => curseFits(c, spec) });
}

/**
 * 走到一格：下棋的格开一关（level：{ node, attempt, spec, log: [], puzzle: null, ms: 0, wager }），茶歇摆三样、棋摊摆出二选一。
 * bank：题库（挑题用，插件那边的）。opts.wager：这一关下赌注（背 wagerFor 给的那张诅咒）。
 */
export function choose(run0, id, bank = [], opts = {}) {
  if (!choices(run0).includes(id)) fail("这一格现在走不到");
  const run = clone(run0);
  // 上面查过这一格走得到，图上一定有
  const node = /** @type {import("./map.js").MapNode} */ (nodeById(run.map, id));
  run.at = id;
  run.path.push(id);
  if (node.type === "tea") {
    run.phase = "tea";
    run.offer = { kind: "tea" };
    return run;
  }
  if (node.type === "stall") {
    const s = stallOffer({ seed: run.seed, node: id, pool: poolAhead(run, id), held: run.cards });
    run.phase = "stall";
    run.offer = s ? { kind: "stall", ...s } : { kind: "stall", curse: null, choices: [] };
    return run;
  }
  const wager = opts.wager ? wagerFor(run0, id) : null;
  if (opts.wager && !wager) fail("这一关没有赌注可下");
  run.phase = "level";
  run.offer = null;
  run.level = { node: id, attempt: 1, spec: levelSpec(run, node, bank, wager), log: [], puzzle: null, ms: 0, ...(wager ? { wager } : {}) };
  // 蓄势攒的子：这一盘开局摆上（记在这一关上，输了重来还在；过了才清零）
  if (run.game === "gomoku" && run.level.spec.type !== "puzzle" && (run.charge ?? 0) > 0 && run.cards.includes("charge")) run.level.charge = run.charge;
  // 象棋的局、守用的题库局面：这一趟不再用
  if (run.level.spec.from && !run.usedPuzzles.includes(run.level.spec.from)) run.usedPuzzles.push(run.level.spec.from);
  return run;
}

/** 只在奇遇格起作用的卡（揭棋那三张）。 */
function oddOnly(id) {
  const a = cardById(id)?.applies;
  return !!a && a.length === 1 && a[0] === "odd";
}

/** 只在奇遇格起作用的卡：从 from 往上走还碰得到奇遇格才出（三选一、棋摊）。 */
export function poolAhead(run, from) {
  if (!run.pool.some(oddOnly)) return run.pool;
  const seen = new Set();
  let odd = false;
  const walk = (id) => {
    if (seen.has(id) || odd) return;
    seen.add(id);
    const n = nodeById(run.map, id);
    if (!n) return;
    if (n.type === "odd" && id !== from) odd = true;
    for (const k of n.next) walk(k);
  };
  walk(from);
  return odd ? run.pool : run.pool.filter((id) => !oddOnly(id));
}

/** 这一关起作用的卡（手上的 + 关主带的 + 这一关下的赌注）。 */
export function activeCards(run) {
  const node = run.level ? nodeById(run.map, run.level.node) : null;
  // 茶歇讨来的那一次悔棋：还没用掉时和卡「悔一手」一样起作用（不占位置）
  const more = [...(node?.type === "boss" ? run.boss.rules : []), ...(run.level?.wager ? [run.level.wager] : []), ...((run.undos ?? 0) > 0 ? ["undo"] : [])];
  return more.length ? [...new Set([...run.cards, ...more])] : run.cards.slice();
}

/** 手上磨过（至少「精」）的卡。关主带的、赌注的那张都是「初」。磨了两次的（「化」）在里面出现两次，includes 照样是「至少精」。 */
export const fineCards = (run) => (run.fine ?? []).filter((id) => run.cards.includes(id));

/** 手上这张卡是第几级：0 初 · 1 精 · 2 化（run.fine 里记了几次；旧存档每张最多一次）。不在手上回 0。 */
export function gradeOf(run, id) {
  if (!run?.cards?.includes(id)) return 0;
  return Math.min(maxGrade(id), (run.fine ?? []).filter((x) => x === id).length);
}

/** 手上成了的路（路数的 id）。只有新规矩的一趟算；关主带的、赌注背的不算。 */
export const madeWays = (run) => (isV2(run) ? waysMade(run.cards) : []);
/** 成路、蓄势给规则模块的那几样。 */
const wayOpts = (run) => (isV2(run) ? { hand: run.cards, charge: run.level?.charge ?? 0 } : {});

/** 这一关的规则（rules.js）：手上的卡 + 关主带的；奇遇的连珠局你执黑受禁手。 */
export function levelRules(run) {
  const spec = run.level.spec;
  const fine = fineCards(run);
  if (run.game === "go") return goRulesOf(activeCards(run), { you: spec.you ?? GO_BLACK, type: spec.type, seed: run.seed, node: run.level.node, fresh: !spec.start, fine });
  if (run.game === "xiangqi") return xqRulesOf(activeCards(run), { you: spec.type === "puzzle" ? RED : spec.you, type: spec.type, seed: run.seed, node: run.level.node });
  const you = spec.type === "puzzle" ? null : spec.you;
  const r = rulesOf(activeCards(run), { you: you ?? BLACK, type: spec.type, seed: run.seed, node: run.level.node, fine, ...wayOpts(run) });
  if (spec.odd === "renju") r.renju = true;
  return r;
}

/** 题的规则：你是攻方（题里写着谁走）。 */
export function puzzleRules(run, p) {
  if (run.game === "go") return goRulesOf(activeCards(run), { you: p?.you ?? GO_BLACK, type: "puzzle", seed: run.seed, node: run.level.node, fine: fineCards(run) });
  if (run.game === "xiangqi") return xqRulesOf(activeCards(run), { you: RED, type: "puzzle", seed: run.seed, node: run.level.node });
  const you = p.turn === "w" ? WHITE : BLACK;
  return rulesOf(activeCards(run), { you, type: "puzzle", seed: run.seed, node: run.level.node, fine: fineCards(run), ...wayOpts(run) });
}

/**
 * 一关是什么（种子 + 格定，同一关重来一样）：
 *   题：tier（1–5）、candidates（按种子排好的几道题，页面按顺序再证，用第一道证得过的）；
 *   一盘：you、limit（你最多下几手要赢）或 survive（守住几手）、setup（开局摆的子）、engine（梯子上的一级 / 关主）、fade（盲下）、variant。
 * 层越高越难（§4.1「难度往上走」）；精英难一档；「险途」3 档起再难一档。
 */
/**
 * @param {any} run
 * @param {any} node
 * @param {any} [bank]
 * @param {string | null} [wager]
 */
export function levelSpec(run, node, bank = [], wager = null) {
  if (run.game === "go") return goLevelSpec(run, node, Array.isArray(bank) ? bank : []);
  if (run.game === "xiangqi") return xqLevelSpec(run, node, Array.isArray(bank) ? {} : bank, wager);
  const spec = gomokuLevelSpec(run, node, bank, wager);
  // 棋袋的一趟：一盘带着这一趟的袋子（level.js 拿它抽子；限的手数变成袋子最少有几颗）
  return spec.type === "game" && isBag(run) ? { ...spec, bag: run.bag.slice() } : spec;
}

/** 五子棋的一关。 */
function gomokuLevelSpec(run, node, bank, wager) {
  const layer = node.layer;
  const hard = run.serious >= 3 ? 1 : 0;
  const ramp = isV2(run);
  const r = rng(salt(run.seed, `level:${node.id}`));
  const small = run.cards.includes("small") || wager === "small" || (node.type === "boss" && run.boss.rules.includes("small"));
  // 题：开局、题格、精英（精英一半是题一半是局，种子定）
  const elitePuzzle = node.type === "elite" && r() < 0.5;
  if (node.type === "start" || node.type === "puzzle" || elitePuzzle) {
    const base = (ramp ? PUZZLE_TIER : PUZZLE_TIER_V1)[layer] ?? 3;
    const tier = Math.min(5, base + (node.type === "elite" ? 1 : 0) + hard);
    return { type: "puzzle", elite: node.type === "elite", tier, candidates: puzzleCandidates(run, tier, bank, r, small) };
  }
  // 一盘
  if (node.type === "boss") {
    const boss = bossById(run.boss.id) ?? BOSSES[0];
    const full = run.serious >= 5;
    return {
      type: "game",
      boss: boss.id,
      // 「较真」不带路数，新规矩的一趟里换成她先下（第 4 步）；「险途」5 档起关主都是她先下
      you: full || (ramp && boss.first) ? WHITE : BLACK,
      limit: 30 + (small ? SMALL_LIMIT : 0),
      setup: [],
      engine: full ? { ...boss.engine, rung: "G8" } : { ...boss.engine },
      clockMs: boss.clockMs,
      // 关主带的路数（只管新规矩的一趟；旧一趟照旧规矩走完）
      ...(isV2(run) && boss.way ? { herWay: boss.way } : {}),
    };
  }
  if (node.type === "defend") {
    // 守：她执黑、开局给她两子（天元和斜着的一颗），你先应；守住 12 手不输（新规矩的一趟后两层她再强一级、要守 14 手）
    const up = ramp && layer >= RAMP_FROM ? 1 : 0;
    return { type: "game", defend: true, you: WHITE, survive: 12 + 2 * up, setup: [[112, BLACK], [128, BLACK]], engine: { rung: rungAt(3 + Math.floor(layer / 2) + up + hard).id, attack: 1.3 } };
  }
  if (node.type === "odd") {
    // 奇遇（§4.2）：连珠禁手局（你执黑受禁手、她不受）或者盲下（15 手后子都淡掉）
    // 天气管奇遇：起雾是盲下、下雨是连珠禁手局（weather.js 的 ODD_SKIES）；met 是说明里写的那样天
    const { variant, met } = oddPick(run, layer, r(), ["renju", "blind"]);
    return { type: "game", odd: variant, ...(met ? { met } : {}), you: BLACK, limit: 25, setup: [], engine: { rung: rungAt(3 + hard).id }, ...(variant === "blind" ? { fade: 15 } : {}) };
  }
  // 局、精英的局：你执黑，20 手内赢（精英她强两级）；新规矩的一趟第 4、5 层她强一两级、她先下（你执白）
  const k = (ramp ? GAME_RUNG : GAME_RUNG_V1)[layer] + (node.type === "elite" ? 2 : 0) + hard;
  const white = ramp && layer >= RAMP_FROM;
  return { type: "game", elite: node.type === "elite", you: white ? WHITE : BLACK, limit: 20 + (small ? SMALL_LIMIT : 0), setup: [], engine: { rung: rungAt(k - (small ? SMALL_RUNG : 0)).id } };
}

/**
 * 五子棋难度的坡（第 4 步重调，docs/board-games/journey-cards-redesign.md §13；口径 §7 第 3 条：第 4、5 层和关主按「带着一条成路」
 * 定到业余 50–60%，整趟 30–50%）。按层（0–5）：局她在梯子上第几级、题第几档。只管新规矩的一趟（v2）；旧一趟（v1）照 _V1 的走完。
 * RAMP_FROM：从第几层（0 起）的局起她先下、你执白，守她强一级、多守 2 手。
 */
export const GAME_RUNG = [2, 2, 3, 6, 7, 7];
export const GAME_RUNG_V1 = [2, 2, 3, 4, 5, 5];
export const PUZZLE_TIER = [1, 1, 2, 3, 4, 4];
export const PUZZLE_TIER_V1 = [1, 1, 2, 2, 3, 3];
export const RAMP_FROM = 3;

/** 一档里挑几道题（种子洗过、这一趟用过的不要、小盘时摆不下的不要），页面按顺序证。 */
function puzzleCandidates(run, tier, bank, r, small) {
  const ok = (p) => !run.usedPuzzles.includes(p.id) && (!small || fitsSmall(p));
  let pool = bank.filter((p) => p.level === tier && ok(p));
  // 第 5 档只有一道：不够就从第 4 档里挑 6 手以上的补
  if (pool.length < 6) pool = pool.concat(bank.filter((p) => p.level === tier - 1 && p.n >= 6 && ok(p)));
  if (!pool.length) pool = bank.filter(ok);
  return shuffled(pool, r).slice(0, 8);
}

// ── 象棋（R3）─────────────────────────────

const RED = 0;
const XQ_BLACK = 1;

/**
 * 象棋的一关（§4.2 象棋那一列）。bank：{ mate, hold, play }（三份题库）。
 *   题：几步杀，第 1–6 层 1、2、2、3、4、4 步（§4.1「1 → 5 步杀」），精英多一步，「险途」3 档起再多一步，最多 5；
 *   局：从题库「你占优」的局面接着下（你执红），limit 步内赢；她用梯子上的一级（层越高越强，精英再强两级）；
 *   守：从守题的残局，你守 n 个回合不被杀；她攻，梯子上的一级跟着层走；
 *   关主：占优最少的那几档局面，30 步内赢；「险途」5 档她全力（X14）而且她先走。
 */
function xqLevelSpec(run, node, bank, wager) {
  const layer = node.layer;
  const hard = run.serious >= 3 ? 1 : 0;
  const r = rng(salt(run.seed, `level:${node.id}`));
  const elitePuzzle = node.type === "elite" && r() < 0.5;
  if (node.type === "start" || node.type === "puzzle" || elitePuzzle) {
    const base = [1, 2, 2, 3, 4, 4][layer] ?? 4;
    const tier = Math.min(5, base + (node.type === "elite" ? 1 : 0) + hard);
    return { type: "puzzle", elite: node.type === "elite", tier, candidates: xqCandidates(run, (bank.mate ?? []).filter((p) => p.n === tier), r) };
  }
  // 这一关带着「让她一车」：只挑她多了车你还赢得了的局面（题库里的 rook）；这一档没有就往容易的一档找
  const rook = run.cards.includes("xRook") || wager === "xRook" || (node.type === "boss" && !!run.boss?.rules.includes("xRook"));
  const pickFrom = (list, levels) => {
    const fair = (/** @type {number[]} */ ls) => list.filter((p) => p.rook && ls.includes(p.level));
    for (let down = 0; rook && down < 5; down++) {
      const ok = fair(levels.map((l) => l - down));
      const fresh = ok.filter((p) => !run.usedPuzzles.includes(p.id));
      const from = fresh.length ? fresh : down === 4 || !fair(levels.map((l) => l - down - 1)).length ? ok : [];
      if (from.length) return from[Math.floor(r() * from.length)];
    }
    const pool = list.filter((p) => levels.includes(p.level) && !run.usedPuzzles.includes(p.id));
    const all = pool.length ? pool : list.filter((p) => levels.includes(p.level));
    return all.length ? all[Math.floor(r() * all.length)] : (list[0] ?? null);
  };
  const withRook = (/** @type {any} */ p) => (rook ? { rook: p?.rook ?? [] } : {});
  if (node.type === "boss") {
    const boss = runBoss(run);
    const full = run.serious >= 5;
    const p = pickFrom(bank.play ?? [], [4, 5]);
    return {
      type: "game",
      boss: boss.id,
      you: RED,
      fen: p?.fen ?? FALLBACK_PLAY,
      from: p?.id ?? null,
      ...withRook(p),
      limit: 30,
      herFirst: full,
      engine: full ? { ...boss.engine, rung: "X14", persona: undefined } : { ...boss.engine },
      clockMs: boss.clockMs,
    };
  }
  if (node.type === "defend") {
    const p = pickFrom(bank.hold ?? [], [Math.min(5, Math.max(1, layer + hard)), Math.min(5, layer + hard + 1)]);
    return { type: "game", defend: true, you: RED, fen: p?.fen ?? FALLBACK_HOLD, from: p?.id ?? null, ...withRook(p), survive: p?.n ?? 8, engine: { rung: xqRungAt(6 + layer + 2 * hard).id } };
  }
  if (node.type === "odd") {
    // 奇遇（§4.2「揭棋小局」，R5）：一盘揭棋，你执红先走；limit 步内将死她，或者走满 limit 步时吃的子比她多 lead 分以上。
    // 她用揭棋的引擎（web/jieqi.js，不偷看）：第 2–3 层手下留情，再往上（和「险途」3 档起）认真
    return {
      type: "game",
      odd: "jieqi",
      // 天气管奇遇：下雨的一层才有；met 只记在 spec 里、界面不写；旧一趟不合天气的奇遇格不写
      ...(oddPick(run, layer, 0, ["jieqi"]).met ? { met: "rain" } : {}),
      you: RED,
      fen: null,
      jieqi: { seed: salt(run.seed, `jieqi:${node.id}`), lead: JQ_LEAD },
      limit: JQ_LIMIT,
      engine: { rung: xqRungAt(4).id, jq: layer >= 3 || hard ? "normal" : "easy" },
    };
  }
  // 局、精英的局：你执红，从占优的局面接着下（层越高占优越少）
  const tier = Math.min(5, [1, 1, 2, 3, 4, 4][layer] + (node.type === "elite" ? 1 : 0) + hard);
  const p = pickFrom(bank.play ?? [], [tier]);
  const k = [4, 4, 5, 6, 7, 7][layer] + (node.type === "elite" ? 2 : 0) + 2 * hard;
  return { type: "game", elite: node.type === "elite", you: RED, fen: p?.fen ?? FALLBACK_PLAY, from: p?.id ?? null, ...withRook(p), limit: 25, engine: { rung: xqRungAt(k).id } };
}

/** 奇遇的揭棋：你走几步、要领先几分（车 9、马 4、炮 4.5、士象 2、兵 1；模拟定的，README「揭棋」）。 */
export const JQ_LIMIT = 20;
export const JQ_LEAD = 3;

/** 题库空着时（页面上算赌注时没带题库）用的局面：车马对单士、士对车。 */
const FALLBACK_PLAY = "3k5/4a4/9/9/9/9/9/9/4N4/R3K4 w - - 0 1";
const FALLBACK_HOLD = "4k4/9/9/9/9/9/9/4r4/4A4/3AK4 w - - 0 1";

/** 一档里挑几道杀题（种子洗过、这一趟用过的不要），页面按顺序证。 */
function xqCandidates(run, list, r) {
  const pool = list.filter((p) => !run.usedPuzzles.includes(p.id));
  return shuffled(pool.length ? pool : list, r).slice(0, 8);
}

// ── 围棋（R4）─────────────────────────────

const GO_BLACK = 1;
const GO_WHITE = 2;

/**
 * 围棋的一关（§4.2 围棋那一列）。bank：死活题库（go-life.json）。
 *   题：死活（杀或活），第 1–6 层 1、1、2、3、4、4 档（§4.1「1 → 5 手深」，档以深度为主），精英多一档，「险途」3 档起再多一档；
 *   守：救活一块（只挑活题），第 1–6 层 1、1、2、2、3、3 档；
 *   局：9 路你执黑、贴 7.5 目，赢 margin 目以上（层越高要赢得越多），她用梯子上的一级（层越高越强，精英再强两级）；
 *   关主：9 路赢下来就行，她是关主那一级；「记仇」从那盘的转折点接着下；「险途」5 档她执黑先下（你执白）。
 */
function goLevelSpec(run, node, bank) {
  const layer = node.layer;
  const hard = run.serious >= 3 ? 1 : 0;
  const r = rng(salt(run.seed, `level:${node.id}`));
  const elitePuzzle = node.type === "elite" && r() < 0.5;
  const fresh = (list) => {
    const pool = list.filter((p) => !run.usedPuzzles.includes(p.id));
    return shuffled(pool.length ? pool : list, r).slice(0, 8);
  };
  if (node.type === "start" || node.type === "puzzle" || elitePuzzle) {
    const base = [1, 2, 3, 3, 4, 5][layer] ?? 5;
    const tier = Math.min(5, base + (node.type === "elite" ? 1 : 0) + hard);
    return { type: "puzzle", elite: node.type === "elite", tier, candidates: fresh(bank.filter((p) => p.level === tier)) };
  }
  if (node.type === "defend") {
    const tier = Math.min(5, ([1, 2, 2, 3, 3, 4][layer] ?? 4) + hard);
    let list = bank.filter((p) => p.level === tier && p.goal === "live");
    if (!list.length) list = bank.filter((p) => p.goal === "live");
    return { type: "puzzle", defend: true, tier, candidates: fresh(list) };
  }
  if (node.type === "boss") {
    const boss = runBoss(run);
    if (boss.id === "grudge" && run.grudge) {
      const g = run.grudge;
      return { type: "game", boss: boss.id, you: g.you, size: 9, komi: g.komi, start: g.start, margin: 0.5, rec: g.rec ?? null, engine: { ...boss.engine }, clockMs: boss.clockMs };
    }
    const full = run.serious >= 5;
    return {
      type: "game",
      boss: boss.id,
      you: full ? GO_WHITE : GO_BLACK,
      size: 9,
      komi: GO_BOSS_KOMI,
      hc: 0,
      margin: 0.5,
      engine: full ? { ...boss.engine, rung: "Go13", fast: false } : { ...boss.engine },
      clockMs: boss.clockMs,
    };
  }
  // 局、精英的局：你执黑，赢 margin 目以上
  const k = ([3, 3, 4, 5, 6, 6][layer] ?? 6) + (node.type === "elite" ? 2 : 0) + 2 * hard;
  const margin = ([0.5, 0.5, 2, 3, 5, 5][layer] ?? 5) + (node.type === "elite" ? 2 : 0);
  return { type: "game", elite: node.type === "elite", you: GO_BLACK, size: 9, komi: GO_GAME_KOMI, hc: 0, margin, engine: { rung: goRungAt(k).id } };
}

/** 局、关主的贴目（白贴）：模拟定的（README「围棋游历的模拟」）。关主那盘她只贴 2.5 目（她是关主，梯子上高一截）。 */
export const GO_GAME_KOMI = 7.5;
export const GO_BOSS_KOMI = 2.5;

/**
 * 页面在一关开头证过、用的那道题（id 要在候选里）。
 * replace：定过的那道带着现在的卡证不过了（插件证过），换成这一道，那道下到一半的作废。
 * 换了题，在那道上用过的解局也作废（标的是那道的正解）：卡还回手上、级照旧，新的这道要标再用一次。
 */
export function setPuzzle(run0, id, { replace = false } = {}) {
  const run = clone(run0);
  if (run.phase !== "level" || run.level.spec.type !== "puzzle") fail("不是题");
  if (!run.level.spec.candidates.some((p) => p.id === id)) fail("不是这一关的题");
  const other = run.level.puzzle && run.level.puzzle !== id;
  if (other && run.level.log.length && !replace) fail("已经在做另一道了");
  if (other) {
    run.level.log = [];
    const rv = run.level.reveal;
    if (rv) {
      delete run.level.reveal;
      // 用的时候拿掉了，手上那格还空着（一关里不进新卡）；满了就不还
      if (!run.cards.includes("jieju") && run.cards.length < HAND_MAX) {
        run.cards.push("jieju");
        const grade = Math.max(0, REVEAL_STEPS.indexOf(rv.steps));
        if (grade) run.fine = [...(run.fine ?? []), ...Array(grade).fill("jieju")];
      }
    }
  }
  run.level.puzzle = id;
  if (!run.usedPuzzles.includes(id)) run.usedPuzzles.push(id);
  return run;
}

/** 一关下到哪了（页面每一手报：事件、这一关用了多久）。关了再开照这个回到同一手。 */
export function progress(run0, { log, ms }) {
  if (run0.phase !== "level") fail("不在一关里");
  const run = clone(run0);
  run.level.log = log;
  run.level.ms = Math.max(run.level.ms, ms | 0);
  return run;
}

/**
 * 一关完了。result：win | lose。插件先核过（judge）。过了：精英、普通格摆三选一（下了赌注的四选一、必有少见的；关主过了这一趟就打通了）；
 * 输了：吃一份干粮，还有就停在 failed（重来或者到此为止），吃完了就结束。旧一趟（v1）：还有「再来一次」停在 failed，没有就结束。
 * info：{ usedUndo, board（终局，茶歇时能看） }。
 */
export function finishLevel(run0, result, info = {}) {
  if (run0.phase !== "level") fail("不在一关里");
  const run = clone(run0);
  // 正在下的这一关一定在图上
  const node = /** @type {import("./map.js").MapNode} */ (nodeById(run.map, run.level.node));
  run.playMs += run.level.ms;
  if (info.usedUndo) run.usedUndo = true;
  // 茶歇讨来的那一次：这一关用了就没了（手上有卡「悔一手」的旧一趟不走这里：undos 没有）
  if (info.usedUndo && (run.undos ?? 0) > 0) run.undos--;
  if (info.board) run.lastBoard = { node: node.id, type: node.type, cells: info.board, result, moves: info.moves ?? 0 };
  if (result === "win") {
    const wager = run.level.wager ?? null;
    // 蓄势：用掉的清零；过了一道题攒一颗（磨过：守关过了也攒），最多 CHARGE_MAX 颗
    if (run.game === "gomoku" && isV2(run)) {
      const spec = run.level.spec;
      if (run.level.charge) run.charge = 0;
      if (run.cards.includes("charge") && (spec.type === "puzzle" || (spec.defend && (run.fine ?? []).includes("charge")))) run.charge = Math.min(CHARGE_MAX, (run.charge ?? 0) + 1);
    }
    run.passed.push({ node: node.id, type: node.type, ms: run.level.ms, attempt: run.level.attempt, ...(wager ? { wager } : {}) });
    run.level = null;
    if (node.type === "boss") return endRun(run, "clear");
    const curse = Math.min(0.6, [0, 0.1, 0.2, 0.3, 0.4, 0][node.layer] + (run.serious >= 4 ? 0.25 : 0));
    const cards0 = pickOffer({ seed: run.seed, node: node.id, pool: poolAhead(run, node.id), held: run.cards, rare: node.type === "elite" || run.bonus || !!wager, curse, n: wager ? 4 : 3, ways: isV2(run) });
    const withOne = isBag(run) ? withStone(cards0, run.seed, node.id, run.cards) : cards0;
    const cards = wager && isBag(run) ? payWager(withOne, run.seed, node.id) : withOne;
    run.bonus = false;
    run.phase = "pick";
    run.offer = { kind: "pick", cards, ...(wager ? { wager: true } : {}) };
    return run;
  }
  if (isV2(run)) {
    // 吃一份干粮；还有就能重来
    run.rations = Math.max(0, (run.rations ?? 0) - 1);
    if (run.rations > 0) {
      run.phase = "failed";
      return run;
    }
  } else if (run.retries > 0) {
    run.phase = "failed";
    return run;
  }
  run.level = null;
  return endRun(run, "fail");
}

/** 这一关从头再来（题不换、赌注还背着）。干粮在输的那一下已经吃了；旧一趟（v1）用掉一次「再来一次」。 */
export function retry(run0) {
  if (run0.phase !== "failed") fail("现在不是重来的时候");
  if (isV2(run0) ? (run0.rations ?? 0) <= 0 : run0.retries <= 0) fail(isV2(run0) ? "干粮已用完" : "没有「再来一次」了");
  const run = clone(run0);
  if (!isV2(run)) run.retries--;
  run.phase = "level";
  run.level = { ...run.level, attempt: run.level.attempt + 1, log: [], ms: 0 };
  return run;
}

/** 这一趟结束：clear 打通 · fail 输了 · quit 放弃。 */
export function endRun(run0, why, at) {
  const run = run0.end ? run0 : clone(run0);
  if (run.end) return run;
  // 一关下到一半放弃：这一关用的时间也算上（下完的关在 finishLevel 里已经算了）
  if (run.level && run.phase === "level") run.playMs += run.level.ms;
  run.end = { why, at: at ?? null, layer: run.at ? layerOf(run.at) : 0, levels: run.passed.filter((p) => PLAYS.has(p.type)).length };
  run.phase = "end";
  run.offer = null;
  return run;
}

/**
 * 三选一拿一张（null 都不要；出发那一次、下了赌注的四选一也是这个）。满 5 张时要先扔一张（drop）。诅咒拿了：下一次三选一必有一张少见的。
 * 「再来一次」（旧一趟）拿了就加一次、不占位置。
 */
export function pick(run0, id, drop = null) {
  if (run0.phase !== "pick") fail("现在不是选卡");
  const run = clone(run0);
  if (id !== null) {
    if (!run.offer.cards.includes(id)) fail("不是这三张里的");
    addCard(run, id, drop);
  }
  run.phase = "map";
  run.offer = null;
  return run;
}

function addCard(run, id, drop) {
  const c = cardById(id);
  if (!c) fail("没有这张卡");
  if (c.instant) {
    // 棋子：袋里的素子换成它
    if (c.stone && isBag(run)) run.bag = swapIn(run.bag, c.stone);
    if (id === "retry") {
      if (isV2(run)) run.rations = Math.min(RATIONS, (run.rations ?? 0) + 1);
      else run.retries++;
    }
    return;
  }
  // 旧账：顶上的关主换成「记仇」（关主自己带的规则不要了，「险途」多带的那条留着）
  if (id === "grudge" && run.game === "go" && run.grudge && run.boss.id !== "grudge") run.boss = { id: "grudge", rules: run.boss.extra ? [run.boss.extra] : [], extra: run.boss.extra ?? null };
  if (drop !== null && drop !== undefined) {
    if (!run.cards.includes(drop)) fail("手上没有要扔的那张");
    removeCard(run, drop);
  }
  if (run.cards.length >= HAND_MAX) fail(`最多带 ${HAND_MAX} 张，先扔一张`);
  if (clashes(id, run.cards)) fail("和手上的卡冲突");
  run.cards.push(id);
  if (c.kind === "curse") run.bonus = true;
}

/** 手上去掉一张（磨过的记号一起去掉）。 */
function removeCard(run, id) {
  run.cards = run.cards.filter((x) => x !== id);
  if (run.fine) run.fine = run.fine.filter((x) => x !== id);
  // 蓄势去掉了：攒的子一起没了
  if (id === "charge") run.charge = 0;
}

/** 茶歇里现在能磨的卡（手上的、还没磨到顶的：只有「精」的磨一次，有「化」的磨两次）。 */
export const honable = (run) => (isV2(run) ? run.cards.filter((id) => canHone(id) && gradeOf(run, id) < maxGrade(id)) : []);

/**
 * 茶歇：挑一样——补一份干粮（ration，满了不行）、磨一张卡（hone：初 → 精，要有「精」的那一级）、去一张卡（drop）、
 * 讨一次悔棋（undo：这一趟多一次悔棋，最多攒 1 次）；都用不上（干粮满着、没有能磨的）也可以什么都不要（pass）。
 * 旧一趟（v1，§4.1）：二选一——去掉一张卡（drop），或者多一次「再来一次」（retry）。
 */
export function tea(run0, choice) {
  if (run0.phase !== "tea") fail("现在不是茶歇");
  const run = clone(run0);
  if (choice?.drop) {
    if (!run.cards.includes(choice.drop)) fail("手上没有那张");
    removeCard(run, choice.drop);
  } else if (!isV2(run)) {
    if (choice?.retry) run.retries++;
    else fail("茶歇要挑一样");
  } else if (choice?.ration) {
    if ((run.rations ?? 0) >= RATIONS) fail(`干粮是满的（${RATIONS} 份）`);
    run.rations = (run.rations ?? 0) + 1;
  } else if (choice?.hone) {
    if (!run.cards.includes(choice.hone)) fail("手上没有那张");
    if (!canHone(choice.hone)) fail("这张卡不能磨");
    if (gradeOf(run, choice.hone) >= maxGrade(choice.hone)) fail(maxGrade(choice.hone) >= 2 ? "这张已经磨到「化」了" : "这张已磨过");
    run.fine = [...(run.fine ?? []), choice.hone];
  } else if (choice?.undo) {
    if ((run.undos ?? 0) >= UNDOS_MAX) fail("已经讨过一次悔棋了，还没用");
    run.undos = (run.undos ?? 0) + 1;
  } else if (!choice?.pass) fail("茶歇要挑一样");
  run.phase = "map";
  run.offer = null;
  return run;
}

/**
 * 用一张消耗卡（现在只有「解局」，cards.js 的 use）：一道题里你自己点，用了就从手上拿掉。
 * 解局：在这一关记下 reveal = { steps: 标你的几手（初 1、精 2、化整条）, at: 用的时候你在这一次里已经下了几手 }，
 * 页面照它在盘上标正解；关了再开、输了重来都还在（重来以后要下回到第 at 手才接着标）。一关只能用一张。
 */
export function useCard(run0, id, { at = 0 } = {}) {
  const c = cardById(id);
  if (!c?.use) fail("这张卡不是用的");
  if (run0.phase !== "level" || !run0.level) fail("不在一关里");
  if (!run0.cards.includes(id)) fail("手上没有那张");
  if (!c.applies.includes(run0.level.spec.type)) fail("这一关用不上");
  if (id === "jieju") {
    if (run0.level.reveal) fail("这一关已经用过了");
    if (!Number.isInteger(at) || at < 0 || at > 40) fail("第几手不对");
  }
  const run = clone(run0);
  const steps = REVEAL_STEPS[gradeOf(run, id)] ?? REVEAL_STEPS[0];
  removeCard(run, id);
  run.level.reveal = { steps, at };
  return run;
}

/** 棋摊（§4.1）：拿那张诅咒，换一张你挑的（id）；null 不换。满了先扔一张（drop，不能扔刚拿的诅咒）。 */
export function stall(run0, id, drop = null) {
  if (run0.phase !== "stall") fail("现在不是棋摊");
  const run = clone(run0);
  if (id !== null) {
    if (!run.offer.curse || !run.offer.choices.includes(id)) fail("不是棋摊上的");
    // 一下进两张：先腾位置
    if (drop !== null && drop !== undefined) {
      if (!run.cards.includes(drop)) fail("手上没有要扔的那张");
      removeCard(run, drop);
    }
    if (run.cards.length + 2 > HAND_MAX) fail(`最多带 ${HAND_MAX} 张，先扔一张`);
    addCard(run, run.offer.curse, null);
    addCard(run, id, null);
    run.bonus = false; // 棋摊的诅咒已经换过了
  }
  run.phase = "map";
  run.offer = null;
  return run;
}

/** 这一趟用了多久（毫秒）：下完的关 + 正在下的这一关。 */
export const runMs = (run) => run.playMs + (run.phase === "level" || run.phase === "failed" ? (run.level?.ms ?? 0) : 0);

export { BLACK, WHITE, XQ_BLACK, rungIndex, GO_BLACK, GO_WHITE };
