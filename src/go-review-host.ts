// 围棋复盘（docs/go.md §3.4，G4）：她讲总评、讲某一手、回你问的（先后在 src/game-host.ts 的 reviewSay、reviewAsk，这里是钩子）；导出 SGF。
// 从 index.ts 的 activate() 里拆出来，要用的从 deps 进来。

import { mkdirSync, writeFileSync } from "node:fs";

import type { CirraHost } from "cirra-plugins-kit/api";
import { handOut, type HandedOut } from "./hand-out.js";

import type { GameRecord, Records } from "./records.js";

import { foldTurn } from "./go-moments.js";
import type { GoView } from "./go-talk-text.js";
import { cleanGoRaw, goPlyOf } from "./go-guide.js";
import type { GoPly } from "../web/go-analysis.js";
import { BLACK as GO_BLACK, WHITE as GO_WHITE } from "../web/go-rules.js";
import { goFacts, goTurningPoints, type GoFact } from "../web/go-review.js";
import { exportName as goExportName, toSgf } from "../web/go-export.js";
import { GO_REVIEW_CHARS, goPointFits, goPointPlain, goPointText, goReviewAskText, goReviewState, goSummaryText, type GoReviewMeta } from "./go-review.js";

import type { FromPage, ToPage } from "./protocol.js";

import type { ReviewAdapter } from "./game-host.js";
import type { HandOutOpts } from "./hand-out.js";
export interface GoReviewDeps {
  cirra: Pick<CirraHost, "data" | "log">;
  /** 交出去的方式（浏览器下载、另存为；都没有就只写进 exports/）。 */
  out: HandOutOpts;
  post(m: ToPage): void;
  records: Records;
  /** 导出完了回给页面的那条（存成了、没存成）。 */
  exported(type: "xq-exported" | "go-exported", id: string, r: HandedOut | null): ToPage;
  /** 棋风笔记那几行。 */
  notes(): string[];
}

export function createGoReviewHost(d: GoReviewDeps) {
  const { cirra, out: opts, post, records, exported, notes } = d;

  /**
   * 记录里的一局围棋摆成复盘用的样子：着法照规则走（走不通的停住）；每一手的事实（战术）插件自己算；分析是页面报的 raw
   * 按这里的局面重拼的那几手（战术也是插件自己算的）；局势分、损失用记录里存的（下棋时算的）。
   */
  function goReviewView(r: GameRecord, raws: Record<number, [unknown, unknown]>) {
    if (r.meta.game !== "go") return null;
    const size = r.meta.size === 13 || r.meta.size === 19 ? r.meta.size : 9;
    const handicap = r.meta.handicap ?? 0;
    const komi = typeof r.meta.komi === "number" ? r.meta.komi : handicap ? 0.5 : 7.5;
    const you = r.meta.you === "white" ? "white" : "black";
    const youC = you === "black" ? GO_BLACK : GO_WHITE;
    const facts = goFacts({ size, handicap, komi, moves: r.moves.map((x) => x.cell), you: youC });
    const moves = facts.map((f) => f.cell);
    const caps: [number, number] = [0, 0];
    for (const f of facts) caps[f.by === "you" ? 0 : 1] += f.captured;
    const v: GoView = { size, handicap, komi, level: r.meta.level, you, moves, caps, mode: r.meta.mode };
    const plies: (GoPly | null)[] = [];
    const pvs: (number[] | undefined)[] = [];
    for (const [k, pair] of Object.entries(raws)) {
      const t = Number(k);
      if (t < 1 || t > moves.length) continue;
      const before = cleanGoRaw(pair[0], size);
      const after = pair[1] === null ? null : cleanGoRaw(pair[1], size);
      if (!before) continue;
      const ply = goPlyOf(v, t, before, after);
      if (!ply) continue;
      // 记录里存的分（下棋时算的）：折线、转折点、讲解都对上它
      const st = r.moves[t - 1];
      if (typeof st.score === "number") ply.score = st.score;
      if (typeof st.diff === "number" && ply.by === "you") ply.loss = st.diff;
      plies[t - 1] = ply;
      pvs[t - 1] = before.pv;
    }
    const scores = moves.map((_, k) => r.moves[k].score ?? null);
    const losses = moves.map((_, k) => (facts[k].by === "you" ? (r.moves[k].diff ?? null) : null));
    const meta: GoReviewMeta = { mode: r.meta.mode, level: r.meta.level, result: r.meta.result, resigned: !!r.meta.resigned, herResigned: !!r.meta.herResigned };
    const points = goTurningPoints({ size, handicap, komi, moves, you: youC, scores, losses, facts });
    return { v, facts, plies, pvs, points, meta };
  }

  /** 围棋复盘的钩子（流水线在 src/game-host.ts 的 reviewSay、reviewAsk）。 */
  const goReview: ReviewAdapter<NonNullable<ReturnType<typeof goReviewView>>, Extract<FromPage, { type: "go-review-say" }>, Extract<FromPage, { type: "go-review-ask" }>> = {
    view: (r, m) => goReviewView(r, m.raws),
    chars: GO_REVIEW_CHARS,
    say(rv, _r, m) {
      const { v, facts, points, meta } = rv;
      const n = v.moves.length;
      if (m.kind === "sum") {
        const list = points.map((p) => ({ kind: p.kind, fact: facts[p.turn - 1] })).filter((p) => goPointFits(p.kind, p.fact));
        const s = goSummaryText(meta, v, list, notes()[0] ?? "");
        return { sum: true, turn: foldTurn(n, v.size), state: goReviewState(v, meta, n, notes()), event: s.event, style: s.style, plain: s.plain };
      }
      // 转折点插件按记录自己挑（和页面同一个函数），对得上才讲
      const pt = points.find((p) => p.turn === m.turn && p.kind === m.kind);
      const f = facts[m.turn - 1];
      if (!pt || !f || !goPointFits(pt.kind, f)) return null;
      const ply = rv.plies[m.turn - 1] ?? null;
      const t = goPointText(pt.kind, f, ply, v, rv.pvs[m.turn - 1]);
      return { sum: false, turn: foldTurn(m.turn, v.size), state: goReviewState(v, meta, m.turn), event: t.event, style: t.style, plain: goPointPlain(pt.kind, f, ply, v) };
    },
    ask(rv, _r, m) {
      const { v, facts, meta } = rv;
      const at = Math.min(m.turn, v.moves.length);
      const f: GoFact | undefined = at ? facts[at - 1] : undefined;
      const ply = at ? (rv.plies[at - 1] ?? null) : null;
      const a = goReviewAskText(f, ply, f && m.kind && goPointFits(m.kind, f) ? m.kind : null, v, at ? rv.pvs[at - 1] : undefined);
      return { turn: foldTurn(at, v.size), state: goReviewState(v, meta, at), event: a.event, style: a.style, plain: a.plain };
    },
  };

  /** 导出 SGF：存进数据文件夹 exports\（她讲过的复盘挂在那一手上），回给页面文件名（页面那边能复制）。 */
  function goExport(id: string) {
    const r = records.load(id);
    if (!r || r.meta.game !== "go") return post({ type: "go-exported", id, files: null });
    try {
      const dir = cirra.data.path("exports");
      mkdirSync(dir, { recursive: true });
      const comments: Record<number, string> = {};
      if (r.review?.summary) comments[0] = r.review.summary;
      for (const [t, text] of Object.entries(r.review?.points ?? {})) if (Number(t) > 0) comments[Number(t)] = text;
      const base = goExportName(r.meta);
      const sgf = toSgf(r.meta, r.moves.map((x) => x.cell), comments);
      writeFileSync(cirra.data.path(`exports/${base}.sgf`), sgf, "utf8");
      handOut([[`${base}.sgf`, sgf]], opts, (r) => post(exported("go-exported", id, r)));
    } catch (e) {
      cirra.log.warn(`导出棋谱没存成：${String(e)}`);
      post({ type: "go-exported", id, files: null });
    }
  }

  return { goReview, goExport };
}
