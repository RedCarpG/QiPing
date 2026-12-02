// @ts-check
// 她那一手什么时候落到盘上（对局、游历、残局共用）：等你那颗在效果层上落定再落，两颗不在同一帧一起出现。
import { feelNow } from "./feel-hand.js";
import { motion } from "./motion.js";

/** 她算完了也要等你那一步落定再落：最多再等这么久（毫秒）。 */
export const HER_WAIT_MAX = 1200;

/**
 * 她这一步什么时候落到盘上（三种棋的游历、残局一样）：从 t0 起至少想 minMs；你刚走的那一步、吃子碎开这些还在效果层上播
 * （feel.remaining()，不算尾巴），就等它播完再落——不然两颗子一起在动，她那一步看着像跳过去的（对局里她多半算得久，碰不上）。
 * 等最多 HER_WAIT_MAX；动效「关」、没有效果层就不等。回一个函数，调了就不落了。
 */
export function herLands(t0, land, minMs) {
  let timer = 0;
  const until = t0 + minMs;
  const cap = performance.now() + Math.max(0, until - performance.now()) + HER_WAIT_MAX;
  const check = () => {
    const now = performance.now();
    const fx = motion() === "off" ? 0 : (feelNow()?.remaining() ?? 0);
    const w = Math.min(Math.max(until - now, fx), cap - now);
    if (w > 0) timer = setTimeout(check, Math.min(w, 120));
    else land();
  };
  timer = setTimeout(check, Math.max(0, until - performance.now()));
  return () => clearTimeout(timer);
}
