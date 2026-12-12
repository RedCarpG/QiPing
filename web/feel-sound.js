// @ts-check
// 声音接在效果的哪一刻（「声音」，样子见 docs/board-games-ui.md「声音」）：三个 board-view、终局大字、象棋走不了的那一下叫这里，
// 这里按方向 E 各效果「命中」的时刻（和效果层同一套曲线：web/feel-moves.js、feel-moments.js、feel-capture.js）排声音（web/sound.js 的 cue）。
// 不看「动效」开没开：动效「关」时命中就在当下（at 0），来势来不及就只响命中那一下；「少」时照「少」的曲线（拍得早一点）。
// 只有正在下的那一局出声：board-view 只在新的一手（fresh，且 drop 不是 false）时叫这里，复盘、看以前的局都不叫（和效果层一样）；换一手的那一盘照出声。
//   落子：五子棋石子「嗒」、围棋略沉带盘的余响、象棋木子「啪」；她的子 far（远一点）。悬停、拿起不出声。
//   关键一手（五子棋赢的那一手）：更重、更低、带余震；「敲」五下轻的。
//   吃子：象棋——吃的那颗的来势 + 兵刃相击 + 战鼓 + 木子碎裂，碎块落下的细响跟着碎块；围棋——石子一颗颗落进棋盒（多了合成一串）。
//   将军（象棋四种）：力到将身上那一刻。被将着的期间不出声。
//   终局：胜一声鼓（大字砸下那一刻）、负一声低磬、和一声小磬、认输一声木鱼。
//   定品：升品那一局终局以后一声短句（三个泛音），只有这时候响。
//   被拦（指点局「确定吗？」）：极轻的一下木击。象棋走不了：将帅被拦两记闷鼓，蹩马腿、塞象眼一下小的「咯」。

import { cue } from "./sound.js";
import { motion } from "./motion.js";
import { HEIGHT } from "./feel-light.js";
import { carry } from "./feel-moves.js";
import { dropImpact } from "./feel-hand.js";
import { KEY, arriveAt, checkCarry } from "./feel-moments.js";
import { FLOAT, floatPlan } from "./feel-capture.js";
import { clinkPlan, shardTimes } from "./sound-synth.js";
import { ADVISOR, BISHOP, CANNON, HIDDEN, KING, KNIGHT, PAWN, ROOK, typeOf } from "./xiangqi-rules.js";

const off = () => motion() === "off";

/** 五子棋、围棋落子：拍到 / 停在盘面那一刻。 @param {{ kind: "gomoku" | "go", by?: string, doubt?: number | null, cell?: number }} o */
export function dropSound({ kind, by = "you", doubt = null, cell = -1 }) {
  const at = off() ? 0 : dropImpact({ kind, by, doubt, cell });
  return cue(kind === "go" ? "goStone" : "stone", { at, far: by === "her" });
}

/** 五子棋关键一手（赢的那一手）：拍下去那一刻；「正常」时再跟五下「敲」。 @param {{ by?: string }} o */
export function keySound({ by = "you" } = {}) {
  const m = motion();
  const at = m === "off" ? 0 : m === "normal" ? KEY.impact : KEY.less;
  const ok = cue("key", { at, far: by === "her", game: "gomoku" });
  if (ok && m === "normal") for (let i = 0; i < 5; i++) cue("tap", { at: KEY.knock + i * KEY.gap, i });
  return ok;
}

/** 象棋子的种类 → 声音里的名字（揭棋的暗子算士象那一档）。 */
export function kindOf(p) {
  if (p & HIDDEN) return "shi";
  return { [KING]: "jiang", [ADVISOR]: "shi", [BISHOP]: "xiang", [KNIGHT]: "ma", [ROOK]: "che", [CANNON]: "pao", [PAWN]: "bing" }[typeOf(p)] ?? "shi";
}
/** 被吃的子碎成几块（和 web/feel-capture.js 的 SHATTER 一致：大子 8、士象 6、兵卒 4）。 */
export function shardsOf(p) {
  if (p & HIDDEN) return 6;
  const t = typeOf(p);
  return t === PAWN ? 4 : t === ADVISOR || t === BISHOP ? 6 : 8;
}

/**
 * 象棋走一步：落子「啪」（拍到盘面那一刻）；吃子时换成吃子那一套（来势 + 兵刃 + 鼓 + 碎），碎块落下的细响跟着；将军时力到将身上那一刻「铮」。
 * piece：走的那颗；eaten：被吃的（0 没吃）；h0：从多高拿起（选着的 1.8）；doubt：她犹豫（先悬 0.76 秒）；dragged：拖过去的（已经在手上，压实就是现在）；
 * check：checkKind() 的结果（null 不是将军）；lag：效果露面时已经走了多少毫秒（排在 feel 的 onStart 里时给，命中的时刻往前挪这么多）。
 * @param {{ piece: number, eaten?: number, by?: string, h0?: number, doubt?: boolean, dragged?: boolean, check?: { kind: import("./feel-moments.js").CheckKindName, mover: boolean } | null, lag?: number }} o
 */
export function moveSound({ piece, eaten = 0, by = "you", h0 = 0, doubt = false, dragged = false, check = null, lag = 0 }) {
  const m = motion();
  const far = by === "her";
  let impact = 0;
  let arrive = 0;
  if (m !== "off" && !dragged) {
    if (check) {
      impact = checkCarry(0, check.mover ? check.kind : "che", m).impact;
      arrive = arriveAt(check.kind, m);
    } else impact = (doubt ? 760 : 0) + carry(0, { fx: 0, fy: 0, tx: 0, ty: 0, h0: doubt ? HEIGHT.carry : h0, motion: m }).impact;
    // 效果露面时才排（feel 的 onStart）：那时它已经走了 lag 毫秒
    impact -= lag;
    arrive -= lag;
  }
  if (eaten) {
    const n = shardsOf(eaten);
    cue("crack", { at: impact, far, by: kindOf(piece), n });
    for (const s of shardTimes(n)) cue("shard", { at: impact + 40 + s.at * 1000, far, gain: s.gain });
  } else cue("piece", { at: impact, far });
  if (check) cue("check", { at: Math.max(arrive, impact), far, piece: check.kind });
}

/**
 * 围棋提 n 颗：每颗落进棋盒那一刻（「正常」：飘进侧边栏落进去的时刻；「少」「关」或那一格看不见：从落子停住起一串，40 毫秒一颗）。
 * at：落子停住的时刻（毫秒）。
 */
export function goCaptureSound(n, at) {
  if (!n) return;
  const m = motion();
  const base = m === "off" ? 0 : at;
  const plan = floatPlan(n);
  const landAt = m === "normal" ? (i) => base + plan.lead + i * plan.gap + FLOAT.lift + FLOAT.fly : (i) => base + 60 + i * 40;
  for (const c of clinkPlan(n, landAt)) cue("clink", { at: c.at, gain: c.gain });
}

/** 终局（E4 大字）：命中是大字砸下 / 洇出那一刻（lead：大字等前一下播完的那段，毫秒）。短句（sting）：响的时候曲让一让。 */
export const END_HIT = Object.freeze({ win: 250, lose: 250, draw: 100, resign: 280 });
const END_VOICE = { win: "drum", lose: "qing", draw: "draw", resign: "resign" };
/** @param {"win" | "lose" | "draw" | "resign"} scene @param {number} lead */
export function endSound(scene, lead = 0) {
  const v = END_VOICE[scene];
  if (!v) return false;
  return cue(v, { at: off() ? 0 : lead + END_HIT[scene], sting: true });
}

/**
 * 定品（docs/board-games/gufeng-refs.md §2）：升品那一局终局以后的一声短句（三个泛音往上走），只有这时候响；响的时候曲让一让（sting）。
 * 等终局那一声（鼓、磬）过去再起（PIN_AFTER 毫秒）；动效「关」也等——它跟的是终局那一声，不是画面。
 */
export const PIN_AFTER = 1800;
export const pinSound = () => cue("pin", { at: PIN_AFTER, sting: true });

/** 指点局大错被拦（「确定吗？」出来那一下）：极轻的一下木击。 */
export const blockSound = () => cue("block", { at: 0 });

/** 象棋走不了（xiangqi-rules.js 的 WHY 的 key）：将帅被拦两记闷鼓；蹩马腿、塞象眼一下小的「咯」；别的不出声。 */
export function illegalSound(key) {
  if (key === "check" || key === "facing" || key === "inCheck") return cue("guard", { at: 0 });
  if (key === "knightLeg" || key === "bishopEye") return cue("stuck", { at: 0 });
  return false;
}
