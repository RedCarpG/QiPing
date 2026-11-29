// 围棋让子她提议（docs/go.md §1.5、§9 第 7 条，G4）：同一路数、同一难度、同一种让子连赢 / 连输 3 局，下一局开局她说一句，
// 上沿一个小按钮点了才改（不自动改）。「棋逢对手」不提（她自己调力气），指点、启蒙那盘、试探局不算。和象棋（src/xiangqi.ts 的 hcOfferOf）一个样子。

import { MAX_HANDICAP } from "../web/go-rules.js";

/** 连着几局才提（§1.5）。 */
export const GO_HC_RUN = 3;

export interface GoHcRun {
  /** 路数|难度|让几子|谁让（不让子写 her）。 */
  key: string;
  who: "you" | "her";
  n: number;
}

const keyOf = (c: { size: number; level: string; handicap: number; giver: "her" | "you" }) => `${c.size}|${c.level}|${c.handicap}|${c.handicap ? c.giver : "her"}`;

/** 一局完了更新连着的结果（指点、试探局、「棋逢对手」、启蒙那一盘不算；和棋断开）。 */
export function goHcRunNext(
  run: GoHcRun | null,
  end: { mode: string; level: string; size: number; handicap: number; giver: "her" | "you"; result: "you" | "her" | "draw"; probe?: boolean; adaptive?: boolean; primer?: boolean },
): GoHcRun | null {
  if (end.mode !== "play" || end.probe || end.adaptive || end.primer || end.level === "adaptive") return run;
  if (end.result === "draw") return null;
  const key = keyOf(end);
  if (run && run.key === key && run.who === end.result) return { ...run, n: run.n + 1 };
  return { key, who: end.result, n: 1 };
}

/**
 * 开局时看要不要提议改让子。cur 是这一局的设置。她那边给你的好处记成一个数：她让你 k 子是 +k、你让她 k 子是 −k、分先是 0；
 * 连赢少一档、连输多一档（±1 子；1 子不存在：+2 ↔ 0 ↔ −2）。超过这一路的上限不提。
 * 回 { handicap, giver, dir, line（台词 id）, stones（填进台词的子数）} 或者 null。
 */
export function goHcOfferOf(
  run: GoHcRun | null,
  cur: { mode: string; level: string; size: number; handicap: number; giver: "her" | "you"; adaptive?: boolean },
): { handicap: number; giver: "her" | "you"; dir: "less" | "more"; line: string; stones: number } | null {
  if (!run || run.n < GO_HC_RUN || cur.mode !== "play" || cur.adaptive || cur.level === "adaptive") return null;
  if (run.key !== keyOf(cur)) return null;
  const v = cur.handicap ? (cur.giver === "her" ? cur.handicap : -cur.handicap) : 0;
  const step = (x: number, d: number) => {
    const y = x + d;
    return Math.abs(y) === 1 ? y + d : y;
  };
  const dir = run.who === "you" ? "less" : "more";
  const next = step(v, dir === "less" ? -1 : 1);
  const max = MAX_HANDICAP[cur.size as 9 | 13 | 19] ?? 4;
  if (Math.abs(next) > max) return null;
  const handicap = Math.abs(next);
  const giver: "her" | "you" = next < 0 ? "you" : "her";
  // 她说哪一句：她还在让你（少让 / 多让）、你让她（让我 / 少让我）
  if (dir === "less")
    return v > 0
      ? { handicap, giver, dir, line: handicap ? "go-hc-less" : "go-hc-even", stones: handicap }
      : { handicap, giver, dir, line: "go-hc-you-more", stones: handicap };
  return v >= 0 ? { handicap, giver, dir, line: "go-hc-more", stones: handicap } : { handicap, giver, dir, line: handicap ? "go-hc-you-less" : "go-hc-even-you", stones: handicap };
}
