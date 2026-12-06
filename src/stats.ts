// 胜负：攒着的成绩（stats.json）、一局完了怎么记、总结给她的那句话。

import { existsSync, readFileSync } from "node:fs";

import { marginText } from "./go-talk-text.js";

import type { GoHcRun } from "./go-handicap.js";
import { XQ_MAX_TURNS, handicapText, xqResultText, type Handicap as XqHandicap, hcRunNext, type HcRun } from "./xiangqi.js";

import { LEVEL_NAME } from "./talk-text.js";
import { GAMES, GO_SIZES, LEVELS, type Level, int } from "./consts.js";
import type { FromPage } from "./protocol.js";

// ── 胜负 ─────────────────────────────

/** 攒着的胜负（插件的数据文件夹里 stats.json）。 */
export interface Stats {
  /** 对弈每档：你赢、她赢、和（五子棋多一栏「跟着你」）。 */
  levels: Record<Level | "adaptive", { you: number; her: number; draw: number }>;
  /** 指导局另记一栏（不算成绩）。 */
  guide: { you: number; her: number; draw: number };
  /** 对弈认真、全力两档的连胜（你的）。 */
  streak: number;
  bestStreak: number;
  /** 围棋每种路数另记一份（「围棋 9 路最长连胜」）。 */
  go?: Partial<Record<"9" | "13" | "19", GoStats>>;
  /** 象棋另记一份（「象棋最长连胜」「最快将死她」）；让子局也算进去。 */
  xiangqi?: XqStats;
}

export interface XqStats extends Omit<GoStats, "levels"> {
  /** 象棋多一栏「跟着你」。 */
  levels: Record<Level | "adaptive", { you: number; her: number; draw: number }>;
  /** 你最快几步将死她（你走的步数；没悔棋、不让子的才算）。 */
  fastestMate: number | null;
  /** 同一难度、同一种让子连着的结果（她提议改让子，docs/xiangqi.md §1.4；X3）。 */
  hcRun?: HcRun | null;
  /** 「最强」（Pikafish，X4）另记一栏：不算进全力以赴、不算连胜、最快将死。 */
  strong?: { you: number; her: number; draw: number };
}

export interface GoStats {
  /** 9 路多一栏「棋逢对手」（有了才写）。 */
  levels: Record<Level, { you: number; her: number; draw: number }> & { adaptive?: { you: number; her: number; draw: number } };
  streak: number;
  bestStreak: number;
  /** 同一难度、同一种让子连着的结果（她提议改让子，docs/go.md §1.5；G4）。 */
  hcRun?: GoHcRun | null;
}

const zero = () => ({ you: 0, her: 0, draw: 0 });
export function emptyStats(): Stats {
  return { levels: { easy: zero(), normal: zero(), hard: zero(), adaptive: zero() }, guide: zero(), streak: 0, bestStreak: 0 };
}
const emptyGo = (): GoStats => ({ levels: { easy: zero(), normal: zero(), hard: zero() }, streak: 0, bestStreak: 0 });
const emptyXq = (): XqStats => ({ levels: { easy: zero(), normal: zero(), hard: zero(), adaptive: zero() }, streak: 0, bestStreak: 0, fastestMate: null });
/** 成绩的名字（最多 12 字）：「围棋 9 路最长连胜」。 */
export const goStreakName = (size: number) => `围棋 ${size} 路最长连胜`;

export function loadStats(file: string): Stats {
  const stats = emptyStats();
  const wdl = (s: { you?: unknown; her?: unknown; draw?: unknown } | undefined) => ({
    you: int(s?.you, 1e6) ?? 0,
    her: int(s?.her, 1e6) ?? 0,
    draw: int(s?.draw, 1e6) ?? 0,
  });
  try {
    if (!existsSync(file)) return stats;
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<Stats>;
    for (const l of [...LEVELS, "adaptive" as const]) if (raw.levels?.[l]) stats.levels[l] = wdl(raw.levels[l]);
    if (raw.guide) stats.guide = wdl(raw.guide);
    stats.streak = int(raw.streak, 1e6) ?? 0;
    stats.bestStreak = int(raw.bestStreak, 1e6) ?? 0;
    for (const n of GO_SIZES) {
      const g = raw.go?.[String(n) as "9"];
      if (!g) continue;
      const out = emptyGo();
      for (const l of LEVELS) if (g.levels?.[l]) out.levels[l] = wdl(g.levels[l]);
      if (g.levels?.adaptive) out.levels.adaptive = wdl(g.levels.adaptive);
      out.streak = int(g.streak, 1e6) ?? 0;
      out.bestStreak = int(g.bestStreak, 1e6) ?? 0;
      const r = g.hcRun;
      if (r && typeof r.key === "string" && r.key.length <= 60 && (r.who === "you" || r.who === "her")) out.hcRun = { key: r.key, who: r.who, n: int(r.n, 1e6) ?? 0 };
      (stats.go ??= {})[String(n) as "9"] = out;
    }
    if (raw.xiangqi) {
      const x = raw.xiangqi;
      const out = emptyXq();
      for (const l of [...LEVELS, "adaptive" as const]) if (x.levels?.[l]) out.levels[l] = wdl(x.levels[l]);
      out.streak = int(x.streak, 1e6) ?? 0;
      out.bestStreak = int(x.bestStreak, 1e6) ?? 0;
      out.fastestMate = int(x.fastestMate, XQ_MAX_TURNS) || null;
      if (x.strong) out.strong = wdl(x.strong);
      const r = x.hcRun;
      if (r && typeof r.key === "string" && r.key.length <= 60 && (r.who === "you" || r.who === "her")) out.hcRun = { key: r.key, who: r.who, n: int(r.n, 1e6) ?? 0 };
      stats.xiangqi = out;
    }
  } catch {
    // 坏了就从头算
  }
  return stats;
}

export type GameEnd = Extract<FromPage, { type: "game-end" }>;

/** 一局完了改胜负：指导局另记，不算连胜；围棋按路数另记。 */
export function tally(stats: Stats, end: GameEnd): Stats {
  if (end.game === "xiangqi" && end.mode === "guide") {
    stats.guide[end.result]++;
    return stats;
  }
  if (end.game === "xiangqi") {
    const x = (stats.xiangqi ??= emptyXq());
    // 「最强」（Pikafish）单独一栏，别的都不动（连胜、最快将死、让子提议）
    if (end.strong) {
      (x.strong ??= zero())[end.result]++;
      return stats;
    }
    // 「跟着你」单独一栏；连胜照认真算，试探局不算（和五子棋一样）
    x.levels[end.adaptive ? "adaptive" : end.level][end.result]++;
    if (end.level !== "easy" && !end.probe) {
      if (end.result === "you") x.streak++;
      else if (end.result === "her") x.streak = 0;
      x.bestStreak = Math.max(x.bestStreak, x.streak);
    }
    if (end.result === "you" && end.reason === "mate" && !end.undos && end.xqHandicap === "none" && end.level !== "easy" && !end.probe)
      x.fastestMate = x.fastestMate ? Math.min(x.fastestMate, end.yourMoves) : end.yourMoves;
    // 让子她提议：同一难度、同一种让子连着的结果（「棋逢对手」不算：她自己会调力气；揭棋不算：没有让子，也不断开平时象棋连着的）
    if (!end.adaptive && !end.jieqi)
      x.hcRun = hcRunNext(x.hcRun ?? null, { mode: end.mode, level: end.level, handicap: (end.xqHandicap ?? "none") as XqHandicap, giver: end.giver ?? "her", result: end.result, probe: end.probe });
    return stats;
  }
  if (end.game === "go") {
    const key = String(end.size ?? 9) as "9";
    const g = ((stats.go ??= {})[key] ??= emptyGo());
    // 「棋逢对手」（9 路）单独一栏，连胜照认真算；试探局不算连胜
    if (end.adaptive) (g.levels.adaptive ??= zero())[end.result]++;
    else g.levels[end.level][end.result]++;
    if (end.level !== "easy" && !end.probe) {
      if (end.result === "you") g.streak++;
      else if (end.result === "her") g.streak = 0;
      g.bestStreak = Math.max(g.bestStreak, g.streak);
    }
    return stats;
  }
  if (end.mode === "guide") {
    stats.guide[end.result]++;
    return stats;
  }
  // 「跟着你」单独一栏；连胜照认真、全力那样算（她在认真跟你下，§4.5），试探局不算（她还在看你）
  stats.levels[end.adaptive ? "adaptive" : end.level][end.result]++;
  if (end.level !== "easy" && !end.probe) {
    if (end.result === "you") stats.streak++;
    else if (end.result === "her") stats.streak = 0;
    stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
  }
  return stats;
}

/** 围棋一局的结果（「她胜 2¾ 子（5.5 目）」「主人认输」）。 */
export function goResultText(end: GameEnd): string {
  if (end.resigned) return "主人认输，她赢了";
  if (end.herResigned) return "她认输，主人赢了";
  if (end.agreed) return "主人求和，她答应了，和棋";
  if (end.result === "draw") return "数子和棋";
  const m = typeof end.margin === "number" ? marginText(end.margin) : "";
  return `数子${end.result === "her" ? "她" : "主人"}胜 ${m}`;
}

/** 一局的小结（最多 80 字）：她下一句聊天时知道。 */
export function summary(end: GameEnd, stats: Stats): string {
  if (end.game === "xiangqi") {
    const you = end.herColor === "red" ? "执黑" : "执红";
    const hc = end.xqHandicap && end.xqHandicap !== "none" ? `，${handicapText(end.xqHandicap, end.giver ?? "her")}` : "";
    const x = stats.xiangqi;
    const res = xqResultText({ result: end.result, reason: end.reason ?? "agreed", resigned: end.resigned, herResigned: !!end.herResigned });
    const guide = end.mode === "guide";
    const tail = [end.undos ? `悔棋 ${end.undos} 次` : "", !guide && end.level !== "easy" && x && x.streak >= 2 ? `主人 ${x.streak} 连胜` : ""].filter(Boolean).join("，");
    return `象棋（${guide ? "指点" : end.strong ? "最强 · Pikafish" : LEVEL_NAME[end.adaptive ? "adaptive" : end.level]}${hc}）：主人${you}，${end.moves} 步，${res}${tail ? `（${tail}）` : ""}`.slice(0, 80);
  }
  if (end.game === "go") {
    const you = end.herColor === "black" ? "执白" : "执黑";
    const hc = end.handicap ? `，${end.herColor === "black" ? "主人让她" : "她让主人"} ${end.handicap} 子` : "";
    const g = stats.go?.[String(end.size ?? 9) as "9"];
    const tail = [end.undos ? `悔棋 ${end.undos} 次` : "", end.level !== "easy" && g && g.streak >= 2 ? `主人 ${g.streak} 连胜` : ""].filter(Boolean).join("，");
    return `围棋 ${end.size ?? 9} 路（${LEVEL_NAME[end.adaptive ? "adaptive" : end.level]}${hc}）：主人${you}，${end.moves} 手，${goResultText(end)}${tail ? `（${tail}）` : ""}`.slice(0, 80);
  }
  const you = end.herColor === "black" ? "执白" : "执黑";
  const head = end.mode === "guide" ? `${GAMES[end.game]}（指点）：主人${you}` : `${GAMES[end.game]}（${LEVEL_NAME[end.adaptive ? "adaptive" : end.level]}）：主人${you}`;
  const body =
    end.result === "you"
      ? `下到第 ${end.moves} 手连五，赢了你`
      : end.result === "draw"
        ? end.agreed
          ? `第 ${end.moves} 手主人求和，她答应了，和棋`
          : `下满了，和棋`
        : end.resigned
          ? `第 ${end.moves} 手认输，你赢了`
          : `第 ${end.moves} 手被你连五，你赢了`;
  const tail = [end.undos ? `悔棋 ${end.undos} 次` : "", end.mode === "play" && end.level !== "easy" && !end.probe && stats.streak >= 2 ? `主人 ${stats.streak} 连胜` : ""]
    .filter(Boolean)
    .join("，");
  return `${head}，${body}${tail ? `（${tail}）` : ""}`.slice(0, 80);
}

/** 结束时她说哪一种。 */
export function endKind(end: GameEnd): string {
  if (end.game === "xiangqi") {
    if (end.result === "draw") return "xq-draw";
    if (end.resigned) return "resign";
    if (end.herResigned) return "xq-her-resign";
    if (end.result === "her") return "xq-she-won";
    return end.level === "hard" ? "xq-you-won-hard" : "xq-you-won";
  }
  // 你求和、她接了（五子棋、围棋）
  if (end.agreed) return "draw-agreed";
  if (end.game === "go") {
    if (end.result === "draw") return "draw";
    if (end.resigned) return "resign";
    if (end.herResigned) return "go-her-resign";
    if (end.result === "her") return "go-she-won";
    // 赢了全力以赴的她：有专门那一池（不当翻盘说，翻盘要她真的占过上风）
    return end.level === "hard" && end.mode === "play" ? "go-you-won-hard" : "go-you-won";
  }
  if (end.result === "draw") return "draw";
  if (end.result === "her") return end.resigned ? "resign" : "she-won";
  return end.level === "hard" && end.mode === "play" && !end.adaptive ? "you-won-hard" : "you-won";
}
