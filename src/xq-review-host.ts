// 象棋复盘（docs/xiangqi.md §3.4，X3）：她讲总评、讲某一手、回你问的（先后在 src/game-host.ts 的 reviewSay、reviewAsk，这里是钩子）；导出棋谱（中文纵线、ICCS、PGN）。
// 从 index.ts 的 activate() 里拆出来，要用的从 deps 进来。

import { mkdirSync, writeFileSync } from "node:fs";

import type { CirraHost } from "cirra-plugins-kit/api";
import { handOut, type HandedOut, type HandOutOpts } from "./hand-out.js";

import type { GameRecord, Records } from "./records.js";

import { xqResultText, type Handicap as XqHandicap, type Reason as XqReason, parseRaw as xqParseRaw } from "./xiangqi.js";

import { XQ_REVIEW_CHARS, xqMateText, xqPointFits, xqPointPlain, xqPointText, xqReviewAskText, xqSummaryText } from "./xiangqi-review.js";
import { mateReplay, xqTurningPoints, type XqPointKind } from "../web/xiangqi-review.js";
import { exportName as xqExportName, toPgn as xqPgn, toText as xqText } from "../web/xiangqi-export.js";
import { buildPly as xqBuildPly } from "../web/xiangqi-analysis.js";
import { openingName as xqOpeningName } from "../web/xiangqi-book.js";
import { toChinese as xqChinese } from "../web/xiangqi-notation.js";
import { BLACK as XQ_BLACK, Position as XqPosition, RED as XQ_RED, START_FEN as XQ_START_FEN } from "../web/xiangqi-rules.js";

import { xqRound, xqStateText, type XqView } from "./xiangqi-talk-text.js";
import type { XqPly } from "../web/xiangqi-analysis.js";

import type { FromPage, ToPage } from "./protocol.js";

import type { ReviewAdapter } from "./game-host.js";
export interface XqReviewDeps {
  cirra: Pick<CirraHost, "data" | "log">;
  /** 交出去的方式（浏览器下载、另存为；都没有就只写进 exports/）。 */
  out: HandOutOpts;
  post(m: ToPage): void;
  records: Records;
  /** 导出完了回给页面的那条（存成了、没存成）。 */
  exported(type: "xq-exported" | "go-exported", id: string, r: HandedOut | null): ToPage;
  /** 象棋的棋风笔记那几行。 */
  xqNotes(): string[];
}

/** 象棋复盘那一局的样子（争一手也用）。 */
export type XqReviewView = ReturnType<typeof createXqReviewHost>["xqReviewView"];

export function createXqReviewHost(d: XqReviewDeps) {
  const { cirra, out: opts, post, records, exported, xqNotes } = d;

  /** 记录里的一局象棋摆成复盘用的样子：着法照规则走（走不通的停住）、记谱插件算；分析是页面报的 raw 按这里的局面重拼的那几步。 */
  function xqReviewView(r: GameRecord, raws: Record<number, [unknown, unknown]>): { v: XqView; scores: (number | null)[]; losses: (number | null)[] } | null {
    if (r.meta.game !== "xiangqi") return null;
    const fen = r.meta.fen ?? XQ_START_FEN;
    const you = r.meta.you === "black" ? XQ_BLACK : XQ_RED;
    const pos = new XqPosition(fen);
    const moves: number[] = [];
    const texts: string[] = [];
    for (const mv of r.moves) {
      if (!pos.legalMoves().includes(mv.cell)) break;
      texts.push(xqChinese(pos.cells, mv.cell));
      moves.push(mv.cell);
      pos.make(mv.cell);
    }
    const v: XqView = {
      mode: r.meta.mode,
      level: r.meta.level,
      you,
      startFen: fen,
      moves,
      texts,
      plies: [],
      handicap: (r.meta.xqHandicap as XqHandicap | undefined) ?? "none",
      giver: r.meta.giver ?? "her",
    };
    for (const [k, pair] of Object.entries(raws)) {
      const t = Number(k);
      if (t < 1 || t > moves.length) continue;
      const before = xqPositionOf(v, t - 1);
      const next = before.copy();
      next.make(moves[t - 1]);
      const b = xqParseRaw(pair[0], before);
      const over = !next.legalMoves().length;
      const a = over || pair[1] === null ? null : xqParseRaw(pair[1], next);
      if (!b || (!over && pair[1] !== null && !a)) continue;
      const ply = xqBuildPly({ pos: before, move: moves[t - 1], by: before.side === you ? "you" : "her", turn: t, before: b, after: a, you });
      // 记录里存的分（下棋时算的）：折线、转折点、讲解都对上它
      const st = r.moves[t - 1];
      if (typeof st.score === "number") ply.score = st.score;
      if (typeof st.diff === "number") ply.loss = st.diff;
      v.plies[t - 1] = ply;
    }
    return { v, scores: moves.map((_, k) => r.moves[k].score ?? null), losses: moves.map((_, k) => r.moves[k].diff ?? null) };
  }

  function xqPositionOf(v: XqView, k: number) {
    const p = new XqPosition(v.startFen);
    for (const mv of v.moves.slice(0, k)) p.make(mv);
    return p;
  }

  /** 象棋复盘的钩子（流水线在 src/game-host.ts 的 reviewSay、reviewAsk）。 */
  const xqReview: ReviewAdapter<NonNullable<ReturnType<typeof xqReviewView>>, Extract<FromPage, { type: "xq-review-say" }>, Extract<FromPage, { type: "xq-review-ask" }>> = {
    view: (r, m) => xqReviewView(r, m.raws),
    chars: XQ_REVIEW_CHARS,
    say(rv, r, m) {
      const { v } = rv;
      const n = v.moves.length;
      const res = r.meta.result
        ? xqResultText({ result: r.meta.result, reason: (r.meta.reason as XqReason | undefined) ?? "agreed", resigned: !!r.meta.resigned, herResigned: !!r.meta.herResigned })
        : "没下完";
      if (m.kind === "mate") {
        // 将死那一下：讲在最后一步后面那一格
        const rep = mateReplay({ startFen: v.startFen, moves: v.moves, scores: rv.scores, you: v.you });
        if (!rep || m.turn !== n + 1) return null;
        const t = xqMateText(v, rep);
        return { sum: false, turn: xqRound(v, n), state: xqStateText(v, { result: { text: res } }), event: t.event, style: t.style, plain: t.plain };
      }
      // 转折点插件按记录自己挑（和页面同一个函数），对得上才讲
      const points = xqTurningPoints({ startFen: v.startFen, moves: v.moves, scores: rv.scores, losses: rv.losses, you: v.you });
      const opening = v.startFen === XQ_START_FEN ? xqOpeningName(v.moves) : null;
      if (m.kind === "sum") {
        const list = points.map((p) => ({ kind: p.kind, ply: v.plies[p.turn - 1] })).filter((p): p is { kind: XqPointKind; ply: XqPly } => !!p.ply && xqPointFits(p.kind, p.ply));
        const s = xqSummaryText({ mode: r.meta.mode, level: r.meta.level, result: r.meta.result, resultText: res, opening }, v, list, xqNotes()[0] ?? "");
        return { sum: true, turn: xqRound(v, n), state: xqStateText(v, { result: { text: res }, notes: xqNotes() }), event: s.event, style: s.style, plain: s.plain };
      }
      const pt = points.find((p) => p.turn === m.turn && p.kind === m.kind);
      const ply = v.plies[m.turn - 1];
      if (!pt || !ply || !xqPointFits(pt.kind, ply)) return null;
      const t = xqPointText(pt.kind, ply, v);
      return { sum: false, turn: xqRound(v, m.turn), state: xqStateText(v, { at: m.turn }), event: t.event, style: t.style, plain: xqPointPlain(pt.kind, ply, v) };
    },
    ask(rv, _r, m) {
      const { v } = rv;
      const at = Math.min(m.turn, v.moves.length);
      const ply = at ? v.plies[at - 1] : undefined;
      const a = xqReviewAskText(ply, ply && m.kind && xqPointFits(m.kind, ply) ? m.kind : null, v);
      return { turn: xqRound(v, at), state: xqStateText(v, { at }), event: a.event, style: a.style, plain: a.plain };
    },
  };

  /** 导出棋谱：中文记谱（.txt）、ICCS 格式的 PGN（.pgn）存进数据文件夹 exports\，回给页面文件名（页面那边能复制）。 */
  function xqExport(id: string) {
    const r = records.load(id);
    if (!r || r.meta.game !== "xiangqi") return post({ type: "xq-exported", id, files: null });
    try {
      const dir = cirra.data.path("exports");
      mkdirSync(dir, { recursive: true });
      const moves = r.moves.map((x) => x.cell);
      const meta = { ...r.meta, startedAt: r.meta.startedAt };
      const base = xqExportName(meta);
      const files: [string, string][] = [
        [`${base}.pgn`, xqPgn(meta, moves)],
        [`${base}.txt`, xqText(meta, moves)],
      ];
      for (const [name, text] of files) writeFileSync(cirra.data.path(`exports/${name}`), text, "utf8");
      // 单独运行：浏览器下载、桌面版另存为（写进 exports/ 的照旧写，§18、§19）
      handOut(files, opts, (r) => post(exported("xq-exported", id, r)));
    } catch (e) {
      cirra.log.warn(`导出棋谱没存成：${String(e)}`);
      post({ type: "xq-exported", id, files: null });
    }
  }

  return { xqReviewView, xqReview, xqExport };
}
