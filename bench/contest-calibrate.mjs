// 争一手（docs/board-games/gufeng-refs.md §4）的翻案线怎么定：拿 ladder.mjs play --deep 1 下出来的局，挑对局里浅分析标了大错的手
// （五子棋差 ≥ 25、象棋亏 ≥ 150，和复盘标转折点同一条线），用 web/contest.js 的深算算一遍（页面同样的预算），再用两倍预算算一遍
// 当「准的」。报：深算的损失分布、各条线下翻案的比例、和两倍预算判得一样的比例。不用打包，假的钟（和 ladder.mjs 一样），
// 结果在哪台机器上都一样。CI 不跑。
//
//   node bench/ladder.mjs gomoku play gm.jsonl --pairs G1-G4,G3-G6,G5-G7 --games 12 --deep 1
//   node bench/ladder.mjs xiangqi play xq.jsonl --pairs X3-X8,X6-X10 --games 8 --deep 1
//   node bench/contest-calibrate.mjs gomoku gm.jsonl [--max 80]
//   node bench/contest-calibrate.mjs xiangqi xq.jsonl [--max 60]

import { readFileSync } from "node:fs";
import { CONTEST, GomokuContest, contestVerdict, xqContestAnalysis } from "../web/contest.js";
import { buildPly } from "../web/xiangqi-analysis.js";
import { Game as XqGame, START_FEN } from "../web/xiangqi-rules.js";

const [game, file, ...rest] = process.argv.slice(2);
if (!file || (game !== "gomoku" && game !== "xiangqi")) throw new Error("用法见文件开头");
const maxAt = rest.indexOf("--max");
const MAX = maxAt >= 0 ? Number(rest[maxAt + 1]) : game === "gomoku" ? 80 : 60;
// 假的钟：和 ladder.mjs 一样（五子棋每问一次 1.4 毫秒、象棋 1/15 毫秒）
const clock = (ms) => {
  let t = 0;
  return () => (t += ms);
};
const recs = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

/** 挑浅分析的大错：算数的手（和 ladder 的 counted 一样：不是只有一步、没定、不是开局库）。 */
const picks = [];
for (const r of recs) {
  const offset = r.moves.length - r.plies.length;
  r.plies.forEach((p, j) => {
    const turn = offset + j + 1;
    if (game === "gomoku" && p.d >= 25 && !p.f && Math.abs(p.b) < 90) picks.push({ moves: r.moves, turn, shallow: p.d, deep: p.dd ?? null });
    // 象棋：弱的几级很快就落后，大错多半出在局势分已经过了 90 的时候；复盘照样标，所以只剔掉已经有杀的（±100）
    if (game === "xiangqi" && p.l !== null && p.l >= 150 && !p.f && !p.bk && Math.abs(p.b) < 100) picks.push({ moves: r.moves, turn, shallow: p.l, deep: p.dd ?? null });
  });
}
const sample = picks.slice(0, MAX);
console.log(`${recs.length} 局，浅分析标大错的 ${picks.length} 手，算前 ${sample.length} 手`);

function gomokuLoss(x, mult) {
  const c = { ...CONTEST.gomoku, budgetMs: CONTEST.gomoku.budgetMs * mult, linePlies: 0 };
  return new GomokuContest({ moves: x.moves, turn: x.turn, now: clock(1.4), config: c }).run();
}

function xiangqiLoss(x, mult) {
  const ms = CONTEST.xiangqi.budgetMs * mult;
  const g = new XqGame({ fen: START_FEN });
  for (const m of x.moves.slice(0, x.turn - 1)) g.play(m);
  const pos = g.pos.copy();
  const move = x.moves[x.turn - 1];
  const before = xqContestAnalysis({ startFen: START_FEN, moves: x.moves.slice(0, x.turn - 1), legalMoves: () => pos.legalMoves() }, { exact: move, now: clock(1 / 15), budgetMs: ms }).run();
  const after = pos.copy();
  after.make(move);
  const over = !after.legalMoves().length;
  const afterRaw = over ? null : xqContestAnalysis({ startFen: START_FEN, moves: x.moves.slice(0, x.turn), legalMoves: () => after.legalMoves() }, { now: clock(1 / 15), budgetMs: ms }).run();
  const ply = buildPly({ pos, move, by: "you", turn: x.turn, before, after: afterRaw, you: pos.side });
  return { loss: ply.loss, before: ply.before };
}

const rows = [];
const t0 = Date.now();
for (const x of sample) {
  const f = game === "gomoku" ? gomokuLoss : xiangqiLoss;
  const a = f(x, 1);
  const b = f(x, 2);
  rows.push({ shallow: x.shallow, deep0: x.deep, loss: a.loss, before: a.before, loss2: b.loss, before2: b.before });
}
console.log(`算了 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);

const q = (xs, p) => {
  const s = xs.filter((v) => v !== null).sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null;
};
const losses = rows.map((r) => r.loss);
console.log(`深算的损失：中位 ${q(losses, 0.5)}，10% ${q(losses, 0.1)}，25% ${q(losses, 0.25)}，75% ${q(losses, 0.75)}；算不出 ${losses.filter((v) => v === null).length}`);
console.log(`局后深算（ladder 的 dd）的损失：中位 ${q(rows.map((r) => r.deep0), 0.5)}，25% ${q(rows.map((r) => r.deep0), 0.25)}`);
const lines = game === "gomoku" ? [3, 5, 8, 10, 12, 15, 20, 25] : [20, 40, 60, 80, 100, 150];
for (const T of lines) {
  const v = (loss, before) => {
    const res = contestVerdict({ game, loss, before });
    return loss === null ? res.overturned : before !== null && before <= -100 ? true : loss < T;
  };
  const one = rows.map((r) => v(r.loss, r.before));
  const two = rows.map((r) => v(r.loss2, r.before2));
  const flips = one.filter(Boolean).length;
  const same = one.filter((o, i) => o === two[i]).length;
  console.log(`线 ${String(T).padStart(3)}：翻案 ${flips}/${rows.length}（${Math.round((100 * flips) / rows.length)}%），和两倍预算判得一样 ${same}/${rows.length}（${Math.round((100 * same) / rows.length)}%）`);
}
