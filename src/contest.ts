// 争一手（docs/board-games/gufeng-refs.md §4 第一步）：复盘里你不服她标的大错，页面深算完了（web/contest.js）报过来，
// 这里拼给模型的事实和口气、叫不了模型时那一句的「为什么」、旧事那一条。纯函数：判翻没翻案在页面（contestVerdict），
// 这里只照着那一局的记录重摆着法、拼字。

import { BLACK, SIZE, WHITE, fiveThrough } from "../web/gomoku-rules.js";
import { lineText, lossWords, positionAt } from "../web/xiangqi-review.js";
import { START_FEN } from "../web/xiangqi-rules.js";
import { coord } from "./talk-text.js";
import type { LedgerEvent } from "./ledger.js";

/** 一局最多争几手（页面也是 2）。 */
export const CONTEST_MAX = 2;
/** 她讲的最多多少字。 */
export const CONTEST_CHARS = 90;
/** 罚你的那条线最多摆几手（写进事实里的）。 */
const LINE_MAX = 5;

export interface ContestFacts {
  game: "gomoku" | "xiangqi";
  turn: number;
  overturned: boolean;
  /** 页面判的理由：fine 深算不亏、lost 走之前就输定了、bad 没看错、unsure 算不出。 */
  reason: "fine" | "lost" | "bad" | "unsure";
  /** 深算的损失（五子棋局势分的点、象棋分）；算不出是 null。 */
  loss: number | null;
  /** 对局里标大错时的损失（记录里存的）。 */
  shallow: number | null;
  /** 罚你的那几手（你那一手以后，她先）。 */
  line: number[];
}

/** 那一局（记录里的着法；象棋带开局局面）。 */
export interface ContestGame {
  moves: number[];
  startFen?: string;
}

const unitOf = (game: ContestFacts["game"]) => (game === "xiangqi" ? "步" : "手");

/** 第 turn 手写成字：五子棋坐标、象棋记谱。 */
export function moveWords(f: Pick<ContestFacts, "game" | "turn">, g: ContestGame): string {
  const m = g.moves[f.turn - 1];
  if (m === undefined) return "";
  if (f.game === "xiangqi") return lineText(positionAt(g.startFen ?? START_FEN, g.moves, f.turn - 1), [m])[0] ?? "";
  return coord(m);
}

/** 罚你的那条线写成字（照规则摆得下去的那几手），还有摆完是不是她连五了（五子棋）。 */
export function punishWords(f: ContestFacts, g: ContestGame): { words: string[]; five: boolean } {
  const line = f.line.slice(0, LINE_MAX);
  if (f.game === "xiangqi") return { words: lineText(positionAt(g.startFen ?? START_FEN, g.moves, f.turn), line), five: false };
  const cells = new Int8Array(SIZE * SIZE);
  g.moves.slice(0, f.turn).forEach((c, j) => (cells[c] = j % 2 === 0 ? BLACK : WHITE));
  const words: string[] = [];
  let color = f.turn % 2 === 0 ? BLACK : WHITE;
  let five = false;
  for (const c of line) {
    if (!Number.isInteger(c) || c < 0 || c >= SIZE * SIZE || cells[c]) break;
    cells[c] = color;
    words.push(coord(c));
    if (fiveThrough(cells, c % SIZE, Math.floor(c / SIZE), color)) {
      five = true;
      break;
    }
    color = color === BLACK ? WHITE : BLACK;
  }
  return { words, five };
}

/** 没翻案时那一句的「为什么」（算法拼的；叫不了模型时她的台词里用）。 */
export function heldWhy(f: ContestFacts, g: ContestGame): string {
  const { words, five } = punishWords(f, g);
  const u = unitOf(f.game);
  if (f.game === "xiangqi") return words.length ? `照你这么走，往下 ${words.length} 步${lossWords(f.loss ?? 0)}。` : `这一步${lossWords(f.loss ?? 0)}。`;
  if (five) return `照你这手往下 ${words.length} ${u}，我就连上了。`;
  return words.length ? `照你这手往下 ${words.length} ${u}，局面就倒向我了。` : "这一手确实亏。";
}

/** 讲争一手的结果：event、style（口气「侠气」由 voice.ts 统一加）。 */
export function contestText(f: ContestFacts, g: ContestGame): { event: string; style: string } {
  const u = unitOf(f.game);
  const head = `复盘里，主人不服第 ${f.turn} ${u}（${moveWords(f, g)}）——她原来标的是大错${f.shallow !== null ? `（差 ${f.shallow}${f.game === "xiangqi" ? " 分" : ""}）` : ""}。她又深算了一遍`;
  if (f.overturned) {
    const why = f.reason === "lost" ? "这一手之前主人就已经输定了，走哪都一样，不该算到这一手头上" : `这一手其实不亏${f.loss !== null ? `（只差 ${f.loss}）` : ""}`;
    return {
      event: `${head}：她看错了，${why}。那个转折点改标成「不算错」。`,
      style: "一两句。先干脆认错（「……是我看浅了」这个意思），再说一句算主人的；不找补、不嘴硬，别报分数。",
    };
  }
  const { words, five } = punishWords(f, g);
  const tail = f.game === "xiangqi" ? lossWords(f.loss ?? 0) : five ? "她连五了" : `主人差 ${f.loss ?? f.shallow ?? 0} 分`;
  const line = words.length ? `照主人的走法往下 ${words.length} ${u}：${words.join(" ")}，${tail}` : tail;
  return {
    event: `${head}，没看错：${line}。棋盘上摆着这条线。`,
    style: `一两句，照上面那几${u}说为什么这一${u}不行（最多提一${u}）；口气笃定、有点得意，但别挖苦。分析里没有的别编。`,
  };
}

/** 翻了案：旧事记一条「趣」（她看浅了，被主人抓到）。同一种事 7 天内只记一次（ledger.ts 的 record 管）。 */
export function contestEvent(f: Pick<ContestFacts, "game" | "turn">): LedgerEvent {
  return { kind: "qu", key: "contest-won", text: `复盘里你不服第 ${f.turn} ${unitOf(f.game)}，她深算以后认了：是她看浅了` };
}

// ── 第二步：亲手下（页面 web/contest.js 的 handVerdict 判；这里拼给模型的事实、旧事那一条）──

/** 亲手下比完了：ok 算你有理；reason won 你赢了 / lost 她赢了 / close 差得不多 / far 差得多 / unsure 算不清；gap 差多少（五子棋点、象棋分）；plies 下了几手。 */
export interface HandFacts {
  game: "gomoku" | "xiangqi";
  turn: number;
  ok: boolean;
  reason: "won" | "lost" | "close" | "far" | "unsure";
  gap: number | null;
  plies: number;
}

/** 讲亲手下的结果：event、style（口气「侠气」由 voice.ts 统一加）。 */
export function handText(f: HandFacts, g: ContestGame): { event: string; style: string } {
  const u = unitOf(f.game);
  const head = `复盘里，主人不服第 ${f.turn} ${u}（${moveWords(f, g)}），她深算以后没改口；主人就照自己的走法接着下了 ${f.plies} ${u}，她用全力来罚`;
  if (f.ok) {
    const how = f.reason === "won" ? (f.game === "xiangqi" ? "主人反倒将死了她" : "主人反倒连上了五") : "到头比局势，和该走的那一手差得不多";
    return {
      event: `${head}：${how}。这一${u}算主人有理，那个转折点改标成「不算错」。`,
      style: "一两句。认下来（这一手算主人的），可以带点意外或佩服；不找补、不嘴硬，别报分数。",
    };
  }
  const how =
    f.reason === "lost"
      ? f.game === "xiangqi"
        ? "她将死了主人"
        : "她连上了五"
      : f.reason === "unsure"
        ? "局势她也算不太清，照原来的判"
        : f.game === "xiangqi"
          ? `到头比局势，主人比该走的${lossWords(f.gap ?? 0)}`
          : "到头比局势，主人比该走的落后不少";
  return {
    event: `${head}：${how}。这一${u}还是算错，什么都不扣。`,
    style: "一两句。说明下到头还是她占着，口气笃定、有点得意，但别挖苦；夸一句主人肯亲手下。分析里没有的别编，别报分数。",
  };
}

/** 亲手下算你有理：旧事记一条「趣」（和翻案同一种事，7 天内只记一次）。 */
export function handEvent(f: Pick<HandFacts, "game" | "turn">): LedgerEvent {
  return { kind: "qu", key: "contest-won", text: `复盘里你不服第 ${f.turn} ${unitOf(f.game)}，照自己的走法亲手下给她看，她认了` };
}
