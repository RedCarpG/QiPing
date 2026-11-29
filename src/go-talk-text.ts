// 下围棋时给模型的文字（docs/go.md §3.3 的头几行）：G1 只有规则、谁执什么、手数、提子、结果——还没有局面分析（G2 才有），
// 所以写明「别评价谁好谁坏、别说坐标和死活」，免得她编。纯函数。

import { adaptLine, type Level } from "./talk-text.js";

/** 围棋 9 路有「棋逢对手」（docs/adaptive-level.md，13、19 路按认真下，level 是 normal）。 */
export const GO_LEVEL_NAME: Record<Level, string> = { easy: "手下留情", normal: "认真", hard: "全力以赴", adaptive: "棋逢对手" };

export interface GoView {
  size: number;
  handicap: number;
  komi: number;
  level: Level;
  you: "black" | "white";
  /** 下过的格子（−1 停一手）。 */
  moves: number[];
  /** 提子：[主人提的, 她提的]。 */
  caps: [number, number];
  /** 指点局（G2）：她让着、拦你的战术错、给提示。没写是对弈。 */
  mode?: "play" | "guide";
  /** 「棋逢对手」（9 路，level 是 adaptive）：试探局、往上换过没有。 */
  adapt?: { probe: boolean; raised?: boolean };
  /** 指点局她落子用水平分高 2 级的那一级（9 路、有把握时），不是「手下留情」那档。 */
  guideStrong?: boolean;
}

/** 「2¾ 子（5.5 目）」：目差换成子（1 子 = 2 目）。和 web/go-rules.js 的 marginText 一样。 */
export function marginText(points: number): string {
  const m = Math.abs(points);
  const zi = m / 2;
  const whole = Math.floor(zi);
  const frac = Math.round((zi - whole) * 4);
  const fr = ["", "¼", "½", "¾"][frac] ?? "";
  const ziText = `${whole || !fr ? whole : ""}${fr}`;
  const mu = Number.isInteger(m) ? String(m) : m.toFixed(1);
  return `${ziText} 子（${mu} 目）`;
}

/** 只要子数那一半（台词里用：「2¾ 子」）。 */
export const marginShort = (points: number) => marginText(points).replace(/（.*$/, "");

export function rulesLine(v: Pick<GoView, "size" | "handicap" | "komi" | "you">): string {
  if (!v.handicap) return `围棋 ${v.size} 路，中国规则数子，贴 3¾ 子（7.5 目）`;
  const giver = v.you === "black" ? "她让主人" : "主人让她";
  return `围棋 ${v.size} 路，中国规则数子；${giver} ${v.handicap} 子（星位摆好、白先下），贴 ${v.komi} 目、黑还白 ${v.handicap} 目`;
}

export function goStateText(
  v: GoView,
  opts: { result?: "you" | "her" | "draw"; margin?: number | null; resigned?: "you" | "her" | null; notes?: string[]; analysis?: boolean; lines?: string[] } = {},
): string {
  const youName = v.you === "black" ? "黑" : "白";
  const herName = v.you === "black" ? "白" : "黑";
  const n = v.moves.length;
  const turnBlack = v.handicap ? n % 2 === 1 : n % 2 === 0;
  const toMove = (turnBlack ? "black" : "white") === v.you ? "主人" : "她";
  const passes = v.moves.length && v.moves[v.moves.length - 1] === -1 ? `；${toMove === "主人" ? "她" : "主人"}刚停了一手` : "";
  const lines = [
    rulesLine(v),
    v.mode === "guide"
      ? `主人执${youName}，她执${herName}；这是指点局：${v.guideStrong ? "她照主人的水平下得强一点" : "她用「手下留情」那档下"}，主人要下战术上的错（送吃、该逃没逃、逃征子、填眼）她会先拦一下（用的是插件自带的引擎）`
      : v.level === "adaptive"
        ? `主人执${youName}，她执${herName}（用的是插件自带的引擎）；${adaptLine({ mode: "play", level: "adaptive", adapt: v.adapt })}`
        : `主人执${youName}，她执${herName}；她的难度：${GO_LEVEL_NAME[v.level]}（用的是插件自带的引擎）`,
    n ? `下了 ${n} 手，轮到${toMove}${passes}；提子：主人提了 ${v.caps[0]} 子，她提了 ${v.caps[1]} 子` : `还没下子，轮到${toMove}`,
  ];
  if (opts.resigned) lines.push(opts.resigned === "you" ? "结果：主人认输，她赢了" : "结果：她认输，主人赢了");
  else if (opts.result) {
    const m = typeof opts.margin === "number" ? marginText(opts.margin) : "";
    lines.push(opts.result === "draw" ? "结果：数子和棋" : `结果：数子${opts.result === "her" ? "她" : "主人"}胜 ${m}`);
  } else if (opts.lines?.length) lines.push(...opts.lines);
  else if (!opts.analysis) lines.push("（这一手的分析还没算完：别评价谁好谁坏、谁领先，别说具体的坐标和死活。）");
  if (opts.notes?.length) lines.push(...opts.notes);
  return lines.join("\n");
}

/** 推给主线的一行（桌宠输入框问到棋时她看得到）。 */
export const goContextLine = (v: GoView) => `在和主人下围棋（${v.size} 路${v.handicap ? `，让 ${v.handicap} 子` : ""}），第 ${v.moves.length} 手`;
