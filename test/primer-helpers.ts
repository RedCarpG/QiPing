// 启蒙测试用：一道题的正解（页面报给插件的那几下）。
import { puzzleById } from "../web/primer-xq-bank.js";
import { Puzzle, answerOf, demoOf } from "../web/primer-xq.js";
import { fromOf, toOf } from "../web/xiangqi-rules.js";

export function rightTrace(id: string): { moves?: number[]; picks?: number[]; choose?: number } {
  const p = puzzleById(id)!;
  if (p.kind === "move") {
    const z = new Puzzle(p);
    const demo = demoOf(p).demo ?? [];
    const mine = p.goal?.mate && p.goal.mate >= 2 ? demo.filter((_, k) => k % 2 === 0) : demo;
    for (const m of mine) z.move(fromOf(m), toOf(m));
    return { moves: z.played.map((x) => x.move) };
  }
  if (p.kind === "choice" || (p.kind === "why" && p.pick === "reason")) return { choose: answerOf(p) as number };
  return { picks: answerOf(p) as number[] };
}
