// 围棋游历的关主「记仇」（docs/board-games/journey-design.md §4.5，R4）：从「旧事」里挑一盘「仇」（你翻过她的那几盘），
// 从那盘的转折点开始、她拿你当时那一方、你拿她那一方。插件先用引擎确认这个局面你那方还有得下（局势分不差于 −30：胜率 ≥ 35%）。
// 只要 9 路（游历的局是 9 路）、对弈里记下的、对局记录还在的。挑最近的那一盘；最近的不合格挑下一盘。

import { BLACK, Game, HANDICAP_KOMI, KOMI, WHITE } from "../web/go-rules.js";
import { Search, makeRng } from "../web/go-engine.js";
import type { GoGrudge } from "../web/journey/run.js";
import type { LedgerItem } from "./ledger.js";
import type { GameRecord } from "./records.js";
import { keyTurn } from "./album.js";

/** 你那方的局势分至少多少（−100–100，= (胜率 − 0.5) × 200）。 */
export const GRUDGE_FLOOR = -30;
/** 确认局势用几次模拟（固定种子）。 */
export const GRUDGE_SIMS = 3000;
/** 最多看几盘。 */
const LOOK = 6;

/** 「旧事」里能当「仇」的：围棋、仇、有对局记录、没删的（ledger 里还在就是没删）。最近的在前。 */
export function grudgeItems(items: LedgerItem[]): LedgerItem[] {
  return items.filter((i) => i.game === "go" && i.kind === "chou" && !!i.rec).sort((a, b) => b.at - a.at);
}

/** 这件事的转折点（第几手，1 起）：翻盘的那一手；连赢那种没写的照局势涨得最多的那一手。 */
export function turnOf(item: LedgerItem, rec: GameRecord): number | null {
  const m = /第 (\d+) 手翻盘/.exec(item.text);
  if (m) return Number(m[1]);
  return keyTurn(
    rec.moves.map((x) => x.score),
    null,
  );
}

/** 一盘 + 转折点 → 摆好的局面（转折那一手下之前）。不合格（不是 9 路、摆不出来、你那方太差）回 null。 */
export function grudgeOf(item: LedgerItem, rec: GameRecord, o: { sims?: number } = {}): GoGrudge | null {
  const meta = rec.meta;
  if (meta.game !== "go" || (meta.size ?? 9) !== 9 || meta.mode !== "play") return null;
  const turn = turnOf(item, rec);
  if (!turn || turn < 2 || turn > rec.moves.length) return null;
  const handicap = meta.handicap ?? 0;
  const komi = meta.komi ?? (handicap >= 2 ? HANDICAP_KOMI : KOMI);
  let g: Game;
  try {
    g = new Game({ size: 9, handicap, komi });
    for (const mv of rec.moves.slice(0, turn - 1)) if (!g.play(mv.cell)) return null;
  } catch {
    return null;
  }
  if (g.over) return null;
  // 她拿你那时那一方，你拿她的
  const oldYou = meta.you === "white" ? WHITE : BLACK;
  const you = 3 - oldYou;
  const s = new Search(g, { sims: o.sims ?? GRUDGE_SIMS, ms: Infinity, rng: makeRng(7) });
  while (!s.step(1e9));
  if (!s.best) return null;
  const wrMover = s.best.winrate;
  const wrYou = g.turn === you ? wrMover : 1 - wrMover;
  if ((wrYou - 0.5) * 200 < GRUDGE_FLOOR) return null;
  const cells = g.cells;
  const black: number[] = [];
  const white: number[] = [];
  cells.forEach((c, i) => (c === BLACK ? black.push(i) : c === WHITE ? white.push(i) : 0));
  return {
    rec: rec.id,
    turn,
    you,
    // 让子局白多算 handicap 目（Game 的 bonus）：摆好的局面没有让子，算进贴目里
    komi: komi + (handicap >= 2 ? handicap : 0),
    start: { black, white, turn: g.turn, ko: g.koCell },
    text: `${item.text.replace(/，她到现在不服$/, "")}（${new Date(item.at).getMonth() + 1} 月 ${new Date(item.at).getDate()} 日那盘，第 ${turn} 手）`,
  };
}

/** 从旧事里找一盘（最近的先）。load：照记录 id 读对局记录。 */
export function findGrudge(items: LedgerItem[], load: (id: string) => GameRecord | null, o: { sims?: number } = {}): GoGrudge | null {
  for (const item of grudgeItems(items).slice(0, LOOK)) {
    const rec = load(item.rec!);
    if (!rec) continue;
    const g = grudgeOf(item, rec, o);
    if (g) return g;
  }
  return null;
}
