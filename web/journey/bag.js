// 棋袋（游历五子棋的新底子）：一盘里你的子不是无限的——一袋棋子，手上亮着 BAG_HAND 颗，每手挑一颗下、再从袋里补一颗；
// 手上和袋里都空了还没连成五个，这一盘就输了。袋里除了素子，还有带本事的子（STONES）。
// 这里只有表和洗牌；一盘里怎么抽、怎么下在 level.js 的 LevelGame（spec.bag），整趟的袋子怎么长在 run.js。
import { rng } from "./cards.js";

/** 袋子最多几颗（存档读回来按它截）。 */
export const BAG_MAX = 40;
/** 手上亮几颗。 */
export const BAG_HAND = 3;
/** 一盘里能换几次手（手上的放回袋里、洗过、重抽）。 */
export const BAG_SWAPS = 2;
/** 养子：这一手连成几个起算。 */
export const GROW_RUN = 3;
/** 养子：袋里添几颗素子。 */
export const GROW_ADD = 2;

/**
 * 棋子。ch：棋子上那一个字；text：一句说清它做什么。
 *   plain 素子 · twin 对子（下完再跟一颗素子，两颗不在同一条线上隔 4 格以内）· rock 磐石（落下的是石头）·
 *   break 破子（落下后拿掉旁边一颗她的子）· turn 化子（落下后把旁边一颗她的子变成石头）· grow 养子（连成 GROW_RUN 个以上，袋里添 GROW_ADD 颗素子）。
 */
export const STONES = [
  { id: "plain", ch: "素", name: "素子", text: "普通的一颗子。" },
  { id: "twin", ch: "对", name: "对子", text: "下完再跟一颗素子（两颗不在同一条线上隔 4 格以内）。" },
  { id: "rock", ch: "磐", name: "磐石", text: "落下的是石头，谁都不能用。" },
  { id: "break", ch: "破", name: "破子", text: "落下后拿掉旁边一颗她的子。" },
  { id: "turn", ch: "化", name: "化子", text: "落下后把旁边一颗她的子变成石头。", rare: true },
  { id: "grow", ch: "养", name: "养子", text: "这一手连成三个以上，袋里添两颗素子。" },
];
export const stoneById = (id) => STONES.find((s) => s.id === id) ?? null;
/** 带本事的（赢了以后能挑进袋里的）。 */
export const SPECIAL_STONES = STONES.filter((s) => s.id !== "plain").map((s) => s.id);

/** 一次往袋里换几颗（挑一样棋子：袋里这么多颗素子换成它；素子不够换几颗算几颗）。 */
export const STONE_COPIES = 2;

/** 出发时的袋子：16 颗素子、两颗对子、一颗破子、一颗磐石。 */
export const START_BAG = [...Array(16).fill("plain"), "twin", "twin", "break", "rock"];

/** 这一盘的袋子：你的袋子，不够这一盘该有的手数（total）就拿素子补齐。 */
export function bagFor(bag, total = 0) {
  const out = bag.filter((id) => stoneById(id));
  while (out.length < total) out.push("plain");
  return out;
}

/** 往袋里换：n 颗素子换成 id 这种子。回新的袋子。 */
export function swapIn(bag, id, n = STONE_COPIES) {
  const out = bag.slice();
  for (let k = 0; k < out.length && n > 0; k++)
    if (out[k] === "plain") {
      out[k] = id;
      n--;
    }
  return out;
}

/** 洗（r 是 rng(种子) 给的那个函数，接着用同一个，重放得一样）。 */
export function shuffleBag(list, r) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export { rng };
