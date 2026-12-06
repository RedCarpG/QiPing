// 定品（docs/board-games/gufeng-refs.md §2）：她照《棋经十三篇 · 品格篇》的九品给你的评语。纯函数，不看时钟。
// 从哪来：水平分（src/level.ts）的保守值 μ − σ 过了梯子上那一道门的分才升；试探局下完定初品，最低「守拙」；只升不降
// （水平分掉了品不掉，「让她重新看你的水平」也不清）。三种棋各定各的；围棋 9 / 13 / 19 路合成一枚印，取最高的。
// 只出现在三处：升品那一局的终局那句（+ 一声短句，web/sound-synth.js 的 pin）、旧事里一条「师」、棋缘页一枚小印。
// 不出现在对局中、上沿、新局页、难度那一行；界面上不写「段位」「等级」，不报数（docs/adaptive-level.md §11 第 5 条照旧）。
// 定到哪一品存在 level.json 的 pin 里（LevelData.pin）。九个名字和这一品的说法在 web/pins.js（页面的字体子集扫那里）。

import type { PluginReactionLine } from "cirra-plugins-kit/api";
import { PINS, PIN_GATES as PIN_GATES_ALL } from "../web/pins.js";
import type { BoardGame } from "./bond.js";
import { CONFIGS, KINDS, PROBE, type KindState, type LevelData, type LevelKind } from "./level.js";
import type { LedgerEvent } from "./ledger.js";
import { extra } from "./style-parts.js";

export { PINS };

export const TOP = PINS.length - 1;

/** 八道门（说明在 web/pins.js：游历关主的名帖也用同一套）。 */
export const PIN_GATES: Partial<Record<LevelKind, readonly string[]>> = PIN_GATES_ALL;

/** 这种棋八道门的分（低到高）；没有梯子的回 null。 */
export function gatesOf(kind: LevelKind): number[] | null {
  const ids = PIN_GATES[kind];
  const ladder = CONFIGS[kind]?.ladder;
  if (!ids || !ladder) return null;
  return ids.map((id) => {
    const r = ladder.find((x) => x.id === id);
    if (!r) throw new Error(`定品的门 ${id} 不在梯子上`);
    return r.rating;
  });
}

/**
 * 照现在的水平分该是哪一品（0–8）；还定不了回 null：没下过、还在试探（和 planGame 一个判法：试探局没下完、σ 还没到 200）。
 * 试探局下完才定初品；只下手动三档的人没有试探局，σ 降到 200 以下就定。用保守值 μ − σ：把握低时不升。
 */
export function rankOf(st: Pick<KindState, "mu" | "sigma" | "n" | "probe"> | undefined, gates: readonly number[]): number | null {
  if (!st || st.n < 1 || (st.probe && st.sigma > PROBE.doneSigma)) return null;
  const v = st.mu - st.sigma;
  let rank = 0;
  for (const g of gates) {
    if (v < g) break;
    rank++;
  }
  return Math.min(TOP, rank);
}

/** 只升不降：照现在的水平分比原来高（或者头一回定）才回新的那一品，不然回 null。 */
export function nextPin(prev: number | null, st: Pick<KindState, "mu" | "sigma" | "n" | "probe"> | undefined, gates: readonly number[]): number | null {
  const now = rankOf(st, gates);
  if (now === null) return null;
  return prev === null || now > prev ? now : null;
}

export const pinGame = (kind: LevelKind): BoardGame => (kind === "gomoku" || kind === "xiangqi" ? kind : "go");

/** 这种棋现在的品（围棋几种棋盘取最高的）；没定过回 null。 */
export function pinOf(data: Pick<LevelData, "pin">, game: BoardGame): number | null {
  let best: number | null = null;
  for (const k of KINDS) {
    const p = data.pin?.[k];
    if (p && pinGame(k) === game && (best === null || p.rank > best)) best = p.rank;
  }
  return best;
}

/**
 * 调试页「升品 / 降品」（docs/board-games/debug-mode.md §15.4）：从现在看到的那一品（base，没定过是 null）走一步。
 * 升：没定过 → 头一回定「守拙」；已经「入神」→ 再来一遍「入神」（好再听一次）。回这件事（照真的升品那样说、响）。
 * 降：退一品，回 rank、news 是 null（真的不会降品，所以不说、不响）；没定过、已经最低回 null。
 */
export function debugStep(game: BoardGame, base: number | null, dir: "up" | "down"): { rank: number; news: PinNews | null } | null {
  if (dir === "down") return base === null || base <= 0 ? null : { rank: base - 1, news: null };
  const from = base === null ? null : Math.min(base, TOP - 1);
  const rank = from === null ? 0 : from + 1;
  return { rank, news: { game, rank, from } };
}

/** 升品（或头一回定品）这件事：哪种棋、定到哪一品、原来是哪一品（null = 头一回）。 */
export interface PinNews {
  game: BoardGame;
  rank: number;
  from: number | null;
}

/**
 * 一局的水平分更新完以后叫：这种棋该升就记进 data.pin（改 data，调用的人存盘），回这件事；没变回 null。
 * 围棋合成一枚印：别的棋盘已经定得更高时，这个棋盘自己的照记，但不算一件事（印没变）。
 */
export function settlePin(data: LevelData, kind: LevelKind, at: number): PinNews | null {
  const gates = gatesOf(kind);
  if (!gates) return null;
  const game = pinGame(kind);
  const shown = pinOf(data, game);
  const rank = nextPin(data.pin?.[kind]?.rank ?? null, data.kinds[kind], gates);
  if (rank === null) return null;
  data.pin = { ...data.pin, [kind]: { rank, at } };
  return shown === null || rank > shown ? { game, rank, from: shown } : null;
}

const GAME_WORD: Record<BoardGame, string> = { gomoku: "五子棋", go: "围棋", xiangqi: "象棋" };
const ORDINAL = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];

/** 给模型的那句事实：品名、照古书是第几品（入神是一品）、从下往上第几。 */
export function pinFact(n: PinNews): string {
  const p = PINS[n.rank];
  const where = `${n.game === "go" ? "围棋九品" : "借围棋九品的叫法，九品"}的第${ORDINAL[TOP - n.rank]}品，从下往上第${ORDINAL[n.rank]}`;
  return n.from === null
    ? `这盘以后她头一回给主人的${GAME_WORD[n.game]}定品：「${p.name}」（${where}）。`
    : `这盘以后她给主人的${GAME_WORD[n.game]}定了「${p.name}」（${where}；原来是「${PINS[n.from].name}」）。`;
}

/** 终局那句怎么带上定品：事实、口气、叫不了模型时的台词（pin-first / pin-up，src/lines.ts）。 */
export function pinTalk(n: PinNews): { event: string; style: string; fallback: PluginReactionLine } {
  const p = PINS[n.rank];
  return {
    event: pinFact(n),
    style: extra("pin", `两句：先报品名「${p.name}」，再用你自己的话说一句凭什么（这一品的意思是「${p.words}」）。别报数、别说水平分，别说「段位」「等级」「升级」。`),
    fallback: { kind: n.from === null ? "pin-first" : "pin-up", values: { name: p.name, words: p.words } },
  };
}

/** 旧事里那一条「师」（每一品只有一次：key 带着品）。 */
export function pinEvent(n: PinNews): LedgerEvent {
  return { kind: "shi", key: `pin-${n.rank}`, text: `她给你定了「${PINS[n.rank].name}」` };
}

const ORDER: BoardGame[] = ["gomoku", "go", "xiangqi"];

/**
 * 棋缘页的小印：定过品的每种棋一枚（品名 + 这一品的说法）。
 * over：调试页「升品 / 降品」临时指定的（只在内存里，不进 level.json），有就盖过存下来的。
 */
export function pinView(data: Pick<LevelData, "pin">, over: Partial<Record<BoardGame, number>> = {}): { game: BoardGame; name: string; words: string }[] {
  const out: { game: BoardGame; name: string; words: string }[] = [];
  for (const game of ORDER) {
    const rank = over[game] ?? pinOf(data, game);
    if (rank !== null) out.push({ game, name: PINS[rank].name, words: PINS[rank].words });
  }
  return out;
}
