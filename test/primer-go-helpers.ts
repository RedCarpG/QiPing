// 围棋启蒙测试用：一道题的正解（页面报给插件的那几下）。
import { puzzleById } from "../web/primer-go-bank.js";
import { PASS, Puzzle, answerOf, demoOf } from "../web/primer-go.js";

export function goRightTrace(id: string): { moves?: number[]; picks?: number[]; choose?: number } {
  const p = puzzleById(id)!;
  if (p.kind === "move") {
    const z = new Puzzle(p);
    // 演示里你的那几手（她的应自动下，跳过）
    for (const c of demoOf(p).demo ?? []) {
      if (z.done) break;
      if (z.game.cells[c]) continue;
      if (z.game.whyIllegal(c) !== null) continue;
      const r = z.move(c);
      if (!r.ok) break;
      if (r.reply !== undefined && r.reply !== PASS) continue;
    }
    return { moves: [...z.played] };
  }
  if (p.kind === "choice") return { choose: answerOf(p) as number };
  return { picks: answerOf(p) as number[] };
}
