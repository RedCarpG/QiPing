// 一局下完她的表情和动作（主线接口 1.32 的五个「一局下完」时刻：cheer 得意、pout 不服、relieved 松口气、stunned 愣住、applaud 服气）。
// 一张表：结果 → 表情 emotion + 时刻 moment。终局那句台词（she-won、you-won…）、ending、回到桌面那句（after-*）都照这张表带。
// 主线比 1.32 旧（cirra.api < 1.32）时，talk-host.ts 的 react 用 momentFor 退回 greet / dizzy / annoyed（旧主线收到不认识的 moment 会整个拒掉）。

import type { PluginEmotion, PluginMoment } from "cirra-plugins-kit/api";
import { apiFits } from "cirra-plugins-kit/api";

/**
 * 一局怎么完的（表的行）：
 * - she-won 她赢了；she-won-close 她险胜；
 * - you-won 你赢了；you-won-stunned 你赢了全力以赴的她、或者翻盘；
 * - graduate 指点局出师；primer 启蒙结业（第十课 / 第八课那一盘、结业题全过）；
 * - resign 你认输、her-resign 她认输、draw 和棋：照旧（不用新时刻）。
 */
export const FINALES = ["she-won", "she-won-close", "you-won", "you-won-stunned", "graduate", "primer", "resign", "her-resign", "draw"] as const;
export type Finale = (typeof FINALES)[number];
export const isFinale = (v: unknown): v is Finale => typeof v === "string" && (FINALES as readonly string[]).includes(v);

export interface Face {
  emotion: PluginEmotion;
  moment?: PluginMoment;
}

export const FINALE: Record<Finale, Face> = {
  "she-won": { emotion: "happy", moment: "cheer" },
  "she-won-close": { emotion: "happy", moment: "relieved" },
  "you-won": { emotion: "sad", moment: "pout" },
  "you-won-stunned": { emotion: "surprised", moment: "stunned" },
  graduate: { emotion: "happy", moment: "applaud" },
  primer: { emotion: "happy", moment: "applaud" },
  resign: { emotion: "neutral", moment: "annoyed" },
  "her-resign": { emotion: "sad", moment: "dizzy" },
  draw: { emotion: "neutral" },
};

/**
 * 险胜的挑法（分都是主人看的局势分，−100–100）：她赢的局里，
 * - 前 MIN_TURN（4）手以后，局势到过 ≥ CLOSE（30，也就是她这边 ≤ −30）：她一度落下风；
 * - 或者围棋数子赢、只赢 ≤ CLOSE_MARGIN（3 目，1½ 子）以内：最后官子才分出来（13、19 路没有每一手的分，只能看这个）。
 * 认输赢的不算险胜（你放弃了）。「最后几手才赢定」五子棋、象棋没有可靠的判法（必胜一出来就几手内结束），不另挑。
 */
export const CLOSE = 30;
export const CLOSE_MARGIN = 3;
/** 前几手不看（开局的浅分析起伏大），和 aftermath.ts 的 KEY.minTurn 一样。 */
export const MIN_TURN = 4;
/** 翻盘的线：你赢的局里局势到过 ≤ −60，和 aftermath.ts 的 COMEBACK 一样（这里不引它，免得两个文件互相引）。 */
export const STUNNED_LOW = 60;

export interface FinaleInput {
  result: "you" | "her" | "draw";
  /** 你认输。 */
  resigned: boolean;
  /** 她认输（围棋、象棋）。 */
  herResigned?: boolean;
  /** 你赢的是「全力以赴」的她（对弈、不是「棋逢对手」）。 */
  hard?: boolean;
  /** 每一手以后的局势（主人看）：下标 k 是第 k + 1 手；没有分的写 null。 */
  scores?: readonly (number | null | undefined)[];
  /** 围棋数子的差（目，正负都行）。 */
  margin?: number | null;
  /** 这一局指点出师。 */
  graduated?: boolean;
  /** 这一局是启蒙最后那一盘（下完就结业）。 */
  primer?: boolean;
}

/**
 * 终局那句台词换哪种：险胜换 she-won-close，翻盘（不是「全力以赴」那种）换 you-won-comeback；别的照 endKind。
 * 五子棋 she-won / you-won、象棋 xq-*、围棋 go-* 都换成这两句（不分棋，没有变量）。
 */
export function endLine(kind: string, f: Finale): string {
  if (f === "she-won-close" && kind.endsWith("she-won")) return "she-won-close";
  if (f === "you-won-stunned" && kind.endsWith("you-won")) return "you-won-comeback";
  return kind;
}

/** 前 4 手以后到过的最高、最低（主人看）。没有分回 null。 */
export function range(scores: readonly (number | null | undefined)[] = []): { high: number; low: number } | null {
  let out: { high: number; low: number } | null = null;
  scores.forEach((s, k) => {
    if (k + 1 <= MIN_TURN || typeof s !== "number" || !Number.isFinite(s)) return;
    out = out ? { high: Math.max(out.high, s), low: Math.min(out.low, s) } : { high: s, low: s };
  });
  return out;
}

/** 这一局是表里的哪一行。先看启蒙、出师（那件事比输赢要紧），再看和棋、认输，最后输赢。 */
export function finaleOf(o: FinaleInput): Finale {
  if (o.primer) return "primer";
  if (o.graduated) return "graduate";
  if (o.result === "draw") return "draw";
  if (o.resigned) return "resign";
  if (o.herResigned) return "her-resign";
  const r = range(o.scores);
  if (o.result === "her") {
    if (r && r.high >= CLOSE) return "she-won-close";
    if (typeof o.margin === "number" && Math.abs(o.margin) <= CLOSE_MARGIN) return "she-won-close";
    return "she-won";
  }
  if (o.hard || (r && r.low <= -STUNNED_LOW)) return "you-won-stunned";
  return "you-won";
}

export const faceOf = (o: FinaleInput): Face => FINALE[finaleOf(o)];

/** 主线 1.32 起才认的五个（1.31 是天气）。 */
export const NEW_MOMENTS = ["cheer", "pout", "relieved", "stunned", "applaud"] as const satisfies readonly PluginMoment[];

/** 旧主线（< 1.32）退回哪个：赢的 greet，被翻盘 dizzy，输了不服 annoyed。 */
export const OLD_MOMENT: Record<(typeof NEW_MOMENTS)[number], PluginMoment> = {
  cheer: "greet",
  relieved: "greet",
  applaud: "greet",
  stunned: "dizzy",
  pout: "annoyed",
};

/** 主线认不认 1.32 的时刻（cirra.api 读不出来当旧的）。 */
export const hasNewMoments = (api: string | undefined) => typeof api === "string" && apiFits("1.32", api) === "ok";

/** 按主线版本换时刻：新的照用，旧主线换成 OLD_MOMENT。 */
export function momentFor(moment: PluginMoment | undefined, api: string | undefined): PluginMoment | undefined {
  if (!moment || !(moment in OLD_MOMENT) || hasNewMoments(api)) return moment;
  return OLD_MOMENT[moment as keyof typeof OLD_MOMENT];
}

/** 结业不是下那一盘结的（考过结业题、学完最后一课）：ending 说完等多久拍手（主线 pet.react 两秒一次）。 */
export const PRIMER_APPLAUD_MS = 2500;
