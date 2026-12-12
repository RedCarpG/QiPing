// @ts-check
// 算法多算的那几样（docs/minigames-ai.md §3.2）：局势分、威胁、这一手比最好的差多少、推荐点和「为什么」的标签。
// 都是数：格子号 0–224、分数是整数、形是几个固定的词；拼给模型的字在插件那一半（src/talk-text.ts）写。
// 不碰 DOM：页面用 think.js 切成小段跑（她下五子棋的搜索一样），测试直接同步跑。

import { BLACK, DIRS, EMPTY, SIZE, WHITE, inside, other } from "./gomoku-rules.js";
import { Board, INF, SCORE, SHAPE, Search, WON, forced, noteOf, priority, shapesAt } from "./gomoku-ai.js";
import { forbidden } from "./renju.js";

/**
 * 搜索分数换成局势分的尺度。设计（docs/minigames-ai.md §3.1）写的是 20000；可一个活三在静态评估里就值约 4 万，
 * 用 20000 时「全力」自己下的好棋也常被算成差 35 分以上（全力对让着你的自对弈里，强的一方被标大错 7 次、弱的一方 1 次）；
 * 换成 60000 是 1 次对 3 次（40000 是 2 对 5，80000 和 60000 差不多）。
 */
export const SCALE = 60000;

/** 局势分：−100–100，±100 只给算法找到的必胜、必败（100 × tanh(分 / SCALE)，封在 ±99）。 */
export function toPct(score) {
  if (score >= WON / 2) return 100;
  if (score <= -WON / 2) return -100;
  return Math.max(-99, Math.min(99, Math.round(100 * Math.tanh(score / SCALE))));
}

/** 看几个候选、几层：「认真」那档的深度，根上每个候选都用全窗口算（推荐点要的是准的分，不是只要最好那一个）。 */
const TOP = 8;
const DEPTH = 3;
const BUDGET_MS = 220;

/**
 * 一个局面的分析：color 是该下的那一方。结果 { score, ranked: [{ i, score }]（好的在前）, note, depth }，分数从 color 那边看。
 * 用法和 Search 一样：step(sliceMs) 一段段跑（think.js 的 runSliced），或者 run() 一口气算完。
 */
/** @typedef {import("./gomoku-analysis.js").Ranked} Ranked */
/** @typedef {import("./gomoku-ai.js").Candidate} Candidate */
export class Analysis {
  constructor(cells, color, opts = {}) {
    this.color = color;
    this.now = opts.now ?? (() => performance.now());
    // renju：连珠，黑的候选不含禁手点（web/renju.js）
    this.s = new Search(cells, color, "normal", { rng: () => 0, budgetMs: 1e12, now: this.now, renju: !!opts.renju });
    this.top = opts.top ?? TOP;
    this.maxDepth = opts.depth ?? DEPTH;
    /** 局后深算（web/deep-review.js）：连续冲四看几步、根上一定要算的那一手（你下的那一手，和最好的比差多少要同一次搜索）。 */
    this.vcfDepth = opts.vcf ?? 6;
    this.include = opts.include ?? null;
    this.deadline = this.now() + (opts.budgetMs ?? BUDGET_MS);
    this.done = false;
    /** @type {import("./gomoku-analysis.js").AnalysisResult | null} */
    this.best = null;
    /** 算完的最深一层。 @type {{ ranked: Ranked[], depth: number, raw: Ranked[] } | null} */
    this.completed = null;
    this.it = this.analyze();
  }

  step(sliceMs = 12) {
    if (this.done) return true;
    const sliceEnd = Math.min(this.deadline, this.now() + sliceMs);
    while (!this.done) {
      // 时间到了：至少算完一层才停（一层很快），用算完的最深一层
      if (this.completed && this.now() >= this.deadline) {
        this.finish(this.completed);
        break;
      }
      const r = this.it.next();
      if (r.done) break;
      if (this.now() >= sliceEnd) break;
    }
    return this.done;
  }

  run() {
    while (!this.step(1e9));
    return this.best;
  }

  /** @param {{ ranked: Ranked[], depth: number, note?: any }} r */
  finish({ ranked, depth, note }) {
    if (this.done) return;
    this.best = { score: ranked[0]?.score ?? 0, ranked, depth, note: note ?? (ranked.length ? noteOf(ranked[0].score) : "none") };
    this.done = true;
  }

  *analyze() {
    const s = this.s;
    const b = s.board;
    const color = this.color;
    const cands = b.candidates(color);
    if (!cands.length) return this.finish({ ranked: [], depth: 0, note: "none" });
    const f = forced(cands);
    if (f?.win) return this.finish({ ranked: [{ i: /** @type {Candidate} */ (f.move).i, score: WON }], depth: 0, note: f.win === 1 ? "five" : "win" });
    if (f?.lose) return this.finish({ ranked: [{ i: /** @type {Candidate[]} */ (f.moves)[0].i, score: -WON }], depth: 0, note: "lose" });
    // 对方冲四、只有一个点能挡：挡了以后对方还有连续冲四，就是必败。不看这一层的话，对方换一条冲四的路赢（和算法挑的第一手不同），
    // 下了以后的局面只按几层搜索打分，时间不够算不深时还会当成没输，指导把能赢的一手当大错拦下来
    const block = f?.moves?.length === 1 && f.moves[0].d >= SCORE.WIN ? f.moves[0].i : -1;
    if (block >= 0) {
      b.put(block, color);
      const lost = (yield* s.vcf(other(color), this.vcfDepth)) !== null;
      b.take(block);
      if (lost) return this.finish({ ranked: [{ i: block, score: -WON }], depth: 0, note: "lose" });
    }
    const v = yield* s.vcf(color, this.vcfDepth);
    if (v !== null) return this.finish({ ranked: [{ i: v, score: WON }], depth: 0, note: "win" });
    let list = (f?.moves?.length ? f.moves : cands).sort((p, q) => priority(q) - priority(p)).slice(0, this.top);
    if (this.include !== null && !list.some((c) => c.i === this.include)) list.push(/** @type {Candidate} */ (cands.find((c) => c.i === this.include) ?? { i: this.include }));
    const opp = other(color);
    for (let depth = 1; depth <= this.maxDepth; depth++) {
      const ranked = [];
      for (const c of list) {
        b.put(c.i, color);
        const val = -(yield* s.negamax(depth - 1, -INF, INF, opp, 1));
        b.take(c.i);
        ranked.push({ i: c.i, score: val });
      }
      // 每个候选取最后两层的平均：只看奇数层时该下的一方多走一步（偏乐观）、偶数层时少走一步，单取一层一手高一手低
      const prev = this.completed ? new Map(this.completed.raw.map((r) => [r.i, r.score])) : null;
      const raw = ranked.map((r) => ({ ...r }));
      for (const r of ranked) {
        const p = prev?.get(r.i);
        if (p !== undefined && Math.abs(r.score) < WON / 2 && Math.abs(p) < WON / 2) r.score = (r.score + p) / 2;
      }
      ranked.sort((p, q) => q.score - p.score);
      this.completed = { ranked, depth, raw };
      if (Math.abs(ranked[0].score) >= WON / 2) break;
      const order = new Map(ranked.map((r, k) => [r.i, k]));
      list = list.slice().sort((p, q) => /** @type {number} */ (order.get(p.i)) - /** @type {number} */ (order.get(q.i)));
    }
    // maxDepth ≥ 1：至少算完了一层
    this.finish(/** @type {NonNullable<typeof this.completed>} */ (this.completed));
  }
}

/** 同步算完（测试用）。 */
export function analyze(cells, color, opts) {
  return new Analysis(cells, color, opts).run();
}

// ── 威胁 ─────────────────────────────

/** 从空格 (x, y) 沿方向 d 往两边看：color 的子（隔一个空也算，连着两个空、碰到对方的子或者出界就停）。 */
function lineStones(cells, x, y, d, color) {
  const [dx, dy] = DIRS[d];
  const out = [];
  for (const sgn of [1, -1]) {
    let gap = 0;
    for (let s = 1; s <= 4; s++) {
      const cx = x + dx * s * sgn;
      const cy = y + dy * s * sgn;
      if (!inside(cx, cy)) break;
      const v = cells[cy * SIZE + cx];
      if (v === color) {
        out.push(cy * SIZE + cx);
        gap = 0;
      } else if (v === EMPTY) {
        if (++gap >= 2) break;
      } else break;
    }
  }
  return out.sort((a, b) => a - b);
}

/**
 * 「再下一手就成四或成五」的威胁，按线合并：{ color, dir, stones, shape, five, open4, four }。
 * shape：open4 活四（两个连五点）、four 冲四（一个连五点）、open3 活三（下了成活四）、three 眠三（下了只成冲四）。
 * five / open4 / four：下在哪成五、成活四、成冲四（格子号）。dir 是 DIRS 的下标（0 横、1 竖、2 左上到右下、3 左下到右上）。
 */
export function threats(cells) {
  const out = [];
  for (const color of [BLACK, WHITE]) {
    const groups = new Map();
    for (let i = 0; i < SIZE * SIZE; i++) {
      if (cells[i] !== EMPTY) continue;
      const x = i % SIZE;
      const y = (i - x) / SIZE;
      const sh = shapesAt(cells, x, y, color);
      for (let d = 0; d < 4; d++) {
        const kind = sh[d] === SHAPE.FIVE ? "five" : sh[d] === SHAPE.OPEN4 ? "open4" : sh[d] === SHAPE.FOUR ? "four" : null;
        if (!kind) continue;
        const stones = lineStones(cells, x, y, d, color);
        if (stones.length < 3) continue;
        const key = `${d}:${stones.join(",")}`;
        let g = groups.get(key);
        if (!g) groups.set(key, (g = { color, dir: d, stones, five: [], open4: [], four: [] }));
        g[kind].push(i);
      }
    }
    for (const g of groups.values()) {
      // 一条线上：有连五点的就是四（不再列它成活四、冲四的点）
      const shape = g.five.length >= 2 ? "open4" : g.five.length ? "four" : g.open4.length ? "open3" : "three";
      if (shape === "open4" || shape === "four") g.open4 = g.four = [];
      out.push({ ...g, shape });
    }
  }
  // 子更多的、形更凶的同一条线只留一份（XXX 和 XXX.X 这种重叠的，留子多的）
  const rank = { open4: 4, four: 3, open3: 2, three: 1 };
  out.sort((p, q) => rank[q.shape] - rank[p.shape] || q.stones.length - p.stones.length);
  const kept = [];
  for (const t of out) {
    const dup = kept.some((k) => k.color === t.color && k.dir === t.dir && t.stones.every((s) => k.stones.includes(s)));
    if (!dup) kept.push(t);
  }
  return kept;
}

/** color 下在哪几个点能成活三（给「主人的机会」那一行，最多 n 个，按分高的在前）。 */
export function threePoints(cells, color, n = 4) {
  const pts = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (cells[i] !== EMPTY) continue;
    const x = i % SIZE;
    const y = (i - x) / SIZE;
    const sh = shapesAt(cells, x, y, color);
    const n3 = sh.filter((s) => s === SHAPE.OPEN3).length;
    if (n3) pts.push({ i, n3 });
  }
  return pts
    .sort((p, q) => q.n3 - p.n3 || p.i - q.i)
    .slice(0, n)
    .map((p) => p.i);
}

// ── 一手好不好、推荐点 ─────────────────────────────

/**
 * 「为什么」的标签：color 下在 i（cells 里还没有它）能做成什么、挡住什么。
 * five 连五 · block-four 挡冲四 · open4 成活四（含双冲四）· four-three 四三 · block-three 挡活三 · double-three 双活三 ·
 * four 冲四 · three 做活三 · block 挡眠三 · build 占位置
 */
export function moveLabel(cells, i, color) {
  const x = i % SIZE;
  const y = (i - x) / SIZE;
  const own = shapesAt(cells, x, y, color);
  const opp = shapesAt(cells, x, y, other(color));
  const n = (arr, s) => arr.filter((v) => v === s).length;
  if (n(own, SHAPE.FIVE)) return "five";
  if (n(opp, SHAPE.FIVE)) return "block-four";
  if (n(own, SHAPE.OPEN4) || n(own, SHAPE.FOUR) >= 2) return "open4";
  if (n(own, SHAPE.FOUR) && n(own, SHAPE.OPEN3)) return "four-three";
  if (n(opp, SHAPE.OPEN4) || n(opp, SHAPE.FOUR) >= 2) return "block-three";
  if (n(own, SHAPE.OPEN3) >= 2) return "double-three";
  if (n(own, SHAPE.FOUR)) return "four";
  if (n(own, SHAPE.OPEN3)) return "three";
  if (n(opp, SHAPE.FOUR) || n(opp, SHAPE.OPEN3) >= 2) return "block";
  return "build";
}

/** 刚下在 i 的这一手（cells 里已经有它）：这些是「好棋」的形。 */
export const STRONG = ["open4", "four-three", "double-three"];

/** 推荐点：和最好的一手（局势分）差不到 within 的前 n 个，带标签。before 是下之前的分析（该下的一方是 color）；renju 时黑不推荐禁手点。 */
export function suggest(cells, before, color, n = 3, within = 10, { renju = false } = {}) {
  if (!before?.ranked?.length) return [];
  const top = toPct(before.ranked[0].score);
  const ban = renju && color === BLACK;
  return before.ranked
    .filter((r) => cells[r.i] === EMPTY && top - toPct(r.score) < within && !(ban && forbidden(cells, r.i)))
    .slice(0, n)
    .map((r) => ({ cell: r.i, label: moveLabel(cells, r.i, color) }));
}

/**
 * 这一手的分差（从下的那一方看）：before 是下之前的分析（该下的是他）、after 是下了以后的（该下的是对方）。
 * 下的这一手在 before 的候选里：用同一次搜索里它和最好的一手的差（同一次搜索，准）；不在：下之前 − 下了以后。
 * 下了以后被搜出必败、之前没有：至少差到「最好的一手 − 必败」。before 是下之前最好的一手的分，after 是下了以后的局势分（折线用的），diff ≥ 0。
 */
export function reviewMove(before, after, move) {
  const b = toPct(before.score);
  const a = -toPct(after.score);
  const top = before.ranked.length ? toPct(before.ranked[0].score) : b;
  const hit = before.ranked.find((r) => r.i === move);
  let diff = hit ? top - toPct(hit.score) : b - a;
  if (a === -100 && top > -100) diff = Math.max(diff, top - a);
  if (a === 100) diff = 0;
  // 「下之前」写最好的一手的分（和 diff 同一次搜索，文字里「前 +36、后 −100、差 136」对得上）
  return { before: top, after: a, diff: Math.max(0, Math.min(200, diff)), best: before.ranked[0]?.i ?? null };
}

// ── 一手的分析（报给插件的数）─────────────────────────────

/**
 * 第 k 手（从 1 起，下在 cell）的分析，分数都从主人（you 执的那一方）那边看：src/plies.ts 的 Ply。
 * moves 是这一局下过的（前 k − 1 手有用）；before / after 是下之前、下了以后那两个局面的 Analysis 结果；note 是她这一手搜索的结论。
 */
export function buildPly({ moves, k, cell, before, after, you, note, renju = false }) {
  const mover = (k - 1) % 2 === 0 ? BLACK : WHITE;
  const by = mover === you ? "you" : "her";
  const cb = new Int8Array(SIZE * SIZE);
  moves.slice(0, k - 1).forEach((c, j) => (cb[c] = j % 2 === 0 ? BLACK : WHITE));
  const ca = Int8Array.from(cb);
  ca[cell] = mover;
  const r = reviewMove(before, after, cell);
  const sign = by === "you" ? 1 : -1;
  return {
    turn: k,
    cell,
    by,
    before: sign * r.before,
    score: sign * r.after,
    diff: by === "you" ? r.diff : null,
    best: suggest(cb, before, mover, 3, 10, { renju }),
    next: suggest(ca, after, other(mover), 3, 10, { renju }),
    label: moveLabel(cb, cell, mover),
    ...(by === "her" ? { note: note ?? "search" } : {}),
    threats: threats(ca).map((t) => ({ who: t.color === you ? "you" : "her", dir: t.dir, stones: t.stones, shape: t.shape, five: t.five, open4: t.open4, four: t.four })),
    threes: threePoints(ca, you),
    // 只有这一步能下（挡冲四）：「跟着你」的水平分不算这一手（docs/adaptive-level.md §3.2）
    ...(onlyMove(cb, mover, renju) ? { only: true } : {}),
  };
}

/** 该 color 下时是不是只有一步能下（不是自己能赢、只能挡）。 */
function onlyMove(cells, color, renju) {
  const b = new Board(cells);
  if (renju) b.renju = true;
  const f = forced(b.candidates(color));
  return !f?.win && f?.moves?.length === 1;
}

// ── 指导里她怎么让 ─────────────────────────────

/**
 * 指导（§3.5）：用「认真」那档的分析（res，该下的是她），在和最好的一手差不到 slack 分的候选里随机挑；
 * 能直接赢（连五、必胜）时，只有 allowWin（你连着两手大错）才收，不然挑一手不直接赢的（你的冲四、活三照挡）。
 */
export function guidePick(cells, color, res, { allowWin = false, rng = Math.random, slack = 15, renju = false } = {}) {
  // 连珠：她执黑时不挑禁手点（分析带了 renju 时本来就没有，这里再保险一下）
  const ban = renju && color === BLACK;
  const ranked = ban ? (res?.ranked ?? []).filter((r) => !forbidden(cells, r.i)) : (res?.ranked ?? []);
  const wins = (r) => r.score >= WON / 2;
  if (ranked.length && (allowWin || !wins(ranked[0]))) {
    const top = toPct(ranked[0].score);
    const ok = ranked.filter((r) => top - toPct(r.score) < slack && (allowWin || !wins(r)));
    return ok[Math.floor(rng() * ok.length)]?.i ?? ranked[0].i;
  }
  const calm = ranked.filter((r) => !wins(r));
  if (calm.length) {
    const top = toPct(calm[0].score);
    const ok = calm.filter((r) => top - toPct(r.score) < slack);
    return ok[Math.floor(rng() * ok.length)].i;
  }
  // 分析只给了那一手赢棋：从候选里挑不直接赢的；你有冲四一定挡，有活三也挡
  const board = new Board(cells);
  if (ban) board.renju = true;
  const cands = board.candidates(color);
  if (!cands.length) return ranked[0]?.i ?? 112;
  const must5 = cands.filter((c) => c.d >= SCORE.WIN);
  const must4 = cands.filter((c) => c.d >= SCORE.LIVE4);
  let list = must5.length ? must5 : must4.length ? must4 : cands.filter((c) => c.a < SCORE.LIVE4);
  if (!list.length) list = cands;
  list.sort((p, q) => priority(q) - priority(p));
  return list[Math.floor(rng() * Math.min(3, list.length))].i;
}

export { BLACK, WHITE };
