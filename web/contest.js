// @ts-check
// 争一手（docs/board-games/gufeng-refs.md §4 第一步）：复盘里你不服她标的大错，她把那一手深算一遍。
// 判翻没翻案是纯函数（contestVerdict）；五子棋的深算（GomokuContest）、象棋的两个局面（xqContestAnalysis）都切成小段跑
// （think.js 的 runSliced，和局后深算一样不碰 DOM），页面不卡。象棋装了 Pikafish 的走插件那边（页面的 engine.analyze），
// 没装、出错用这里的自带引擎。阈值怎么定的见下面 OVERTURN、bench/contest-calibrate.mjs、gufeng-refs.md §4「做了以后」。

import { Analysis as GmAnalysis, toPct as gmPct } from "./gomoku-analysis.js";
import { BLACK, SIZE, WHITE, fiveThrough } from "./gomoku-rules.js";
import { Analysis as XqAnalysis, ROOT_MARGIN } from "./xiangqi-analysis.js";
import { lossWords } from "./xiangqi-review.js";

/**
 * 深算的预算（页面上的毫秒；bench 用假的钟，名义值一样）。比局后深算（deep-review.js 的 DEEP）再深一截：
 * 五子棋 11 层、根上 12 个候选、连续冲四看 12 步，最多 4 秒；算完再用 5 层、每手 0.3 秒摆出她罚你的那几手（最多 5 手，连五就停）。
 * 象棋：走之前、走了以后两个局面各 3 秒（局后深算一个局面 2.5 秒）；Pikafish 每个局面 3 秒。
 * 五子棋装了 Rapfi（docs/board-games/rapfi.md）：也是走之前、下了以后两个局面各问 3 秒（rapfiMs），拼法在 web/gomoku-rapfi.js 的 rapfiContest。
 */
export const CONTEST = {
  gomoku: { depth: 11, top: 12, vcf: 12, budgetMs: 4000, lineDepth: 5, lineMs: 300, linePlies: 5, sliceMs: 8, rapfiMs: 3000 },
  xiangqi: { budgetMs: 3000, pikaMs: 3000, sliceMs: 12 },
};

/**
 * 翻案的线：深算以后这一手比最好的差多少以内算「不亏」。五子棋是局势分的点（复盘标大错是 ≥ 25）、象棋是分（标大错 ≥ 150）。
 * 定法（bench/contest-calibrate.mjs）：梯子上弱对强的自对弈里，浅分析标了大错的那些手深算一遍、再用两倍的预算算一遍当「准的」，
 * 取两次判得一样最多的那条线。五子棋 17 手：线 8–12 都是 17/17 一样、翻 5 手（29%），5 和 15 以上开始不一样，取中间 10；
 * 象棋 13 手：线 40 一样 12/13、翻 1 手（8%），60 以上降到 10/13 以下，取 40（也在「亏了」那一档 60 以下：深算连「亏了」都不算才翻）。
 * 样本小，攒够真局以后可以再看。
 */
export const OVERTURN = { gomoku: 10, xiangqi: 40 };

/**
 * 翻没翻案。loss：深算的这一手比最好的差多少（算不出是 null：她没把握，照原来的判，不翻）；
 * before：深算的走之前的局势分（下的那一方看）。≤ −100 是走之前就输定了（她有杀、有必胜）：走哪都一样，这一手本来不该算大错，算翻案。
 * （+100 是你本来有必胜、这一手放掉了：那是真的大错，照 loss 判。）
 */
export function contestVerdict({ game, loss, before = null }) {
  if (before !== null && before <= -100) return { overturned: true, reason: "lost" };
  if (loss === null || loss === undefined || !Number.isFinite(loss)) return { overturned: false, reason: "unsure" };
  return loss < OVERTURN[game === "xiangqi" ? "xiangqi" : "gomoku"] ? { overturned: true, reason: "fine" } : { overturned: false, reason: "bad" };
}

const cellsAt = (moves, k) => {
  const cells = new Int8Array(SIZE * SIZE);
  moves.slice(0, k).forEach((c, j) => (cells[c] = j % 2 === 0 ? BLACK : WHITE));
  return cells;
};

/**
 * 五子棋争第 turn 手：先深算下之前的局面（你那一手一定算准，和最好的同一次搜索比），再从你那一手以后摆出她罚你的那几手。
 * step(sliceMs) 一段段跑；完了 result（也是 best，给 runSliced）= { loss, before（局势分，下的那一方看）, line（你那一手以后的着法，她先） }。
 */
export class GomokuContest {
  constructor({ moves, turn, now, config = CONTEST.gomoku }) {
    this.c = config;
    this.now = now;
    this.move = moves[turn - 1];
    this.cells = cellsAt(moves, turn - 1);
    this.color = (turn - 1) % 2 === 0 ? BLACK : WHITE;
    const opt = now ? { now } : {};
    this.a = new GmAnalysis(this.cells, this.color, { depth: config.depth, top: config.top, vcf: config.vcf, budgetMs: config.budgetMs, include: this.move, ...opt });
    this.phase = 0;
    /** 摆罚手那一段的局面（深算完了才有）。 @type {Int8Array} */
    this.lineCells = /** @type {any} */ (null);
    /** 罚手那一段该谁下（深算完了才定）。 @type {import("./gomoku-rules.js").Color} */
    this.lineColor = /** @type {any} */ (0);
    /** @type {number[]} */
    this.line = [];
    this.done = false;
    /** 深算完了才有。 @type {{ before: number | null, loss: number | null, line: number[] }} */
    this.result = /** @type {any} */ (null);
    /** @type {{ before: number | null, loss: number | null, line: number[] } | null} */
    this.best = null;
  }

  step(sliceMs = 8) {
    if (this.done) return true;
    const clock = this.now ?? (() => performance.now());
    const end = clock() + sliceMs;
    while (!this.done) {
      const left = end - clock();
      if (left <= 0) break;
      if (!this.a.step(left)) break;
      if (this.phase === 0) this.afterDeep();
      else this.afterLineStep();
    }
    return this.done;
  }

  run() {
    while (!this.step(1e9));
    return this.result;
  }

  afterDeep() {
    const ranked = this.a.best?.ranked ?? [];
    const top = ranked.length ? gmPct(ranked[0].score) : null;
    const hit = ranked.find((r) => r.i === this.move);
    this.result = {
      before: top,
      loss: top === null || !hit ? null : Math.max(0, Math.min(200, top - gmPct(hit.score))),
      line: [],
    };
    this.phase = 1;
    this.lineCells = this.cells.slice();
    this.lineCells[this.move] = this.color;
    this.lineColor = this.color === BLACK ? WHITE : BLACK;
    this.nextLine();
  }

  nextLine() {
    if (this.line.length >= this.c.linePlies) return this.finish();
    const opt = this.now ? { now: this.now } : {};
    this.a = new GmAnalysis(this.lineCells, this.lineColor, { depth: this.c.lineDepth, budgetMs: this.c.lineMs, ...opt });
  }

  afterLineStep() {
    const i = this.a.best?.ranked?.[0]?.i;
    if (i === undefined || this.lineCells[i]) return this.finish();
    this.lineCells[i] = this.lineColor;
    this.line.push(i);
    if (fiveThrough(this.lineCells, i % SIZE, Math.floor(i / SIZE), this.lineColor)) return this.finish();
    this.lineColor = this.lineColor === BLACK ? WHITE : BLACK;
    this.nextLine();
  }

  finish() {
    this.result.line = this.line;
    this.best = this.result;
    this.done = true;
  }
}

/**
 * 象棋争一手用的分析（自带引擎）：input 和 Analysis 一样（{ startFen, moves, legalMoves }）；exact 给走之前那个局面（你那一步一定算准）。
 * 页面把走之前、走了以后两个局面的 raw 交给 xiangqi-analysis.js 的 buildPly 拼出 loss、lineNext（她罚你的那几步）。
 */
export function xqContestAnalysis(input, { exact = null, now = null, budgetMs = CONTEST.xiangqi.budgetMs } = {}) {
  return new XqAnalysis(input, { budgetMs, margin: ROOT_MARGIN, ...(exact !== null ? { exact: [exact] } : {}), ...(now ? { now } : {}) });
}

// ── 第二步：亲手下（docs/board-games/gufeng-refs.md §4）─────────────
// 没翻案的那一手，你从它以后接着下（坚持你的走法），她用全力罚；两边加起来五子棋最多 8 手、象棋最多 10 步。到头深算一遍局势，
// 和「该走的」（你那一手的局面里最好的那一手，第一步深算时记下的）比：差得不多算你有理，结果和翻案一样（改标、旧事「趣」、默契）。

/** 亲手下多少（两边加起来，她先）、到头深算的预算（和第一步一样深，比得齐）。 */
export const HAND = {
  gomoku: { plies: 8, depth: CONTEST.gomoku.depth, top: CONTEST.gomoku.top, vcf: CONTEST.gomoku.vcf, budgetMs: CONTEST.gomoku.budgetMs, sliceMs: CONTEST.gomoku.sliceMs },
  xiangqi: { plies: 10, budgetMs: CONTEST.xiangqi.budgetMs, pikaMs: CONTEST.xiangqi.pikaMs, sliceMs: CONTEST.xiangqi.sliceMs },
};

/**
 * 算你有理的线：到头的局势比「该走的」差多少以内。五子棋局势分的点、象棋分（和第一步的 OVERTURN 同一种单位）。
 * 定法（bench/contest-hand-calibrate.mjs）：第一步那批自对弈里没翻案的手（五子棋 23、象棋 17），各下两条线——
 * 走该走的、走你原来那一手——往下两边都全力以赴走满 HAND 手，到头深算和「该走的」比。该走的那条线的差是尺子自己的晃动，
 * 你那条线的差是这一手真亏多少；取两条线分得最开、又在标大错的线以下的那条：
 * 五子棋 20（该走的 70% 算有理、你的 30%；线 5–30 分开 31–44 个百分点，20 在大错线 25 以下）；
 * 象棋晃得厉害（该走的那条中位就差 54 分），线 30–100 分开都在 24 个百分点上下，取 100（该走的 59%、你的 35%；在大错线 150 以下）。
 * 「你」是用全力以赴模拟的，真人下不到这么好，算有理的会更少。样本小，攒够真局以后再看。
 */
export const HAND_OK = { gomoku: 20, xiangqi: 100 };

/** 象棋一个分析结果折成分（下的那一方看）：有杀的算 ±1000，别的夹在 ±1000 里。 */
export function xqCp(raw) {
  if (!raw) return null;
  const mate = raw.mate ?? 0;
  if (mate > 0) return 1000;
  if (mate < 0) return -1000;
  const s = raw.best?.[0]?.score ?? raw.score;
  return Number.isFinite(s) ? Math.max(-1000, Math.min(1000, s)) : null;
}

/**
 * 亲手下比完了没有：best 是「该走的」的局势、end 是到头的局势（都是你那一方看、同一种单位，算不出是 null），
 * winner 是这几手里分出的胜负（"you" | "her" | null）。回 { ok（算你有理）, gap（差多少，算不出 null）, reason }。
 * 你连上了 / 将死她：有理；她连上了 / 将死你：没理；算不出：不算（照原来的判）。
 */
export function handVerdict({ game, best, end, winner = null }) {
  if (winner === "you") return { ok: true, gap: 0, reason: "won" };
  if (winner === "her") return { ok: false, gap: null, reason: "lost" };
  if (best === null || best === undefined || end === null || end === undefined || !Number.isFinite(best) || !Number.isFinite(end)) return { ok: false, gap: null, reason: "unsure" };
  const gap = Math.max(0, Math.round(best - end));
  return gap < HAND_OK[game === "xiangqi" ? "xiangqi" : "gomoku"] ? { ok: true, gap, reason: "close" } : { ok: false, gap, reason: "far" };
}

/**
 * 比的结果写成话（不报分数）：handVerdict 的结果 → 「到头：……」那一行。象棋照「亏了差不多一个车」那一套（xiangqi-review.js 的 lossWords）。
 */
export function handWords(game, v) {
  const xq = game === "xiangqi";
  if (v.reason === "won") return xq ? "到头：你将死了她，算你有理。" : "到头：你连上了，算你有理。";
  if (v.reason === "lost") return xq ? "到头：她将死了你。" : "到头：她连上了。";
  if (v.gap === null || v.gap === undefined) return "到头：局势算不清，照原来的判。";
  if (v.ok) return "到头：和该走的差得不多，算你有理。";
  if (xq) return v.gap >= 1000 ? "到头：她已经有杀了。" : `到头：比该走的${lossWords(v.gap)}。`;
  return v.gap >= 90 ? "到头：她已经赢定了。" : v.gap < 40 ? "到头：比该走的落后一截。" : "到头：比该走的差得远。";
}

/**
 * 五子棋到头的局面深算一遍（切片跑）：回 Analysis，算完了它的 best 交给 handEnd。moves：从开局到现在的全部着法。
 */
export function gomokuHandEval(moves, { now = null, config = HAND.gomoku } = {}) {
  const cells = cellsAt(moves, moves.length);
  const color = moves.length % 2 === 0 ? BLACK : WHITE;
  return new GmAnalysis(cells, color, { depth: config.depth, top: config.top, vcf: config.vcf, budgetMs: config.budgetMs, ...(now ? { now } : {}) });
}

/** 到头深算的结果折成你那一方看的局势：五子棋局势分的点、象棋分。youToMove：到头的局面轮到不轮到你。 */
export function handEnd(game, raw, youToMove) {
  if (!raw) return null;
  const v = game === "xiangqi" ? xqCp(raw) : raw.ranked?.length ? gmPct(raw.ranked[0].score) : null;
  return v === null ? null : youToMove ? v : -v;
}
