// @ts-check
// 游历里她怎么下（docs/board-games/journey-design.md §4.5）：一关的引擎参数（梯子上的一级 web/rungs.js，或者关主状态）+ 卡（浅算、镜像开局、禁手）。
// 关主三种状态（R2）：较真、捉弄、急性子；每种 = 引擎参数 + 说话的 style + 一组台词（src/lines.ts 的 journey-boss-*）+ 带的规则。
// 不碰 DOM；页面切片跑（think.js），模拟、单测同步跑（now 用假的钟，节点数定预算）。

import { Board, Search, WON, priority, forced } from "../gomoku-ai.js";
import { GOMOKU } from "../rungs.js";
import { BLACK, EMPTY, WHITE, other } from "../gomoku-rules.js";
import { lendFor, lendMap, swapped, whyNot } from "./rules.js";

/**
 * 关主（§4.5 那张表的前三行）。engine：rung 梯子上的一级；steady 不放水（根上不加随机）；trap 捉弄的陷阱着；attack 进攻的权重；
 * budgetMs 每步多久（急性子 ≤ 0.5 秒）。rules：带的规则（捉弄二选一，种子定）；clockMs：你每手的限时（暂停时停表）。
 * after：几趟以后才有（急性子：走完 1 趟）。style、event 给模型；台词在 lines.ts。
 * way（游历规则卡第 3 步）：她带哪一路（cards.js 的 WAYS），hand：她那一手卡签上写的（name 卡名、note 一句、grade 她这张是怎么用的）。
 * 只在新规矩的一趟（v2）的关主那一关起作用，规则在 level.js（spec.herWay）：
 *   石阵（捉弄）：每 10 手落一块石头，落点她挑（落在你最想下的那一点，herRockCell）；第 4 步起开局她先摆石墙（成路，一块）；
 *   先声（急性子）：开局她多一颗子（离天元 5 格，种子定）。较真不带。
 */
export const BOSSES = [
  {
    id: "serious",
    name: "较真",
    engine: { rung: "G8", steady: true },
    // 第 4 步：较真不带路数，新规矩的一趟里换成她先下（你执白，run.js 的 levelSpec）
    first: true,
    rules: [],
    clockMs: 0,
    after: 0,
    plain: "全力，不学你，不放水。话最少。",
    style: "关主「较真」：话最少，一句，不笑。主人走错只说一句；赢了也只一句。",
  },
  {
    id: "tease",
    name: "捉弄",
    engine: { rung: "G7", trap: true },
    rules: [["blind", "shallow"]],
    clockMs: 0,
    after: 0,
    plain: "差不多好的几手里挑陷阱：你最顺手的那一应会亏。",
    way: "stone",
    hand: [
      { name: "石墙", note: "开局她先摆一块石头" },
      { name: "落石", note: "每 10 手落一块，落点她挑、提前一手亮出来" },
    ],
    style: "关主「捉弄」：说话带笑，逗他；他踩进陷阱时笑他一句，别说教。",
  },
  {
    id: "hasty",
    name: "急性子",
    engine: { rung: "G8", budgetMs: 150, attack: 1.4 },
    rules: [],
    clockMs: 20_000,
    after: 1,
    plain: "下得快、爱进攻；你每手 20 秒（暂停时停表）。",
    way: "lead",
    hand: [{ name: "先手", note: "开局她多一颗子" }],
    style: "关主「急性子」：急，短句，催他快点。",
  },
];
export const bossById = (id) => BOSSES.find((b) => b.id === id) ?? null;

/**
 * 关主「捉弄」带石阵：这一块落在哪（她挑）。落在你最想下的那一点（foresee 替你看的第一手：你要连成的、要挡的），
 * 没有就落在离天元最近的空格；你带着借石时丢在离你的子最远的空格（挡你反倒是送你一颗子）。纯函数、定的：页面、插件核对、模拟算出来一样，所以不用记事件。
 */
export function herRockCell(cells, you, rules) {
  // 你带着借石（第 4 步）：石头挡你等于送你一颗子——她就丢在离你的子最远的空格（一样远取格子号小的）
  if (lendFor(rules, you) && cells.includes(you)) return farFrom(cells, you);
  const want = foresee(cells, you, rules)[0];
  if (want !== undefined && cells[want] === EMPTY) return want;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== EMPTY) continue;
    const x = i % 15;
    const y = (i - x) / 15;
    const d = Math.abs(x - 7) + Math.abs(y - 7);
    if (d < bestD) [best, bestD] = [i, d];
  }
  return best < 0 ? null : best;
}

/** 离 color 的子最远（切比雪夫距离）的空格；一样远取格子号小的。 */
function farFrom(cells, color) {
  let best = null;
  let far = -1;
  for (let k = 0; k < cells.length; k++) {
    if (cells[k] !== EMPTY) continue;
    const kx = k % 15;
    const ky = (k - kx) / 15;
    let d = 99;
    for (let j = 0; j < cells.length; j++) {
      if (cells[j] !== color) continue;
      const jx = j % 15;
      d = Math.min(d, Math.max(Math.abs(jx - kx), Math.abs((j - jx) / 15 - ky)));
    }
    if (d > far) [best, far] = [k, d];
  }
  return best;
}

/**
 * 浅算卡：她最多算几层、连续冲四看几步。§4.4 写「只算 2 层」，可偶数层是对方最后走一步、偏悲观：
 * 模拟里关主（全力以赴）只算 2 层反而更难赢（业余 48% → 9%，她只守不攻，30 手里连不成）；改成 1 层（只看自己这一手，
 * 自己的连续冲四还看 4 步）：48% → 68%。
 */
export const SHALLOW = { depth: 1, vcf: 4 };
/** 「浅算」磨过：她自己的连续冲四也只看 2 步。 */
export const SHALLOW_FINE_VCF = 2;

/** 梯子上的一级（id G0–G8）；越界的夹到两头。 */
export function rungAt(k) {
  return GOMOKU[Math.max(0, Math.min(GOMOKU.length - 1, k))];
}
export const rungIndex = (id) => Math.max(0, GOMOKU.findIndex((r) => r.id === id));

/**
 * 她这一步的搜索（还没跑）。cells 里 3 是石头（Search 的形表当挡住）。opts：rng、now、memory（梯子漏看的记忆）、budgetMs。
 * rules.renju 时黑（不管是谁）有禁手，Search 的候选去掉黑的禁点、也不防黑下不了的点。
 * rules.renjuHer（「她受禁手」磨过，她执白）：Search 的连珠只认黑，所以把盘面黑白对调、让她当黑来算——她知道自己受禁手、你不受；
 * 落点的格子号不变。只在替她（白）算的时候对调；模拟里「你」用这个函数算自己的那一手时不调。
 */
export function makeSearch(cells, color, engine, rules, opts = {}) {
  const rung = GOMOKU.find((r) => r.id === engine.rung) ?? GOMOKU[6];
  const flip = !!rules.renjuHer && color === WHITE && color === rules.her;
  if (flip) {
    cells = swapped(cells);
    color = BLACK;
  }
  // 借石：哪一方能借几块（对调黑白时跟着对调）
  let lend = lendMap(rules);
  if (lend && flip) lend = { [BLACK]: lend[WHITE] ?? 0, [WHITE]: lend[BLACK] ?? 0 };
  const s = new Search(cells, color, rung.level ?? "normal", {
    persona: rung.persona ?? null,
    rng: opts.rng,
    now: opts.now,
    memory: opts.memory,
    renju: !!rules.renju || flip,
    ...(lend ? { lend } : {}),
    ...(engine.budgetMs || opts.budgetMs ? { budgetMs: opts.budgetMs ?? engine.budgetMs } : {}),
  });
  if (rules.shallow) {
    s.maxDepth = Math.min(s.maxDepth, SHALLOW.depth);
    s.vcfDepth = Math.min(s.vcfDepth, rules.shallowFine ? SHALLOW_FINE_VCF : SHALLOW.vcf);
    s.depthStep = 1;
  }
  if (engine.attack) s.prio = (c) => c.a * engine.attack + c.d * 0.9;
  if (engine.steady) s.jitterAmp = 0;
  return s;
}

/** 这一关规则下的一块棋盘（候选、打分用）：连珠、借石照规则。 */
export function boardOf(cells, rules) {
  const b = new Board(cells);
  if (rules.renju) b.renju = true;
  b.lend = lendMap(rules);
  return b;
}

/** 预判卡：她下一手最可能的两个点（候选里分最高的两个，和她搜索用同一份打分；能连五、只能挡的那一手排最前）。 */
export function foresee(cells, color, rules) {
  const b = boardOf(cells, rules);
  const cands = b.candidates(color);
  const f = forced(cands);
  const list = cands.slice().sort((p, q) => priority(q) - priority(p));
  if (f?.move) list.unshift(f.move);
  else if (f?.moves?.length) list.unshift(...f.moves);
  const out = [];
  for (const c of list) if (!out.includes(c.i) && cells[c.i] === EMPTY) out.push(c.i);
  return out.slice(0, 2);
}

/**
 * 捉弄（§4.5）：在她分最高的几手里（priority 前 4 个、和第一名差不太多），挑一个「陷阱着」——你最顺手的那一应（只看一步时排第一的）
 * 下完以后她有连续冲四、活四这种杀。找不到就照搜索的。回 { move, trap: 那一应 } 或者 null（用搜索的）。
 * quick(cells, color)：她赢定了没有（页面用短预算的「全力」搜索，单测、模拟用假钟）。
 */
export function trapMove(cells, color, rules, quick) {
  const you = other(color);
  const b = boardOf(cells, rules);
  const mine = b.candidates(color);
  if (forced(mine)) return null; // 有要应的、能赢的：照搜索的
  const top = mine.slice().sort((p, q) => priority(q) - priority(p));
  const best = top[0] ? priority(top[0]) : 0;
  for (const c of top.slice(0, 4)) {
    if (priority(c) < best * 0.6) break;
    // 她自己下不了的点（执白也受禁手）不当陷阱着
    if (whyNot(b.cells, c.i, color, rules)) continue;
    b.put(c.i, color);
    const yours = b.candidates(you);
    const fy = forced(yours);
    let natural = null;
    if (!fy?.win) {
      const list = (fy?.moves?.length ? fy.moves : yours).slice().sort((p, q) => priority(q) - priority(p));
      natural = list.find((x) => !whyNot(b.cells, x.i, you, rules))?.i ?? null;
    }
    if (natural !== null) {
      b.put(natural, you);
      const win = quick(b.cells, color);
      b.take(natural);
      if (win) {
        b.take(c.i);
        return { move: c.i, trap: natural };
      }
    }
    b.take(c.i);
  }
  return null;
}

/** 她赢定了没有（捉弄用）：「全力」那档短时间搜一下，分到了赢。 */
export function quickWin(now, budgetMs = 40) {
  return (cells, color) => {
    const s = new Search(cells, color, "hard", { budgetMs, now: now ?? undefined, rng: () => 0.5 });
    const r = s.run();
    return !!r && r.score >= WON / 2;
  };
}

/** 假的钟：每问一次走一点（模拟、单测用：预算变成「问了多少次」，和机器快慢无关）。 */
export function fakeClock(step = 1) {
  let t = 0;
  return () => (t += step);
}

export { EMPTY };
